import { hash } from "@node-rs/argon2";
import { PrismaClient, type Prisma } from "@prisma/client";
import {
  computeTotals,
  parseInvoice,
  type Invoice,
  type ParsedInvoice,
} from "@qayd/core";

/**
 * Seeds the demo account.
 *
 * A reviewer will not clone this repository, install MySQL and run
 * migrations to see whether the thing works. They will open the demo URL,
 * log in with the credentials in the README, and look. So this data is not
 * filler — it is the product demo, and each invoice is here to show
 * something specific:
 *
 *   1. a plain standard-rated invoice, so the ordinary case is visible;
 *   2. a mixed-category invoice with a line discount, which is where the
 *      per-category tax grouping becomes observable in the breakdown;
 *   3. a foreign-currency invoice, which exercises Article 59(1)(k) and the
 *      Article 69 rate-at-date-of-supply rule.
 *
 * Running it twice is safe: it deletes the demo user and everything cascading
 * from it before re-creating, so the demo can be reset without touching any
 * other account.
 */

const prisma = new PrismaClient();

const DEMO_EMAIL = "demo@qayd.app";

/**
 * Published in the README on purpose. This account exists to be logged into
 * by strangers, and there is nothing in it but invented invoices.
 */
const DEMO_PASSWORD = "qayd-demo-2026";

/* -------------------------------------------------------------------------- */
/* Argon2id parameters                                                        */
/* -------------------------------------------------------------------------- */

/**
 * OWASP's current recommendation for argon2id: 19 MiB of memory, 2 passes,
 * 1 degree of parallelism.
 *
 * Memory cost is what makes the hash expensive to attack on a GPU, which is
 * the attack that matters for a stolen password database. These parameters
 * are encoded into each stored hash, so raising them later does not
 * invalidate existing passwords.
 */
export const ARGON2_OPTIONS = {
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

/* -------------------------------------------------------------------------- */
/* The organisation and its customers                                         */
/* -------------------------------------------------------------------------- */

const ORGANISATION = {
  name: "Al Noor Trading & Contracting LLC",
  nameAr: "شركة النور للتجارة والمقاولات ذ.م.م",
  trn: "100123456789003",
  legalId: "CN-1234567",
  legalIdType: "TL",
  addressLine1: "Office 1203, Burjuman Business Tower",
  city: "Dubai",
  countrySubdivision: "Dubai",
  countryCode: "AE",
};

const CUSTOMERS = [
  {
    name: "Gulf Interiors FZE",
    nameAr: "الخليج للتصميم الداخلي",
    trn: "100987654321003",
    addressLine1: "Warehouse 7, Jebel Ali Free Zone",
    city: "Dubai",
    countrySubdivision: "Dubai",
    countryCode: "AE",
  },
  {
    // No TRN: not registered for VAT. The simplified-invoice rules turn on
    // exactly this, so the demo needs one of each.
    name: "Mariam Al Hashimi",
    nameAr: "مريم الهاشمي",
    trn: null,
    addressLine1: "Villa 22, Al Bateen",
    city: "Abu Dhabi",
    countrySubdivision: "Abu Dhabi",
    countryCode: "AE",
  },
];

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

/** A calendar date at UTC midnight, for a @db.Date column. */
function date(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

/** AED as an integer in 1/10,000 AED, for a unit price. */
function aed(amount: number): number {
  return Math.round(amount * 10_000);
}

/**
 * The seller and recipient frozen as they were at issue.
 *
 * An issued tax invoice must not change afterwards, so the document renders
 * from this rather than from the organisation and customer rows, which stay
 * editable.
 */
function snapshotOf(invoice: ParsedInvoice): Prisma.InputJsonValue {
  const snapshot = {
    seller: invoice.seller,
    ...(invoice.buyer ? { buyer: invoice.buyer } : {}),
  };

  // Round-tripped through JSON rather than cast. The cast would only silence
  // the compiler; this actually produces a JSON-safe value, dropping the
  // undefined optional fields instead of storing them as nulls.
  return JSON.parse(JSON.stringify(snapshot)) as Prisma.InputJsonValue;
}

/* -------------------------------------------------------------------------- */
/* The three invoices                                                         */
/* -------------------------------------------------------------------------- */

function sellerParty(): Invoice["seller"] {
  return {
    name: ORGANISATION.name,
    nameAr: ORGANISATION.nameAr,
    trn: ORGANISATION.trn,
    legalId: ORGANISATION.legalId,
    legalIdType: "TL",
    address: {
      line1: ORGANISATION.addressLine1,
      city: ORGANISATION.city,
      countrySubdivision: ORGANISATION.countrySubdivision,
      countryCode: ORGANISATION.countryCode,
    },
  };
}

function buyerParty(index: 0 | 1): Invoice["buyer"] {
  const customer = CUSTOMERS[index]!;
  return {
    name: customer.name,
    nameAr: customer.nameAr,
    ...(customer.trn ? { trn: customer.trn } : {}),
    address: {
      line1: customer.addressLine1,
      city: customer.city,
      countrySubdivision: customer.countrySubdivision,
      countryCode: customer.countryCode,
    },
  };
}

/** 1. The ordinary case: one standard-rated line, issued and settled. */
function simpleInvoice(): Invoice {
  return {
    invoiceNumber: "INV-2026-0001",
    invoiceTypeCode: "380",
    issueDate: "2026-07-06",
    supplyDate: "2026-07-01",
    paymentDueDate: "2026-08-05",
    currencyCode: "AED",
    seller: sellerParty(),
    buyer: buyerParty(0),
    paymentTerms: "30 days net",
    lines: [
      {
        id: "1",
        name: "Interior design consultancy",
        nameAr: "خدمات استشارات التصميم الداخلي",
        description: "Phase 2 — detailed drawings and specification",
        quantity: 40,
        unitCode: "HUR",
        unitPrice: aed(350),
        taxCategoryCode: "S",
        taxRatePercent: 5,
      },
    ],
  };
}

/**
 * 2. Mixed categories and a discount.
 *
 * The three standard-rated lines at AED 10.10 are the worked example from the
 * README: taxed per line they come to 153 fils, taxed once on the summed
 * taxable amount they come to 152. The demo shows 152, and the breakdown
 * reconciles against the document total because of it.
 */
function mixedCategoryInvoice(): Invoice {
  return {
    invoiceNumber: "INV-2026-0002",
    invoiceTypeCode: "380",
    issueDate: "2026-07-20",
    supplyDate: "2026-07-18",
    paymentDueDate: "2026-08-19",
    currencyCode: "AED",
    seller: sellerParty(),
    buyer: buyerParty(0),
    notes: "Fit-out materials and handover documentation.",
    lines: [
      {
        id: "1",
        name: "Ceramic tile sample set",
        nameAr: "مجموعة عينات بلاط السيراميك",
        quantity: 1,
        unitCode: "C62",
        unitPrice: aed(10.1),
        taxCategoryCode: "S",
        taxRatePercent: 5,
      },
      {
        id: "2",
        name: "Paint swatch board",
        nameAr: "لوحة عينات الدهان",
        quantity: 1,
        unitCode: "C62",
        unitPrice: aed(10.1),
        taxCategoryCode: "S",
        taxRatePercent: 5,
      },
      {
        id: "3",
        name: "Hardware sample kit",
        nameAr: "مجموعة عينات الأدوات",
        quantity: 1,
        unitCode: "C62",
        unitPrice: aed(10.1),
        taxCategoryCode: "S",
        taxRatePercent: 5,
      },
      {
        id: "4",
        name: "Site supervision",
        nameAr: "الإشراف على الموقع",
        description: "12 days, with a goodwill discount applied",
        quantity: 12,
        unitCode: "DAY",
        unitPrice: aed(1_200),
        // AED 1,500 off, in fils. Article 59(1)(i).
        discountFils: 150_000,
        taxCategoryCode: "S",
        taxRatePercent: 5,
      },
      {
        id: "5",
        name: "Export of furnishings to Oman",
        nameAr: "تصدير المفروشات إلى عُمان",
        quantity: 1,
        unitCode: "C62",
        unitPrice: aed(18_500),
        taxCategoryCode: "Z",
        taxRatePercent: 0,
      },
      {
        id: "6",
        name: "Residential lease — staff accommodation",
        nameAr: "إيجار سكني - سكن الموظفين",
        quantity: 1,
        unitCode: "MON",
        unitPrice: aed(6_000),
        taxCategoryCode: "E",
        taxRatePercent: 0,
      },
    ],
  };
}

/**
 * 3. Foreign currency.
 *
 * Article 59(1)(k) requires the tax to be stated in AED with the rate shown,
 * and Article 69 fixes the rate as the Central Bank rate at the DATE OF
 * SUPPLY — not the invoice date and not the payment date. supplyDate and
 * issueDate differ here so that the distinction is visible rather than
 * incidental.
 */
function foreignCurrencyInvoice(): Invoice {
  return {
    invoiceNumber: "INV-2026-0003",
    invoiceTypeCode: "380",
    issueDate: "2026-08-10",
    supplyDate: "2026-08-03",
    paymentDueDate: "2026-09-09",
    currencyCode: "EUR",
    // Illustrative rate for the date of supply. A real one comes from the
    // Central Bank's published rate for that date.
    exchangeRateToAed: 3.9825,
    seller: sellerParty(),
    buyer: buyerParty(0),
    notes:
      "Converted at the Central Bank of the UAE rate for the date of supply.",
    lines: [
      {
        id: "1",
        name: "Imported lighting fixtures",
        nameAr: "تركيبات إضاءة مستوردة",
        quantity: 24,
        unitCode: "C62",
        unitPrice: aed(145.5),
        taxCategoryCode: "S",
        taxRatePercent: 5,
      },
      {
        id: "2",
        name: "Freight and handling",
        nameAr: "الشحن والمناولة",
        quantity: 1,
        unitCode: "C62",
        unitPrice: aed(620),
        taxCategoryCode: "S",
        taxRatePercent: 5,
      },
    ],
  };
}

/* -------------------------------------------------------------------------- */
/* Writing it all                                                             */
/* -------------------------------------------------------------------------- */

async function createInvoice(
  organisationId: string,
  customerId: string,
  input: Invoice,
): Promise<void> {
  // Parsed and totalled through the core package, exactly as the API does it.
  // Nothing writes a total it was handed; every figure stored here was
  // computed from the lines by computeTotals.
  const invoice = parseInvoice(input);
  const totals = computeTotals(invoice);

  await prisma.invoice.create({
    data: {
      organisationId,
      customerId,
      status: "issued",
      invoiceNumber: invoice.invoiceNumber,
      invoiceTypeCode: invoice.invoiceTypeCode,
      issueDate: date(invoice.issueDate),
      supplyDate: date(invoice.supplyDate),
      ...(invoice.paymentDueDate
        ? { paymentDueDate: date(invoice.paymentDueDate) }
        : {}),
      simplified: invoice.simplified,
      currencyCode: invoice.currencyCode,
      ...(invoice.exchangeRateToAed
        ? { exchangeRateToAed: invoice.exchangeRateToAed }
        : {}),
      reverseCharge: invoice.reverseCharge,
      ...(invoice.reverseChargeNote
        ? { reverseChargeNote: invoice.reverseChargeNote }
        : {}),
      paymentMeansCode: invoice.paymentMeansCode,
      ...(invoice.paymentTerms ? { paymentTerms: invoice.paymentTerms } : {}),
      ...(invoice.notes ? { notes: invoice.notes } : {}),

      flagFreeTradeZone: invoice.transactionFlags.freeTradeZone,
      flagDeemedSupply: invoice.transactionFlags.deemedSupply,
      flagMarginScheme: invoice.transactionFlags.marginScheme,
      flagSummaryInvoice: invoice.transactionFlags.summaryInvoice,
      flagContinuousSupply: invoice.transactionFlags.continuousSupply,
      flagDisclosedAgentBilling: invoice.transactionFlags.disclosedAgentBilling,
      flagECommerce: invoice.transactionFlags.eCommerce,
      flagExports: invoice.transactionFlags.exports,

      taxExclusiveFils: BigInt(totals.taxExclusiveFils),
      taxTotalFils: BigInt(totals.taxTotalFils),
      taxInclusiveFils: BigInt(totals.taxInclusiveFils),
      amountDueFils: BigInt(totals.amountDueFils),
      ...(totals.aed
        ? {
            aedTaxTotalFils: BigInt(totals.aed.taxTotalFils),
            aedTaxInclusiveFils: BigInt(totals.aed.taxInclusiveFils),
          }
        : {}),

      issuedAt: date(invoice.issueDate),
      issuedSnapshot: snapshotOf(invoice),

      lines: {
        create: invoice.lines.map((line, index) => ({
          position: index,
          lineId: line.id,
          name: line.name,
          ...(line.nameAr ? { nameAr: line.nameAr } : {}),
          ...(line.description ? { description: line.description } : {}),
          ...(line.descriptionAr ? { descriptionAr: line.descriptionAr } : {}),
          quantity: line.quantity,
          unitCode: line.unitCode,
          unitPriceScaled: BigInt(line.unitPrice),
          discountFils: BigInt(line.discountFils),
          taxCategoryCode: line.taxCategoryCode,
          taxRatePercent: line.taxRatePercent,
          netFils: BigInt(totals.lines[index]?.netFils ?? 0),
        })),
      },
    },
  });
}

async function main(): Promise<void> {
  // Idempotent: wipe the demo account and rebuild it. Cascades remove the
  // organisation, customers, invoices and lines with it. No other account is
  // touched.
  await prisma.user.deleteMany({ where: { email: DEMO_EMAIL } });

  const passwordHash = await hash(DEMO_PASSWORD, ARGON2_OPTIONS);

  const user = await prisma.user.create({
    data: {
      email: DEMO_EMAIL,
      passwordHash,
      name: "Demo User",
      organisations: {
        create: [ORGANISATION],
      },
    },
    include: { organisations: true },
  });

  const organisation = user.organisations[0]!;

  const customers = [];
  for (const customer of CUSTOMERS) {
    customers.push(
      await prisma.customer.create({
        data: { ...customer, organisationId: organisation.id },
      }),
    );
  }

  const registeredCustomer = customers[0]!;

  await createInvoice(organisation.id, registeredCustomer.id, simpleInvoice());
  await createInvoice(
    organisation.id,
    registeredCustomer.id,
    mixedCategoryInvoice(),
  );
  await createInvoice(
    organisation.id,
    registeredCustomer.id,
    foreignCurrencyInvoice(),
  );

  // The next number follows the three already issued, so the first invoice a
  // visitor issues continues the sequence instead of colliding with INV-2026-0001.
  await prisma.numberSequence.create({
    data: {
      organisationId: organisation.id,
      prefix: "INV-2026-",
      nextValue: 4n,
      padding: 4,
    },
  });

  console.log(`Seeded demo account:`);
  console.log(`  email:    ${DEMO_EMAIL}`);
  console.log(`  password: ${DEMO_PASSWORD}`);
  console.log(`  ${customers.length} customers, 3 issued invoices`);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
