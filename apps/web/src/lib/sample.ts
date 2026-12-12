import type { Invoice } from "@qayd/core";

/**
 * A sample invoice that exercises the interesting paths: a standard-rated
 * line, a zero-rated export line, a line discount, a sub-fils unit price,
 * and Arabic item names.
 */
export const sampleInvoice: Invoice = {
  invoiceNumber: "INV-2026-0042",
  invoiceTypeCode: "380",
  issueDate: "2026-12-12",
  supplyDate: "2026-12-10",
  paymentDueDate: "2027-01-11",
  currencyCode: "AED",
  simplified: false,
  seller: {
    name: "Al Noor Trading & Contracting LLC",
    nameAr: "شركة النور للتجارة والمقاولات ذ.م.م",
    trn: "100123456789003",
    legalId: "CN-1234567",
    legalIdType: "TL",
    address: {
      line1: "Office 1203, Burjuman Business Tower",
      city: "Dubai",
      countrySubdivision: "Dubai",
      countryCode: "AE",
    },
  },
  buyer: {
    name: "Gulf Interiors FZE",
    nameAr: "الخليج للتصميم الداخلي",
    trn: "100987654321003",
    address: {
      line1: "Warehouse 7, Jebel Ali Free Zone",
      city: "Dubai",
      countrySubdivision: "Dubai",
      countryCode: "AE",
    },
  },
  lines: [
    {
      id: "1",
      name: "Interior design consultancy",
      nameAr: "خدمات استشارات التصميم الداخلي",
      description: "Phase 2 — detailed drawings and specification",
      quantity: 40,
      unitCode: "HUR",
      unitPrice: 350 * 10_000,
      taxCategoryCode: "S",
      taxRatePercent: 5,
    },
    {
      id: "2",
      name: "Site supervision",
      nameAr: "الإشراف على الموقع",
      quantity: 12,
      unitCode: "DAY",
      unitPrice: 1_200 * 10_000,
      discountFils: 150_000, // AED 1,500 goodwill discount
      taxCategoryCode: "S",
      taxRatePercent: 5,
    },
    {
      id: "3",
      name: "Material samples exported to KSA",
      nameAr: "عينات مواد مصدّرة إلى السعودية",
      quantity: 1,
      unitPrice: 2_400 * 10_000,
      taxCategoryCode: "Z",
      taxRatePercent: 0,
    },
    {
      id: "4",
      name: "Large-format printing",
      nameAr: "طباعة بمقاس كبير",
      description: "Per square centimetre",
      quantity: 18_500,
      unitCode: "CMK",
      unitPrice: 375, // AED 0.0375 — a sub-fils unit price
      taxCategoryCode: "S",
      taxRatePercent: 5,
    },
  ],
  transactionFlags: {
    exports: true,
  },
  paymentMeansCode: "30",
  paymentTerms: "Net 30 days from date of invoice.",
  notes: "Project reference: GI-2026-TOWER-B",
};

/** An empty invoice to start from, dated today. */
export function blankInvoice(): Invoice {
  const today = new Date().toISOString().slice(0, 10);
  return {
    invoiceNumber: "",
    invoiceTypeCode: "380",
    issueDate: today,
    supplyDate: today,
    currencyCode: "AED",
    simplified: false,
    seller: {
      name: "",
      trn: "",
      address: {
        line1: "",
        city: "",
        countrySubdivision: "",
        countryCode: "AE",
      },
    },
    buyer: {
      name: "",
      trn: "",
      address: {
        line1: "",
        city: "",
        countrySubdivision: "",
        countryCode: "AE",
      },
    },
    lines: [
      {
        id: "1",
        name: "",
        quantity: 1,
        unitPrice: 0,
        taxCategoryCode: "S",
        taxRatePercent: 5,
      },
    ],
  };
}
