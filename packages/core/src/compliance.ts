import { isValidTrn } from "./trn";
import {
  INVOICE_ISSUE_DEADLINE_DAYS,
  SIMPLIFIED_INVOICE_LIMIT_FILS,
  type ParsedInvoice,
} from "./types";
import { computeTotals } from "./vat";

/**
 * The compliance checker.
 *
 * This is the feature that makes the tool worth using rather than a template:
 * it does not just say "invalid", it says WHICH RULE and WHY. Every finding
 * carries the provision it comes from, so the user can go and read it.
 *
 * Sources encoded here:
 *   - Federal Decree-Law No. 8 of 2017 on VAT ("the Decree-Law")
 *   - Cabinet Decision No. 52 of 2017, the VAT Executive Regulation
 *     ("the Regulation"), as amended by Cabinet Decision No. 100 of 2025
 *   - MoF "UAE Electronic Invoice Mandatory Field Requirements"
 *
 * This encodes a reading of those rules. It is not tax advice, and the
 * README says so to the user in plain words.
 */

export type Severity = "error" | "warning";

export interface Finding {
  severity: Severity;
  /** Machine-readable code, stable across versions. */
  code: string;
  /** The provision this comes from, for the user to go and read. */
  rule: string;
  message: string;
  /** Dotted path into the invoice, where applicable. */
  field?: string;
}

function daysBetween(fromIso: string, toIso: string): number {
  const from = Date.parse(`${fromIso}T00:00:00Z`);
  const to = Date.parse(`${toIso}T00:00:00Z`);
  return Math.round((to - from) / 86_400_000);
}

export function checkCompliance(invoice: ParsedInvoice): Finding[] {
  const findings: Finding[] = [];
  const totals = computeTotals(invoice);

  const add = (f: Finding) => findings.push(f);

  /* ---------------------------------------------------------------- */
  /* Seller identification                                            */
  /* ---------------------------------------------------------------- */

  if (!invoice.seller.trn) {
    add({
      severity: "error",
      code: "SELLER_TRN_MISSING",
      rule: "Regulation Art. 59(1)(b)",
      message:
        "A tax invoice must show the supplier's name, address and Tax Registration Number.",
      field: "seller.trn",
    });
  } else if (!isValidTrn(invoice.seller.trn)) {
    add({
      severity: "error",
      code: "SELLER_TRN_INVALID",
      rule: "MoF mandatory fields, field 15",
      message:
        "The seller TRN is not well formed. An FTA TRN is 15 digits.",
      field: "seller.trn",
    });
  }

  if (invoice.seller.address.countryCode !== "AE") {
    add({
      severity: "warning",
      code: "SELLER_NOT_UAE",
      rule: "MoF mandatory fields, field 20",
      message:
        "Seller country code is normally AE. Check this is what you intend.",
      field: "seller.address.countryCode",
    });
  }

  /* ---------------------------------------------------------------- */
  /* Buyer identification and the simplified-invoice route            */
  /* ---------------------------------------------------------------- */

  if (invoice.simplified) {
    // Permitted where the recipient is not registered, or is registered and
    // the consideration is AED 10,000 or less.
    const buyerIsRegistered = Boolean(invoice.buyer?.trn);
    if (
      buyerIsRegistered &&
      totals.taxInclusiveFils > SIMPLIFIED_INVOICE_LIMIT_FILS
    ) {
      add({
        severity: "error",
        code: "SIMPLIFIED_OVER_LIMIT",
        rule: "Regulation Art. 59(5)(b)",
        message:
          "A simplified tax invoice may only be issued to a VAT-registered recipient where the consideration is AED 10,000 or less. Issue a full tax invoice instead.",
        field: "simplified",
      });
    }
    if (invoice.reverseCharge) {
      add({
        severity: "error",
        code: "SIMPLIFIED_REVERSE_CHARGE",
        rule: "Regulation Art. 59(2)",
        message:
          "A simplified tax invoice cannot be used for a supply on which the recipient accounts for the tax.",
        field: "simplified",
      });
    }
    if (invoice.issueDate !== invoice.supplyDate) {
      add({
        severity: "error",
        code: "SIMPLIFIED_DATE_MISMATCH",
        rule: "Regulation Art. 59(2)",
        message:
          "A simplified tax invoice must be issued on the date of supply itself.",
        field: "issueDate",
      });
    }
  } else {
    if (!invoice.buyer) {
      add({
        severity: "error",
        code: "BUYER_MISSING",
        rule: "Regulation Art. 59(1)(c)",
        message:
          "A full tax invoice must show the recipient's name and address.",
        field: "buyer",
      });
    } else if (invoice.buyer.trn && !isValidTrn(invoice.buyer.trn)) {
      add({
        severity: "error",
        code: "BUYER_TRN_INVALID",
        rule: "MoF mandatory fields, field 24",
        message: "The buyer TRN is not well formed. An FTA TRN is 15 digits.",
        field: "buyer.trn",
      });
    }
  }

  /* ---------------------------------------------------------------- */
  /* Dates                                                            */
  /* ---------------------------------------------------------------- */

  const lag = daysBetween(invoice.supplyDate, invoice.issueDate);

  if (lag < 0) {
    add({
      severity: "warning",
      code: "ISSUED_BEFORE_SUPPLY",
      rule: "Regulation Art. 59(1)(e)-(f)",
      message:
        "The invoice is dated before the date of supply. That is possible, but check the dates are the right way round.",
      field: "issueDate",
    });
  } else if (lag > INVOICE_ISSUE_DEADLINE_DAYS) {
    add({
      severity: "error",
      code: "ISSUE_DEADLINE_MISSED",
      rule: "Decree-Law Art. 67",
      message: `A tax invoice must be issued within ${INVOICE_ISSUE_DEADLINE_DAYS} days of the date of supply. This one is ${lag} days after it.`,
      field: "issueDate",
    });
  }

  if (invoice.paymentDueDate && invoice.paymentDueDate < invoice.issueDate) {
    add({
      severity: "warning",
      code: "DUE_BEFORE_ISSUE",
      rule: "MoF mandatory fields, field 6",
      message: "The payment due date is before the invoice date.",
      field: "paymentDueDate",
    });
  }

  /* ---------------------------------------------------------------- */
  /* Currency                                                         */
  /* ---------------------------------------------------------------- */

  if (invoice.currencyCode !== "AED") {
    if (!invoice.exchangeRateToAed) {
      add({
        severity: "error",
        code: "EXCHANGE_RATE_MISSING",
        rule: "Regulation Art. 59(1)(k), Art. 69",
        message:
          "Where the invoice is in a foreign currency, the tax must also be stated in AED and the exchange rate applied must be shown. Use the Central Bank of the UAE rate for the DATE OF SUPPLY.",
        field: "exchangeRateToAed",
      });
    } else {
      add({
        severity: "warning",
        code: "EXCHANGE_RATE_DATE",
        rule: "Regulation Art. 69",
        message:
          "Confirm the rate is the Central Bank rate for the date of supply, not the invoice date or the payment date.",
        field: "exchangeRateToAed",
      });
    }
  }

  /* ---------------------------------------------------------------- */
  /* Lines                                                            */
  /* ---------------------------------------------------------------- */

  const seenLineIds = new Set<string>();
  invoice.lines.forEach((line, index) => {
    if (seenLineIds.has(line.id)) {
      add({
        severity: "error",
        code: "LINE_ID_DUPLICATE",
        rule: "MoF mandatory fields, field 39",
        message: `Line identifier "${line.id}" is used more than once. Each must be unique within the invoice.`,
        field: `lines.${index}.id`,
      });
    }
    seenLineIds.add(line.id);

    if (line.quantity === 0) {
      add({
        severity: "warning",
        code: "LINE_ZERO_QUANTITY",
        rule: "MoF mandatory fields, field 40",
        message: `Line "${line.id}" has a quantity of zero.`,
        field: `lines.${index}.quantity`,
      });
    }

    if (line.taxCategoryCode === "S" && line.taxRatePercent === 0) {
      add({
        severity: "error",
        code: "LINE_STANDARD_RATE_ZERO",
        rule: "MoF mandatory fields, fields 37-38",
        message: `Line "${line.id}" is marked standard-rated (S) but carries a 0% rate. Use category Z for zero-rated, E for exempt, or O for out of scope.`,
        field: `lines.${index}.taxRatePercent`,
      });
    }

    if (line.taxCategoryCode !== "S" && line.taxRatePercent !== 0) {
      add({
        severity: "error",
        code: "LINE_NONSTANDARD_RATE_NONZERO",
        rule: "MoF mandatory fields, fields 37-38",
        message: `Line "${line.id}" is category ${line.taxCategoryCode} but carries a ${line.taxRatePercent}% rate. Non-standard categories carry no tax.`,
        field: `lines.${index}.taxRatePercent`,
      });
    }

    const lineTotal = totals.lines[index];
    if (lineTotal && line.discountFils > lineTotal.grossFils) {
      add({
        severity: "error",
        code: "LINE_DISCOUNT_EXCEEDS_AMOUNT",
        rule: "Regulation Art. 59(1)(i)",
        message: `The discount on line "${line.id}" is larger than the line amount.`,
        field: `lines.${index}.discountFils`,
      });
    }
  });

  /* ---------------------------------------------------------------- */
  /* Reverse charge                                                   */
  /* ---------------------------------------------------------------- */

  if (invoice.reverseCharge && !invoice.reverseChargeNote?.trim()) {
    add({
      severity: "error",
      code: "REVERSE_CHARGE_NOTE_MISSING",
      rule: "Regulation Art. 59(1)(l)",
      message:
        "Where the recipient accounts for the tax, the invoice must carry a statement to that effect and a reference to the relevant provision of the Decree-Law.",
      field: "reverseChargeNote",
    });
  }

  /* ---------------------------------------------------------------- */
  /* Credit notes                                                     */
  /* ---------------------------------------------------------------- */

  if (invoice.invoiceTypeCode === "381" && totals.taxInclusiveFils > 0) {
    add({
      severity: "warning",
      code: "CREDIT_NOTE_POSITIVE",
      rule: "Regulation Art. 60",
      message:
        "This is typed as a credit note (381) but the total is positive. Credit note amounts are normally negative.",
      field: "invoiceTypeCode",
    });
  }

  return findings;
}

/** True when nothing of severity "error" was found. */
export function isCompliant(findings: Finding[]): boolean {
  return !findings.some((f) => f.severity === "error");
}
