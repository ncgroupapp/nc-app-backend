/** Costs of the import folder that a customs broker invoice can bring */
export type BrokerCostKey =
  | 'advanceVat'
  | 'transitGuide'
  | 'imaduni'
  | 'vat'
  | 'surcharge'
  | 'consularFees'
  | 'tcu'
  | 'auriStamps'
  | 'tsa'
  | 'otherExempt'
  | 'dispatchExpenses'
  | 'customsSurcharge'
  | 'fees'
  | 'externalFreight'
  | 'insuranceTax'
  | 'internalFreight';

export interface BrokerInvoice {
  number: string | null;
  issueDate: string | null;
  folder: string | null;
  dua: string | null;
  currency: 'UYU' | 'USD';
  /** Pesos per dollar used in the DUA, or the one of the invoice when it has no DUA rate */
  exchangeRate: number | null;
  cifUsd: number | null;
  weight: number | null;
  /** The broker writes the foreign supplier in the notes, usually cut short */
  supplier: string | null;
  /** In the currency of the invoice, without VAT */
  costs: Partial<Record<BrokerCostKey, number>>;
  /** Concepts added up in "otros pagos exentos" */
  otherConcepts: string[];
  /** Concepts with no place in the folder: the user has to decide */
  unknown: { concept: string; amount: number }[];
  total: number | null;
  /** Whether the lines plus VAT add up to the total of the invoice */
  balanced: boolean;
}

/** First match wins, so the specific ones go before the generic ones */
const CONCEPTS: [RegExp, BrokerCostKey][] = [
  [/^(ADELANTO|ANTICIPO)\b.*\bI\.?V\.?A\b/, 'advanceVat'],
  [/^I\.?V\.?A\b/, 'vat'],
  [/^IMADUNI\b/, 'imaduni'],
  [/^TSA\b|^TASA (DE )?SERVICIOS? ADUANERO/, 'tsa'],
  [/^RECARGO\b/, 'surcharge'],
  [/^TASAS? CONSULAR/, 'consularFees'],
  [/^GUIAS? (DE )?TRANSITO/, 'transitGuide'],
  [/^TIMBRES?\b/, 'auriStamps'],
  [/^TCU\b/, 'tcu'],
  [/^GASTOS? (DE )?DESPACHO/, 'dispatchExpenses'],
  [/^SOBRE ADUANERO/, 'customsSurcharge'],
  [/^HONORARIOS?\b/, 'fees'],
  [/^FLETE INTERNO/, 'internalFreight'],
  [/^FLETE (EXTERNO|INTERNACIONAL)/, 'externalFreight'],
  [/^SEGURO\b/, 'insuranceTax'],
];

/** Billing indicator of DGI: 3 is the basic VAT rate, 2 the reduced one */
const TAXED_INDICATORS = ['2', '3'];

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();

/** "25,541.00" and "25.541,00": the last separator is the decimal one */
const toNumber = (value: string | undefined): number | null => {
  if (!value) return null;
  const decimal = value.lastIndexOf(',') > value.lastIndexOf('.') ? ',' : '.';
  const clean = value.replace(decimal === ',' ? /\./g : /,/g, '').replace(',', '.');
  const parsed = Number(clean);
  return clean && Number.isFinite(parsed) ? parsed : null;
};

const round2 = (value: number) => Math.round(value * 100) / 100;
const AMOUNT = '(-?\\d[\\d.,]*)';

/** Reads the text of a customs broker invoice. Returns null when it does not look like one. */
export function parseBrokerInvoice(text: string): BrokerInvoice | null {
  const find = (pattern: string) => new RegExp(pattern, 'i').exec(text)?.[1]?.trim();

  const costs: BrokerInvoice['costs'] = {};
  const otherConcepts: string[] = [];
  const unknown: BrokerInvoice['unknown'] = [];
  let sum = 0;
  let lines = 0;

  const body = /DESCRIPCION\s+IMPORTE\s*\n([\s\S]*?)(?=\n\s*(?:Recibos|Monto No Facturable|Total)\b|$)/i.exec(text)?.[1] ?? '';
  for (const line of body.split('\n')) {
    const match = new RegExp(`^(.+?)\\s+(\\d{1,2})\\s+${AMOUNT}$`).exec(line.trim());
    const amount = toNumber(match?.[3]);
    if (!match || amount === null) continue;
    lines++;
    sum += amount;
    const concept = normalize(match[1]);
    if (concept.startsWith('REDONDEO')) continue;

    const key = CONCEPTS.find(([pattern]) => pattern.test(concept))?.[1];
    if (amount < 0 || (!key && TAXED_INDICATORS.includes(match[2]))) {
      unknown.push({ concept: match[1].trim(), amount });
    } else {
      const target = key ?? 'otherExempt';
      costs[target] = round2((costs[target] ?? 0) + amount);
      if (!key) otherConcepts.push(match[1].trim());
    }
  }
  if (lines === 0 || !/\bDUA\b/i.test(text)) return null;

  const date = /Fecha:\s*(\d{2})\/(\d{2})\/(\d{4})/i.exec(text);
  const vat = toNumber(find(`I\\.V\\.A\\.\\s*\\d+\\s*%\\s*${AMOUNT}`)) ?? 0;
  const total = toNumber(find(`Total a Pagar:\\s*${AMOUNT}`));
  // "FOSHAN ALWECARE HEALTH AND ELD 20260831": supplier and the number of its invoice
  const notes = find('Adenda:\\s*([^\\n]+)');

  return {
    number: find('Nro:\\s*([A-Z]{0,2}\\s*\\d+)')?.replace(/\s+/g, ' ') ?? null,
    issueDate: date ? `${date[3]}-${date[2]}-${date[1]}` : null,
    folder: find('Carpeta\\s*:?\\s*(\\d+)') ?? null,
    dua: find('(?:^|\\n)Dua:\\s*(\\d+)') ?? null,
    currency: /Moneda:\s*(USD|U\$S|DOLAR)/i.test(text) ? 'USD' : 'UYU',
    exchangeRate: toNumber(find(`Tipo Cambio DUA:\\s*${AMOUNT}`)) ?? toNumber(find(`Tipo Cambio:\\s*${AMOUNT}`)),
    cifUsd: toNumber(find(`Cif:\\s*(?:U\\$S|USD)?\\s*${AMOUNT}`)),
    weight: toNumber(find(`Peso\\s*:?\\s*${AMOUNT}`)),
    supplier: notes?.replace(/\s+\S*\d\S*$/, '').trim() || null,
    costs,
    otherConcepts,
    unknown,
    total,
    balanced: total !== null && Math.abs(sum + vat - total) < 1,
  };
}
