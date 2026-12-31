import { describe, expect, it } from "vitest";
import { ControlDocument, ControlOrder, duplicateFindings, orderFindings } from "../../../../src/contexts/purchase-orders/purchase-order-control";

const order = (id: number, data: Partial<ControlOrder> = {}): ControlOrder => ({
  id, number: `OC ${id}`, issueDate: "2026-11-10", clientId: 1, clientName: "CLIENTE", currency: "UYU", total: 100, fileName: null, remitos: 1, ...data,
});
const invoice = (id: number, data: Partial<ControlDocument> = {}): ControlDocument => ({
  id, type: "factura", series: "A", number: String(id), issueDate: "2026-11-12", currency: "UYU", total: 100, clientId: 1, clientName: "CLIENTE",
  orderId: null, orderNumber: null, ...data,
});
const kinds = (orders: ControlOrder[], documents: ControlDocument[], first: string | null = "2026-10-30") =>
  orderFindings(orders, documents, first).map((f) => f.kind);

describe("orderFindings", () => {
  it("reports orders without invoice, and without remito only since remitos exist", () => {
    expect(kinds([order(1, { remitos: 0 })], [])).toEqual(["sin_factura", "sin_remito"]);
    expect(kinds([order(1, { remitos: 0, issueDate: "2026-10-29" })], [])).toEqual(["sin_factura"]);
    expect(kinds([order(1, { remitos: 0 })], [], null)).toEqual(["sin_factura"]);
  });

  it("compares what was billed with the order", () => {
    expect(kinds([order(1)], [invoice(1, { orderId: 1 })])).toEqual([]);
    expect(kinds([order(1)], [invoice(1, { orderId: 1, total: 99.51 })])).toEqual(["diferencia_chica"]);
    expect(kinds([order(1)], [invoice(1, { orderId: 1, total: 60 })])).toEqual(["falta_facturar"]);
    expect(kinds([order(1)], [invoice(1, { orderId: 1 }), invoice(2, { orderId: 1 })])).toEqual(["facturado_de_mas"]);
    expect(kinds([order(1)], [invoice(1, { orderId: 1 }), invoice(2, { orderId: 1 }), invoice(3, { orderId: 1, type: "nota_credito" })])).toEqual([]);
    expect(kinds([order(1)], [invoice(1, { orderId: 1, currency: "USD" })])).toEqual(["otra_moneda"]);
  });
});

describe("duplicateFindings", () => {
  const count = (documents: ControlDocument[], orders: ControlOrder[] = []) => duplicateFindings(documents, orders).length;

  it("reports equal invoices of the same order or without order", () => {
    expect(count([invoice(1), invoice(2)])).toBe(1);
    expect(count([invoice(1, { orderId: 1 }), invoice(2, { orderId: 1 })], [order(1)])).toBe(1);
  });

  it("does not report separate sales, deliveries in parts, cancelled or distant invoices", () => {
    expect(count([invoice(1, { orderId: 1 }), invoice(2, { orderId: 2 })], [order(1), order(2)])).toBe(0);
    expect(count([invoice(1, { orderId: 1 }), invoice(2, { orderId: 1 })], [order(1, { total: 200 })])).toBe(0);
    expect(count([invoice(1), invoice(2), invoice(3, { type: "nota_credito", issueDate: "2026-11-20" })])).toBe(0);
    expect(count([invoice(1, { issueDate: "2026-01-01" }), invoice(2)])).toBe(0);
    expect(count([invoice(1), invoice(2, { clientId: 2 })])).toBe(0);
  });
});
