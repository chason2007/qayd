import type {
  Customer,
  Invoice as InvoiceRow,
  InvoiceLine as InvoiceLineRow,
  Organisation,
  Prisma,
} from "@prisma/client";
import {
  parseInvoice,
  type Invoice,
  type InvoiceTypeCode,
  type Party,
  type ParsedInvoice,
  type TaxCategoryCode,
} from "@qayd/core";

/**
 * Translating between the database and the domain model.
 *
 * The core package is the only thing in this project that knows how to total
 * an invoice, check it against Article 59 or serialize it to UBL, and it
 * works on ParsedInvoice. So every read path converts rows into a
 * ParsedInvoice and hands it to core, rather than reimplementing any part of
 * that against the database rows.
 */

export type InvoiceWithLines = InvoiceRow & { lines: InvoiceLineRow[] };

/* -------------------------------------------------------------------------- */
/* Numeric conversions                                                        */
/* -------------------------------------------------------------------------- */

/**
 * BIGINT fils to the number the core package works in.
 *
 * Range-checked rather than cast. A bigint above 2^53 loses precision
 * silently when converted, and the one thing this codebase refuses to do is
 * lose precision on money quietly. 9,007,199,254,740,991 fils is about AED
 * 90 trillion, so the check will never fire in practice — which is the point:
 * if it ever does, something is badly wrong and stopping is correct.
 */
export function filsToNumber(value: bigint): number {
  if (
    value > BigInt(Number.MAX_SAFE_INTEGER) ||
    value < BigInt(Number.MIN_SAFE_INTEGER)
  ) {
    throw new RangeError(
      `Monetary amount ${value} is outside the safe integer range and cannot be converted without losing precision.`,
    );
  }
  return Number(value);
}

/**
 * Prisma Decimal to number.
 *
 * Used only for quantities, tax rates and exchange rates — never for an
 * amount of money. Those stay integers end to end.
 */
function decimalToNumber(value: Prisma.Decimal): number {
  return value.toNumber();
}

/** A DATE column back to the YYYY-MM-DD the domain model uses. */
export function dateToIso(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** YYYY-MM-DD to a UTC-midnight Date for a DATE column. */
export function isoToDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/* -------------------------------------------------------------------------- */
/* Parties                                                                    */
/* -------------------------------------------------------------------------- */

function addressOf(row: {
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  countrySubdivision: string;
  countryCode: string;
}): Party["address"] {
  return {
    line1: row.addressLine1,
    ...(row.addressLine2 ? { line2: row.addressLine2 } : {}),
    city: row.city,
    countrySubdivision: row.countrySubdivision,
    countryCode: row.countryCode,
  };
}

export function partyFromOrganisation(organisation: Organisation): Party {
  return {
    name: organisation.name,
    ...(organisation.nameAr ? { nameAr: organisation.nameAr } : {}),
    ...(organisation.trn ? { trn: organisation.trn } : {}),
    ...(organisation.legalId ? { legalId: organisation.legalId } : {}),
    ...(organisation.legalIdType
      ? { legalIdType: organisation.legalIdType as Party["legalIdType"] }
      : {}),
    address: addressOf(organisation),
  };
}

export function partyFromCustomer(customer: Customer): Party {
  return {
    name: customer.name,
    ...(customer.nameAr ? { nameAr: customer.nameAr } : {}),
    ...(customer.trn ? { trn: customer.trn } : {}),
    address: addressOf(customer),
  };
}

/* -------------------------------------------------------------------------- */
/* The issued snapshot                                                        */
/* -------------------------------------------------------------------------- */

export interface IssuedSnapshot {
  seller: Party;
  buyer?: Party;
}

export function snapshotToJson(
  snapshot: IssuedSnapshot,
): Prisma.InputJsonValue {
  // Round-tripped so the stored value really is JSON: undefined optional
  // fields disappear instead of being written as nulls.
  return JSON.parse(JSON.stringify(snapshot)) as Prisma.InputJsonValue;
}

/**
 * Reads a stored snapshot back.
 *
 * Returns null rather than throwing on anything unexpected, so a row written
 * by an older version of this code cannot make an invoice unreadable. The
 * caller falls back to the live organisation and customer, which is a
 * degraded answer but a usable one.
 */
export function snapshotFromJson(value: unknown): IssuedSnapshot | null {
  if (typeof value !== "object" || value === null) return null;

  const candidate = value as { seller?: unknown; buyer?: unknown };
  if (typeof candidate.seller !== "object" || candidate.seller === null) {
    return null;
  }

  return {
    seller: candidate.seller as Party,
    ...(typeof candidate.buyer === "object" && candidate.buyer !== null
      ? { buyer: candidate.buyer as Party }
      : {}),
  };
}

/* -------------------------------------------------------------------------- */
/* Rows to the domain model                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Builds a ParsedInvoice from an invoice row and its lines.
 *
 * `seller` and `buyer` are passed in rather than read here, because where
 * they come from depends on the invoice's state: an issued invoice uses the
 * snapshot frozen at issue, a draft uses the live organisation and customer.
 * Deciding that inside this function would hide the most important rule about
 * issued documents in a mapping helper.
 *
 * The invoice number is required by the domain model but null on a draft, so
 * a placeholder stands in for one that has not been allocated yet. It never
 * reaches a document: issuing allocates the real number first, and the
 * compliance checker reports a missing number through its own finding rather
 * than failing to parse.
 */
export function invoiceToCore(
  row: InvoiceWithLines,
  seller: Party,
  buyer?: Party,
): ParsedInvoice {
  const lines = [...row.lines].sort((a, b) => a.position - b.position);

  const input: Invoice = {
    invoiceNumber: row.invoiceNumber ?? "DRAFT",
    invoiceTypeCode: row.invoiceTypeCode as InvoiceTypeCode,
    issueDate: dateToIso(row.issueDate),
    supplyDate: dateToIso(row.supplyDate),
    ...(row.paymentDueDate
      ? { paymentDueDate: dateToIso(row.paymentDueDate) }
      : {}),
    simplified: row.simplified,
    currencyCode: row.currencyCode,
    ...(row.exchangeRateToAed
      ? { exchangeRateToAed: decimalToNumber(row.exchangeRateToAed) }
      : {}),
    seller,
    ...(buyer ? { buyer } : {}),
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
    reverseCharge: row.reverseCharge,
    ...(row.reverseChargeNote
      ? { reverseChargeNote: row.reverseChargeNote }
      : {}),
    paymentMeansCode: row.paymentMeansCode,
    ...(row.paymentTerms ? { paymentTerms: row.paymentTerms } : {}),
    ...(row.notes ? { notes: row.notes } : {}),
    lines: lines.map((line) => ({
      id: line.lineId,
      name: line.name,
      ...(line.nameAr ? { nameAr: line.nameAr } : {}),
      ...(line.description ? { description: line.description } : {}),
      ...(line.descriptionAr ? { descriptionAr: line.descriptionAr } : {}),
      quantity: decimalToNumber(line.quantity),
      unitCode: line.unitCode,
      unitPrice: filsToNumber(line.unitPriceScaled),
      discountFils: filsToNumber(line.discountFils),
      taxCategoryCode: line.taxCategoryCode as TaxCategoryCode,
      taxRatePercent: decimalToNumber(line.taxRatePercent),
    })),
  };

  // Parsed, not cast. The database could hold a row written before a
  // constraint existed, and everything downstream is entitled to assume a
  // ParsedInvoice really was validated.
  return parseInvoice(input);
}
