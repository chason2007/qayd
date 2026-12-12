import { describe, expect, it } from "vitest";
import {
  applyRateFils,
  checkCompliance,
  computeTotals,
  escapeXml,
  filsToDecimalString,
  formatTrn,
  isCompliant,
  lineAmountFils,
  parseAedToFils,
  parseAedToUnitPrice,
  parseInvoice,
  roundHalfAwayFromZero,
  tinFromTrn,
  toPintAeXml,
  transactionTypeCode,
  unitPriceToDecimalString,
  validateTrn,
  type Invoice,
} from "./index";

/* -------------------------------------------------------------------------- */
/* Fixtures                                                                   */
/* -------------------------------------------------------------------------- */

const SELLER = {
  name: "Al Noor Trading & Contracting LLC",
  trn: "100123456789003",
  legalId: "CN-1234567",
  legalIdType: "TL" as const,
  address: {
    line1: "Office 1203, Burjuman Business Tower",
    city: "Dubai",
    countrySubdivision: "Dubai",
    countryCode: "AE",
  },
};

const BUYER = {
  name: "Gulf Interiors FZE",
  trn: "100987654321003",
  address: {
    line1: "Warehouse 7, Jebel Ali Free Zone",
    city: "Dubai",
    countrySubdivision: "Dubai",
    countryCode: "AE",
  },
};

function baseInvoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    invoiceNumber: "INV-2026-0001",
    issueDate: "2026-12-12",
    supplyDate: "2026-12-10",
    seller: SELLER,
    buyer: BUYER,
    lines: [
      {
        id: "1",
        name: "Consulting services",
        quantity: 1,
        unitPrice: 1_000 * 10_000, // AED 1,000.00
      },
    ],
    ...overrides,
  };
}

/* -------------------------------------------------------------------------- */
/* Money                                                                      */
/* -------------------------------------------------------------------------- */

describe("rounding", () => {
  it("rounds half away from zero, unlike Math.round", () => {
    expect(roundHalfAwayFromZero(0.5)).toBe(1);
    expect(roundHalfAwayFromZero(1.5)).toBe(2);
    expect(roundHalfAwayFromZero(2.5)).toBe(3);

    // The case that matters for credit notes. Math.round(-0.5) is -0.
    expect(roundHalfAwayFromZero(-0.5)).toBe(-1);
    expect(roundHalfAwayFromZero(-1.5)).toBe(-2);
    expect(roundHalfAwayFromZero(-2.5)).toBe(-3);
  });

  it("rejects non-finite input rather than producing NaN", () => {
    expect(() => roundHalfAwayFromZero(Number.NaN)).toThrow(RangeError);
    expect(() => roundHalfAwayFromZero(Number.POSITIVE_INFINITY)).toThrow();
  });
});

describe("parseAedToFils", () => {
  it("parses plain and separated amounts", () => {
    expect(parseAedToFils("1234.56")).toBe(123_456);
    expect(parseAedToFils("1,234.56")).toBe(123_456);
    expect(parseAedToFils("1234.5")).toBe(123_450);
    expect(parseAedToFils("1234")).toBe(123_400);
    expect(parseAedToFils(0.07)).toBe(7);
  });

  it("rounds the third decimal rather than truncating it", () => {
    expect(parseAedToFils("0.005")).toBe(1);
    expect(parseAedToFils("0.004")).toBe(0);
    expect(parseAedToFils("10.999")).toBe(1100);
  });

  it("handles negatives for credit notes", () => {
    expect(parseAedToFils("-99.95")).toBe(-9995);
  });

  it("throws on junk instead of returning NaN", () => {
    expect(() => parseAedToFils("abc")).toThrow(SyntaxError);
    expect(() => parseAedToFils("")).toThrow(SyntaxError);
    expect(() => parseAedToFils("1.2.3")).toThrow(SyntaxError);
  });

  it("avoids the classic float error", () => {
    // 0.1 + 0.2 !== 0.3 in floats. In fils it is just integers.
    const total = parseAedToFils("0.10") + parseAedToFils("0.20");
    expect(total).toBe(30);
    expect(filsToDecimalString(total)).toBe("0.30");
  });
});

describe("unit prices", () => {
  it("keeps four decimal places", () => {
    expect(parseAedToUnitPrice("0.0375")).toBe(375);
    expect(parseAedToUnitPrice("1000")).toBe(10_000_000);
  });

  it("renders without losing precision but trims noise", () => {
    expect(unitPriceToDecimalString(10_000_000)).toBe("1000.00");
    expect(unitPriceToDecimalString(375)).toBe("0.0375");
    expect(unitPriceToDecimalString(12_500)).toBe("1.25");
  });

  it("multiplies quantity by a sub-fils unit price correctly", () => {
    // 1,000 units at AED 0.0375 = AED 37.50
    expect(lineAmountFils(1000, 375)).toBe(3750);
  });
});

describe("filsToDecimalString", () => {
  it("always emits two decimals", () => {
    expect(filsToDecimalString(0)).toBe("0.00");
    expect(filsToDecimalString(5)).toBe("0.05");
    expect(filsToDecimalString(100)).toBe("1.00");
    expect(filsToDecimalString(123_456)).toBe("1234.56");
    expect(filsToDecimalString(-9995)).toBe("-99.95");
  });

  it("refuses a fractional fils amount", () => {
    expect(() => filsToDecimalString(1.5)).toThrow(RangeError);
  });
});

describe("applyRateFils", () => {
  it("applies 5% VAT", () => {
    expect(applyRateFils(100_000, 5)).toBe(5000);
    expect(applyRateFils(1010, 5)).toBe(51); // 50.5 -> 51
  });
});

/* -------------------------------------------------------------------------- */
/* TRN                                                                        */
/* -------------------------------------------------------------------------- */

describe("TRN", () => {
  it("accepts a 15-digit TRN and tolerates spacing", () => {
    expect(validateTrn("100123456789003").valid).toBe(true);
    expect(validateTrn("100 1234 5678 9003").valid).toBe(true);
  });

  it("rejects the wrong length or non-digits", () => {
    const short = validateTrn("1001234");
    expect(short.valid).toBe(false);
    if (!short.valid) expect(short.reason).toMatch(/15 digits/);

    expect(validateTrn("10012345678900X").valid).toBe(false);
    expect(validateTrn("").valid).toBe(false);
  });

  it("derives the TIN as the first 10 digits", () => {
    expect(tinFromTrn("100123456789003")).toBe("1001234567");
  });

  it("refuses to derive a TIN from a malformed TRN", () => {
    expect(() => tinFromTrn("123")).toThrow(/Cannot derive TIN/);
  });

  it("formats for display", () => {
    expect(formatTrn("100123456789003")).toBe("100 1234 5678 9003");
  });
});

/* -------------------------------------------------------------------------- */
/* VAT totals                                                                 */
/* -------------------------------------------------------------------------- */

describe("computeTotals", () => {
  it("totals a single standard-rated line", () => {
    const totals = computeTotals(parseInvoice(baseInvoice()));
    expect(totals.sumLineNetFils).toBe(100_000);
    expect(totals.taxTotalFils).toBe(5000);
    expect(totals.taxInclusiveFils).toBe(105_000);
    expect(totals.amountDueFils).toBe(105_000);
  });

  it("groups tax per category and rate, not per line", () => {
    // Three lines of AED 10.10. Per-line rounding gives 51x3 = 153 fils.
    // Grouping first gives 5% of 3030 = 151.5 -> 152 fils. We want 152.
    const invoice = parseInvoice(
      baseInvoice({
        lines: [1, 2, 3].map((n) => ({
          id: String(n),
          name: `Item ${n}`,
          quantity: 1,
          unitPrice: 10.1 * 10_000,
        })),
      }),
    );
    const totals = computeTotals(invoice);

    expect(totals.sumLineNetFils).toBe(3030);
    expect(totals.taxSubtotals).toHaveLength(1);
    expect(totals.taxTotalFils).toBe(152);

    // And prove the naive approach would have differed.
    const naive = totals.lines.reduce((s, l) => s + l.indicativeTaxFils, 0);
    expect(naive).toBe(153);
    expect(totals.taxTotalFils).not.toBe(naive);
  });

  it("separates standard, zero-rated and exempt lines", () => {
    const invoice = parseInvoice(
      baseInvoice({
        lines: [
          { id: "1", name: "Standard", quantity: 1, unitPrice: 1_000 * 10_000 },
          {
            id: "2",
            name: "Zero rated export",
            quantity: 1,
            unitPrice: 500 * 10_000,
            taxCategoryCode: "Z",
            taxRatePercent: 0,
          },
          {
            id: "3",
            name: "Exempt financial service",
            quantity: 1,
            unitPrice: 250 * 10_000,
            taxCategoryCode: "E",
            taxRatePercent: 0,
          },
        ],
      }),
    );
    const totals = computeTotals(invoice);

    expect(totals.taxSubtotals).toHaveLength(3);
    expect(totals.sumLineNetFils).toBe(175_000);
    // Only the standard-rated line bears tax.
    expect(totals.taxTotalFils).toBe(5000);
    expect(totals.taxInclusiveFils).toBe(180_000);
  });

  it("subtracts a line discount before taxing", () => {
    const invoice = parseInvoice(
      baseInvoice({
        lines: [
          {
            id: "1",
            name: "Discounted item",
            quantity: 1,
            unitPrice: 1_000 * 10_000,
            discountFils: 10_000, // AED 100 off
          },
        ],
      }),
    );
    const totals = computeTotals(invoice);
    expect(totals.sumLineNetFils).toBe(90_000);
    expect(totals.taxTotalFils).toBe(4500);
  });

  it("charges no tax on a reverse-charge supply", () => {
    const invoice = parseInvoice(
      baseInvoice({
        reverseCharge: true,
        reverseChargeNote:
          "Reverse charge applies under Article 48 of Federal Decree-Law No. 8 of 2017.",
      }),
    );
    const totals = computeTotals(invoice);
    expect(totals.taxTotalFils).toBe(0);
    expect(totals.taxInclusiveFils).toBe(100_000);
  });

  it("restates tax in AED for a foreign-currency invoice", () => {
    const invoice = parseInvoice(
      baseInvoice({
        currencyCode: "USD",
        exchangeRateToAed: 3.6725,
        lines: [
          { id: "1", name: "Service", quantity: 1, unitPrice: 100 * 10_000 },
        ],
      }),
    );
    const totals = computeTotals(invoice);
    expect(totals.taxTotalFils).toBe(500); // USD 5.00
    expect(totals.aed?.exchangeRate).toBe(3.6725);
    expect(totals.aed?.taxTotalFils).toBe(1836); // AED 18.36
  });

  it("keeps a credit note negative throughout", () => {
    const invoice = parseInvoice(
      baseInvoice({
        invoiceTypeCode: "381",
        lines: [
          {
            id: "1",
            name: "Returned goods",
            quantity: -1,
            unitPrice: 1_000 * 10_000,
          },
        ],
      }),
    );
    const totals = computeTotals(invoice);
    expect(totals.sumLineNetFils).toBe(-100_000);
    expect(totals.taxTotalFils).toBe(-5000);
    expect(totals.taxInclusiveFils).toBe(-105_000);
  });
});

/* -------------------------------------------------------------------------- */
/* Compliance                                                                 */
/* -------------------------------------------------------------------------- */

describe("checkCompliance", () => {
  it("passes a well-formed full tax invoice", () => {
    const findings = checkCompliance(parseInvoice(baseInvoice()));
    expect(isCompliant(findings)).toBe(true);
  });

  it("flags a missing seller TRN with the governing article", () => {
    const invoice = parseInvoice(
      baseInvoice({ seller: { ...SELLER, trn: undefined } }),
    );
    const findings = checkCompliance(invoice);
    const finding = findings.find((f) => f.code === "SELLER_TRN_MISSING");
    expect(finding).toBeDefined();
    expect(finding?.rule).toBe("Regulation Art. 59(1)(b)");
    expect(isCompliant(findings)).toBe(false);
  });

  it("flags a malformed TRN", () => {
    const invoice = parseInvoice(
      baseInvoice({ seller: { ...SELLER, trn: "123" } }),
    );
    const codes = checkCompliance(invoice).map((f) => f.code);
    expect(codes).toContain("SELLER_TRN_INVALID");
  });

  it("flags an invoice issued more than 14 days after supply", () => {
    const invoice = parseInvoice(
      baseInvoice({ supplyDate: "2026-11-01", issueDate: "2026-12-12" }),
    );
    const finding = checkCompliance(invoice).find(
      (f) => f.code === "ISSUE_DEADLINE_MISSED",
    );
    expect(finding).toBeDefined();
    expect(finding?.rule).toBe("Decree-Law Art. 67");
    expect(finding?.message).toMatch(/41 days/);
  });

  it("allows exactly 14 days", () => {
    const invoice = parseInvoice(
      baseInvoice({ supplyDate: "2026-11-28", issueDate: "2026-12-12" }),
    );
    const codes = checkCompliance(invoice).map((f) => f.code);
    expect(codes).not.toContain("ISSUE_DEADLINE_MISSED");
  });

  it("blocks a simplified invoice to a registered buyer above AED 10,000", () => {
    const invoice = parseInvoice(
      baseInvoice({
        simplified: true,
        issueDate: "2026-12-10",
        supplyDate: "2026-12-10",
        lines: [
          { id: "1", name: "Big job", quantity: 1, unitPrice: 20_000 * 10_000 },
        ],
      }),
    );
    const finding = checkCompliance(invoice).find(
      (f) => f.code === "SIMPLIFIED_OVER_LIMIT",
    );
    expect(finding).toBeDefined();
    expect(finding?.rule).toBe("Regulation Art. 59(5)(b)");
  });

  it("allows a simplified invoice at or below the limit", () => {
    const invoice = parseInvoice(
      baseInvoice({
        simplified: true,
        issueDate: "2026-12-10",
        supplyDate: "2026-12-10",
        lines: [
          {
            id: "1",
            name: "Small job",
            quantity: 1,
            unitPrice: 1_000 * 10_000,
          },
        ],
      }),
    );
    expect(isCompliant(checkCompliance(invoice))).toBe(true);
  });

  it("requires a simplified invoice to be issued on the supply date", () => {
    const invoice = parseInvoice(
      baseInvoice({
        simplified: true,
        supplyDate: "2026-12-01",
        issueDate: "2026-12-10",
      }),
    );
    const codes = checkCompliance(invoice).map((f) => f.code);
    expect(codes).toContain("SIMPLIFIED_DATE_MISMATCH");
  });

  it("requires an exchange rate on a foreign-currency invoice", () => {
    const invoice = parseInvoice(baseInvoice({ currencyCode: "EUR" }));
    const finding = checkCompliance(invoice).find(
      (f) => f.code === "EXCHANGE_RATE_MISSING",
    );
    expect(finding).toBeDefined();
    expect(finding?.rule).toMatch(/Art. 69/);
  });

  it("requires a statement for a reverse-charge supply", () => {
    const invoice = parseInvoice(baseInvoice({ reverseCharge: true }));
    const finding = checkCompliance(invoice).find(
      (f) => f.code === "REVERSE_CHARGE_NOTE_MISSING",
    );
    expect(finding?.rule).toBe("Regulation Art. 59(1)(l)");
  });

  it("catches duplicate line identifiers", () => {
    const invoice = parseInvoice(
      baseInvoice({
        lines: [
          { id: "1", name: "A", quantity: 1, unitPrice: 10_000 },
          { id: "1", name: "B", quantity: 1, unitPrice: 10_000 },
        ],
      }),
    );
    const codes = checkCompliance(invoice).map((f) => f.code);
    expect(codes).toContain("LINE_ID_DUPLICATE");
  });

  it("catches a standard-rated line at 0%", () => {
    const invoice = parseInvoice(
      baseInvoice({
        lines: [
          {
            id: "1",
            name: "Mislabelled",
            quantity: 1,
            unitPrice: 10_000,
            taxCategoryCode: "S",
            taxRatePercent: 0,
          },
        ],
      }),
    );
    const codes = checkCompliance(invoice).map((f) => f.code);
    expect(codes).toContain("LINE_STANDARD_RATE_ZERO");
  });

  it("catches a discount larger than the line", () => {
    const invoice = parseInvoice(
      baseInvoice({
        lines: [
          {
            id: "1",
            name: "Over-discounted",
            quantity: 1,
            unitPrice: 100 * 10_000,
            discountFils: 50_000,
          },
        ],
      }),
    );
    const codes = checkCompliance(invoice).map((f) => f.code);
    expect(codes).toContain("LINE_DISCOUNT_EXCEEDS_AMOUNT");
  });
});

/* -------------------------------------------------------------------------- */
/* PINT AE XML                                                                */
/* -------------------------------------------------------------------------- */

describe("escapeXml", () => {
  it("escapes the characters that break XML", () => {
    expect(escapeXml("Al Noor Trading & Contracting")).toBe(
      "Al Noor Trading &amp; Contracting",
    );
    expect(escapeXml('<a href="x">')).toBe("&lt;a href=&quot;x&quot;&gt;");
  });

  it("leaves Arabic untouched", () => {
    expect(escapeXml("شركة النور للتجارة")).toBe("شركة النور للتجارة");
  });
});

describe("transactionTypeCode", () => {
  it("emits all zeros by default", () => {
    expect(transactionTypeCode(parseInvoice(baseInvoice()))).toBe("00000000");
  });

  it("sets the flags in the documented order", () => {
    const invoice = parseInvoice(
      baseInvoice({
        transactionFlags: { freeTradeZone: true, exports: true },
      }),
    );
    expect(transactionTypeCode(invoice)).toBe("10000001");
  });
});

describe("toPintAeXml", () => {
  it("produces a well-formed Invoice document", () => {
    const xml = toPintAeXml(parseInvoice(baseInvoice()));

    expect(xml).toMatch(/^<\?xml version="1\.0" encoding="UTF-8"\?>/);
    expect(xml).toContain(
      '<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"',
    );
    expect(xml).toContain("<cbc:ID>INV-2026-0001</cbc:ID>");
    expect(xml).toContain("<cbc:IssueDate>2026-12-12</cbc:IssueDate>");
    expect(xml).toContain("<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>");
    expect(xml).toContain("</Invoice>");
  });

  it("carries the supply date as TaxPointDate when it differs", () => {
    const xml = toPintAeXml(parseInvoice(baseInvoice()));
    expect(xml).toContain("<cbc:TaxPointDate>2026-12-10</cbc:TaxPointDate>");
  });

  it("omits TaxPointDate when supply and issue dates match", () => {
    const xml = toPintAeXml(
      parseInvoice(baseInvoice({ supplyDate: "2026-12-12" })),
    );
    expect(xml).not.toContain("TaxPointDate");
  });

  it("uses scheme 0235 with the derived TIN as the endpoint", () => {
    const xml = toPintAeXml(parseInvoice(baseInvoice()));
    expect(xml).toContain(
      '<cbc:EndpointID schemeID="0235">1001234567</cbc:EndpointID>',
    );
  });

  it("states the TRN under PartyTaxScheme with the VAT scheme", () => {
    const xml = toPintAeXml(parseInvoice(baseInvoice()));
    expect(xml).toContain("<cbc:CompanyID>100123456789003</cbc:CompanyID>");
    expect(xml).toContain("<cbc:ID>VAT</cbc:ID>");
  });

  it("escapes an ampersand in the seller name", () => {
    const xml = toPintAeXml(parseInvoice(baseInvoice()));
    expect(xml).toContain("Al Noor Trading &amp; Contracting LLC");
    expect(xml).not.toMatch(/Trading & Contracting/);
  });

  it("writes the document totals", () => {
    const xml = toPintAeXml(parseInvoice(baseInvoice()));
    expect(xml).toContain(
      '<cbc:TaxExclusiveAmount currencyID="AED">1000.00</cbc:TaxExclusiveAmount>',
    );
    expect(xml).toContain(
      '<cbc:TaxInclusiveAmount currencyID="AED">1050.00</cbc:TaxInclusiveAmount>',
    );
    expect(xml).toContain(
      '<cbc:PayableAmount currencyID="AED">1050.00</cbc:PayableAmount>',
    );
  });

  it("writes one TaxSubtotal per category", () => {
    const invoice = parseInvoice(
      baseInvoice({
        lines: [
          { id: "1", name: "Standard", quantity: 1, unitPrice: 1_000 * 10_000 },
          {
            id: "2",
            name: "Zero",
            quantity: 1,
            unitPrice: 500 * 10_000,
            taxCategoryCode: "Z",
            taxRatePercent: 0,
          },
        ],
      }),
    );
    const xml = toPintAeXml(invoice);
    const subtotals = xml.match(/<cac:TaxSubtotal>/g) ?? [];
    expect(subtotals).toHaveLength(2);
  });

  it("switches to CreditNote for type 381", () => {
    const xml = toPintAeXml(
      parseInvoice(baseInvoice({ invoiceTypeCode: "381" })),
    );
    expect(xml).toContain("<CreditNote ");
    expect(xml).toContain(
      "<cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>",
    );
    expect(xml).toContain("<cac:CreditNoteLine>");
    expect(xml).toContain("<cbc:CreditedQuantity");
  });

  it("includes the exchange rate for a foreign-currency invoice", () => {
    const xml = toPintAeXml(
      parseInvoice(
        baseInvoice({ currencyCode: "USD", exchangeRateToAed: 3.6725 }),
      ),
    );
    expect(xml).toContain(
      "<cbc:SourceCurrencyCode>USD</cbc:SourceCurrencyCode>",
    );
    expect(xml).toContain(
      "<cbc:TargetCurrencyCode>AED</cbc:TargetCurrencyCode>",
    );
    expect(xml).toContain("<cbc:CalculationRate>3.6725</cbc:CalculationRate>");
    // Article 69: the rate is the one for the date of supply.
    expect(xml).toContain("<cbc:Date>2026-12-10</cbc:Date>");
  });

  it("emits a discount as a negative AllowanceCharge", () => {
    const xml = toPintAeXml(
      parseInvoice(
        baseInvoice({
          lines: [
            {
              id: "1",
              name: "Discounted",
              quantity: 1,
              unitPrice: 1_000 * 10_000,
              discountFils: 10_000,
            },
          ],
        }),
      ),
    );
    expect(xml).toContain("<cbc:ChargeIndicator>false</cbc:ChargeIndicator>");
    expect(xml).toContain('<cbc:Amount currencyID="AED">100.00</cbc:Amount>');
  });

  it("round-trips Arabic text into the XML", () => {
    const xml = toPintAeXml(
      parseInvoice(
        baseInvoice({
          lines: [
            {
              id: "1",
              name: "خدمات استشارية",
              quantity: 1,
              unitPrice: 1_000 * 10_000,
            },
          ],
        }),
      ),
    );
    expect(xml).toContain("خدمات استشارية");
  });

  it("has balanced tags", () => {
    const xml = toPintAeXml(parseInvoice(baseInvoice()));
    const opens = (xml.match(/<(?!\/|\?)[A-Za-z][^>]*(?<!\/)>/g) ?? []).length;
    const closes = (xml.match(/<\/[^>]+>/g) ?? []).length;
    expect(opens).toBe(closes);
  });
});
