import {
  INVOICE_TYPE_CODES,
  TAX_CATEGORY_CODES,
  TRANSACTION_FLAGS,
} from "@qayd/core";
import { z } from "zod";

/**
 * Request schemas for invoices.
 *
 * The code lists — invoice types, tax categories, transaction flags — are
 * imported from @qayd/core rather than retyped. They are the same lists the
 * serializer and the compliance checker use, so an API that accepted a value
 * core does not understand would be accepting something it cannot process.
 */

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format");

/**
 * Money arrives as integers and is rejected otherwise.
 *
 * A client sending 10.1 for a discount is telling us it is working in
 * dirhams, not fils, and the right response is an error naming the field
 * rather than silently rounding — which would be wrong by a factor of a
 * hundred and look like a rounding bug for the rest of its life.
 */
const integerFils = z
  .number()
  .int("Amounts must be whole numbers of fils (1 AED = 100 fils)");

const lineSchema = z.object({
  /** The identifier shown on the document: "1", "2", "3". */
  id: z.string().trim().min(1, "A line identifier is required").max(32),
  name: z.string().trim().min(1, "Item name is required").max(255),
  nameAr: z.string().trim().max(255).nullish(),
  description: z.string().trim().max(2000).nullish(),
  descriptionAr: z.string().trim().max(2000).nullish(),

  // Finite, and allowed to be negative: a credit note's quantities are.
  quantity: z.number().finite("Quantity must be a number"),

  unitCode: z.string().trim().min(1).max(8).default("C62"),

  /** Integer in 1/10,000 AED, giving four decimal places. */
  unitPrice: integerFils,

  /**
   * Article 59(1)(i). Non-negative: a negative discount is a charge, and
   * expressing one as a discount would misstate the document.
   */
  discountFils: integerFils.min(0, "A discount cannot be negative").default(0),

  taxCategoryCode: z.enum(TAX_CATEGORY_CODES).default("S"),
  taxRatePercent: z.number().finite().min(0).max(100).default(5),
});

const transactionFlagsSchema = z
  .object(
    Object.fromEntries(
      TRANSACTION_FLAGS.map((flag) => [flag, z.boolean().default(false)]),
    ) as Record<(typeof TRANSACTION_FLAGS)[number], z.ZodDefault<z.ZodBoolean>>,
  )
  .partial()
  .optional();

/**
 * Totals the client believes are correct, checked against the server's own
 * computation and never stored as given.
 *
 * Optional, because a client has no obligation to compute them. When present
 * they are a cross-check: if the browser and the server disagree about what
 * an invoice adds up to, something is wrong and the user needs to know before
 * the document is issued rather than after it is filed.
 */
const expectedTotalsSchema = z
  .object({
    taxExclusiveFils: integerFils,
    taxTotalFils: integerFils,
    taxInclusiveFils: integerFils,
  })
  .partial()
  .optional();

const invoiceBody = {
  customerId: z.string().uuid().nullish(),
  invoiceTypeCode: z.enum(INVOICE_TYPE_CODES).default("380"),
  issueDate: isoDate,
  supplyDate: isoDate,
  paymentDueDate: isoDate.nullish(),
  simplified: z.boolean().default(false),
  currencyCode: z
    .string()
    .trim()
    .length(3, "Currency must be a 3-letter ISO 4217 code")
    .toUpperCase()
    .default("AED"),
  exchangeRateToAed: z
    .number()
    .positive("An exchange rate must be greater than zero")
    .nullish(),
  reverseCharge: z.boolean().default(false),
  reverseChargeNote: z.string().trim().max(2000).nullish(),
  paymentMeansCode: z.string().trim().min(1).max(4).default("30"),
  paymentTerms: z.string().trim().max(2000).nullish(),
  notes: z.string().trim().max(2000).nullish(),
  transactionFlags: transactionFlagsSchema,
  lines: z.array(lineSchema).min(1, "At least one line is required"),
  expectedTotals: expectedTotalsSchema,
};

export const createInvoiceSchema = z.object({
  organisationId: z.string().uuid(),
  ...invoiceBody,
});

/**
 * A patch replaces the whole invoice body, including all of its lines.
 *
 * Partial line-level patching would need stable line identity and a merge
 * strategy, and would let a client send a change whose effect on the totals
 * it cannot predict. Replacing the set and re-totalling server-side is
 * simpler to reason about and impossible to get half-applied.
 */
export const updateInvoiceSchema = z.object(invoiceBody);

const statusSchema = z.enum(["draft", "issued", "void"]);

export const listInvoicesQuerySchema = z.object({
  organisationId: z.string().uuid(),
  status: statusSchema.optional(),
  /** Filters on issue date, inclusive at both ends. */
  from: isoDate.optional(),
  to: isoDate.optional(),
  page: z.coerce.number().int().min(1).default(1),
  // Capped: an unbounded page size is a way to ask the server to load
  // everything into memory at once.
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;
export type UpdateInvoiceInput = z.infer<typeof updateInvoiceSchema>;
export type ListInvoicesQuery = z.infer<typeof listInvoicesQuerySchema>;
