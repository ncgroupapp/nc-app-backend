/**
 * Cross-checks purchase orders against their invoices and remitos, and invoices against each other.
 * Pure functions: the service only loads the rows and stores which findings were already reviewed.
 */

export type OrderFindingKind =
  | "sin_factura"
  | "sin_remito"
  | "falta_facturar"
  | "facturado_de_mas"
  | "otra_moneda"
  | "diferencia_chica";
export type FindingKind = OrderFindingKind | "duplicada";

export interface ControlDocument {
  id: number;
  type: "factura" | "nota_credito";
  series: string | null;
  number: string | null;
  /** YYYY-MM-DD */
  issueDate: string | null;
  currency: string | null;
  total: number | null;
  clientId: number | null;
  clientName: string | null;
  orderId: number | null;
  orderNumber: string | null;
}

export interface ControlOrder {
  id: number;
  number: string;
  issueDate: string | null;
  clientId: number | null;
  clientName: string | null;
  currency: string | null;
  total: number | null;
  fileName: string | null;
  remitos: number;
}

export interface Finding {
  /** Identifies the finding and its amounts: if they change, a reviewed finding shows up again */
  key: string;
  kind: FindingKind;
  date: string | null;
  clientName: string | null;
  currency: string | null;
  order: { id: number; number: string; total: number | null; fileName: string | null } | null;
  documents: ControlDocument[];
  /** Invoices minus credit notes of the order */
  billed: number | null;
  /** billed - total: negative when it was billed for less than the order */
  difference: number | null;
}

/** Up to one cent per line of rounding is not a difference */
const ROUNDING = 0.05;
/** Differences up to this amount are listed apart: usually cents or a rounded line */
const SMALL_DIFFERENCE = 5;
/** Two equal invoices further apart than this are taken as separate sales */
const DUPLICATE_DAYS = 60;
/** A credit note issued up to this long after the invoices can be the one that cancels them */
const CREDIT_NOTE_DAYS = 90;

const round = (value: number) => Math.round(value * 100) / 100;
const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000;

/** Invoices minus credit notes */
export const billedTotal = (documents: ControlDocument[]) =>
  round(documents.reduce((sum, d) => sum + (d.type === "nota_credito" ? -1 : 1) * (d.total ?? 0), 0));

export function orderFindings(orders: ControlOrder[], documents: ControlDocument[], firstRemitoDate: string | null): Finding[] {
  const byOrder = groupBy(documents.filter((d) => d.orderId !== null), (d) => String(d.orderId));
  const findings: Finding[] = [];

  for (const order of orders) {
    const docs = byOrder.get(String(order.id)) ?? [];
    const base = {
      date: order.issueDate,
      clientName: order.clientName,
      currency: order.currency,
      order: { id: order.id, number: order.number, total: order.total, fileName: order.fileName },
      documents: docs,
    };

    if (!docs.some((d) => d.type === "factura")) {
      findings.push({ ...base, key: `sin_factura:${order.id}`, kind: "sin_factura", billed: null, difference: null });
    } else if (order.currency && docs.some((d) => d.currency && d.currency !== order.currency)) {
      findings.push({ ...base, key: `otra_moneda:${order.id}`, kind: "otra_moneda", billed: null, difference: null });
    } else if (order.total !== null) {
      const billed = billedTotal(docs);
      const difference = round(billed - order.total);
      if (Math.abs(difference) > ROUNDING) {
        const kind =
          Math.abs(difference) <= SMALL_DIFFERENCE ? "diferencia_chica" : difference > 0 ? "facturado_de_mas" : "falta_facturar";
        findings.push({ ...base, key: `importe:${order.id}:${order.total}:${billed}`, kind, billed, difference });
      }
    }

    // Remitos started to be made in the app on a given day: older orders never had one there
    if (order.remitos === 0 && firstRemitoDate && order.issueDate && order.issueDate >= firstRemitoDate) {
      findings.push({ ...base, key: `sin_remito:${order.id}`, kind: "sin_remito", billed: null, difference: null });
    }
  }
  return findings;
}

/**
 * Invoices to the same client for the same amount, close in time. Not reported when:
 * - each one bills a different order (two equal purchases), or
 * - together they do not exceed the order they share (a purchase delivered in parts), or
 * - credit notes for that amount leave a single invoice standing.
 */
export function duplicateFindings(documents: ControlDocument[], orders: ControlOrder[]): Finding[] {
  const orderById = new Map(orders.map((o) => [o.id, o]));
  const comparable = documents.filter((d) => d.clientId !== null && d.total && d.currency && d.issueDate);
  const findings: Finding[] = [];

  for (const group of groupBy(comparable, (d) => `${d.clientId}|${d.currency}|${d.total}`).values()) {
    const invoices = group.filter((d) => d.type === "factura").sort((a, b) => a.issueDate!.localeCompare(b.issueDate!) || a.id - b.id);
    const credits = group.filter((d) => d.type === "nota_credito");

    for (const cluster of clusterByDate(invoices)) {
      if (cluster.length < 2) continue;
      const first = dayNumber(cluster[0].issueDate!);
      const last = dayNumber(cluster[cluster.length - 1].issueDate!);
      const cancelled = credits.filter((c) => dayNumber(c.issueDate!) >= first && dayNumber(c.issueDate!) <= last + CREDIT_NOTE_DAYS).length;
      if (cluster.length - cancelled < 2) continue;

      const withoutOrder = cluster.some((d) => d.orderId === null);
      const repeatedInOrder = [...groupBy(cluster.filter((d) => d.orderId !== null), (d) => String(d.orderId))].some(([id, docs]) => {
        if (docs.length < 2) return false;
        const total = orderById.get(Number(id))?.total;
        return total === null || total === undefined || billedTotal(documents.filter((d) => d.orderId === Number(id))) > total + ROUNDING;
      });
      if (!withoutOrder && !repeatedInOrder) continue;

      const latest = cluster[cluster.length - 1];
      findings.push({
        key: `duplicada:${cluster.map((d) => d.id).sort((a, b) => a - b).join("-")}`,
        kind: "duplicada",
        date: latest.issueDate,
        clientName: latest.clientName,
        currency: latest.currency,
        order: null,
        documents: cluster,
        billed: null,
        difference: null,
      });
    }
  }
  return findings;
}

/** Splits invoices sorted by date wherever two in a row are too far apart */
function clusterByDate(sorted: ControlDocument[]): ControlDocument[][] {
  const clusters: ControlDocument[][] = [];
  for (const doc of sorted) {
    const current = clusters[clusters.length - 1];
    const previous = current?.[current.length - 1];
    if (previous && dayNumber(doc.issueDate!) - dayNumber(previous.issueDate!) <= DUPLICATE_DAYS) current.push(doc);
    else clusters.push([doc]);
  }
  return clusters;
}

function groupBy<T>(items: T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}
