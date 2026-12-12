import type { Customer, Organisation } from "@prisma/client";
import type { Finding, InvoiceTotals } from "@qayd/core";
import { dateToIso, filsToNumber, type InvoiceWithLines } from "./mapping";

/**
 * Turns rows into the JSON the API returns.
 *
 * This exists because of BIGINT. JSON.stringify throws on a bigint rather
 * than guessing, so every monetary field has to be converted deliberately —
 * which is the right behaviour, and the reason the conversion goes through
 * filsToNumber, which range-checks instead of casting.
 *
 * Amounts go out as JSON numbers, not strings. They are integer fils, and an
 * integer below 2^53 is represented exactly by a double, so nothing is lost:
 * AED 90 trillion would be the first amount to suffer. Strings would be
 * safer against a client that did decimal arithmetic on them, but they also
 * invite exactly that by looking like text, and every consumer here works in
 * integer fils as the core package does.
 *
 * Writing the fields out explicitly rather than spreading the row is
 * deliberate too: a column added to the schema does not silently appear in
 * the API, which is how a passwordHash ends up in a response.
 */

export interface PresentedInvoice {
  id: string;
  organisationId: string;
  customerId: string | null;
  status: string;
  invoiceNumber: string | null;
  invoiceTypeCode: string;
  issueDate: string;
  supplyDate: string;
  paymentDueDate: string | null;
  simplified: boolean;
  currencyCode: string;
  exchangeRateToAed: number | null;
  reverseCharge: boolean;
  reverseChargeNote: string | null;
  paymentMeansCode: string;
  paymentTerms: string | null;
  notes: string | null;
  transactionFlags: Record<string, boolean>;
  lines: PresentedLine[];
  totals: PresentedTotals;
  issuedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PresentedLine {
  id: string;
  lineId: string;
  position: number;
  name: string;
  nameAr: string | null;
  description: string | null;
  descriptionAr: string | null;
  quantity: number;
  unitCode: string;
  unitPrice: number;
  discountFils: number;
  taxCategoryCode: string;
  taxRatePercent: number;
  netFils: number;
}

export interface PresentedTotals {
  taxExclusiveFils: number;
  taxTotalFils: number;
  taxInclusiveFils: number;
  amountDueFils: number;
  aed: { taxTotalFils: number; taxInclusiveFils: number } | null;
  /**
   * Present only when totals were recomputed for this response. The stored
   * columns are a cache; these subtotals come from core and are what the tax
   * breakdown on the document is drawn from.
   */
  taxSubtotals?: {
    categoryCode: string;
    ratePercent: number;
    taxableFils: number;
    taxFils: number;
  }[];
}

export function presentInvoice(
  row: InvoiceWithLines,
  options: { totals?: InvoiceTotals; findings?: Finding[] } = {},
): PresentedInvoice & { findings?: Finding[] } {
  const lines = [...row.lines].sort((a, b) => a.position - b.position);

  const totals: PresentedTotals = options.totals
    ? {
        taxExclusiveFils: options.totals.taxExclusiveFils,
        taxTotalFils: options.totals.taxTotalFils,
        taxInclusiveFils: options.totals.taxInclusiveFils,
        amountDueFils: options.totals.amountDueFils,
        aed: options.totals.aed
          ? {
              taxTotalFils: options.totals.aed.taxTotalFils,
              taxInclusiveFils: options.totals.aed.taxInclusiveFils,
            }
          : null,
        taxSubtotals: options.totals.taxSubtotals.map((subtotal) => ({
          categoryCode: subtotal.categoryCode,
          ratePercent: subtotal.ratePercent,
          taxableFils: subtotal.taxableFils,
          taxFils: subtotal.taxFils,
        })),
      }
    : {
        taxExclusiveFils: filsToNumber(row.taxExclusiveFils),
        taxTotalFils: filsToNumber(row.taxTotalFils),
        taxInclusiveFils: filsToNumber(row.taxInclusiveFils),
        amountDueFils: filsToNumber(row.amountDueFils),
        aed:
          row.aedTaxTotalFils !== null && row.aedTaxInclusiveFils !== null
            ? {
                taxTotalFils: filsToNumber(row.aedTaxTotalFils),
                taxInclusiveFils: filsToNumber(row.aedTaxInclusiveFils),
              }
            : null,
      };

  return {
    id: row.id,
    organisationId: row.organisationId,
    customerId: row.customerId,
    status: row.status,
    invoiceNumber: row.invoiceNumber,
    invoiceTypeCode: row.invoiceTypeCode,
    issueDate: dateToIso(row.issueDate),
    supplyDate: dateToIso(row.supplyDate),
    paymentDueDate: row.paymentDueDate ? dateToIso(row.paymentDueDate) : null,
    simplified: row.simplified,
    currencyCode: row.currencyCode,
    exchangeRateToAed: row.exchangeRateToAed
      ? row.exchangeRateToAed.toNumber()
      : null,
    reverseCharge: row.reverseCharge,
    reverseChargeNote: row.reverseChargeNote,
    paymentMeansCode: row.paymentMeansCode,
    paymentTerms: row.paymentTerms,
    notes: row.notes,
    transactionFlags: {
      freeTradeZone: row.flagFreeTradeZone,
      deemedSupply: row.flagDeemedSupply,
      marginScheme: row.flagMarginScheme,
      summaryInvoice: row.flagSummaryInvoice,
      continuousSupply: row.flagContinuousSupply,
      disclosedAgentBilling: row.flagDisclosedAgentBilling,
      eCommerce: row.flagECommerce,
      exports: row.flagExports,
    },
    lines: lines.map((line) => ({
      id: line.id,
      lineId: line.lineId,
      position: line.position,
      name: line.name,
      nameAr: line.nameAr,
      description: line.description,
      descriptionAr: line.descriptionAr,
      quantity: line.quantity.toNumber(),
      unitCode: line.unitCode,
      unitPrice: filsToNumber(line.unitPriceScaled),
      discountFils: filsToNumber(line.discountFils),
      taxCategoryCode: line.taxCategoryCode,
      taxRatePercent: line.taxRatePercent.toNumber(),
      netFils: filsToNumber(line.netFils),
    })),
    totals,
    issuedAt: row.issuedAt ? row.issuedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ...(options.findings ? { findings: options.findings } : {}),
  };
}

/** Organisations and customers carry no bigints, but go out explicitly too. */
export function presentOrganisation(row: Organisation) {
  return {
    id: row.id,
    name: row.name,
    nameAr: row.nameAr,
    trn: row.trn,
    legalId: row.legalId,
    legalIdType: row.legalIdType,
    addressLine1: row.addressLine1,
    addressLine2: row.addressLine2,
    city: row.city,
    countrySubdivision: row.countrySubdivision,
    countryCode: row.countryCode,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function presentCustomer(row: Customer) {
  return {
    id: row.id,
    organisationId: row.organisationId,
    name: row.name,
    nameAr: row.nameAr,
    trn: row.trn,
    addressLine1: row.addressLine1,
    addressLine2: row.addressLine2,
    city: row.city,
    countrySubdivision: row.countrySubdivision,
    countryCode: row.countryCode,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
