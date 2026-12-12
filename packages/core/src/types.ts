import { LEGAL_ID_TYPES, type LegalIdType } from "./trn";
import {
  IssueBag,
  readBoolean,
  readEnum,
  readFiniteNumber,
  readFiniteNumberWithDefault,
  readFixedLengthString,
  readInteger,
  readIntegerWithDefault,
  readIsoDate,
  readNonEmptyArray,
  readObject,
  readOptionalEnum,
  readOptionalIsoDate,
  readOptionalPositiveNumber,
  readOptionalString,
  readString,
  readStringWithDefault,
  ValidationError,
  type SafeParseResult,
  type ValidationPath,
} from "./validate";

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
 *
 * Two types describe an invoice, and the distinction is load-bearing:
 *
 *   Invoice        what a caller may hand in. Fields that have a default are
 *                  optional, so a form or an API client can omit them.
 *   ParsedInvoice  what comes back out of parseInvoice. Every default has
 *                  been applied, so the rest of this package — the totaller,
 *                  the compliance checker, the serializer — never has to ask
 *                  whether a field is present.
 *
 * Nothing downstream accepts an unparsed Invoice. That is the only
 * enforcement needed to guarantee the defaults are always there.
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

/** Every flag, resolved. Absent means false, never unknown. */
export type TransactionFlags = Record<TransactionFlag, boolean>;

/** What a caller may supply: any subset of the flags. */
export type TransactionFlagsInput = Partial<TransactionFlags>;

/* -------------------------------------------------------------------------- */
/* Parties                                                                    */
/* -------------------------------------------------------------------------- */

export interface BilingualText {
  en: string;
  ar?: string;
}

export interface Address {
  line1: string;
  line2?: string;
  city: string;
  /** Emirate, or the equivalent subdivision abroad. */
  countrySubdivision: string;
  /** ISO 3166-1 alpha-2. "AE" for the UAE. */
  countryCode: string;
}

export interface Party {
  /** Full formal registered name, as it appears on the trade licence. */
  name: string;
  nameAr?: string;
  /** 15-digit FTA TRN. Absent for a party not registered for VAT. */
  trn?: string;
  /** Trade licence number, Emirates ID, passport number, etc. */
  legalId?: string;
  legalIdType?: LegalIdType;
  address: Address;
}

/* -------------------------------------------------------------------------- */
/* Invoice lines                                                              */
/* -------------------------------------------------------------------------- */

/** A line with every default applied. */
export interface InvoiceLine {
  /** Unique per invoice. Usually "1", "2", "3"... */
  id: string;
  name: string;
  nameAr?: string;
  /** Article 59(1)(g): a description of the goods or services supplied. */
  description?: string;
  descriptionAr?: string;
  quantity: number;
  /** UN/ECE Rec 20 unit code. "C62" is the code for "one"/each; "KGM" kilogram. */
  unitCode: string;
  /** Integer in 1/10_000 AED. Exclusive of tax, BEFORE any line discount. */
  unitPrice: number;
  /** Integer fils. Article 59(1)(i): the amount of any discount offered. */
  discountFils: number;
  taxCategoryCode: TaxCategoryCode;
  /** Percentage. 5 for the standard rate, 0 for Z/E/O. */
  taxRatePercent: number;
}

/** A line as a caller may supply it. */
export interface InvoiceLineInput {
  id: string;
  name: string;
  nameAr?: string;
  description?: string;
  descriptionAr?: string;
  quantity: number;
  unitCode?: string;
  unitPrice: number;
  discountFils?: number;
  taxCategoryCode?: TaxCategoryCode;
  taxRatePercent?: number;
}

/** Defaults for a line, named so the values are not scattered. */
export const DEFAULT_UNIT_CODE = "C62";

/* -------------------------------------------------------------------------- */
/* The invoice                                                                */
/* -------------------------------------------------------------------------- */

/** An invoice with every default applied. */
export interface ParsedInvoice {
  /** Article 59(1)(d): sequential, or unique and order-establishing. */
  invoiceNumber: string;
  invoiceTypeCode: InvoiceTypeCode;

  /** Article 59(1)(e): date of issue. */
  issueDate: string;
  /**
   * Article 59(1)(f): date of supply, where different from the issue date.
   * Also the date whose Central Bank rate governs any currency conversion,
   * and the date from which the 14-day issue deadline runs.
   */
  supplyDate: string;
  paymentDueDate?: string;

  /**
   * A simplified tax invoice is permitted where the recipient is not
   * registered for VAT, or is registered and the consideration is AED 10,000
   * or less. It omits the recipient details, the per-line breakdown and the
   * discount line. Reverse-charge supplies cannot use it.
   */
  simplified: boolean;

  /** ISO 4217. Amounts are carried in this currency; tax is also stated in AED. */
  currencyCode: string;
  /**
   * Required when currencyCode is not AED: the Central Bank of the UAE rate
   * at the DATE OF SUPPLY. Expressed as AED per 1 unit of currencyCode.
   */
  exchangeRateToAed?: number;

  seller: Party;
  buyer?: Party;

  lines: InvoiceLine[];

  transactionFlags: TransactionFlags;

  /**
   * Article 59(1)(l): where the recipient accounts for the tax, a statement
   * to that effect plus a reference to the relevant provision of the
   * Decree-Law.
   */
  reverseCharge: boolean;
  reverseChargeNote?: string;

  /** UNCL4461 payment means code. "30" credit transfer, "10" cash, "48" card. */
  paymentMeansCode: string;
  paymentTerms?: string;
  notes?: string;
}

/** An invoice as a caller may supply it. */
export interface Invoice {
  invoiceNumber: string;
  invoiceTypeCode?: InvoiceTypeCode;
  issueDate: string;
  supplyDate: string;
  paymentDueDate?: string;
  simplified?: boolean;
  currencyCode?: string;
  exchangeRateToAed?: number;
  seller: Party;
  buyer?: Party;
  lines: InvoiceLineInput[];
  transactionFlags?: TransactionFlagsInput;
  reverseCharge?: boolean;
  reverseChargeNote?: string;
  paymentMeansCode?: string;
  paymentTerms?: string;
  notes?: string;
}

/** Threshold below which a simplified invoice is allowed, in fils. */
export const SIMPLIFIED_INVOICE_LIMIT_FILS = 10_000 * 100;

/** A full tax invoice must be issued within this many days of the supply date. */
export const INVOICE_ISSUE_DEADLINE_DAYS = 14;

/* -------------------------------------------------------------------------- */
/* Parsing                                                                    */
/* -------------------------------------------------------------------------- */

function parseAddress(
  bag: IssueBag,
  input: unknown,
  path: ValidationPath,
): Address {
  const raw = readObject(bag, input, path, "Address is required");
  const address: Address = {
    line1: readString(
      bag,
      raw.line1,
      [...path, "line1"],
      "Address line 1 is required",
    ),
    city: readString(bag, raw.city, [...path, "city"], "City is required"),
    countrySubdivision: readString(
      bag,
      raw.countrySubdivision,
      [...path, "countrySubdivision"],
      "Emirate / subdivision is required",
    ),
    countryCode: readString(
      bag,
      raw.countryCode,
      [...path, "countryCode"],
      "Country code must be 2 letters",
    ),
  };

  if (address.countryCode !== "" && address.countryCode.length !== 2) {
    bag.add([...path, "countryCode"], "Country code must be 2 letters");
  }

  const line2 = readOptionalString(bag, raw.line2, [...path, "line2"]);
  if (line2 !== undefined) address.line2 = line2;

  return address;
}

function parseParty(
  bag: IssueBag,
  input: unknown,
  path: ValidationPath,
): Party {
  const raw = readObject(bag, input, path, "Party details are required");
  const party: Party = {
    name: readString(bag, raw.name, [...path, "name"], "Name is required"),
    address: parseAddress(bag, raw.address, [...path, "address"]),
  };

  const nameAr = readOptionalString(bag, raw.nameAr, [...path, "nameAr"]);
  if (nameAr !== undefined) party.nameAr = nameAr;

  const trn = readOptionalString(bag, raw.trn, [...path, "trn"]);
  if (trn !== undefined) party.trn = trn;

  const legalId = readOptionalString(bag, raw.legalId, [...path, "legalId"]);
  if (legalId !== undefined) party.legalId = legalId;

  const legalIdType = readOptionalEnum(
    bag,
    raw.legalIdType,
    [...path, "legalIdType"],
    LEGAL_ID_TYPES,
  );
  if (legalIdType !== undefined) party.legalIdType = legalIdType;

  return party;
}

function parseLine(
  bag: IssueBag,
  input: unknown,
  path: ValidationPath,
): InvoiceLine {
  const raw = readObject(bag, input, path, "Line details are required");

  const line: InvoiceLine = {
    id: readString(
      bag,
      raw.id,
      [...path, "id"],
      "A line identifier is required",
    ),
    name: readString(bag, raw.name, [...path, "name"], "Item name is required"),
    quantity: readFiniteNumber(
      bag,
      raw.quantity,
      [...path, "quantity"],
      "Quantity must be a number",
    ),
    unitCode: readStringWithDefault(
      bag,
      raw.unitCode,
      [...path, "unitCode"],
      DEFAULT_UNIT_CODE,
      "A unit code is required",
    ),
    // Integer in 1/10_000 AED. A fractional value here means a float has
    // leaked into a monetary path, so it is rejected rather than rounded.
    unitPrice: readInteger(
      bag,
      raw.unitPrice,
      [...path, "unitPrice"],
      "Unit price must be a whole number in 1/10,000 AED",
    ),
    discountFils: readIntegerWithDefault(
      bag,
      raw.discountFils,
      [...path, "discountFils"],
      0,
      "Discount must be a whole number of fils",
    ),
    taxCategoryCode: readEnum(
      bag,
      raw.taxCategoryCode,
      [...path, "taxCategoryCode"],
      TAX_CATEGORY_CODES,
      "S",
    ),
    taxRatePercent: readFiniteNumberWithDefault(
      bag,
      raw.taxRatePercent,
      [...path, "taxRatePercent"],
      STANDARD_VAT_RATE,
      "Tax rate must be a number",
    ),
  };

  const nameAr = readOptionalString(bag, raw.nameAr, [...path, "nameAr"]);
  if (nameAr !== undefined) line.nameAr = nameAr;

  const description = readOptionalString(bag, raw.description, [
    ...path,
    "description",
  ]);
  if (description !== undefined) line.description = description;

  const descriptionAr = readOptionalString(bag, raw.descriptionAr, [
    ...path,
    "descriptionAr",
  ]);
  if (descriptionAr !== undefined) line.descriptionAr = descriptionAr;

  return line;
}

function parseTransactionFlags(
  bag: IssueBag,
  input: unknown,
  path: ValidationPath,
): TransactionFlags {
  const raw = input === undefined ? {} : readObject(bag, input, path);
  const flags = {} as TransactionFlags;
  for (const flag of TRANSACTION_FLAGS) {
    flags[flag] = readBoolean(bag, raw[flag], [...path, flag], false);
  }
  return flags;
}

function parseInvoiceInto(bag: IssueBag, input: unknown): ParsedInvoice {
  const raw = readObject(bag, input, [], "An invoice object is required");

  const invoice: ParsedInvoice = {
    invoiceNumber: readString(
      bag,
      raw.invoiceNumber,
      ["invoiceNumber"],
      "Invoice number is required",
    ),
    invoiceTypeCode: readEnum(
      bag,
      raw.invoiceTypeCode,
      ["invoiceTypeCode"],
      INVOICE_TYPE_CODES,
      "380",
    ),
    issueDate: readIsoDate(bag, raw.issueDate, ["issueDate"]),
    supplyDate: readIsoDate(bag, raw.supplyDate, ["supplyDate"]),
    simplified: readBoolean(bag, raw.simplified, ["simplified"], false),
    currencyCode: readFixedLengthString(
      bag,
      raw.currencyCode,
      ["currencyCode"],
      3,
      "AED",
      "Currency must be a 3-letter ISO 4217 code",
    ),
    seller: parseParty(bag, raw.seller, ["seller"]),
    lines: readNonEmptyArray(
      bag,
      raw.lines,
      ["lines"],
      "At least one line is required",
    ).map((line, index) => parseLine(bag, line, ["lines", index])),
    transactionFlags: parseTransactionFlags(bag, raw.transactionFlags, [
      "transactionFlags",
    ]),
    reverseCharge: readBoolean(
      bag,
      raw.reverseCharge,
      ["reverseCharge"],
      false,
    ),
    paymentMeansCode: readStringWithDefault(
      bag,
      raw.paymentMeansCode,
      ["paymentMeansCode"],
      "30",
      "A payment means code is required",
    ),
  };

  const paymentDueDate = readOptionalIsoDate(bag, raw.paymentDueDate, [
    "paymentDueDate",
  ]);
  if (paymentDueDate !== undefined) invoice.paymentDueDate = paymentDueDate;

  const exchangeRateToAed = readOptionalPositiveNumber(
    bag,
    raw.exchangeRateToAed,
    ["exchangeRateToAed"],
    "Exchange rate must be greater than zero",
  );
  if (exchangeRateToAed !== undefined) {
    invoice.exchangeRateToAed = exchangeRateToAed;
  }

  if (raw.buyer !== undefined) {
    invoice.buyer = parseParty(bag, raw.buyer, ["buyer"]);
  }

  const reverseChargeNote = readOptionalString(bag, raw.reverseChargeNote, [
    "reverseChargeNote",
  ]);
  if (reverseChargeNote !== undefined) {
    invoice.reverseChargeNote = reverseChargeNote;
  }

  const paymentTerms = readOptionalString(bag, raw.paymentTerms, [
    "paymentTerms",
  ]);
  if (paymentTerms !== undefined) invoice.paymentTerms = paymentTerms;

  const notes = readOptionalString(bag, raw.notes, ["notes"]);
  if (notes !== undefined) invoice.notes = notes;

  return invoice;
}

/**
 * Parse and apply defaults, throwing a ValidationError on invalid input.
 *
 * Use this at a trust boundary — an API request body, a file import — and
 * then pass the result around. Everything else in this package takes a
 * ParsedInvoice precisely so it can assume the parse has already happened.
 */
export function parseInvoice(input: unknown): ParsedInvoice {
  const bag = new IssueBag();
  const invoice = parseInvoiceInto(bag, input);
  if (!bag.ok) throw new ValidationError(bag.issues);
  return invoice;
}

/**
 * Parse without throwing.
 *
 * The editor parses on every keystroke, and a half-typed invoice is invalid
 * far more often than it is valid, so the failure path there is normal rather
 * than exceptional.
 */
export function safeParseInvoice(
  input: unknown,
): SafeParseResult<ParsedInvoice> {
  const bag = new IssueBag();
  const invoice = parseInvoiceInto(bag, input);
  if (!bag.ok)
    return { success: false, error: new ValidationError(bag.issues) };
  return { success: true, data: invoice };
}
