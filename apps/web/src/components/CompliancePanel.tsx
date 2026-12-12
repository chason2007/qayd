"use client";

import type { Finding } from "@qayd/core";
import { t, type Locale } from "@/i18n/strings";

/**
 * The compliance panel.
 *
 * The point of difference versus a template: every finding names the
 * provision it comes from, so a user can go and read the rule rather than
 * taking the tool's word for it.
 */
export function CompliancePanel({
  findings,
  locale,
}: {
  findings: Finding[];
  locale: Locale;
}) {
  const errors = findings.filter((f) => f.severity === "error");
  const warnings = findings.filter((f) => f.severity === "warning");

  return (
    <section className="rounded-lg border border-[var(--line)] bg-white p-4">
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
        {t(locale, "compliance")}
      </h2>

      {findings.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-[var(--accent)]">
          <span aria-hidden>✓</span>
          {t(locale, "compliant")}
        </p>
      ) : (
        <>
          <p className="mb-3 text-sm">
            {errors.length > 0 && (
              <span className="font-semibold text-[var(--error)]">
                {errors.length} {t(locale, "errorsFound")}
              </span>
            )}
            {errors.length > 0 && warnings.length > 0 && (
              <span className="text-[var(--muted)]"> · </span>
            )}
            {warnings.length > 0 && (
              <span className="text-[var(--warn)]">
                {warnings.length} {t(locale, "warningsFound")}
              </span>
            )}
          </p>

          <ul className="space-y-2">
            {[...errors, ...warnings].map((finding) => (
              <li
                key={`${finding.code}-${finding.field ?? ""}`}
                className="border-s-2 ps-3 text-sm"
                style={{
                  borderInlineStartColor:
                    finding.severity === "error"
                      ? "var(--error)"
                      : "var(--warn)",
                }}
              >
                <p>{finding.message}</p>
                <p className="mt-0.5 text-xs text-[var(--muted)]">
                  {finding.rule}
                  {finding.field ? ` · ${finding.field}` : ""}
                </p>
              </li>
            ))}
          </ul>
        </>
      )}

      <p className="mt-4 border-t border-[var(--line)] pt-3 text-xs text-[var(--muted)]">
        {t(locale, "notAdvice")}
      </p>
    </section>
  );
}
