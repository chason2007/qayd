import {
  applyRateFils,
  lineAmountFils,
  roundHalfAwayFromZero,
} from "./money";
import type { ParsedInvoice, TaxCategoryCode } from "./types";

/**
 * VAT totalling.
 *
 * The one thing worth getting right here: tax is computed ONCE PER TAX
 * CATEGORY on the summed taxable amount for that category — not computed per
 * line and then added up.
 *
 * Why it matters. Three lines of AED 10.10 at 5% are 0.505 fils of tax each.
 * Round per line and you get 51 + 51 + 51 = 153 fils. Sum first and you get
 * 5% of 3030 = 151.5 -> 152 fils. The second is the figure that reconciles
 * against the tax breakdown an auditor reads, and it is what the UBL document
 * totals have to agree with, or the XML fails validation downstream.
 */

export interface TaxSubtotal {
  categoryCode: TaxCategoryCode;
  ratePercent: number;
  /** Sum of line net amounts in this category, in fils. */
  taxableFils: number;
  /** Tax due on that taxable amount, in fils. */
  taxFils: number;
}

export interface LineTotal {
  lineId: string;
  /** quantity x unitPrice, before discount, in fils. */
  grossFils: number;
  discountFils: number;
  /** Net of discount. This is the UBL "invoice line net amount". */
  netFils: number;
  /** Tax attributable to this line, for display only — see the note above. */
  indicativeTaxFils: number;
}

export interface InvoiceTotals {
  lines: LineTotal[];
  /** Sum of invoice line net amounts. */
  sumLineNetFils: number;
  /** Invoice total amount without tax. */
  taxExclusiveFils: number;
  /** One entry per (category, rate) pair present on the invoice. */
  taxSubtotals: TaxSubtotal[];
  /** Invoice total tax amount. */
  taxTotalFils: number;
  /** Invoice total amount with tax. */
  taxInclusiveFils: number;
  /** Amount due for payment. */
  amountDueFils: number;
  /**
   * Totals converted to AED, present only when the invoice currency is not
   * AED. Article 59(1)(k) requires the tax (and gross) to be stated in AED,
   * converted at the Central Bank rate for the date of supply.
   */
  aed?: {
    exchangeRate: number;
    taxTotalFils: number;
    taxInclusiveFils: number;
  };
}

function subtotalKey(code: TaxCategoryCode, rate: number): string {
  return `${code}:${rate}`;
}

export function computeTotals(invoice: ParsedInvoice): InvoiceTotals {
  const lines: LineTotal[] = [];
  const groups = new Map<string, TaxSubtotal>();

  for (const line of invoice.lines) {
    const grossFils = lineAmountFils(line.quantity, line.unitPrice);
    const netFils = grossFils - line.discountFils;

    lines.push({
      lineId: line.id,
      grossFils,
      discountFils: line.discountFils,
      netFils,
      indicativeTaxFils: applyRateFils(netFils, line.taxRatePercent),
    });

    const key = subtotalKey(line.taxCategoryCode, line.taxRatePercent);
    const existing = groups.get(key);
    if (existing) {
      existing.taxableFils += netFils;
    } else {
      groups.set(key, {
        categoryCode: line.taxCategoryCode,
        ratePercent: line.taxRatePercent,
        taxableFils: netFils,
        taxFils: 0,
      });
    }
  }

  // Compute tax per category on the summed taxable amount.
  const taxSubtotals = [...groups.values()].map((group) => ({
    ...group,
    // A reverse-charge supply is accounted for by the recipient, so the
    // supplier charges no tax even though the supply is standard-rated.
    taxFils: invoice.reverseCharge
      ? 0
      : applyRateFils(group.taxableFils, group.ratePercent),
  }));

  const sumLineNetFils = lines.reduce((sum, line) => sum + line.netFils, 0);
  const taxTotalFils = taxSubtotals.reduce((sum, s) => sum + s.taxFils, 0);
  const taxExclusiveFils = sumLineNetFils;
  const taxInclusiveFils = taxExclusiveFils + taxTotalFils;

  const totals: InvoiceTotals = {
    lines,
    sumLineNetFils,
    taxExclusiveFils,
    taxSubtotals,
    taxTotalFils,
    taxInclusiveFils,
    amountDueFils: taxInclusiveFils,
  };

  if (invoice.currencyCode !== "AED" && invoice.exchangeRateToAed) {
    const rate = invoice.exchangeRateToAed;
    totals.aed = {
      exchangeRate: rate,
      taxTotalFils: roundHalfAwayFromZero(taxTotalFils * rate),
      taxInclusiveFils: roundHalfAwayFromZero(taxInclusiveFils * rate),
    };
  }

  return totals;
}
