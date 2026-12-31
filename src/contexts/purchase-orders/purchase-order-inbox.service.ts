import { createHash } from "node:crypto";
import { ConflictException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { DataSource } from "typeorm";
import { readPdfText } from "../billing/pdf-reader";
import { getAttachment, getMessage, header, listMessageIds, parseAddress, parseBody } from "../solicitudes/gmail.client";
import { MailSyncService } from "../solicitudes/mail-sync.service";
import { SavePurchaseOrderDto } from "./dto/purchase-order.dto";
import { CREATE_PURCHASE_ORDER_INBOX_TABLES_SQL } from "./purchase-order-inbox.table";
import { isPurchaseOrderPdf, numbersFromMail, ORDER_MAIL_QUERY } from "./purchase-order-mail";
import { ParsedPurchaseOrder, parsePurchaseOrder } from "./purchase-order.parser";
import { MAX_PURCHASE_ORDER_FILE_SIZE, OrderMatches, PurchaseOrdersService, PurchaseOrderView } from "./purchase-orders.service";

const SYNC_INTERVAL_MS = 10 * 60 * 1000;
const FIRST_SYNC_DELAY_MS = 40_000;
/** Mails looked at on every run; the ones already read are skipped */
const LOOKBACK_DAYS = 15;
/** A mail that keeps failing is left alone after this many tries */
const MAX_ATTEMPTS = 5;

export interface InboxOrder extends ParsedPurchaseOrder, OrderMatches {
  id: number;
  status: "pendiente" | "confirmada" | "descartada";
  receivedAt: string;
  fromName: string | null;
  fromEmail: string | null;
  subject: string | null;
  /** False for scans and unknown formats: only the numbers written in the mail could be filled in */
  readable: boolean;
  fileName: string;
  purchaseOrderId: number | null;
}

/** Looks for purchase orders in the connected mailboxes and leaves them ready to be confirmed. */
@Injectable()
export class PurchaseOrderInboxService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PurchaseOrderInboxService.name);
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<number> | null = null;
  private lastSyncAt: Date | null = null;

  constructor(
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
    private readonly mail: MailSyncService,
    private readonly purchaseOrders: PurchaseOrdersService,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      // The orders table is created by its own service, which may not have run yet
      await this.purchaseOrders.ensureTables();
      await this.dataSource.query(CREATE_PURCHASE_ORDER_INBOX_TABLES_SQL);
    } catch (error) {
      this.logger.error("Could not ensure purchase order inbox tables", error instanceof Error ? error.stack : String(error));
    }
    if (this.configService.get<string>("MAIL_SYNC_ENABLED") === "false") return;
    this.timer = setInterval(() => void this.sync().catch(() => undefined), SYNC_INTERVAL_MS);
    setTimeout(() => void this.sync().catch(() => undefined), FIRST_SYNC_DELAY_MS).unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Reads the new mails of every mailbox. Returns how many orders were found. */
  sync(): Promise<number> {
    this.running ??= this.syncAll().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async syncAll(): Promise<number> {
    if (!this.mail.isConfigured()) return 0;
    const accounts = await this.mail.connectedAccounts();
    const own = new Set(accounts.map((a) => a.email.toLowerCase()));
    let found = 0;
    for (const account of accounts) {
      try {
        found += await this.syncAccount(account.id, own);
      } catch (error) {
        this.logger.error(`Order search in mailbox ${account.id} failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    this.lastSyncAt = new Date();
    if (found) this.logger.log(`Purchase orders found in the mail: ${found}`);
    return found;
  }

  private async syncAccount(accountId: number, own: Set<string>): Promise<number> {
    const token = await this.mail.accessTokenFor(accountId);
    const since = Math.floor(Date.now() / 1000) - LOOKBACK_DAYS * 86_400;
    const ids = await listMessageIds(token, `${ORDER_MAIL_QUERY} after:${since}`);
    if (ids.length === 0) return 0;
    const skip: Array<{ id: string }> = await this.dataSource.query(
      `SELECT "gmailMessageId" AS id FROM purchase_order_inbox_mails
        WHERE "mailAccountId" = $1 AND "gmailMessageId" = ANY($2::text[]) AND (done OR attempts >= $3)`,
      [accountId, ids, MAX_ATTEMPTS],
    );
    const known = new Set(skip.map((s) => s.id));

    let found = 0;
    // Oldest first, so they are listed in the order they arrived
    for (const id of ids.filter((x) => !known.has(x)).reverse()) {
      let done = true;
      try {
        found += await this.readMail(token, id, own);
      } catch (error) {
        done = false;
        this.logger.warn(`Could not read mail ${id}: ${error instanceof Error ? error.message : String(error)}`);
      }
      await this.dataSource.query(
        `INSERT INTO purchase_order_inbox_mails ("mailAccountId", "gmailMessageId", done, attempts) VALUES ($1, $2, $3, 1)
         ON CONFLICT ("mailAccountId", "gmailMessageId")
         DO UPDATE SET done = EXCLUDED.done, attempts = purchase_order_inbox_mails.attempts + 1, "updatedAt" = now()`,
        [accountId, id, done],
      );
    }
    return found;
  }

  private async readMail(token: string, messageId: string, own: Set<string>): Promise<number> {
    const message = await getMessage(token, messageId);
    const from = parseAddress(header(message, "From"));
    if (message.labelIds?.includes("SENT") || own.has((from.email ?? "").toLowerCase())) return 0;

    const mail = {
      subject: header(message, "Subject"),
      fromName: from.name,
      fromEmail: from.email,
      receivedAt: new Date(Number(message.internalDate) || Date.now()),
    };
    let found = 0;
    for (const attachment of parseBody(message).attachments) {
      if (!/\.pdf$/i.test(attachment.filename) || attachment.size > MAX_PURCHASE_ORDER_FILE_SIZE) continue;
      const data = await getAttachment(token, messageId, attachment.attachmentId);
      if (await this.addPdf(mail, attachment.filename, data)) found++;
    }
    return found;
  }

  /** Adds a PDF to the inbox if it is an order that is not loaded nor waiting already. */
  async addPdf(
    mail: { subject: string | null; fromName: string | null; fromEmail: string | null; receivedAt: Date },
    fileName: string,
    data: Buffer,
  ): Promise<boolean> {
    const text = await readPdfText(data).catch(() => "");
    const parsed = parsePurchaseOrder(text);
    if (!isPurchaseOrderPdf({ fileName, subject: mail.subject, text, number: parsed.number })) return false;

    // Without an order number nothing was really read: at least the numbers written in the mail
    const readable = parsed.number !== null;
    const fromMail = numbersFromMail(mail.subject, fileName);
    const values: ParsedPurchaseOrder = {
      ...parsed,
      number: parsed.number ?? fromMail.number,
      purchaseNumber: parsed.purchaseNumber ?? fromMail.purchaseNumber,
    };
    const hash = createHash("md5").update(data).digest("hex");
    const [loaded] = await this.dataSource.query(`SELECT id FROM purchase_orders WHERE md5("fileData") = $1 LIMIT 1`, [hash]);
    if (loaded) return false;
    if (readable) {
      // The same order sent again as another file: already loaded, waiting, or discarded by hand
      const { existingOrderId } = await this.purchaseOrders.match(values);
      if (existingOrderId) return false;
      const [waiting] = await this.dataSource.query(
        `SELECT id FROM purchase_order_inbox WHERE readable AND parsed->>'number' = $1
            AND parsed->>'clientRut' IS NOT DISTINCT FROM $2::text AND parsed->>'total' IS NOT DISTINCT FROM $3::text LIMIT 1`,
        [values.number, values.clientRut, values.total === null ? null : String(values.total)],
      );
      if (waiting) return false;
    }
    const inserted = await this.dataSource.query(
      `INSERT INTO purchase_order_inbox ("receivedAt", "fromName", "fromEmail", subject, readable, parsed, "fileName", "fileSize", "fileHash", "fileData")
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10) ON CONFLICT ("fileHash") DO NOTHING RETURNING id`,
      [
        mail.receivedAt,
        mail.fromName?.slice(0, 255) ?? null,
        mail.fromEmail?.slice(0, 255) ?? null,
        mail.subject?.slice(0, 998) ?? null,
        readable,
        JSON.stringify(values),
        fileName.slice(0, 255),
        data.length,
        hash,
        data,
      ],
    );
    return inserted.length > 0;
  }

  async list(status: InboxOrder["status"] = "pendiente"): Promise<{ lastSyncAt: Date | null; orders: InboxOrder[] }> {
    const rows: Array<Omit<InboxOrder, keyof ParsedPurchaseOrder | keyof OrderMatches> & { parsed: ParsedPurchaseOrder }> = await this.dataSource.query(
      `SELECT id, status, "receivedAt", "fromName", "fromEmail", subject, readable, parsed, "fileName", "purchaseOrderId"
         FROM purchase_order_inbox WHERE status = $1 ORDER BY "receivedAt" DESC, id DESC LIMIT 200`,
      [status],
    );
    // Matched on every read: the client or the licitation may have been added since the mail came
    const orders = await Promise.all(rows.map(async ({ parsed, ...row }) => ({ ...row, ...parsed, ...(await this.purchaseOrders.match(parsed)) })));
    return { lastSyncAt: this.lastSyncAt, orders };
  }

  async file(id: number): Promise<{ fileName: string; fileData: Buffer }> {
    const [row] = await this.dataSource.query(`SELECT "fileName", "fileData" FROM purchase_order_inbox WHERE id = $1`, [id]);
    if (!row) throw new NotFoundException(`Orden del mail ${id} no encontrada`);
    return { fileName: row.fileName, fileData: Buffer.from(row.fileData) };
  }

  /** Loads the order with the data reviewed by the person and the PDF that came in the mail. */
  async confirm(id: number, dto: SavePurchaseOrderDto): Promise<PurchaseOrderView> {
    const orderId = await this.dataSource.transaction(async (manager) => {
      const [row] = await manager.query(`SELECT status, "fileName", "fileData" FROM purchase_order_inbox WHERE id = $1 FOR UPDATE`, [id]);
      if (!row) throw new NotFoundException(`Orden del mail ${id} no encontrada`);
      if (row.status !== "pendiente") throw new ConflictException(`Esta orden ya fue ${row.status}`);
      const created = await this.purchaseOrders.insert(manager, dto, {
        fileName: row.fileName,
        mimeType: "application/pdf",
        data: Buffer.from(row.fileData),
      });
      await manager.query(`UPDATE purchase_order_inbox SET status = 'confirmada', "purchaseOrderId" = $2 WHERE id = $1`, [id, created]);
      return created;
    });
    return this.purchaseOrders.findOne(orderId);
  }

  /** Discards an order that should not be loaded, or puts a discarded one back. */
  async setDiscarded(id: number, discarded: boolean): Promise<{ id: number; discarded: boolean }> {
    const [from, to] = discarded ? ["pendiente", "descartada"] : ["descartada", "pendiente"];
    await this.dataSource.query(`UPDATE purchase_order_inbox SET status = $2 WHERE id = $1 AND status = $3`, [id, to, from]);
    const [row] = await this.dataSource.query(`SELECT status FROM purchase_order_inbox WHERE id = $1`, [id]);
    if (!row) throw new NotFoundException(`Orden del mail ${id} no encontrada`);
    if (row.status !== to) throw new ConflictException(`Esta orden ya fue ${row.status}`);
    return { id, discarded };
  }
}
