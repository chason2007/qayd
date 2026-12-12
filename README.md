# Qayd

**UAE tax invoices that reconcile.**

Qayd generates **UAE tax invoices** that satisfy Article 59 of the VAT Executive Regulation, and emits the structured **PINT AE (UBL 2.1) XML** that the UAE's mandatory **e-invoicing** system exchanges over the Peppol network. Bilingual Arabic/English. No floating-point money anywhere. Every compliance finding cites the provision it comes from.

_Qayd_ (قيد) is the Arabic accounting term for a journal entry — the record that has to balance.

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # all workspaces
npm run typecheck
npm run lint
```

> The first `npm run dev` or `npm run build` needs network access, because `next/font` downloads and self-hosts Inter and Noto Sans Arabic at build time. After that it is cached.

---

## Why this project, and why now

The UAE is moving every business off PDF invoices and onto a government-monitored structured e-invoicing system. The timeline, from the Ministry of Finance under Ministerial Decisions No. 243 and 244 of 2025:

| Phase             | Who                          | Appoint an ASP by | Go live            |
| ----------------- | ---------------------------- | ----------------- | ------------------ |
| Pilot / voluntary | Anyone                       | —                 | **1 July 2026**    |
| Phase 1           | Revenue ≥ AED 50 million     | 30 October 2026   | **1 January 2027** |
| Phase 2           | All other businesses         | 31 March 2027     | **1 July 2027**    |
| B2G               | In-scope government entities | 31 March 2027     | 1 October 2027     |

Two things follow from that, and they shape the whole design.

**First, the XML is the invoice.** A PDF emailed to a customer has no compliance value once a business is in scope. So `packages/core/src/pint-ae.ts` is the heart of this repo and the print stylesheet is a courtesy. Most invoice tools are built the other way round.

**Second, the small businesses this tool serves are in Phase 2.** They go live 1 July 2027 and most of them have not started. That is the gap.

Technical shape of the regime, worth knowing before you read the code:

- Model: **DCTCE** (Decentralized Continuous Transaction Control and Exchange), a Peppol-based **5-corner** model.
- Format: **PINT AE**, the UAE profile of the Peppol International Invoice, in UBL 2.1 XML.
- Transport: the Peppol network, through MoF-**Accredited Service Providers** (ASPs) only.
- Participant ID: scheme `0235` + the 10-digit TIN.
- **No QR code.** Unlike Saudi Arabia's ZATCA regime, the UAE specification does not use one. Don't add one.
- E-invoicing applies to any person conducting business in the UAE **regardless of VAT registration status**, unless specifically excluded.

---

## What it does

- **Full and simplified tax invoices.** Knows that a simplified invoice is only available where the recipient is not VAT-registered, or is registered and the consideration is AED 10,000 or less — and that it must be issued on the date of supply itself.
- **Credit notes** (type 381), with amounts staying negative all the way through.
- **Mixed tax categories** on one invoice: standard 5%, zero-rated, exempt, out of scope — each with its own subtotal line, because the breakdown has to reconcile.
- **Foreign-currency invoices**, restating tax in AED at the Central Bank rate _for the date of supply_, with the rate shown.
- **Reverse charge**, suppressing the tax and requiring the statement.
- **Line discounts**, emitted as a UBL `AllowanceCharge`.
- **Sub-fils unit prices** (AED 0.0375 per square centimetre), kept at 4 decimal places and only collapsed to whole fils at the line amount.
- **A compliance panel** that names the rule: _"Regulation Art. 59(5)(b)"_, not _"invalid"_.
- **Arabic/English side by side**, with RTL handled by CSS logical properties rather than a mirrored stylesheet.

---

## Layout

An npm workspaces monorepo. Three packages, and the dependency arrows only ever point inwards towards `core`.

```
packages/core        @qayd/core — the rules. Pure TypeScript, zero runtime deps.
  src/money.ts       integer-fils arithmetic, parsing, formatting
  src/trn.ts         TRN validation, TIN derivation, Peppol scheme 0235
  src/validate.ts    the small hand-written validator types.ts is built on
  src/types.ts       the domain model: Article 59 particulars + MoF fields
  src/vat.ts         totals, with per-category tax grouping
  src/compliance.ts  the rule checker — every finding cites its provision
  src/pint-ae.ts     UBL 2.1 / PINT AE serializer
  src/core.test.ts   55 tests

apps/web             @qayd/web — Next.js 15 App Router, React 19, Tailwind
  src/app/           routes, layout, print stylesheet
  src/components/    the editor, the preview, the compliance panel
  src/i18n/strings.ts  bilingual strings, typed so a gap is a compile error
```

`apps/api` — Express 5 + Prisma + MySQL — lands in the next phase, and will depend on `@qayd/core` for exactly the same reasons the web app does.

### `packages/core` has no runtime dependencies

Not "few". None. It is published as a standalone package, so installing the UAE invoice rules does not drag a validation library, a peer version constraint or a bundle cost along with them. The schema validation it needs is a few hundred lines in `validate.ts`, hand-written and narrow on purpose.

The constraint is enforced by the compiler rather than by discipline: `packages/core/tsconfig.json` sets `"lib": ["ES2022"]` with **no `dom`**, so a stray `document` or `window` is a build error, not a surprise for whoever installs the package.

The rules are the valuable part; a form is a form. It also means the rules are testable without rendering anything, which is why there are 55 tests and not 5.

### No float ever holds money

Every monetary amount in this codebase is an **integer number of fils** (1 AED = 100 fils). Unit prices are integers in 1/10,000 AED, to allow 4 decimal places, and collapse to whole fils once multiplied by quantity.

`0.1 + 0.2 !== 0.3` in IEEE 754. On an invoice that is a rounding complaint from a client; across a VAT return it is a reconciliation failure. There is a test that pins this.

Rounding is **half away from zero**, not `Math.round`. Article 61 permits rounding tax to the nearest fils using standard mathematical rounding, and `Math.round(-0.5)` is `-0` — wrong on a credit note. `money.ts` handles the sign explicitly, and there is a test for it.

### Tax is grouped before it is taxed

The non-obvious one. Tax is computed **once per tax category on the summed taxable amount**, not per line and then added up.

Three lines of AED 10.10 at 5% are 0.505 fils of tax each:

- round per line → 51 + 51 + 51 = **153 fils**
- sum first, then tax → 5% of 3030 = 151.5 → **152 fils**

152 is the figure that agrees with the tax breakdown an auditor reads and with the UBL document totals. Get this wrong and the XML fails validation at the ASP. `vat.ts` does it the second way, and the test asserts both numbers so the difference is visible.

### The PDF comes from the browser, on purpose

Printing the preview with a `@media print` stylesheet, rather than generating a PDF in JavaScript.

Arabic needs contextual glyph shaping and bidirectional reordering. Most JS PDF libraries do neither, so an Arabic invoice comes out as disconnected letters in reverse order. The browser already contains a correct text shaper. Using it is the right call, not the lazy one.

---

## Before you call this compliant — read this

Three values in `pint-ae.ts` are marked `TODO(spec)` and carry **placeholders that are shaped correctly but not confirmed**:

1. `SPECIFICATION_IDENTIFIER` — the PINT AE customization ID
2. `BUSINESS_PROCESS_IDENTIFIER` — the business process ID
3. The placement of the **invoice transaction type code** (the 1/0 flag string). The published MoF mandatory-field list names _eight_ conditions — Free Trade Zone, Deemed Supply, Margin Scheme, Summary Invoice, Continuous Supply, Disclosed Agent Billing, e-commerce, Exports — while describing the field as "a sequence of seven 1/0 flags". The document is internally inconsistent. This repo models the eight named flags and says so in a comment.

The permitted tax category code list is also marked `TODO(spec)`: `S`/`Z`/`E`/`O` are the standard UNCL5305 codes, but whether PINT AE requires a distinct reverse-charge code needs confirming.

**Get the real values from the PINT AE data dictionary published by the Ministry of Finance, fix them, then validate the output against the official schema and schematron.** Until then this generates structurally correct UBL that is **not yet verified against the official UAE profile** — and this README says so rather than pretending otherwise.

There is deliberately **no TRN check-digit algorithm**. The FTA does not publish one. Any checksum here would be invented, and an invented checksum rejects valid TRNs. Format validation only (15 digits), and the UI tells the user that.

This tool checks formatting. It is not tax advice, it does not determine your tax position, and the compliance findings encode one reading of the rules. Anyone relying on it for a real filing should check with a tax adviser.

### Permanently out of scope: transmitting over Peppol

Actually sending a document over the Peppol network requires accreditation as an MoF Accredited Service Provider — which among other things requires the solution to have been in operation for at least two years. Qayd generates the document; it does not deliver it, and it is not going to.

---

## Licence

MIT. See [LICENSE](./LICENSE).

---

## Sources

The rules encoded here come from:

- Federal Decree-Law No. 8 of 2017 on Value Added Tax — Article 67 (14-day issue deadline)
- Cabinet Decision No. 52 of 2017, the VAT Executive Regulation, as amended by **Cabinet Decision No. 100 of 2025** (effective 29 September 2025) — Article 59 (tax invoices), Article 60 (tax credit notes), Article 61 (rounding), Article 69 (currency conversion)
- Ministerial Decisions No. 243 and No. 244 of 2025 — scope, obligations and timeline of the Electronic Invoicing System
- Ministry of Finance, _UAE Electronic Invoice Mandatory Field Requirements_
- Ministry of Finance, _UAE Electronic Invoicing Guidelines_

Verify all of it against the current text on the FTA and MoF sites before relying on it. The Article 59 and 60 requirements changed in 2025 specifically to accommodate e-invoicing, and FTA administrative exceptions for not issuing tax invoices are no longer available to businesses in scope.
