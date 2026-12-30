/**
 * Net of an invoice. Many loaded invoices have the net stored in "tax" and 0 in "subtotal", so:
 * use subtotal when subtotal + tax adds up to the total; else "tax" when it is the net at the 22 % or 10 %
 * rate; else the total without the basic 22 % VAT.
 */
export const NET_SQL = `
  CASE
    WHEN d.subtotal > 0 AND abs(d.subtotal + COALESCE(d.tax, 0) - d.total) <= 0.05 THEN d.subtotal
    WHEN d.tax > 0 AND abs(round(d.tax * 1.22, 2) - d.total) <= 0.05 THEN d.tax
    WHEN d.tax > 0 AND abs(round(d.tax * 1.10, 2) - d.total) <= 0.05 THEN d.tax
    ELSE round(COALESCE(d.total, 0) / 1.22, 2)
  END`;
