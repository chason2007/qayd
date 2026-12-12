/**
 * Tax Registration Number (TRN) and Tax Identification Number (TIN) handling.
 *
 * Facts this is built on, from the Ministry of Finance "UAE Electronic Invoice
 * Mandatory Field Requirements":
 *   - A TRN is issued by the FTA and is 15 digits.
 *   - The TIN is the first 10 digits of the 15-digit TRN.
 *   - A member of a tax group uses its OWN TRN, not the group
 *     representative's.
 *   - The seller electronic identifier is the fixed value "0235" for
 *     UAE-registered businesses (the Peppol participant ID scheme).
 *
 * Deliberately NOT implemented: a TRN check-digit algorithm. The FTA does not
 * publish one, so any checksum here would be invented, and an invented
 * checksum would reject valid TRNs. Format validation only — and the UI says
 * as much to the user. If you later find an official algorithm, this is the
 * one place to add it.
 */

/** Peppol participant identifier scheme for UAE-registered businesses. */
export const UAE_ELECTRONIC_ID_SCHEME = "0235";

export const TRN_LENGTH = 15;
export const TIN_LENGTH = 10;

export type TrnValidation =
  | { valid: true; trn: string }
  | { valid: false; reason: string };

/** Strip spaces and dashes people habitually type into a TRN field. */
export function normaliseTrn(input: string): string {
  return input.replace(/[\s-]/g, "");
}

export function validateTrn(input: string): TrnValidation {
  const trn = normaliseTrn(input);

  if (trn === "") {
    return { valid: false, reason: "TRN is empty" };
  }
  if (!/^\d+$/.test(trn)) {
    return { valid: false, reason: "TRN must contain digits only" };
  }
  if (trn.length !== TRN_LENGTH) {
    return {
      valid: false,
      reason: `TRN must be exactly ${TRN_LENGTH} digits (got ${trn.length})`,
    };
  }
  return { valid: true, trn };
}

export function isValidTrn(input: string): boolean {
  return validateTrn(input).valid;
}

/**
 * Derive the TIN (Peppol electronic address) from a TRN.
 * Throws if the TRN is not well formed, so a bad TRN cannot silently become
 * a bad routing address on the Peppol network.
 */
export function tinFromTrn(input: string): string {
  const result = validateTrn(input);
  if (!result.valid) {
    throw new Error(`Cannot derive TIN: ${result.reason}`);
  }
  return result.trn.slice(0, TIN_LENGTH);
}

/** Group a TRN for display: 100 1234 5678 9000 3 */
export function formatTrn(input: string): string {
  const trn = normaliseTrn(input);
  if (trn.length !== TRN_LENGTH) return trn;
  return [
    trn.slice(0, 3),
    trn.slice(3, 7),
    trn.slice(7, 11),
    trn.slice(11, 15),
  ].join(" ");
}

/**
 * Legal registration identifier types accepted by the MoF field spec.
 *   TL  - Trade Licence
 *   EID - Emirates ID
 *   PAS - Passport
 *   CD  - Commercial/Company Document
 */
export const LEGAL_ID_TYPES = ["TL", "EID", "PAS", "CD"] as const;
export type LegalIdType = (typeof LEGAL_ID_TYPES)[number];
