import { describe, expect, it } from "vitest";
import { isPurchaseOrderPdf, numbersFromMail } from "../../../../src/contexts/purchase-orders/purchase-order-mail";

const isOrder = (fileName: string, subject: string, text = "", number: string | null = null) => isPurchaseOrderPdf({ fileName, subject, text, number });

describe("isPurchaseOrderPdf", () => {
  it("accepts orders in the formats the agencies use", () => {
    expect(isOrder("x.pdf", "Adjunto", "ORDEN DE COMPRA Intendencia", "OC 2026 1")).toBe(true);
    expect(isOrder("OC NC CD 142-11092026100723.pdf", "ORDEN DE COMPRA-SE ENVIA")).toBe(true);
    expect(isOrder("cd 287-26 nc gr-.pdf", "COMPRA PARA ENTREGAR CD 287/2026 - Ø38119.")).toBe(true);
    expect(isOrder("Digitalización.pdf", "ORDE DE COMPRA Nro 15737")).toBe(true);
  });

  it("rejects invoices and other documents", () => {
    expect(isOrder("CFE_190323070010_20260730_111_A_917.pdf", "Re: ORDEN DE COMPRA-SE ENVIA")).toBe(false);
    expect(isOrder("doc.pdf", "Re: OC 2026 1", "RUT EMISOR 190323070010 ORDEN DE COMPRA", "OC 2026 1")).toBe(false);
    expect(isOrder("Pliego CDXE 27.26.pdf", "INVITACIÓN: COMPRA DIRECTA")).toBe(false);
    expect(isOrder("lista.pdf", "Precios de octubre")).toBe(false);
  });
});

describe("numbersFromMail", () => {
  it.each([
    ["ENVIO ORDEN DE COMPRA 2026 7498", "OC.pdf", "OC 2026 7498", null],
    ["Orden de compra OC 2026 4919", "OC 4919.pdf", "OC 2026 4919", null],
    ["Orden de Compra Nº 15590 Jefatura", "x.pdf", "OC 15590", null],
    ["COMPRA PARA ENTREGAR CD 330/2026 - Ø38220.", "38220 nc.pdf", "OC 38220", "CD 330/2026"],
    ["ORDEN DE COMPRA 333/2026", "x.pdf", null, "CD 333/2026"],
    ["SE ENVIA OC 2026 7845 (CD 2026 2147)", "x.pdf", "OC 2026 7845", "CD 2026 2147"],
    ["Hola", "x.pdf", null, null],
  ])("%s", (subject, fileName, number, purchaseNumber) => {
    expect(numbersFromMail(subject, fileName)).toEqual({ number, purchaseNumber });
  });
});
