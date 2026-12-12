"use client";

import { useMemo, useState } from "react";
import {
  checkCompliance,
  computeTotals,
  invoiceSchema,
  toPintAeXml,
  type Finding,
  type Invoice,
  type ParsedInvoice,
} from "@qayd/core";
import { CompliancePanel } from "@/components/CompliancePanel";
import { InvoiceForm } from "@/components/InvoiceForm";
import { InvoicePreview } from "@/components/InvoicePreview";
import { blankInvoice, sampleInvoice } from "@/lib/sample";
import { dir, t, type Locale } from "@/i18n/strings";

export default function Page() {
  const [invoice, setInvoice] = useState<Invoice>(sampleInvoice);
  const [locale, setLocale] = useState<Locale>("en");

  /**
   * Parse on every edit. While the user is mid-typing the invoice is often
   * invalid, so we keep the last good parse to render from and surface the
   * schema errors alongside the compliance findings.
   */
  const { parsed, schemaFindings } = useMemo((): {
    parsed: ParsedInvoice | null;
    schemaFindings: Finding[];
  } => {
    const result = invoiceSchema.safeParse(invoice);
    if (result.success) {
      return { parsed: result.data, schemaFindings: [] };
    }
    return {
      parsed: null,
      schemaFindings: result.error.issues.map((issue) => ({
        severity: "error" as const,
        code: "SCHEMA",
        rule: "Required field",
        message: issue.message,
        field: issue.path.join("."),
      })),
    };
  }, [invoice]);

  const totals = useMemo(
    () => (parsed ? computeTotals(parsed) : null),
    [parsed],
  );

  const findings = useMemo(
    () => (parsed ? checkCompliance(parsed) : schemaFindings),
    [parsed, schemaFindings],
  );

  const downloadXml = () => {
    if (!parsed) return;
    const xml = toPintAeXml(parsed);
    const blob = new Blob([xml], { type: "application/xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${parsed.invoiceNumber || "invoice"}.xml`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="mx-auto max-w-[1400px] px-6 py-8" dir={dir(locale)}>
      <header className="no-print mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight">
            {t(locale, "appTitle")}
          </h1>
          <p className="text-sm text-[var(--muted)]">
            {t(locale, "appSubtitle")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded border border-[var(--line)] bg-white p-0.5">
            {(["en", "ar"] as const).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setLocale(code)}
                className={`rounded px-3 py-1 text-sm font-medium ${
                  locale === code
                    ? "bg-[var(--accent)] text-white"
                    : "text-[var(--muted)]"
                }`}
              >
                {code === "en" ? "English" : "العربية"}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="rounded border border-[var(--line)] bg-white px-3 py-1.5 text-sm"
            onClick={() => setInvoice(sampleInvoice)}
          >
            {t(locale, "loadSample")}
          </button>
          <button
            type="button"
            className="rounded border border-[var(--line)] bg-white px-3 py-1.5 text-sm"
            onClick={() => setInvoice(blankInvoice())}
          >
            Clear
          </button>
          <button
            type="button"
            className="rounded border border-[var(--line)] bg-white px-3 py-1.5 text-sm font-medium disabled:opacity-40"
            disabled={!parsed}
            onClick={downloadXml}
          >
            {t(locale, "downloadXml")}
          </button>
          <button
            type="button"
            className="rounded bg-[var(--accent)] px-3 py-1.5 text-sm font-medium text-white"
            onClick={() => window.print()}
          >
            {t(locale, "print")}
          </button>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <div className="no-print space-y-5">
          <CompliancePanel findings={findings} locale={locale} />
          <InvoiceForm
            invoice={invoice}
            onChange={setInvoice}
            locale={locale}
          />
        </div>

        <div>
          {parsed && totals ? (
            <InvoicePreview
              invoice={parsed}
              totals={totals}
              locale={locale}
            />
          ) : (
            <div className="rounded-lg border border-dashed border-[var(--line)] bg-white p-10 text-center text-sm text-[var(--muted)]">
              Fill in the required fields to see the invoice.
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
