/**
 * Money arithmetic for AED.
 *
 * Rule of the house: no float ever holds a monetary amount.
 * Every amount in this codebase is an INTEGER NUMBER OF FILS.
 *   1 AED = 100 fils
 *
 * Unit prices are the one exception: the UAE electronic invoice allows an
 * item net price with more precision than 2 decimals (think AED 0.0375 per
 * unit of bandwidth). Those are integers in UNIT_PRICE_SCALE units of AED,
 * i.e. 4 decimal places, and only collapse to whole fils once multiplied by
 * the quantity to produce a line amount.
 */

/** Fils per dirham. */
export const FILS_PER_AED = 100;

/** Unit prices are stored as integers in 1/10_000 AED (4 decimal places). */
export const UNIT_PRICE_SCALE = 10_000;

/**
 * Round to the nearest integer using standard mathematical rounding
 * (half away from zero).
 *
 * Article 61 of the VAT Executive Regulation permits rounding tax to the
 * nearest fils using standard mathematical rounding. JavaScript's Math.round
 * rounds half toward +Infinity, so Math.round(-0.5) === -0 — wrong for a
 * credit note, where amounts are negative. Hence the explicit sign handling.
 */
export function roundHalfAwayFromZero(value: number): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Cannot round a non-finite value: ${value}`);
  }
  return value < 0 ? -Math.round(-value) : Math.round(value);
}

/**
 * Parse a human-entered AED amount ("1,234.56", "1234.5", 1234.56) into fils.
 * Throws on anything it cannot read exactly, rather than silently producing NaN.
 */
export function parseAedToFils(input: string | number): number {
  const raw = typeof input === "number" ? String(input) : input.trim();
  if (raw === "") throw new SyntaxError("Empty amount");

  const cleaned = raw.replace(/,/g, "").replace(/\s/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) {
    throw new SyntaxError(`Not a valid AED amount: ${input}`);
  }

  const negative = cleaned.startsWith("-");
  const [whole = "0", fraction = ""] = cleaned.replace("-", "").split(".");

  // Take 2 decimal places, rounding the remainder rather than truncating it.
  const fractionPadded = fraction.padEnd(3, "0");
  const fils =
    Number(whole) * FILS_PER_AED + Number(fractionPadded.slice(0, 2));
  const nextDigit = Number(fractionPadded[2] ?? "0");
  const rounded = nextDigit >= 5 ? fils + 1 : fils;

  return negative ? -rounded : rounded;
}

/** Parse a human-entered unit price into UNIT_PRICE_SCALE units. */
export function parseAedToUnitPrice(input: string | number): number {
  const raw = typeof input === "number" ? String(input) : input.trim();
  if (raw === "") throw new SyntaxError("Empty unit price");

  const cleaned = raw.replace(/,/g, "").replace(/\s/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) {
    throw new SyntaxError(`Not a valid unit price: ${input}`);
  }

  const negative = cleaned.startsWith("-");
  const [whole = "0", fraction = ""] = cleaned.replace("-", "").split(".");
  const fractionPadded = fraction.padEnd(5, "0");
  const scaled =
    Number(whole) * UNIT_PRICE_SCALE + Number(fractionPadded.slice(0, 4));
  const nextDigit = Number(fractionPadded[4] ?? "0");
  const rounded = nextDigit >= 5 ? scaled + 1 : scaled;

  return negative ? -rounded : rounded;
}

/**
 * quantity x unitPrice -> line amount in whole fils.
 *
 * unitPrice is in 1/10_000 AED and 1 AED = 100 fils, so dividing by 100
 * converts the product into fils.
 */
export function lineAmountFils(quantity: number, unitPrice: number): number {
  if (!Number.isFinite(quantity)) {
    throw new RangeError(`Invalid quantity: ${quantity}`);
  }
  return roundHalfAwayFromZero((quantity * unitPrice) / 100);
}

/** Apply a percentage rate to an amount in fils, rounded to whole fils. */
export function applyRateFils(amountFils: number, ratePercent: number): number {
  if (!Number.isFinite(ratePercent)) {
    throw new RangeError(`Invalid rate: ${ratePercent}`);
  }
  return roundHalfAwayFromZero((amountFils * ratePercent) / 100);
}

/** Render fils as a fixed 2-decimal string with no separators: "1234.56". */
export function filsToDecimalString(fils: number): string {
  if (!Number.isInteger(fils)) {
    throw new RangeError(`Fils amount must be an integer, got ${fils}`);
  }
  const negative = fils < 0;
  const abs = Math.abs(fils);
  const whole = Math.floor(abs / FILS_PER_AED);
  const remainder = abs % FILS_PER_AED;
  return `${negative ? "-" : ""}${whole}.${String(remainder).padStart(2, "0")}`;
}

/** Render a unit price as a decimal string, trimming trailing zeros past 2dp. */
export function unitPriceToDecimalString(unitPrice: number): string {
  const negative = unitPrice < 0;
  const abs = Math.abs(unitPrice);
  const whole = Math.floor(abs / UNIT_PRICE_SCALE);
  const remainder = String(abs % UNIT_PRICE_SCALE).padStart(4, "0");
  const trimmed = remainder.replace(/(\d{2})(\d*?)0*$/, (_, keep, rest) =>
    rest ? `${keep}${rest}` : keep,
  );
  return `${negative ? "-" : ""}${whole}.${trimmed}`;
}

/**
 * Format fils for display, with thousands separators and the AED code.
 * `locale` only affects digit shaping and separator glyphs, never the value.
 */
export function formatAed(fils: number, locale: "en" | "ar" = "en"): string {
  const value = fils / FILS_PER_AED;
  return new Intl.NumberFormat(locale === "ar" ? "ar-AE" : "en-AE", {
    style: "currency",
    currency: "AED",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}
