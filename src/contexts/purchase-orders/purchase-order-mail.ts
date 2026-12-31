import { ParsedPurchaseOrder } from "./purchase-order.parser";

/** Gmail search that brings the mails that may carry an order; the PDFs decide afterwards */
export const ORDER_MAIL_QUERY =
  'has:attachment filename:pdf -in:sent -in:drafts {"orden de compra" "ordenes de compra" "órdenes de compra" "compra para entregar" "notificación de adjudicación" subject:OC subject:orden}';

/** How the agencies name their orders in subjects and file names ("ORDE DE COMPRA" included) */
const ORDER_WORDS =
  /ORDEN?(ES)?\s*DE\s*COMPRAS?|COMPRA PARA ENTREGAR|NOTIFICACION\s+DE\s+ADJUDICACION|(^|[^A-Z])ORDEN\s+N?[º°.\s]*\d{4,}|(^|[^A-Z])O\.?C\.?([^A-Z]|$)/;
/** Other documents that travel in the same mails, our own invoices (CFE) among them */
const OTHER_DOCUMENT = /FACTURA|REMITO|COTIZACION|PRESUPUESTO|RECIBO|E-?TICKET|NOTA\s+DE\s+CREDITO|PLIEGO|CERTIFICADO|^CFE\s/;

/** Upper case, without accents and with "_" as a space, so "Notificación_de" and "NOTIFICACION DE" are the same */
const normalize = (value: string | null | undefined) =>
  (value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/_/g, " ").toUpperCase();

/**
 * Whether a PDF received by mail is a purchase order: because its text says so and has an order
 * number, or because the file name or the subject call it one (scans and orders in other formats).
 */
export function isPurchaseOrderPdf(file: { fileName: string; subject: string | null; text: string; number: string | null }): boolean {
  const name = normalize(file.fileName);
  const text = normalize(file.text);
  // Our own invoices quote the order number too
  if (OTHER_DOCUMENT.test(name) || /RUT EMISOR|E-FACTURA/.test(text)) return false;
  if (file.number && /ORDEN\s+DE\s+COMPRA|NOTIFICACION\s+DE\s+ADJUDICACION/.test(text)) return true;
  return ORDER_WORDS.test(name) || ORDER_WORDS.test(normalize(file.subject));
}

/** Order and purchase number written in the file name or the subject, for orders that cannot be read */
export function numbersFromMail(subject: string | null, fileName: string): Pick<ParsedPurchaseOrder, "number" | "purchaseNumber"> {
  const sources = [normalize(fileName), normalize(subject)];
  return {
    // "OC 4919.pdf" in a mail about "OC 2026 4919": the complete number wins, wherever it is
    number: firstMatch(sources, orderNumberWithYear) ?? firstMatch(sources, plainOrderNumber),
    purchaseNumber: firstMatch(sources, purchaseNumber),
  };
}

function orderNumberWithYear(source: string): string | null {
  // "OC 2026 7498", "ORDEN DE COMPRA 2026 7498"
  const match = source.match(/(?:^|[^A-Z])(?:O\.?C\.?|COMPRA)\s*[-:Nº°.]*\s*(20\d{2})[\s-]+(\d{1,7})(?!\d)/);
  return match ? `OC ${match[1]} ${match[2]}` : null;
}

function plainOrderNumber(source: string): string | null {
  // "Orden de Compra Nº 15590", "ORDEN 38168", "Ø 38220"; "333/2026" is the purchase, not the order
  const match = source.match(/(?:ORDEN?(?:ES)?\s*(?:DE\s*COMPRAS?)?|(?:^|[^A-Z])OC|Ø)\s*(?:N[ROº°.]*)?\s*(\d{4,6})(?![\d/])/);
  return match ? `OC ${match[1]}` : null;
}

function purchaseNumber(source: string): string | null {
  // "CD 370/2026", "CD 370-2026", "ORDEN DE COMPRA 333/2026"
  const numberFirst = source.match(/(?:^|[^A-Z])(?:CD|COMPRA)\s*[-:Nº°.]*\s*(\d{1,7})\s*[-/]\s*(20\d{2})(?!\d)/);
  if (numberFirst) return `CD ${numberFirst[1]}/${numberFirst[2]}`;
  // "CD 2026 2164"
  const yearFirst = source.match(/(?:^|[^A-Z])CD\s*[-:Nº°.]*\s*(20\d{2})[\s-]+(\d{1,7})(?!\d)/);
  return yearFirst ? `CD ${yearFirst[1]} ${yearFirst[2]}` : null;
}

function firstMatch(sources: string[], read: (source: string) => string | null): string | null {
  for (const source of sources) {
    const value = read(source);
    if (value) return value;
  }
  return null;
}
