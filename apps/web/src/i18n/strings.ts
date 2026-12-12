/**
 * Bilingual strings.
 *
 * A UAE tax invoice is routinely issued in Arabic and English side by side.
 * Keeping the two in one object, keyed identically, means a missing
 * translation is a TypeScript error rather than something a user discovers.
 */

export type Locale = "en" | "ar";

export const LOCALES: Locale[] = ["en", "ar"];

export function dir(locale: Locale): "ltr" | "rtl" {
  return locale === "ar" ? "rtl" : "ltr";
}

export const strings = {
  en: {
    appTitle: "Qayd",
    appSubtitle: "UAE tax invoices that reconcile",
    taxInvoice: "Tax Invoice",
    simplifiedTaxInvoice: "Simplified Tax Invoice",
    creditNote: "Tax Credit Note",

    // Form sections
    invoiceDetails: "Invoice details",
    seller: "Supplier",
    buyer: "Recipient",
    lines: "Line items",
    compliance: "Compliance",

    // Fields
    invoiceNumber: "Invoice number",
    issueDate: "Date of issue",
    supplyDate: "Date of supply",
    paymentDueDate: "Payment due",
    currency: "Currency",
    exchangeRate: "Exchange rate to AED",
    name: "Name",
    trn: "TRN",
    legalId: "Trade licence",
    addressLine1: "Address",
    city: "City",
    emirate: "Emirate",
    country: "Country",
    description: "Description",
    quantity: "Qty",
    unitPrice: "Unit price",
    discount: "Discount",
    taxCategory: "Tax category",
    taxRate: "Rate",
    amount: "Amount",

    // Totals
    subtotal: "Subtotal (excl. VAT)",
    vat: "VAT",
    total: "Total (incl. VAT)",
    amountDue: "Amount due",
    taxInAed: "Tax in AED",

    // Actions
    addLine: "Add line",
    removeLine: "Remove",
    downloadXml: "Download PINT AE XML",
    print: "Print / Save as PDF",
    loadSample: "Load sample",

    // Compliance panel
    compliant: "No issues found",
    errorsFound: "issue(s) must be fixed",
    warningsFound: "warning(s)",
    reverseChargeStatement: "Reverse charge",

    // Notes
    trnFormatNote:
      "15 digits. Format is checked; the FTA publishes no checksum.",
    notAdvice: "This tool checks formatting, not your tax position.",
  },
  ar: {
    // The product name stays in Latin script in both locales: an Arabic-script
    // wordmark is a branding decision, not a translation one.
    appTitle: "Qayd",
    appSubtitle: "فواتير ضريبية إماراتية مطابقة ومتوازنة",
    taxInvoice: "فاتورة ضريبية",
    simplifiedTaxInvoice: "فاتورة ضريبية مبسطة",
    creditNote: "إشعار دائن ضريبي",

    invoiceDetails: "بيانات الفاتورة",
    seller: "المورّد",
    buyer: "المستلم",
    lines: "بنود الفاتورة",
    compliance: "المطابقة",

    invoiceNumber: "رقم الفاتورة",
    issueDate: "تاريخ الإصدار",
    supplyDate: "تاريخ التوريد",
    paymentDueDate: "تاريخ الاستحقاق",
    currency: "العملة",
    exchangeRate: "سعر الصرف إلى الدرهم",
    name: "الاسم",
    trn: "رقم التسجيل الضريبي",
    legalId: "الرخصة التجارية",
    addressLine1: "العنوان",
    city: "المدينة",
    emirate: "الإمارة",
    country: "الدولة",
    description: "الوصف",
    quantity: "الكمية",
    unitPrice: "سعر الوحدة",
    discount: "الخصم",
    taxCategory: "الفئة الضريبية",
    taxRate: "النسبة",
    amount: "المبلغ",

    subtotal: "المجموع قبل الضريبة",
    vat: "ضريبة القيمة المضافة",
    total: "المجموع مع الضريبة",
    amountDue: "المبلغ المستحق",
    taxInAed: "الضريبة بالدرهم",

    addLine: "إضافة بند",
    removeLine: "حذف",
    downloadXml: "تنزيل ملف PINT AE",
    print: "طباعة / حفظ PDF",
    loadSample: "تحميل نموذج",

    compliant: "لا توجد ملاحظات",
    errorsFound: "ملاحظة يجب تصحيحها",
    warningsFound: "تنبيه",
    reverseChargeStatement: "الاحتساب العكسي",

    trnFormatNote: "15 رقماً. يتم التحقق من الصيغة فقط.",
    notAdvice: "تتحقق هذه الأداة من الصيغة وليس من موقفك الضريبي.",
  },
} as const satisfies Record<Locale, Record<string, string>>;

export type StringKey = keyof (typeof strings)["en"];

export function t(locale: Locale, key: StringKey): string {
  return strings[locale][key];
}
