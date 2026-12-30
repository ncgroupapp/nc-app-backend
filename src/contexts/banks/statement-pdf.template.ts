import type PDFKit from "pdfkit";
import {
  BLUE,
  COMPANY,
  INK,
  LINE,
  MUTED,
  NAVY,
  SOFT,
  day,
  gradientBar,
  money,
} from "../collections/collection-pdf.template";
import type { BankMovement } from "./banks.service";

const MARGIN = 40;
const RED = "#B42318";
const GREEN = "#2F6B12";

export interface StatementPdfData {
  accountName: string;
  currency: string;
  /** YYYY-MM-DD */
  from: string;
  to: string;
  /** Balance before the first movement of the period */
  opening: number;
  closing: number;
  movements: Array<BankMovement & { balance: number }>;
}

const COLUMNS: Array<{ label: string; width: number; right?: boolean }> = [
  { label: "Fecha", width: 58 },
  { label: "Operación", width: 106 },
  { label: "Rubro y concepto", width: 132 },
  { label: "Detalle", width: 188 },
  { label: "Comprob.", width: 58 },
  { label: "Debe", width: 70, right: true },
  { label: "Haber", width: 70, right: true },
  { label: "Saldo", width: 80, right: true },
];

const currencyLabel = (currency: string) => (currency === "USD" ? "USD" : "$");

function detail(m: BankMovement): string {
  const lines = m.collection
    ? [
        m.collection.clientName,
        ...m.collection.invoices.map(
          i =>
            `Factura ${i.label} · ${day(i.issueDate)} · ${currencyLabel(i.currency)} ${money(i.total)}`,
        ),
      ]
    : [m.detail ?? ""];
  if (m.amountUyu) lines.push(`Valor en pesos: $ ${money(m.amountUyu)}`);
  if (m.exchangeRate)
    lines.push(
      `T.C. ${m.exchangeRate.toLocaleString("es-UY", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`,
    );
  return lines.filter(Boolean).join("\n");
}

/** Statement of one account for a period; needs a landscape document with `bufferPages` */
export function renderStatementPdf(
  doc: PDFKit.PDFDocument,
  data: StatementPdfData,
  assets: { logo?: Buffer | null },
): void {
  const contentWidth = doc.page.width - MARGIN * 2;
  const bottom = doc.page.height - 56;
  const cur = currencyLabel(data.currency);

  if (assets.logo) doc.image(assets.logo, MARGIN - 4, 22, { height: 72 });
  const right = { width: contentWidth, align: "right" as const };
  doc.font("Helvetica-Bold").fontSize(17).fillColor(NAVY);
  doc.text("RESUMEN DE CUENTA", MARGIN, 32, {
    ...right,
    characterSpacing: 1.5,
  });
  doc.fontSize(11).text(data.accountName, MARGIN, 55, right);
  doc.font("Helvetica").fontSize(9).fillColor(INK);
  doc.text(
    `Del ${day(data.from)} al ${day(data.to)} · ${data.currency === "USD" ? "en dólares" : "en pesos"}`,
    MARGIN,
    71,
    right,
  );
  doc.fontSize(8).fillColor(MUTED);
  doc.text(`${COMPANY.name} · RUT ${COMPANY.rut}`, MARGIN, 85, right);
  gradientBar(doc, MARGIN, 104, contentWidth, 3.5);

  const total = (direction: string) =>
    data.movements
      .filter(m => m.direction === direction)
      .reduce((sum, m) => sum + m.amount, 0);
  const tiles: Array<[string, number, string]> = [
    ["SALDO ANTERIOR", data.opening, NAVY],
    ["TOTAL DEBE", total("salida"), RED],
    ["TOTAL HABER", total("entrada"), GREEN],
    ["SALDO FINAL", data.closing, data.closing < 0 ? RED : BLUE],
  ];
  const tileWidth = (contentWidth - 30) / 4;
  tiles.forEach(([label, value, color], i) => {
    const x = MARGIN + i * (tileWidth + 10);
    doc.roundedRect(x, 120, tileWidth, 42, 6).fill(SOFT);
    doc.font("Helvetica-Bold").fontSize(7).fillColor(MUTED);
    doc.text(label, x + 10, 128, { characterSpacing: 1 });
    doc.fontSize(13).fillColor(color);
    doc.text(`${cur} ${money(value)}`, x + 10, 140, { width: tileWidth - 20 });
  });

  let y = 176;
  const header = () => {
    doc.rect(MARGIN, y, contentWidth, 20).fill(NAVY);
    let x = MARGIN;
    doc.font("Helvetica-Bold").fontSize(8).fillColor("white");
    for (const c of COLUMNS) {
      doc.text(c.label, x + 6, y + 6.5, {
        width: c.width - 12,
        align: c.right ? "right" : "left",
      });
      x += c.width;
    }
    y += 20;
  };
  const row = (
    cells: string[],
    bold = false,
    colors: Record<number, string> = {},
  ) => {
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(8);
    const height =
      Math.max(
        ...cells.map((cell, i) =>
          doc.heightOfString(cell || " ", { width: COLUMNS[i].width - 12 }),
        ),
      ) + 10;
    if (y + height > bottom) {
      doc.addPage();
      y = 36;
      header();
    }
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(8);
    if (bold) doc.rect(MARGIN, y, contentWidth, height).fill(SOFT);
    let x = MARGIN;
    cells.forEach((cell, i) => {
      doc.fillColor(colors[i] ?? (bold ? NAVY : INK));
      doc.text(cell, x + 6, y + 5, {
        width: COLUMNS[i].width - 12,
        align: COLUMNS[i].right ? "right" : "left",
      });
      x += COLUMNS[i].width;
    });
    y += height;
    doc
      .moveTo(MARGIN, y)
      .lineTo(MARGIN + contentWidth, y)
      .lineWidth(0.5)
      .strokeColor(LINE)
      .stroke();
  };

  header();
  row(
    [day(data.from), "Saldo anterior", "", "", "", "", "", money(data.opening)],
    true,
  );
  for (const m of data.movements)
    row(
      [
        day(m.date),
        m.operation ?? "",
        `${m.category}: ${m.concept}`,
        detail(m),
        m.voucher ?? "",
        m.direction === "salida" ? money(m.amount) : "",
        m.direction === "entrada" ? money(m.amount) : "",
        money(m.balance),
      ],
      false,
      { 5: RED, 6: GREEN, 7: m.balance < 0 ? RED : INK },
    );
  if (!data.movements.length)
    row(["", "Sin movimientos", "", "", "", "", "", ""]);
  row(
    [
      day(data.to),
      "Saldo final",
      "",
      "",
      "",
      money(total("salida")),
      money(total("entrada")),
      money(data.closing),
    ],
    true,
  );

  const issued = new Date().toLocaleDateString("es-UY", {
    timeZone: "America/Montevideo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i++) {
    doc.switchToPage(i);
    doc.font("Helvetica").fontSize(7.5).fillColor(MUTED);
    doc.text(
      `Documento interno de control · generado el ${issued} · página ${i - start + 1} de ${count}`,
      MARGIN,
      doc.page.height - 38,
      { width: contentWidth, align: "center", lineBreak: false },
    );
  }
}
