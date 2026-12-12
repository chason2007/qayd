"use client";

import {
  filsToDecimalString,
  formatAed,
  formatTrn,
  unitPriceToDecimalString,
  type InvoiceTotals,
  type ParsedInvoice,
} from "@qayd/core";
import { dir, t, type Locale } from "@/i18n/strings";

/**
 * The human-readable invoice.
 *
 * This is also the PDF: the print stylesheet in globals.css turns this
 * element into an A4 page, and the browser's own text shaper handles Arabic
 * correctly — which is more than most JS PDF libraries manage.
 *
 * Note there is no QR code. The UAE specification does not use one, unlike
 * Saudi Arabia's ZATCA regime, so adding one would be cargo-culting.
 */
export function InvoicePreview({
  invoice,
  totals,
  locale,
}: {
  invoice: ParsedInvoice;
  totals: InvoiceTotals;
  locale: Locale;
}) {
  const bilingual = (en: string, ar?: string) =>
    locale === "ar" && ar ? ar : en;

  const title = invoice.simplified
    ? t(locale, "simplifiedTaxInvoice")
    : invoice.invoiceTypeCode === "381"
      ? t(locale, "creditNote")
      : t(locale, "taxInvoice");

  return (
    <article
      className="invoice-sheet mx-auto max-w-[800px] rounded-lg border border-[var(--line)] bg-white p-10 shadow-sm"
      dir={dir(locale)}
      lang={locale}
    >
      {/* Article 59(1)(a): the words "Tax Invoice" clearly displayed. */}
      <header className="mb-8 flex items-start justify-between gap-6 border-b border-[var(--line)] pb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {invoice.invoiceNumber || "—"}
          </p>
        </div>
        <dl className="text-end text-sm">
          <div className="flex justify-end gap-3">
            <dt className="text-[var(--muted)]">{t(locale, "issueDate")}</dt>
            <dd className="font-medium">{invoice.issueDate}</dd>
          </div>
          {/* Article 59(1)(f): date of supply, where it differs. */}
          {invoice.supplyDate !== invoice.issueDate && (
            <div className="mt-1 flex justify-end gap-3">
              <dt className="text-[var(--muted)]">{t(locale, "supplyDate")}</dt>
              <dd className="font-medium">{invoice.supplyDate}</dd>
            </div>
          )}
          {invoice.paymentDueDate && (
            <div className="mt-1 flex justify-end gap-3">
              <dt className="text-[var(--muted)]">
                {t(locale, "paymentDueDate")}
              </dt>
              <dd className="font-medium">{invoice.paymentDueDate}</dd>
            </div>
          )}
        </dl>
      </header>

      {/* Parties */}
      <div className="mb-8 grid grid-cols-2 gap-8 text-sm">
        <section>
          <h2 className="field-label">{t(locale, "seller")}</h2>
          <p className="font-semibold">
            {bilingual(invoice.seller.name, invoice.seller.nameAr) || "—"}
          </p>
          <p className="text-[var(--muted)]">{invoice.seller.address.line1}</p>
          <p className="text-[var(--muted)]">
            {invoice.seller.address.city}
            {invoice.seller.address.countrySubdivision &&
            invoice.seller.address.countrySubdivision !==
              invoice.seller.address.city
              ? `, ${invoice.seller.address.countrySubdivision}`
              : ""}
          </p>
          {/* Article 59(1)(b): supplier TRN. */}
          {invoice.seller.trn && (
            <p className="mt-1 font-medium">
              {t(locale, "trn")}: {formatTrn(invoice.seller.trn)}
            </p>
          )}
        </section>

        {/* A simplified invoice carries no recipient details. */}
        {!invoice.simplified && invoice.buyer && (
          <section>
            <h2 className="field-label">{t(locale, "buyer")}</h2>
            <p className="font-semibold">
              {bilingual(invoice.buyer.name, invoice.buyer.nameAr) || "—"}
            </p>
            <p className="text-[var(--muted)]">{invoice.buyer.address.line1}</p>
            <p className="text-[var(--muted)]">
              {invoice.buyer.address.city}
              {invoice.buyer.address.countrySubdivision &&
              invoice.buyer.address.countrySubdivision !==
                invoice.buyer.address.city
                ? `, ${invoice.buyer.address.countrySubdivision}`
                : ""}
            </p>
            {invoice.buyer.trn && (
              <p className="mt-1 font-medium">
                {t(locale, "trn")}: {formatTrn(invoice.buyer.trn)}
              </p>
            )}
          </section>
        )}
      </div>

      {/* Lines. A simplified invoice may omit the per-line breakdown; this
          keeps it, which is permitted — the rule is a floor, not a ceiling. */}
      <table className="mb-6 w-full text-sm">
        <thead>
          <tr className="border-b border-[var(--line)] text-start">
            <th className="field-label py-2 text-start">
              {t(locale, "description")}
            </th>
            <th className="field-label py-2 text-end">
              {t(locale, "quantity")}
            </th>
            <th className="field-label py-2 text-end">
              {t(locale, "unitPrice")}
            </th>
            <th className="field-label py-2 text-end">
              {t(locale, "taxRate")}
            </th>
            <th className="field-label py-2 text-end">{t(locale, "amount")}</th>
          </tr>
        </thead>
        <tbody>
          {invoice.lines.map((line, index) => {
            const lineTotal = totals.lines[index];
            return (
              <tr
                key={line.id}
                className="page-break-avoid border-b border-[var(--line)]/60"
              >
                <td className="py-2.5">
                  <span className="font-medium">
                    {bilingual(line.name, line.nameAr) || "—"}
                  </span>
                  {line.description && (
                    <span className="block text-xs text-[var(--muted)]">
                      {bilingual(line.description, line.descriptionAr)}
                    </span>
                  )}
                  {/* Article 59(1)(i): the amount of any discount offered. */}
                  {line.discountFils !== 0 && (
                    <span className="block text-xs text-[var(--accent)]">
                      {t(locale, "discount")}:{" "}
                      {formatAed(line.discountFils, locale)}
                    </span>
                  )}
                </td>
                <td className="py-2.5 text-end tabular-nums">
                  {line.quantity}
                </td>
                <td className="py-2.5 text-end tabular-nums">
                  {unitPriceToDecimalString(line.unitPrice)}
                </td>
                <td className="py-2.5 text-end tabular-nums">
                  {line.taxCategoryCode === "S"
                    ? `${line.taxRatePercent}%`
                    : line.taxCategoryCode}
                </td>
                <td className="py-2.5 text-end font-medium tabular-nums">
                  {lineTotal ? filsToDecimalString(lineTotal.netFils) : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* Totals, with one row per tax category so the breakdown reconciles. */}
      <div className="page-break-avoid mb-6 flex justify-end">
        <dl className="w-full max-w-xs space-y-1.5 text-sm">
          <div className="flex justify-between">
            <dt className="text-[var(--muted)]">{t(locale, "subtotal")}</dt>
            <dd className="tabular-nums">
              {filsToDecimalString(totals.taxExclusiveFils)}
            </dd>
          </div>

          {totals.taxSubtotals.map((subtotal) => (
            <div
              key={`${subtotal.categoryCode}-${subtotal.ratePercent}`}
              className="flex justify-between text-[var(--muted)]"
            >
              <dt>
                {t(locale, "vat")} {subtotal.categoryCode}
                {subtotal.categoryCode === "S"
                  ? ` ${subtotal.ratePercent}%`
                  : ""}{" "}
                <span className="text-xs">
                  ({filsToDecimalString(subtotal.taxableFils)})
                </span>
              </dt>
              <dd className="tabular-nums">
                {filsToDecimalString(subtotal.taxFils)}
              </dd>
            </div>
          ))}

          <div className="flex justify-between border-t border-[var(--line)] pt-2 text-base font-semibold">
            <dt>{t(locale, "total")}</dt>
            <dd className="tabular-nums">
              {invoice.currencyCode}{" "}
              {filsToDecimalString(totals.taxInclusiveFils)}
            </dd>
          </div>

          {/* Article 59(1)(k): tax in AED plus the rate applied, where the
              invoice is in a foreign currency. */}
          {totals.aed && (
            <div className="mt-2 border-t border-[var(--line)] pt-2 text-xs text-[var(--muted)]">
              <div className="flex justify-between">
                <dt>{t(locale, "taxInAed")}</dt>
                <dd className="tabular-nums">
                  AED {filsToDecimalString(totals.aed.taxTotalFils)}
                </dd>
              </div>
              <div className="mt-0.5 flex justify-between">
                <dt>{t(locale, "exchangeRate")}</dt>
                <dd className="tabular-nums">
                  {totals.aed.exchangeRate} ({invoice.supplyDate})
                </dd>
              </div>
            </div>
          )}
        </dl>
      </div>

      {/* Article 59(1)(l): reverse-charge statement. */}
      {invoice.reverseCharge && invoice.reverseChargeNote && (
        <p className="page-break-avoid mb-4 rounded border border-[var(--line)] bg-[#f6f8fa] p-3 text-xs">
          <span className="font-semibold">
            {t(locale, "reverseChargeStatement")}:
          </span>{" "}
          {invoice.reverseChargeNote}
        </p>
      )}

      {(invoice.paymentTerms || invoice.notes) && (
        <footer className="page-break-avoid border-t border-[var(--line)] pt-4 text-xs text-[var(--muted)]">
          {invoice.paymentTerms && <p>{invoice.paymentTerms}</p>}
          {invoice.notes && <p className="mt-1">{invoice.notes}</p>}
        </footer>
      )}
    </article>
  );
}
