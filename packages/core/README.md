# @qayd/core

UAE tax invoice rules: integer-fils money arithmetic, VAT totalling, Article 59 compliance checking, and PINT AE (UBL 2.1) serialization.

Pure TypeScript with **zero runtime dependencies**. No React, no DOM, no server framework — the package is compiled with `"lib": ["ES2022"]` and no `dom`, so a browser global is a build error rather than a hidden coupling.

Part of [Qayd](https://github.com/Chason2007/qayd). MIT licensed.

```bash
npm install @qayd/core
```

## What it is for

The UAE's electronic invoicing system exchanges invoices as PINT AE (UBL 2.1) XML over the Peppol network. This package turns an invoice object into that XML, and tells you which provision of the VAT Executive Regulation your invoice is violating before you send it.

```ts
import {
  parseInvoice,
  computeTotals,
  checkCompliance,
  isCompliant,
  toPintAeXml,
} from "@qayd/core";

const invoice = parseInvoice({
  invoiceNumber: "INV-2026-0001",
  issueDate: "2026-07-02",
  supplyDate: "2026-07-01",
  seller: {
    name: "Al Noor Trading & Contracting LLC",
    trn: "100123456789003",
    address: {
      line1: "Office 1203, Burjuman Business Tower",
      city: "Dubai",
      countrySubdivision: "Dubai",
      countryCode: "AE",
    },
  },
  lines: [
    {
      id: "1",
      name: "Consultancy",
      quantity: 3,
      unitPrice: 101_000, // AED 10.10, as an integer in 1/10,000 AED
    },
  ],
});

const totals = computeTotals(invoice);
totals.taxTotalFils; // 152 — not 153. See below.

const findings = checkCompliance(invoice);
findings[0]?.rule; // e.g. "Regulation Art. 59(1)(c)"

if (isCompliant(findings)) {
  const xml = toPintAeXml(invoice, { totals });
}
```

## The two rules that matter

**Money is never a float.** Every monetary amount is an integer number of fils (1 AED = 100 fils). Unit prices are integers in 1/10,000 AED to allow four decimal places, and collapse to whole fils once multiplied by quantity. Rounding is half away from zero, not `Math.round` — `Math.round(-0.5)` is `-0`, which silently breaks credit notes.

**Tax is computed once per category on the summed taxable amount**, not per line and then added up. Three lines of AED 10.10 at 5% give 153 fils rounded per line, and 152 fils summed first. 152 is what reconciles against the tax breakdown and the UBL document totals; 153 fails validation downstream.

## Not verified against the official profile

Three values in `pint-ae.ts` are marked `TODO(spec)` and carry placeholders that are shaped correctly but unconfirmed: the specification identifier, the business process identifier, and the placement of the invoice transaction type code. There is also deliberately no TRN check-digit algorithm, because the FTA publishes none and an invented checksum would reject valid TRNs.

This package generates structurally correct UBL. It is **not** certified against the official UAE profile, and it is not tax advice. See the [main README](https://github.com/Chason2007/qayd#before-you-call-this-compliant--read-this) for the full disclosure.

## API

| Module       | Exports                                                                                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `money`      | `roundHalfAwayFromZero`, `parseAedToFils`, `parseAedToUnitPrice`, `lineAmountFils`, `applyRateFils`, `filsToDecimalString`, `unitPriceToDecimalString`, `formatAed` |
| `trn`        | `validateTrn`, `isValidTrn`, `tinFromTrn`, `formatTrn`, `normaliseTrn`, `UAE_ELECTRONIC_ID_SCHEME`                                                                  |
| `types`      | `parseInvoice`, `safeParseInvoice`, `Invoice`, `ParsedInvoice`, `TAX_CATEGORY_CODES`, `INVOICE_TYPE_CODES`, `TRANSACTION_FLAGS`                                     |
| `vat`        | `computeTotals`, `InvoiceTotals`, `TaxSubtotal`                                                                                                                     |
| `compliance` | `checkCompliance`, `isCompliant`, `Finding`, `Severity`                                                                                                             |
| `pint-ae`    | `toPintAeXml`, `transactionTypeCode`, `escapeXml`                                                                                                                   |
| `validate`   | `ValidationError`, `ValidationIssue`, `SafeParseResult`                                                                                                             |
