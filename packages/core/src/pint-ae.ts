import { filsToDecimalString, unitPriceToDecimalString } from "./money";
import { tinFromTrn, UAE_ELECTRONIC_ID_SCHEME } from "./trn";
import { TRANSACTION_FLAGS, type ParsedInvoice } from "./types";
import { computeTotals, type InvoiceTotals } from "./vat";

/**
 * PINT AE serializer: invoice -> UBL 2.1 XML.
 *
 * Under the UAE electronic invoicing system the structured XML is the
 * invoice. The PDF is a courtesy rendering for a human; it carries no
 * compliance weight once a business is in scope. So this file, not the
 * print stylesheet, is the heart of the project.
 *
 * Model: the MoF calls it DCTCE — Decentralized Continuous Transaction
 * Control and Exchange — a Peppol-based 5-corner model. Documents travel over
 * the Peppol network through MoF-Accredited Service Providers (ASPs), and the
 * participant ID is scheme 0235 plus the 10-digit TIN. There is no QR code or
 * barcode in the UAE specification.
 *
 * ---------------------------------------------------------------------------
 * READ THIS BEFORE TRUSTING THE OUTPUT
 *
 * The three constants below — the specification identifier, the business
 * process identifier, and the placement of the transaction type code — are
 * the values this serializer cannot derive from the published mandatory-field
 * list alone. They are marked TODO(spec) and carry placeholder values that
 * are shaped correctly but are NOT confirmed.
 *
 * Get the real values from the PINT AE data dictionary / specification
 * published by the Ministry of Finance, then fix them here. Everything else
 * in this file follows from UBL 2.1 and the MoF field list.
 *
 * Do not ship this to a real business as "compliant" until you have done
 * that and validated the output against the official schema and schematron.
 * ---------------------------------------------------------------------------
 */

/**
 * TODO(spec): replace with the published PINT AE customization identifier.
 *
 * PLACEHOLDER. Shaped correctly, NOT confirmed against the specification.
 */
export const SPECIFICATION_IDENTIFIER = "urn:peppol:pint:billing-1@ae-1";

/**
 * TODO(spec): replace with the published business process identifier.
 *
 * PLACEHOLDER. Shaped correctly, NOT confirmed against the specification.
 */
export const BUSINESS_PROCESS_IDENTIFIER = "urn:peppol:bis:billing";

const NS = {
  invoice: "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2",
  creditNote: "urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2",
  cac: "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2",
  cbc: "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",
} as const;

/**
 * Escape text for XML. Arabic needs no special handling beyond UTF-8, but an
 * ampersand in a company name ("Al Noor Trading & Contracting") will produce
 * invalid XML that an ASP rejects, so this is not optional.
 */
export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/* -------------------------------------------------------------------------- */
/* A tiny XML builder                                                         */
/* -------------------------------------------------------------------------- */

type Attrs = Record<string, string | undefined>;

class XmlBuilder {
  private parts: string[] = [];
  private depth = 0;

  private indent(): string {
    return "  ".repeat(this.depth);
  }

  private attrString(attrs?: Attrs): string {
    if (!attrs) return "";
    return Object.entries(attrs)
      .filter(([, v]) => v !== undefined && v !== "")
      .map(([k, v]) => ` ${k}="${escapeXml(String(v))}"`)
      .join("");
  }

  open(tag: string, attrs?: Attrs): this {
    this.parts.push(`${this.indent()}<${tag}${this.attrString(attrs)}>`);
    this.depth += 1;
    return this;
  }

  close(tag: string): this {
    this.depth -= 1;
    this.parts.push(`${this.indent()}</${tag}>`);
    return this;
  }

  /** A leaf element. Skipped entirely when the value is undefined or blank. */
  leaf(tag: string, value?: string | number, attrs?: Attrs): this {
    if (value === undefined || value === "") return this;
    this.parts.push(
      `${this.indent()}<${tag}${this.attrString(attrs)}>${escapeXml(
        String(value),
      )}</${tag}>`,
    );
    return this;
  }

  raw(line: string): this {
    this.parts.push(`${this.indent()}${line}`);
    return this;
  }

  toString(): string {
    return this.parts.join("\n");
  }
}

/* -------------------------------------------------------------------------- */
/* Transaction type code                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Build the 1/0 flag string from the transaction flags, in the order the
 * MoF field list names them.
 *
 * TODO(spec): the published document names eight conditions but describes the
 * field as "a sequence of seven 1/0 flags". Confirm the count and order.
 */
export function transactionTypeCode(invoice: ParsedInvoice): string {
  return TRANSACTION_FLAGS.map((flag) =>
    invoice.transactionFlags[flag] ? "1" : "0",
  ).join("");
}

/* -------------------------------------------------------------------------- */
/* Party serialization                                                        */
/* -------------------------------------------------------------------------- */

function writeParty(
  xml: XmlBuilder,
  wrapper: "cac:AccountingSupplierParty" | "cac:AccountingCustomerParty",
  party: ParsedInvoice["seller"],
): void {
  xml.open(wrapper).open("cac:Party");

  // Peppol endpoint: scheme 0235 + the 10-digit TIN derived from the TRN.
  if (party.trn) {
    xml.leaf("cbc:EndpointID", tinFromTrn(party.trn), {
      schemeID: UAE_ELECTRONIC_ID_SCHEME,
    });
  }

  xml.open("cac:PartyName").leaf("cbc:Name", party.name).close("cac:PartyName");

  xml
    .open("cac:PostalAddress")
    .leaf("cbc:StreetName", party.address.line1)
    .leaf("cbc:AdditionalStreetName", party.address.line2)
    .leaf("cbc:CityName", party.address.city)
    .leaf("cbc:CountrySubentity", party.address.countrySubdivision)
    .open("cac:Country")
    .leaf("cbc:IdentificationCode", party.address.countryCode)
    .close("cac:Country")
    .close("cac:PostalAddress");

  if (party.trn) {
    xml
      .open("cac:PartyTaxScheme")
      .leaf("cbc:CompanyID", party.trn)
      .open("cac:TaxScheme")
      .leaf("cbc:ID", "VAT")
      .close("cac:TaxScheme")
      .close("cac:PartyTaxScheme");
  }

  xml.open("cac:PartyLegalEntity").leaf("cbc:RegistrationName", party.name);
  if (party.legalId) {
    xml.leaf("cbc:CompanyID", party.legalId, {
      schemeID: party.legalIdType,
    });
  }
  xml.close("cac:PartyLegalEntity");

  xml.close("cac:Party").close(wrapper);
}

/* -------------------------------------------------------------------------- */
/* Main serializer                                                            */
/* -------------------------------------------------------------------------- */

export interface SerializeOptions {
  /** Pre-computed totals, to avoid recomputing. */
  totals?: InvoiceTotals;
}

export function toPintAeXml(
  invoice: ParsedInvoice,
  options: SerializeOptions = {},
): string {
  const totals = options.totals ?? computeTotals(invoice);
  const isCreditNote = invoice.invoiceTypeCode === "381";
  const root = isCreditNote ? "CreditNote" : "Invoice";
  const rootNs = isCreditNote ? NS.creditNote : NS.invoice;
  const currency = invoice.currencyCode;

  const xml = new XmlBuilder();
  xml.raw('<?xml version="1.0" encoding="UTF-8"?>');
  xml.open(root, {
    xmlns: rootNs,
    "xmlns:cac": NS.cac,
    "xmlns:cbc": NS.cbc,
  });

  // --- Document header -----------------------------------------------------
  xml.leaf("cbc:CustomizationID", SPECIFICATION_IDENTIFIER);
  xml.leaf("cbc:ProfileID", BUSINESS_PROCESS_IDENTIFIER);
  xml.leaf("cbc:ID", invoice.invoiceNumber);
  xml.leaf("cbc:IssueDate", invoice.issueDate);
  if (invoice.paymentDueDate) {
    xml.leaf("cbc:DueDate", invoice.paymentDueDate);
  }
  xml.leaf(
    isCreditNote ? "cbc:CreditNoteTypeCode" : "cbc:InvoiceTypeCode",
    invoice.invoiceTypeCode,
  );

  if (invoice.notes) xml.leaf("cbc:Note", invoice.notes);
  if (invoice.reverseCharge && invoice.reverseChargeNote) {
    xml.leaf("cbc:Note", invoice.reverseChargeNote);
  }

  // Date of supply. UBL's TaxPointDate is the conventional carrier for it.
  if (invoice.supplyDate !== invoice.issueDate) {
    xml.leaf("cbc:TaxPointDate", invoice.supplyDate);
  }

  xml.leaf("cbc:DocumentCurrencyCode", currency);
  // Tax is always also stated in AED, which is what TaxCurrencyCode carries.
  xml.leaf("cbc:TaxCurrencyCode", "AED");

  // TODO(spec): the invoice transaction type code (the 1/0 flag string) is a
  // UAE-specific field. Its correct carrier in PINT AE — a custom cbc element,
  // an AdditionalDocumentReference, or a UBLExtension — is not stated in the
  // mandatory-field list. Emitted here as an AdditionalDocumentReference so
  // the value is present and visible; MOVE IT once the spec confirms where it
  // belongs.
  xml
    .open("cac:AdditionalDocumentReference")
    .leaf("cbc:ID", "InvoiceTransactionTypeCode")
    .leaf("cbc:DocumentDescription", transactionTypeCode(invoice))
    .close("cac:AdditionalDocumentReference");

  // --- Parties -------------------------------------------------------------
  writeParty(xml, "cac:AccountingSupplierParty", invoice.seller);
  if (invoice.buyer) {
    writeParty(xml, "cac:AccountingCustomerParty", invoice.buyer);
  }

  // --- Payment means -------------------------------------------------------
  xml
    .open("cac:PaymentMeans")
    .leaf("cbc:PaymentMeansCode", invoice.paymentMeansCode)
    .close("cac:PaymentMeans");

  if (invoice.paymentTerms) {
    xml
      .open("cac:PaymentTerms")
      .leaf("cbc:Note", invoice.paymentTerms)
      .close("cac:PaymentTerms");
  }

  // --- Exchange rate -------------------------------------------------------
  if (currency !== "AED" && invoice.exchangeRateToAed) {
    xml
      .open("cac:TaxExchangeRate")
      .leaf("cbc:SourceCurrencyCode", currency)
      .leaf("cbc:TargetCurrencyCode", "AED")
      .leaf("cbc:CalculationRate", String(invoice.exchangeRateToAed))
      // Article 69: the rate is the one for the date of supply.
      .leaf("cbc:Date", invoice.supplyDate)
      .close("cac:TaxExchangeRate");
  }

  // --- Tax total and breakdown --------------------------------------------
  xml.open("cac:TaxTotal");
  xml.leaf("cbc:TaxAmount", filsToDecimalString(totals.taxTotalFils), {
    currencyID: currency,
  });

  for (const subtotal of totals.taxSubtotals) {
    xml
      .open("cac:TaxSubtotal")
      .leaf("cbc:TaxableAmount", filsToDecimalString(subtotal.taxableFils), {
        currencyID: currency,
      })
      .leaf("cbc:TaxAmount", filsToDecimalString(subtotal.taxFils), {
        currencyID: currency,
      })
      .open("cac:TaxCategory")
      .leaf("cbc:ID", subtotal.categoryCode)
      .leaf("cbc:Percent", String(subtotal.ratePercent))
      .open("cac:TaxScheme")
      .leaf("cbc:ID", "VAT")
      .close("cac:TaxScheme")
      .close("cac:TaxCategory")
      .close("cac:TaxSubtotal");
  }
  xml.close("cac:TaxTotal");

  // Tax restated in AED, where the invoice is in another currency.
  if (totals.aed) {
    xml
      .open("cac:TaxTotal")
      .leaf("cbc:TaxAmount", filsToDecimalString(totals.aed.taxTotalFils), {
        currencyID: "AED",
      })
      .close("cac:TaxTotal");
  }

  // --- Document totals -----------------------------------------------------
  xml
    .open("cac:LegalMonetaryTotal")
    .leaf(
      "cbc:LineExtensionAmount",
      filsToDecimalString(totals.sumLineNetFils),
      {
        currencyID: currency,
      },
    )
    .leaf(
      "cbc:TaxExclusiveAmount",
      filsToDecimalString(totals.taxExclusiveFils),
      {
        currencyID: currency,
      },
    )
    .leaf(
      "cbc:TaxInclusiveAmount",
      filsToDecimalString(totals.taxInclusiveFils),
      {
        currencyID: currency,
      },
    )
    .leaf("cbc:PayableAmount", filsToDecimalString(totals.amountDueFils), {
      currencyID: currency,
    })
    .close("cac:LegalMonetaryTotal");

  // --- Lines ---------------------------------------------------------------
  const lineTag = isCreditNote ? "cac:CreditNoteLine" : "cac:InvoiceLine";
  const quantityTag = isCreditNote
    ? "cbc:CreditedQuantity"
    : "cbc:InvoicedQuantity";

  invoice.lines.forEach((line, index) => {
    const lineTotal = totals.lines[index];
    if (!lineTotal) return;

    xml.open(lineTag);
    xml.leaf("cbc:ID", line.id);
    xml.leaf(quantityTag, String(line.quantity), { unitCode: line.unitCode });
    xml.leaf(
      "cbc:LineExtensionAmount",
      filsToDecimalString(lineTotal.netFils),
      {
        currencyID: currency,
      },
    );

    if (line.discountFils !== 0) {
      xml
        .open("cac:AllowanceCharge")
        .leaf("cbc:ChargeIndicator", "false")
        .leaf("cbc:Amount", filsToDecimalString(line.discountFils), {
          currencyID: currency,
        })
        .close("cac:AllowanceCharge");
    }

    xml.open("cac:Item");
    xml.leaf("cbc:Description", line.description ?? line.name);
    xml.leaf("cbc:Name", line.name);
    xml
      .open("cac:ClassifiedTaxCategory")
      .leaf("cbc:ID", line.taxCategoryCode)
      .leaf("cbc:Percent", String(line.taxRatePercent))
      .open("cac:TaxScheme")
      .leaf("cbc:ID", "VAT")
      .close("cac:TaxScheme")
      .close("cac:ClassifiedTaxCategory");
    xml.close("cac:Item");

    xml
      .open("cac:Price")
      .leaf("cbc:PriceAmount", unitPriceToDecimalString(line.unitPrice), {
        currencyID: currency,
      })
      .leaf("cbc:BaseQuantity", "1", { unitCode: line.unitCode })
      .close("cac:Price");

    xml.close(lineTag);
  });

  xml.close(root);
  return xml.toString();
}
