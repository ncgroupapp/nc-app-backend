import { describe, expect, it } from "vitest";

import { parseBrokerInvoice } from "../../../../src/contexts/imports/broker-invoice-parser";

const invoice = (lines: string, totals: string) => `Nro: A 00036940
Fecha: 27/10/2026
Moneda: UYU Tipo Cambio: 40.214 Tipo Cambio DUA: 40.135 Pago: CREDITO Vencimiento: 28/10/2026
Dua: 207509 Operacion: IMPORTACION DEFINITIVA DESPACHO DIRECTO
Carpeta 042294
: Folio: 065818/2026
Cif: U$S 643.86
Peso 27.00
DESCRIPCION IMPORTE
${lines}
Recibos: Anticipo: 0.00 Saldo: 0.00
${totals}
Cae Desde: 36001 Adenda:
FOSHAN ALWECARE HEALTH AND ELD 20260831`;

describe("parseBrokerInvoice", () => {
  it("reads the taxes invoice", () => {
    const result = parseBrokerInvoice(
      invoice(
        "RECARGO 6 3415.00\nIMADUNI 6 2808.00\nTSA 6 68.00\nIVA 6 8881.00\nADELANTO IVA 6 4038.00\nSERVICIO EXTRAORDINARIO 6 482.00\nTASAS CONSULARES 6 1707.00\nGUIAS DE TRANSITO 6 380.00\nANTICIPO IRAE 6 1461.00\nTIMBRE AURI 6 270.00\nTASA ESCANER 6 565.00\nTCU 6 1466.00",
        "I.V.A. 22 % 0.00\nTotal: 0.00\nTotal a Pagar: 25,541.00",
      ),
    );
    expect(result).toMatchObject({
      number: "A 00036940",
      issueDate: "2026-10-27",
      folder: "042294",
      dua: "207509",
      currency: "UYU",
      exchangeRate: 40.135,
      cifUsd: 643.86,
      weight: 27,
      supplier: "FOSHAN ALWECARE HEALTH AND ELD",
      total: 25541,
      balanced: true,
      unknown: [],
    });
    expect(result?.costs).toEqual({
      surcharge: 3415, imaduni: 2808, tsa: 68, vat: 8881, advanceVat: 4038, consularFees: 1707,
      transitGuide: 380, auriStamps: 270, tcu: 1466, otherExempt: 2508,
    });
  });

  it("reads the fees invoice, ignores the rounding and flags what it cannot place", () => {
    const result = parseBrokerInvoice(
      invoice(
        "GASTO DESPACHO 3 4013.50\nSOBRE ADUANERO 3 844.00\nHONORARIOS 3 0.01\nFOTOCOPIAS 3 100.00\nREDONDEO 7 -0.16",
        "I.V.A. 22 % 1,068.65\nTotal a Pagar: 6,026.00",
      ),
    );
    expect(result?.costs).toEqual({ dispatchExpenses: 4013.5, customsSurcharge: 844, fees: 0.01 });
    expect(result?.unknown).toEqual([{ concept: "FOTOCOPIAS", amount: 100 }]);
    expect(result?.balanced).toBe(true);
  });

  it("rejects other documents", () => {
    expect(parseBrokerInvoice("Factura A 123\nTotal a Pagar: 100")).toBeNull();
  });
});
