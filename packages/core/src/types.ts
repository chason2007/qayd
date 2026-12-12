import { z } from "zod";
import { LEGAL_ID_TYPES } from "./trn";

/**
 * The invoice domain model.
 *
 * It carries enough to satisfy both regimes at once:
 *   (a) the twelve particulars of a full tax invoice under Article 59(1) of
 *       the VAT Executive Regulation (Cabinet Decision No. 52 of 2017, as
 *       amended by Cabinet Decision No. 100 of 2025), and
 *   (b) the mandatory fields of the UAE electronic invoice, which are
 *       exchanged as PINT AE (UBL 2.1) XML over the Peppol network.
 *
 * Every monetary field is an integer number of fils. See money.ts.
 */

/* -------------------------------------------------------------------------- */
/* Tax categories                                                             */
/* -------------------------------------------------------------------------- */

/**
 * UNCL5305 tax category codes, as used by UBL/Peppol.
 *   S - Standard rate (UAE: 5%)
 *   Z - Zero rated
 *   E - Exempt
 *   O - Outside the scope of tax
 *
 * TODO(spec): confirm the exact permitted code list, and whether a distinct
 * reverse-charge code is required, against the published PINT AE data
 * dictionary before you rely on this in production.
 */
export const TAX_CATEGORY_CODES = ["S", "Z", "E", "O"] as const;
export type TaxCategoryCode = (typeof TAX_CATEGORY_CODES)[number];

/** The UAE standard VAT rate, as a percentage. */
export const STANDARD_VAT_RATE = 5;

/* -------------------------------------------------------------------------- */
/* Invoice type and transaction flags                                         */
/* -------------------------------------------------------------------------- */

/**
 * UBL invoice type codes (UNCL1001).
 *   380 - Commercial invoice
 *   381 - Credit note
 *   383 - Debit note
 *   386 - Prepayment invoice
 */
export const INVOICE_TYPE_CODES = ["380", "381", "383", "386"] as const;
export type InvoiceTypeCode = (typeof INVOICE_TYPE_CODES)[number];

/**
 * The invoice transaction type code is a string of 1/0 flags.
 *
 * The MoF field spec lists these eight conditions by name, while the
 * surrounding prose calls it "a sequence of seven 1/0 flags" — the published
 * document is internally inconsistent on the count. We model the eight named
 * flags and emit them in the order below.
 *
 * TODO(spec): confirm the flag count and their canonical order against the
 * PINT AE data dictionary. This is the single most likely thing in this file
 * to be wrong, and it is cheap to fix once confirmed.
 */
export const TRANSACTION_FLAGS = [
  "freeTradeZone",
  "deemedSupply",
  "marginScheme",
  "summaryInvoice",
  "continuousSupply",
  "disclosedAgentBilling",
  "eCommerce",
  "exports",
] as const;
export type TransactionFlag = (typeof TRANSACTION_FLAGS)[number];

export const transactionFlagsSchema = z.object({
  freeTradeZone: z.boolean().default(false),
  deemedSupply: z.boolean().default(false),
  marginScheme: z.boolean().default(false),
  summaryInvoice: z.boolean().default(false),
  continuousSupply: z.boolean().default(false),
  disclosedAgentBilling: z.boolean().default(false),
  eCommerce: z.boolean().default(false),
  exports: z.boolean().default(false),
});

/* -------------------------------------------------------------------------- */
/* Parties                                                                    */
/* -------------------------------------------------------------------------- */

const bilingualText = z.object({
  en: z.string().min(1, "English text is required"),
  ar: z.string().optional(),
});
export type BilingualText = z.infer<typeof bilingualText>;

export const addressSchema = z.object({
  line1: z.string().min(1, "Address line 1 is required"),
  line2: z.string().optional(),
  city: z.string().min(1, "City is required"),
  /** Emirate, or the equivalent subdivision abroad. */
  countrySubdivision: z.string().min(1, "Emirate / subdivision is required"),
  /** ISO 3166-1 alpha-2. "AE" for the UAE. */
  countryCode: z.string().length(2, "Country code must be 2 letters"),
});
export type Address = z.infer<typeof addressSchema>;

export const partySchema = z.object({
  /** Full formal registered name, as it appears on the trade licence. */
  name: z.string().min(1, "Name is required"),
  nameAr: z.string().optional(),
  /** 15-digit FTA TRN. Absent for a party not registered for VAT. */
  trn: z.string().optional(),
  /** Trade licence number, Emirates ID, passport number, etc. */
  legalId: z.string().optional(),
  legalIdType: z.enum(LEGAL_ID_TYPES).optional(),
  address: addressSchema,
});
export type Party = z.infer<typeof partySchema>;

/* -------------------------------------------------------------------------- */
/* Invoice lines                                                              */
/* -------------------------------------------------------------------------- */

export const invoiceLineSchema = z.object({
  /** Unique per invoice. Usually "1", "2", "3"... */
  id: z.string().min(1),
  name: z.string().min(1, "Item name is required"),
  nameAr: z.string().optional(),
  /** Article 59(1)(g): a description of the goods or services supplied. */
  description: z.string().optional(),
  descriptionAr: z.string().optional(),
  quantity: z.number().finite(),
  /** UN/ECE Rec 20 unit code. "C62" is the code for "one"/each; "KGM" kilogram. */
  unitCode: z.string().min(1).default("C62"),
  /** Integer in 1/10_000 AED. Exclusive of tax, BEFORE any line discount. */
  unitPrice: z.number().int(),
  /** Integer fils. Article 59(1)(i): the amount of any discount offered. */
  discountFils: z.number().int().default(0),
  taxCategoryCode: z.enum(TAX_CATEGORY_CODES).default("S"),
  /** Percentage. 5 for the standard rate, 0 for Z/E/O. */
  taxRatePercent: z.number().finite().default(STANDARD_VAT_RATE),
});
export type InvoiceLine = z.infer<typeof invoiceLineSchema>;

/* -------------------------------------------------------------------------- */
/* The invoice                                                                */
/* -------------------------------------------------------------------------- */

/** ISO date, YYYY-MM-DD. */
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format");

export const invoiceSchema = z.object({
  /** Article 59(1)(d): sequential, or unique and order-establishing. */
  invoiceNumber: z.string().min(1, "Invoice number is required"),
  invoiceTypeCode: z.enum(INVOICE_TYPE_CODES).default("380"),

  /** Article 59(1)(e): date of issue. */
  issueDate: isoDate,
  /**
   * Article 59(1)(f): date of supply, where different from the issue date.
   * Also the date whose Central Bank rate governs any currency conversion,
   * and the date from which the 14-day issue deadline runs.
   */
  supplyDate: isoDate,
  paymentDueDate: isoDate.optional(),

  /**
   * A simplified tax invoice is permitted where the recipient is not
   * registered for VAT, or is registered and the consideration is AED 10,000
   * or less. It omits the recipient details, the per-line breakdown and the
   * discount line. Reverse-charge supplies cannot use it.
   */
  simplified: z.boolean().default(false),

  /** ISO 4217. Amounts are carried in this currency; tax is also stated in AED. */
  currencyCode: z.string().length(3).default("AED"),
  /**
   * Required when currencyCode is not AED: the Central Bank of the UAE rate
   * at the DATE OF SUPPLY. Expressed as AED per 1 unit of currencyCode.
   */
  exchangeRateToAed: z.number().positive().optional(),

  seller: partySchema,
  buyer: partySchema.optional(),

  lines: z.array(invoiceLineSchema).min(1, "At least one line is required"),

  transactionFlags: transactionFlagsSchema.default({}),

  /**
   * Article 59(1)(l): where the recipient accounts for the tax, a statement
   * to that effect plus a reference to the relevant provision of the
   * Decree-Law.
   */
  reverseCharge: z.boolean().default(false),
  reverseChargeNote: z.string().optional(),

  /** UNCL4461 payment means code. "30" credit transfer, "10" cash, "48" card. */
  paymentMeansCode: z.string().default("30"),
  paymentTerms: z.string().optional(),
  notes: z.string().optional(),
});

export type Invoice = z.input<typeof invoiceSchema>;
export type ParsedInvoice = z.output<typeof invoiceSchema>;

/** Parse and apply defaults, throwing a ZodError on invalid input. */
export function parseInvoice(input: unknown): ParsedInvoice {
  return invoiceSchema.parse(input);
}

/** Threshold below which a simplified invoice is allowed, in fils. */
export const SIMPLIFIED_INVOICE_LIMIT_FILS = 10_000 * 100;

/** A full tax invoice must be issued within this many days of the supply date. */
export const INVOICE_ISSUE_DEADLINE_DAYS = 14;
