import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { DataSource } from "typeorm";
import { ControlDocument, ControlOrder, duplicateFindings, Finding, orderFindings } from "./purchase-order-control";

export interface ControlReport {
  /** Orders from this date on are expected to have a remito */
  firstRemitoDate: string | null;
  findings: Array<Finding & { reviewed: boolean }>;
}

@Injectable()
export class PurchaseOrderControlService implements OnModuleInit {
  private readonly logger = new Logger(PurchaseOrderControlService.name);

  constructor(private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.dataSource.query(`
        CREATE TABLE IF NOT EXISTS "purchase_order_control_reviews" (
          "key" character varying(200) PRIMARY KEY,
          "createdAt" TIMESTAMP NOT NULL DEFAULT now()
        )`);
    } catch (error) {
      this.logger.error("Could not ensure the control reviews table", error instanceof Error ? error.stack : String(error));
    }
  }

  /** Everything that does not match, newest first. `from` (YYYY-MM-DD) leaves older findings out. */
  async report(from?: string): Promise<ControlReport> {
    const [orders, documents, remitos, reviews]: [ControlOrder[], ControlDocument[], Array<{ first: string | null }>, Array<{ key: string }>] =
      await Promise.all([
        this.dataSource.query(
          `SELECT po.id, po.number, to_char(po."issueDate", 'YYYY-MM-DD') AS "issueDate", po."clientId", c.name AS "clientName",
                  po.currency, po.total::float AS total, po."fileName",
                  (SELECT COUNT(*)::int FROM purchase_order_remitos pr WHERE pr."purchaseOrderId" = po.id) AS remitos
             FROM purchase_orders po LEFT JOIN clients c ON c.id = po."clientId"`,
        ),
        this.dataSource.query(
          `SELECT d.id, d.type, d.series, d.number, to_char(d."issueDate", 'YYYY-MM-DD') AS "issueDate", d.currency, d.total::float AS total,
                  d."clientId", COALESCE(c.name, d."clientName") AS "clientName", po.id AS "orderId", po.number AS "orderNumber"
             FROM billing_documents d
             LEFT JOIN clients c ON c.id = d."clientId"
             LEFT JOIN purchase_order_invoices pi ON pi."billingDocumentId" = d.id
             LEFT JOIN purchase_orders po ON po.id = pi."purchaseOrderId"`,
        ),
        this.dataSource.query(`SELECT to_char(MIN(date), 'YYYY-MM-DD') AS first FROM remitos`),
        this.dataSource.query(`SELECT key FROM purchase_order_control_reviews`),
      ]);

    const firstRemitoDate = remitos[0]?.first ?? null;
    const reviewed = new Set(reviews.map((r) => r.key));
    const findings = [...orderFindings(orders, documents, firstRemitoDate), ...duplicateFindings(documents, orders)]
      .filter((f) => !from || f.date === null || f.date >= from)
      .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))
      .map((f) => ({ ...f, reviewed: reviewed.has(f.key) }));
    return { firstRemitoDate, findings };
  }

  async setReviewed(key: string, reviewed: boolean): Promise<{ key: string; reviewed: boolean }> {
    await this.dataSource.query(
      reviewed
        ? `INSERT INTO purchase_order_control_reviews (key) VALUES ($1) ON CONFLICT DO NOTHING`
        : `DELETE FROM purchase_order_control_reviews WHERE key = $1`,
      [key],
    );
    return { key, reviewed };
  }
}
