import { isValidTrn, LEGAL_ID_TYPES } from "@qayd/core";
import { z } from "zod";

/**
 * Request schemas for the two parties a user maintains: their own
 * organisation, and the customers they invoice.
 *
 * TRN validation delegates to @qayd/core rather than repeating a regex here.
 * There is exactly one definition of what a well-formed TRN is, and it lives
 * with the rest of the rules — including the deliberate absence of a check
 * digit, since the FTA publishes no checksum algorithm and an invented one
 * would reject valid numbers.
 */

const trnSchema = z
  .string()
  .trim()
  .refine((value) => isValidTrn(value), {
    message: "A TRN is 15 digits",
  });

/**
 * Nullable as well as optional, and for a real reason: a party may have no
 * TRN (e-invoicing applies to businesses that are not registered for VAT),
 * and a client needs a way to say "remove the TRN I entered earlier" as
 * distinct from "leave it alone". Omitted means unchanged; null means clear
 * it.
 */
const optionalTrnSchema = trnSchema.nullish();

const addressFields = {
  addressLine1: z.string().trim().min(1, "Address line 1 is required").max(255),
  addressLine2: z.string().trim().max(255).nullish(),
  city: z.string().trim().min(1, "City is required").max(128),
  countrySubdivision: z
    .string()
    .trim()
    .min(1, "Emirate / subdivision is required")
    .max(128),
  countryCode: z
    .string()
    .trim()
    .length(2, "Country code must be 2 letters")
    .toUpperCase(),
};

export const createOrganisationSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(255),
  nameAr: z.string().trim().max(255).nullish(),
  trn: optionalTrnSchema,
  legalId: z.string().trim().max(64).nullish(),
  legalIdType: z.enum(LEGAL_ID_TYPES).nullish(),
  ...addressFields,
});

/**
 * Every field optional for a patch, but at least one required — an empty
 * patch is almost always a client bug, and answering 200 to it hides the bug
 * rather than reporting it.
 */
export const updateOrganisationSchema = createOrganisationSchema
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, {
    message: "Provide at least one field to update",
  });

export const createCustomerSchema = z.object({
  organisationId: z.string().uuid(),
  name: z.string().trim().min(1, "Name is required").max(255),
  nameAr: z.string().trim().max(255).nullish(),
  trn: optionalTrnSchema,
  ...addressFields,
});

export const updateCustomerSchema = createCustomerSchema
  .omit({ organisationId: true })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, {
    message: "Provide at least one field to update",
  });

export type CreateOrganisationInput = z.infer<typeof createOrganisationSchema>;
export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;
