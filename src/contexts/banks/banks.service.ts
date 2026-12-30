import {
  BadRequestException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from "@nestjs/common";
import PDFDocument from "pdfkit";
import { DataSource, EntityManager } from "typeorm";
import { splitProfit } from "../collections/collection-pdf.template";
import { ClientKind, clientKind } from "../collections/client-kind";
import { renderStatementPdf } from "./statement-pdf.template";
import { loadPdfLogo } from "../collections/pdf-logo";
import { NET_SQL } from "../collections/invoice-net";
import {
  BANK_ACCOUNTS_SEED,
  BANK_CATEGORIES_SEED,
  CREATE_BANKS_TABLES_SQL,
} from "./banks.table";
import {
  BankShareDto,
  SaveBankCategoryDto,
  SaveBankMovementDto,
  UpdateBankAccountDto,
  UpdateBankMovementDto,
} from "./dto/bank.dto";

export interface BankAccount {
  id: number;
  code: string;
  name: string;
  kind: "empresa" | "personal";
  currency: "USD" | "UYU";
  /** % of each company payment or collection; null in the company accounts */
  share: number | null;
}
interface BankAccountRow extends BankAccount {
  openingBalance: number;
  openingDate: string;
}

export interface BankCategory {
  id: number;
  name: string;
  concepts: Array<{ id: number; name: string }>;
}

/** The collection a movement comes from: who paid and which invoices */
export interface BankCollection {
  number: string;
  clientName: string;
  clientKind: ClientKind;
  invoices: Array<{
    label: string;
    issueDate: string | null;
    currency: string;
    total: number;
  }>;
}

export interface BankMovement {
  id: number;
  accountId: number;
  conceptId: number;
  concept: string;
  category: string;
  status: "realizado" | "pendiente";
  direction: "salida" | "entrada";
  date: string | null;
  dueDate: string | null;
  operation: string | null;
  detail: string | null;
  voucher: string | null;
  amount: number;
  amountUyu: number | null;
  exchangeRate: number | null;
  /** Set when it was added from a company account: it is changed there */
  parentId: number | null;
  /** Set when it comes from Cobranzas: date, client and amount are changed there */
  collectionId: number | null;
  /** Profit of the collection, in the account currency, and what each partner gets of it */
  profit: number | null;
  /** Also set in the personal accounts, for their part of a collection */
  collection: BankCollection | null;
  partners: Array<{ name: string; share: number; amount: number }>;
  shares: BankShareDto[];
}

const round2 = (value: number) =>
  Math.round((value + Number.EPSILON) * 100) / 100;
const signed = (m: Pick<BankMovement, "direction" | "amount">) =>
  m.direction === "entrada" ? m.amount : -m.amount;

/** Adds the running balance to each movement, in the order given */
export function withBalance<
  T extends Pick<BankMovement, "direction" | "amount">,
>(opening: number, rows: T[]) {
  let balance = opening;
  const items = rows.map(row => ({
    ...row,
    balance: (balance = round2(balance + signed(row))),
  }));
  return { items, balance };
}

type BankMovementRow = Omit<BankMovement, "collection" | "partners"> & {
  collection:
    | (Omit<BankCollection, "clientKind"> & { clientRut: string | null })
    | null;
};
const toMovement = ({ collection, ...row }: BankMovementRow): BankMovement => ({
  ...row,
  collection: collection && {
    number: collection.number,
    clientName: collection.clientName,
    clientKind: clientKind(collection.clientName, collection.clientRut),
    invoices: collection.invoices,
  },
  partners: row.profit === null ? [] : splitProfit(row.profit),
});
/** What a personal account gets of a profit, in dollars; its name is "CUENTA " and the partner's */
const profitPart = (
  accountName: string,
  profit: number | null,
  rate: number | null,
): number =>
  rate && profit !== null
    ? round2(
        (splitProfit(profit).find(p => accountName === `CUENTA ${p.name}`)
          ?.amount ?? 0) / rate,
      )
    : 0;

const ACCOUNT_COLUMNS = `id, code, name, kind, currency, share::float AS share`;
const MOVEMENT_SQL = `
  SELECT m.id, m."accountId", m."conceptId", c.name AS concept, g.name AS category, m.status, m.direction,
    to_char(m.date, 'YYYY-MM-DD') AS date, to_char(m."dueDate", 'YYYY-MM-DD') AS "dueDate",
    m.operation, m.detail, m.voucher, m.amount::float AS amount, m."amountUyu"::float AS "amountUyu",
    m."exchangeRate"::float AS "exchangeRate", m."parentId", m."collectionId", m.profit::float AS profit,
    (SELECT json_build_object(
        'number', 'CB-' || lpad(col.id::text, 4, '0'),
        'clientName', trim(COALESCE(cl.name, col."clientName", 'Sin cliente')),
        'clientRut', col."clientRut",
        'invoices', COALESCE((SELECT json_agg(json_build_object('label', concat_ws('-', NULLIF(d.series, ''), d.number),
              'issueDate', to_char(d."issueDate", 'YYYY-MM-DD'), 'currency', col.currency, 'total', COALESCE(d.total, 0)::float) ORDER BY d."issueDate", d.id)
            FROM collection_invoices ci JOIN billing_documents d ON d.id = ci."billingDocumentId" WHERE ci."collectionId" = col.id), '[]'))
      FROM collections col LEFT JOIN clients cl ON cl.id = col."clientId"
      WHERE col.id = COALESCE(m."collectionId", (SELECT p."collectionId" FROM bank_movements p WHERE p.id = m."parentId"))) AS collection,
    COALESCE((SELECT json_agg(json_build_object('accountId', s."accountId", 'direction', s.direction, 'amount', s.amount::float) ORDER BY s.id)
      FROM bank_movements s WHERE s."parentId" = m.id), '[]') AS shares
  FROM bank_movements m
  JOIN bank_concepts c ON c.id = m."conceptId"
  JOIN bank_categories g ON g.id = c."categoryId"`;

@Injectable()
export class BanksService implements OnModuleInit {
  constructor(private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await this.dataSource.query(CREATE_BANKS_TABLES_SQL);
    // Only fills empty tables: what is changed from the app later is never overwritten
    await this.dataSource.transaction(async manager => {
      await manager.query(`LOCK TABLE bank_accounts IN EXCLUSIVE MODE`);
      const [{ count }] = await manager.query(
        `SELECT count(*)::int AS count FROM bank_accounts`,
      );
      if (count > 0) return;
      for (const [position, row] of BANK_ACCOUNTS_SEED.entries()) {
        await manager.query(
          `INSERT INTO bank_accounts (code, name, kind, currency, "openingBalance", "openingDate", share, position)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [...row, position],
        );
      }
      for (const [name, concepts] of BANK_CATEGORIES_SEED) {
        const [category] = await manager.query(
          `INSERT INTO bank_categories (name) VALUES ($1) RETURNING id`,
          [name],
        );
        for (const concept of concepts) {
          await manager.query(
            `INSERT INTO bank_concepts ("categoryId", name) VALUES ($1, $2)`,
            [category.id, concept],
          );
        }
      }
    });
  }

  /**
   * Every collection registered in Cobranzas is money in of the company account in its currency. Makes the bank
   * movements match the collections; those dated before the opening balance are already part of it.
   */
  async syncCollections(manager: EntityManager): Promise<void> {
    const [{ ready }] = await manager.query(
      `SELECT to_regclass('collections') IS NOT NULL AND to_regclass('bank_movements') IS NOT NULL AS ready`,
    );
    if (!ready) return;
    const [concept] = await manager.query(
      `SELECT id FROM bank_concepts WHERE lower(name) = 'cobro a cliente' ORDER BY id LIMIT 1`,
    );
    if (!concept) return;

    const source = `
      SELECT col.id, a.id AS "accountId", a.currency, to_char(col."date", 'YYYY-MM-DD') AS date, col."amountReceived"::float AS amount,
        left(trim(COALESCE(cl.name, col."clientName", 'Sin cliente')), 200) AS detail,
        (round(COALESCE((SELECT sum(${NET_SQL}) FROM collection_invoices ci JOIN billing_documents d ON d.id = ci."billingDocumentId"
          WHERE ci."collectionId" = col.id), 0), 2) - col.cost)::float AS profit
      FROM collections col
      JOIN bank_accounts a ON a.kind = 'empresa' AND a.currency = col.currency AND col."date" >= a."openingDate"
      LEFT JOIN clients cl ON cl.id = col."clientId"
      WHERE col."amountReceived" > 0`;
    await manager.query(
      `DELETE FROM bank_movements WHERE "collectionId" IS NOT NULL AND "collectionId" NOT IN (SELECT id FROM (${source}) s)`,
    );
    const changed: Array<{
      id: number;
      accountId: number;
      currency: string;
      date: string;
      amount: number;
      detail: string;
      profit: number;
      movementId: number | null;
      oldAccountId: number | null;
      oldProfit: number | null;
      exchangeRate: number | null;
    }> = await manager.query(
      `SELECT s.*, m.id AS "movementId", m."accountId" AS "oldAccountId", m.profit::float AS "oldProfit", m."exchangeRate"::float AS "exchangeRate"
       FROM (${source}) s LEFT JOIN bank_movements m ON m."collectionId" = s.id
       WHERE m.id IS NULL OR m."accountId" <> s."accountId" OR m.date <> s.date::date OR m.amount::float <> s.amount OR m.detail IS DISTINCT FROM s.detail
         OR m.profit::float IS DISTINCT FROM s.profit
       ORDER BY s.id`,
    );
    for (const row of changed) {
      if (!row.movementId) {
        await manager.query(
          `INSERT INTO bank_movements ("accountId", "conceptId", status, direction, date, operation, detail, voucher, amount, "collectionId", profit)
           VALUES ($1, $2, 'realizado', 'entrada', $3, 'Transferencia de plaza', $4, $5, $6, $7, $8) ON CONFLICT ("collectionId") DO NOTHING`,
          [
            row.accountId,
            concept.id,
            row.date,
            row.detail,
            `CB-${String(row.id).padStart(4, "0")}`,
            row.amount,
            row.id,
            row.profit,
          ],
        );
        await this.splitCollection(manager, row.id);
        continue;
      }
      const sameAccount = row.accountId === row.oldAccountId;
      await manager.query(
        `UPDATE bank_movements SET "accountId" = $2, date = $3, detail = $4, amount = $5, "exchangeRate" = $6, profit = $7 WHERE id = $1`,
        [
          row.movementId,
          row.accountId,
          row.date,
          row.detail,
          row.amount,
          sameAccount ? row.exchangeRate : null,
          row.profit,
        ],
      );
      if (!sameAccount) {
        // The shares were worked out in the other currency
        await manager.query(
          `DELETE FROM bank_movements WHERE "parentId" = $1`,
          [row.movementId],
        );
        await this.splitCollection(manager, row.id);
        continue;
      }
      const rate = row.currency === "UYU" ? row.exchangeRate : 1;
      const shares: Array<{ id: number; amount: number; name: string }> =
        await manager.query(
          `SELECT s.id, s.amount::float AS amount, a.name
         FROM bank_movements s JOIN bank_accounts a ON a.id = s."accountId" WHERE s."parentId" = $1`,
          [row.movementId],
        );
      if (!shares.length && (row.oldProfit ?? 0) <= 0 && row.profit > 0) {
        await this.splitCollection(manager, row.id);
        continue;
      }
      for (const share of shares) {
        // An amount typed by hand is kept; the partner's part follows the new profit
        const follows =
          share.amount === profitPart(share.name, row.oldProfit, rate);
        const amount = follows
          ? profitPart(share.name, row.profit, rate)
          : share.amount;
        if (amount <= 0) {
          await manager.query(`DELETE FROM bank_movements WHERE id = $1`, [
            share.id,
          ]);
          continue;
        }
        await manager.query(
          `UPDATE bank_movements SET date = $2, detail = $3, amount = $4 WHERE id = $1`,
          [share.id, row.date, row.detail, amount],
        );
      }
    }
  }

  /** Gives each personal account its part of the profit of a collection, as Cobranzas shows it; afterwards it can be changed from the company account */
  private async splitCollection(
    manager: EntityManager,
    collectionId: number,
  ): Promise<void> {
    const [parent] = await manager.query(
      `SELECT m.id, m.profit::float AS profit, a.currency FROM bank_movements m JOIN bank_accounts a ON a.id = m."accountId"
       WHERE m."collectionId" = $1`,
      [collectionId],
    );
    let rate: number | null = 1;
    if (parent.currency === "UYU") {
      // Personal accounts are in dollars: same fixed rate as Rentabilidad; without one it is split by hand
      const [{ ready }] = await manager.query(
        `SELECT to_regclass('profitability_settings') IS NOT NULL AS ready`,
      );
      const [settings] = ready
        ? await manager.query(
            `SELECT "exchangeRate"::float AS rate FROM profitability_settings WHERE id = 1`,
          )
        : [];
      rate = settings?.rate || null;
      if (!rate) return;
      await manager.query(
        `UPDATE bank_movements SET "exchangeRate" = $2 WHERE id = $1`,
        [parent.id, rate],
      );
    }
    const accounts: Array<{ id: number; name: string }> = await manager.query(
      `SELECT a.id, a.name FROM bank_accounts a JOIN bank_movements m ON m.id = $1
       WHERE a.kind = 'personal' AND m.date >= a."openingDate" ORDER BY a.position`,
      [parent.id],
    );
    for (const account of accounts) {
      const amount = profitPart(account.name, parent.profit, rate);
      if (amount <= 0) continue;
      await manager.query(
        `INSERT INTO bank_movements ("accountId", "conceptId", status, direction, date, operation, detail, voucher, amount, "parentId")
         SELECT $2, "conceptId", status, direction, date, operation, detail, voucher, $3, id FROM bank_movements WHERE id = $1`,
        [parent.id, account.id, amount],
      );
    }
  }

  /** Home: accounts without their balances, categories, and what is pending in the company accounts */
  async overview(): Promise<{
    accounts: BankAccount[];
    categories: BankCategory[];
    pending: BankMovement[];
  }> {
    const [accounts, categories, pending] = await Promise.all([
      this.dataSource.query(
        `SELECT ${ACCOUNT_COLUMNS} FROM bank_accounts ORDER BY position`,
      ),
      this.categories(),
      this.dataSource.query(
        `${MOVEMENT_SQL} JOIN bank_accounts a ON a.id = m."accountId"
         WHERE m.status = 'pendiente' AND a.kind = 'empresa' ORDER BY m."dueDate", m.id`,
      ),
    ]);
    return { accounts, categories, pending };
  }

  categories(): Promise<BankCategory[]> {
    return this.dataSource.query(
      `SELECT g.id, g.name,
         COALESCE(json_agg(json_build_object('id', c.id, 'name', c.name) ORDER BY c.id) FILTER (WHERE c.id IS NOT NULL), '[]') AS concepts
       FROM bank_categories g LEFT JOIN bank_concepts c ON c."categoryId" = g.id GROUP BY g.id ORDER BY g.id`,
    );
  }

  async statement(id: number) {
    const account = await this.account(id);
    const [done, pending] = await Promise.all([
      this.dataSource.query(
        `${MOVEMENT_SQL} WHERE m."accountId" = $1 AND m.status = 'realizado' ORDER BY m.date, m.id`,
        [id],
      ),
      // What is pending shows only in the company accounts; it reaches a personal one when it is settled
      this.dataSource.query(
        `${MOVEMENT_SQL} WHERE m."accountId" = $1 AND m.status = 'pendiente' AND m."parentId" IS NULL ORDER BY m."dueDate", m.id`,
        [id],
      ),
    ]);
    const movements = withBalance(
      account.openingBalance,
      (done as BankMovementRow[]).map(toMovement),
    );
    const forecast = withBalance(movements.balance, pending as BankMovement[]);
    const total = (direction: string) =>
      round2(
        (pending as BankMovement[])
          .filter(m => m.direction === direction)
          .reduce((sum, m) => sum + m.amount, 0),
      );
    return {
      account,
      movements: movements.items,
      pending: forecast.items,
      balance: movements.balance,
      toPay: total("salida"),
      toCollect: total("entrada"),
      projected: forecast.balance,
    };
  }

  /** Statement of an account to download; without dates, from its opening balance until today */
  async statementPdf(
    id: number,
    period: { from?: string; to?: string },
  ): Promise<{ fileName: string; data: Buffer }> {
    const { account, movements } = await this.statement(id);
    const today = new Date().toLocaleDateString("en-CA", {
      timeZone: "America/Montevideo",
    });
    const from = period.from ?? account.openingDate;
    const to =
      period.to ?? [today, from, movements.at(-1)?.date ?? ""].sort().at(-1)!;
    if (from > to)
      throw new BadRequestException(
        "La fecha desde es posterior a la fecha hasta",
      );
    const opening =
      movements.filter(m => m.date! < from).at(-1)?.balance ??
      account.openingBalance;
    const rows = movements.filter(m => m.date! >= from && m.date! <= to);
    const data = await new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({
        size: "A4",
        layout: "landscape",
        bufferPages: true,
        margins: { top: 36, bottom: 20, left: 40, right: 40 },
        info: { Title: `Resumen ${account.name}`, Author: "NC Group SAS" },
      });
      const chunks: Buffer[] = [];
      doc.on("data", (chunk: Buffer) => chunks.push(chunk));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);
      renderStatementPdf(
        doc,
        {
          accountName: account.name,
          currency: account.currency,
          from,
          to,
          opening,
          closing: rows.at(-1)?.balance ?? opening,
          movements: rows,
        },
        { logo: loadPdfLogo() },
      );
      doc.end();
    });
    return { fileName: `Resumen ${account.name} ${from} a ${to}.pdf`, data };
  }

  /** Money out of each account in the month, by category and concept, each in its account's currency */
  async summary(month: string) {
    const [accounts, rows] = await Promise.all([
      this.dataSource.query(
        `SELECT ${ACCOUNT_COLUMNS} FROM bank_accounts ORDER BY position`,
      ),
      this.dataSource.query(
        `SELECT m."accountId", c."categoryId", m."conceptId", sum(m.amount)::float AS amount
         FROM bank_movements m JOIN bank_concepts c ON c.id = m."conceptId"
         WHERE m.status = 'realizado' AND m.direction = 'salida'
           AND m.date >= $1::date AND m.date < $1::date + interval '1 month'
         GROUP BY 1, 2, 3`,
        [`${month}-01`],
      ),
    ]);
    return {
      month,
      accounts: accounts as BankAccount[],
      categories: await this.categories(),
      rows,
    };
  }

  async updateAccount(id: number, dto: UpdateBankAccountDto) {
    await this.account(id);
    const [{ first }] = await this.dataSource.query(
      `SELECT to_char(min(date), 'YYYY-MM-DD') AS first FROM bank_movements WHERE "accountId" = $1 AND status = 'realizado'`,
      [id],
    );
    const openingDate = dto.openingDate.slice(0, 10);
    if (first && first < openingDate) {
      throw new BadRequestException(
        "Hay movimientos anteriores a esa fecha: el saldo inicial tiene que ser anterior a todos",
      );
    }
    await this.dataSource.transaction(async manager => {
      await manager.query(
        `UPDATE bank_accounts SET "openingBalance" = $2, "openingDate" = $3 WHERE id = $1`,
        [id, dto.openingBalance, openingDate],
      );
      await this.syncCollections(manager);
    });
    return this.account(id);
  }

  /** Creates the category, or adds the concepts it did not have when it already exists */
  async saveCategory(dto: SaveBankCategoryDto): Promise<BankCategory[]> {
    const concepts = [
      ...new Map(
        dto.concepts
          .map(c => c.trim())
          .filter(Boolean)
          .map(c => [c.toLowerCase(), c]),
      ).values(),
    ];
    if (!concepts.length)
      throw new BadRequestException("Agregá al menos un concepto al rubro");
    await this.dataSource.transaction(async manager => {
      await manager.query(
        `INSERT INTO bank_categories (name) VALUES ($1) ON CONFLICT DO NOTHING`,
        [dto.name],
      );
      const [category] = await manager.query(
        `SELECT id FROM bank_categories WHERE lower(name) = lower($1)`,
        [dto.name],
      );
      for (const concept of concepts) {
        await manager.query(
          `INSERT INTO bank_concepts ("categoryId", name) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [category.id, concept],
        );
      }
    });
    return this.categories();
  }

  async create(dto: SaveBankMovementDto): Promise<BankMovement> {
    const values = await this.validated(dto);
    const shares = await this.validatedShares(dto);
    const id = await this.dataSource.transaction(async manager => {
      const newId = await this.insert(manager, values, null);
      await this.insertShares(manager, newId, values, shares);
      return newId;
    });
    return this.movement(id);
  }

  async update(id: number, dto: UpdateBankMovementDto): Promise<BankMovement> {
    const current = await this.movement(id);
    this.assertOwn(current);
    const changes = Object.fromEntries(
      Object.entries(dto).filter(([, value]) => value !== undefined),
    );
    // Of a collection only the category, the exchange rate and the shares are chosen here
    const allowed = current.collectionId
      ? Object.fromEntries(
          Object.entries(changes).filter(([key]) =>
            ["conceptId", "exchangeRate", "shares"].includes(key),
          ),
        )
      : changes;
    const next = { ...current, ...allowed };
    const values = await this.validated(next);
    const shares = await this.validatedShares(next);
    await this.dataSource.transaction(async manager => {
      await manager.query(
        `UPDATE bank_movements SET "accountId" = $1, "conceptId" = $2, status = $3, direction = $4, date = $5, "dueDate" = $6,
         operation = $7, detail = $8, voucher = $9, amount = $10, "amountUyu" = $11, "exchangeRate" = $12 WHERE id = $13`,
        [...values, id],
      );
      await manager.query(`DELETE FROM bank_movements WHERE "parentId" = $1`, [
        id,
      ]);
      await this.insertShares(manager, id, values, shares);
    });
    return this.movement(id);
  }

  /** The pending item was paid or collected: it becomes a movement of its account */
  async settle(id: number, date: string): Promise<BankMovement> {
    const current = await this.movement(id);
    if (current.status !== "pendiente")
      throw new BadRequestException("Ese pendiente ya estaba pagado o cobrado");
    return this.update(id, { status: "realizado", date });
  }

  async remove(id: number): Promise<{ id: number }> {
    const current = await this.movement(id);
    this.assertOwn(current);
    if (current.collectionId)
      throw new BadRequestException(
        "Este movimiento viene de Cobranzas: eliminá la cobranza desde ahí",
      );
    await this.dataSource.query(`DELETE FROM bank_movements WHERE id = $1`, [
      id,
    ]);
    return { id };
  }

  private assertOwn(movement: BankMovement): void {
    if (movement.parentId) {
      throw new BadRequestException(
        "Este movimiento viene de una cuenta de NC GROUP: cambialo desde esa cuenta",
      );
    }
  }

  private async insert(
    manager: EntityManager,
    values: unknown[],
    parentId: number | null,
  ): Promise<number> {
    const [row] = await manager.query(
      `INSERT INTO bank_movements ("accountId", "conceptId", status, direction, date, "dueDate", operation, detail, voucher, amount, "amountUyu", "exchangeRate", "parentId")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
      [...values, parentId],
    );
    return row.id;
  }

  /** Same concept, dates and detail as the company movement, with their own account, side and amount */
  private async insertShares(
    manager: EntityManager,
    parentId: number,
    values: unknown[],
    shares: BankShareDto[],
  ): Promise<void> {
    const [, conceptId, status, , date, dueDate, operation, detail, voucher] =
      values;
    for (const share of shares) {
      await this.insert(
        manager,
        [
          share.accountId,
          conceptId,
          status,
          share.direction,
          date,
          dueDate,
          operation,
          detail,
          voucher,
          share.amount,
          null,
          null,
        ],
        parentId,
      );
    }
  }

  private async validatedShares(
    dto: SaveBankMovementDto,
  ): Promise<BankShareDto[]> {
    const shares = dto.shares ?? [];
    if (!shares.length) return [];
    if ((await this.account(dto.accountId)).kind !== "empresa") {
      throw new BadRequestException(
        "Solo lo de las cuentas de NC GROUP puede aparecer en las cuentas personales",
      );
    }
    if (new Set(shares.map(s => s.accountId)).size !== shares.length) {
      throw new BadRequestException("Hay una cuenta personal repetida");
    }
    for (const share of shares) {
      const account = await this.account(share.accountId);
      if (account.kind !== "personal")
        throw new BadRequestException("Elegí solo cuentas personales");
      if (
        dto.status === "realizado" &&
        dto.date &&
        dto.date.slice(0, 10) < account.openingDate
      ) {
        throw new BadRequestException(
          `La fecha es anterior al saldo inicial de ${account.name}`,
        );
      }
    }
    return shares;
  }

  private async account(id: number): Promise<BankAccountRow> {
    const [row] = await this.dataSource.query(
      `SELECT ${ACCOUNT_COLUMNS}, "openingBalance"::float AS "openingBalance", to_char("openingDate", 'YYYY-MM-DD') AS "openingDate"
       FROM bank_accounts WHERE id = $1`,
      [id],
    );
    if (!row) throw new NotFoundException("No existe esa cuenta");
    return row;
  }

  private async movement(id: number): Promise<BankMovement> {
    const [row] = await this.dataSource.query(
      `${MOVEMENT_SQL} WHERE m.id = $1`,
      [id],
    );
    if (!row) throw new NotFoundException("No existe ese movimiento");
    return toMovement(row);
  }

  /** Checks the movement against its account and returns the column values in insert order */
  private async validated(dto: SaveBankMovementDto): Promise<unknown[]> {
    const account = await this.account(dto.accountId);
    const [concept] = await this.dataSource.query(
      `SELECT id FROM bank_concepts WHERE id = $1`,
      [dto.conceptId],
    );
    if (!concept)
      throw new BadRequestException("Elegí un concepto de la lista");
    const pending = dto.status === "pendiente";
    if (pending && account.kind !== "empresa") {
      throw new BadRequestException(
        "Los pendientes son solo de las cuentas de NC GROUP",
      );
    }
    const date = pending ? null : dto.date?.slice(0, 10);
    const dueDate = dto.dueDate?.slice(0, 10) ?? null;
    if (pending && !dueDate)
      throw new BadRequestException("Poné el vencimiento del pendiente");
    if (!pending && !date)
      throw new BadRequestException("Poné la fecha del movimiento");
    if (date && date < account.openingDate) {
      throw new BadRequestException(
        "La fecha es anterior al saldo inicial de la cuenta",
      );
    }
    const converted =
      account.currency === "USD" && !!dto.amountUyu && !!dto.exchangeRate;
    const amount = converted
      ? round2(dto.amountUyu! / dto.exchangeRate!)
      : dto.amount;
    if (!amount || amount <= 0)
      throw new BadRequestException("Poné el importe");
    const text = (value?: string | null) => value?.trim() || null;
    return [
      account.id,
      dto.conceptId,
      dto.status,
      dto.direction,
      date,
      dueDate,
      text(dto.operation),
      text(dto.detail),
      text(dto.voucher),
      amount,
      converted ? dto.amountUyu : null,
      // In the pesos account the rate is only kept to work out the shares in dollars
      converted || account.currency === "UYU"
        ? (dto.exchangeRate ?? null)
        : null,
    ];
  }
}
