"use client";

import {
  parseAedToFils,
  parseAedToUnitPrice,
  TAX_CATEGORY_CODES,
  unitPriceToDecimalString,
  filsToDecimalString,
  type Invoice,
  type InvoiceLine,
} from "@qayd/core";
import { t, type Locale } from "@/i18n/strings";

/**
 * The editor.
 *
 * Deliberately plain: this is the part you should rip out and rebuild. The
 * value in this project is src/core, which is tested and rule-citing; a form
 * is a form. Obvious next steps are listed in the README.
 *
 * One thing worth keeping: money inputs are strings in the DOM and integers
 * in state, converted at the boundary by parseAedToFils. Never hold a float.
 */

type Props = {
  invoice: Invoice;
  onChange: (next: Invoice) => void;
  locale: Locale;
};

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      {children}
    </label>
  );
}

/** A money input that keeps integer state and tolerates mid-typing junk. */
function MoneyInput({
  valueFils,
  onChangeFils,
  scale = "fils",
}: {
  valueFils: number;
  onChangeFils: (next: number) => void;
  scale?: "fils" | "unitPrice";
}) {
  const display =
    scale === "fils"
      ? filsToDecimalString(valueFils)
      : unitPriceToDecimalString(valueFils);

  return (
    <input
      className="field-input text-end tabular-nums"
      inputMode="decimal"
      defaultValue={display}
      onBlur={(event) => {
        try {
          const parsed =
            scale === "fils"
              ? parseAedToFils(event.target.value)
              : parseAedToUnitPrice(event.target.value);
          onChangeFils(parsed);
          event.target.value =
            scale === "fils"
              ? filsToDecimalString(parsed)
              : unitPriceToDecimalString(parsed);
        } catch {
          // Unparseable: snap back to the last good value rather than
          // writing NaN into state.
          event.target.value = display;
        }
      }}
    />
  );
}

export function InvoiceForm({ invoice, onChange, locale }: Props) {
  const set = <K extends keyof Invoice>(key: K, value: Invoice[K]) =>
    onChange({ ...invoice, [key]: value });

  const setLine = (index: number, patch: Partial<InvoiceLine>) => {
    const lines = [...(invoice.lines ?? [])];
    const current = lines[index];
    if (!current) return;
    lines[index] = { ...current, ...patch };
    onChange({ ...invoice, lines });
  };

  const addLine = () => {
    const lines = [...(invoice.lines ?? [])];
    lines.push({
      id: String(lines.length + 1),
      name: "",
      quantity: 1,
      unitPrice: 0,
      taxCategoryCode: "S",
      taxRatePercent: 5,
    });
    onChange({ ...invoice, lines });
  };

  const removeLine = (index: number) => {
    const lines = (invoice.lines ?? []).filter((_, i) => i !== index);
    onChange({ ...invoice, lines: lines.length > 0 ? lines : invoice.lines });
  };

  return (
    <div className="space-y-5">
      {/* Invoice details */}
      <section className="rounded-lg border border-[var(--line)] bg-white p-4">
        <h2 className="field-label mb-3">{t(locale, "invoiceDetails")}</h2>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t(locale, "invoiceNumber")}>
            <input
              className="field-input"
              value={invoice.invoiceNumber ?? ""}
              onChange={(e) => set("invoiceNumber", e.target.value)}
            />
          </Field>
          <Field label={t(locale, "currency")}>
            <input
              className="field-input uppercase"
              maxLength={3}
              value={invoice.currencyCode ?? "AED"}
              onChange={(e) =>
                set("currencyCode", e.target.value.toUpperCase())
              }
            />
          </Field>
          <Field label={t(locale, "issueDate")}>
            <input
              type="date"
              className="field-input"
              value={invoice.issueDate ?? ""}
              onChange={(e) => set("issueDate", e.target.value)}
            />
          </Field>
          <Field label={t(locale, "supplyDate")}>
            <input
              type="date"
              className="field-input"
              value={invoice.supplyDate ?? ""}
              onChange={(e) => set("supplyDate", e.target.value)}
            />
          </Field>
          <Field label={t(locale, "paymentDueDate")}>
            <input
              type="date"
              className="field-input"
              value={invoice.paymentDueDate ?? ""}
              onChange={(e) => set("paymentDueDate", e.target.value)}
            />
          </Field>
          {invoice.currencyCode !== "AED" && (
            <Field label={t(locale, "exchangeRate")}>
              <input
                className="field-input text-end tabular-nums"
                inputMode="decimal"
                value={invoice.exchangeRateToAed ?? ""}
                onChange={(e) =>
                  set("exchangeRateToAed", Number(e.target.value) || undefined)
                }
              />
            </Field>
          )}
        </div>

        <div className="mt-3 flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={invoice.simplified ?? false}
              onChange={(e) => set("simplified", e.target.checked)}
            />
            Simplified invoice
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={invoice.reverseCharge ?? false}
              onChange={(e) => set("reverseCharge", e.target.checked)}
            />
            Reverse charge
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={invoice.invoiceTypeCode === "381"}
              onChange={(e) =>
                set("invoiceTypeCode", e.target.checked ? "381" : "380")
              }
            />
            Credit note
          </label>
        </div>

        {invoice.reverseCharge && (
          <div className="mt-3">
            <Field label="Reverse charge statement">
              <input
                className="field-input"
                placeholder="Reverse charge applies under Article ... of Federal Decree-Law No. 8 of 2017."
                value={invoice.reverseChargeNote ?? ""}
                onChange={(e) => set("reverseChargeNote", e.target.value)}
              />
            </Field>
          </div>
        )}
      </section>

      {/* Parties */}
      {(["seller", "buyer"] as const).map((role) => {
        const party = invoice[role];
        if (role === "buyer" && !party) return null;
        if (!party) return null;

        const update = (patch: Partial<typeof party>) =>
          onChange({ ...invoice, [role]: { ...party, ...patch } });
        const updateAddress = (patch: Partial<typeof party.address>) =>
          onChange({
            ...invoice,
            [role]: { ...party, address: { ...party.address, ...patch } },
          });

        return (
          <section
            key={role}
            className="rounded-lg border border-[var(--line)] bg-white p-4"
          >
            <h2 className="field-label mb-3">{t(locale, role)}</h2>
            <div className="grid grid-cols-2 gap-3">
              <Field label={`${t(locale, "name")} (EN)`}>
                <input
                  className="field-input"
                  value={party.name ?? ""}
                  onChange={(e) => update({ name: e.target.value })}
                />
              </Field>
              <Field label={`${t(locale, "name")} (AR)`}>
                <input
                  className="field-input"
                  dir="rtl"
                  value={party.nameAr ?? ""}
                  onChange={(e) => update({ nameAr: e.target.value })}
                />
              </Field>
              <Field label={t(locale, "trn")}>
                <input
                  className="field-input tabular-nums"
                  inputMode="numeric"
                  maxLength={19}
                  placeholder="15 digits"
                  value={party.trn ?? ""}
                  onChange={(e) => update({ trn: e.target.value })}
                />
              </Field>
              <Field label={t(locale, "legalId")}>
                <input
                  className="field-input"
                  value={party.legalId ?? ""}
                  onChange={(e) => update({ legalId: e.target.value })}
                />
              </Field>
              <div className="col-span-2">
                <Field label={t(locale, "addressLine1")}>
                  <input
                    className="field-input"
                    value={party.address.line1 ?? ""}
                    onChange={(e) => updateAddress({ line1: e.target.value })}
                  />
                </Field>
              </div>
              <Field label={t(locale, "city")}>
                <input
                  className="field-input"
                  value={party.address.city ?? ""}
                  onChange={(e) => updateAddress({ city: e.target.value })}
                />
              </Field>
              <Field label={t(locale, "emirate")}>
                <input
                  className="field-input"
                  value={party.address.countrySubdivision ?? ""}
                  onChange={(e) =>
                    updateAddress({ countrySubdivision: e.target.value })
                  }
                />
              </Field>
            </div>
            {role === "seller" && (
              <p className="mt-2 text-xs text-[var(--muted)]">
                {t(locale, "trnFormatNote")}
              </p>
            )}
          </section>
        );
      })}

      {/* Lines */}
      <section className="rounded-lg border border-[var(--line)] bg-white p-4">
        <h2 className="field-label mb-3">{t(locale, "lines")}</h2>
        <div className="space-y-4">
          {(invoice.lines ?? []).map((line, index) => (
            <div
              key={index}
              className="rounded border border-[var(--line)] p-3"
            >
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--muted)]">
                  #{line.id}
                </span>
                {(invoice.lines ?? []).length > 1 && (
                  <button
                    type="button"
                    className="text-xs text-[var(--error)] hover:underline"
                    onClick={() => removeLine(index)}
                  >
                    {t(locale, "removeLine")}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field label={`${t(locale, "description")} (EN)`}>
                  <input
                    className="field-input"
                    value={line.name ?? ""}
                    onChange={(e) => setLine(index, { name: e.target.value })}
                  />
                </Field>
                <Field label={`${t(locale, "description")} (AR)`}>
                  <input
                    className="field-input"
                    dir="rtl"
                    value={line.nameAr ?? ""}
                    onChange={(e) => setLine(index, { nameAr: e.target.value })}
                  />
                </Field>
                <Field label={t(locale, "quantity")}>
                  <input
                    className="field-input text-end tabular-nums"
                    inputMode="decimal"
                    value={line.quantity ?? 0}
                    onChange={(e) =>
                      setLine(index, { quantity: Number(e.target.value) || 0 })
                    }
                  />
                </Field>
                <Field label={t(locale, "unitPrice")}>
                  <MoneyInput
                    scale="unitPrice"
                    valueFils={line.unitPrice ?? 0}
                    onChangeFils={(unitPrice) => setLine(index, { unitPrice })}
                  />
                </Field>
                <Field label={t(locale, "discount")}>
                  <MoneyInput
                    valueFils={line.discountFils ?? 0}
                    onChangeFils={(discountFils) =>
                      setLine(index, { discountFils })
                    }
                  />
                </Field>
                <Field label={t(locale, "taxCategory")}>
                  <select
                    className="field-input"
                    value={line.taxCategoryCode ?? "S"}
                    onChange={(e) => {
                      const code = e.target
                        .value as (typeof TAX_CATEGORY_CODES)[number];
                      // Keep the rate consistent with the category, so the
                      // compliance checker does not have to complain.
                      setLine(index, {
                        taxCategoryCode: code,
                        taxRatePercent: code === "S" ? 5 : 0,
                      });
                    }}
                  >
                    <option value="S">S — Standard 5%</option>
                    <option value="Z">Z — Zero rated</option>
                    <option value="E">E — Exempt</option>
                    <option value="O">O — Out of scope</option>
                  </select>
                </Field>
              </div>
            </div>
          ))}
        </div>

        <button
          type="button"
          className="mt-3 rounded border border-[var(--accent)] px-3 py-1.5 text-sm font-medium text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white"
          onClick={addLine}
        >
          + {t(locale, "addLine")}
        </button>
      </section>
    </div>
  );
}
