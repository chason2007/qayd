import { Router } from "express";
import type { Prisma } from "@prisma/client";
import {
  checkCompliance,
  computeTotals,
  isCompliant,
  parseInvoice,
  toPintAeXml,
  type Invoice as CoreInvoice,
  type InvoiceTotals,
  type Party,
  type ParsedInvoice,
} from "@qayd/core";
import { z } from "zod";
import { badRequest, conflict, notFound, unprocessable } from "../errors";
import {
  dateToIso,
  invoiceToCore,
  isoToDate,
  partyFromCustomer,
  partyFromOrganisation,
  snapshotFromJson,
  snapshotToJson,
  type InvoiceWithLines,
} from "../invoices/mapping";
import {
  allocateInvoiceNumber,
  ensureSequenceExists,
  sequencePrefixFor,
  withDeadlockRetry,
} from "../invoices/numbering";
import { presentInvoice } from "../invoices/presenter";
import { authenticate, requireAuth } from "../middleware/authenticate";
import { requireOwnedOrganisation } from "../ownership";
import { prisma } from "../prisma";
import {
  createInvoiceSchema,
  listInvoicesQuerySchema,
  updateInvoiceSchema,
  type UpdateInvoiceInput,
} from "../validation/invoices";

export const invoicesRouter: Router = Router();

invoicesRouter.use(authenticate);

const idParam = z.object({ id: z.string().uuid() });

/** The invoice with everything needed to build a domain object from it. */
const invoiceInclude = {
  lines: true,
  organisation: true,
  customer: true,
} satisfies Prisma.InvoiceInclude;

type LoadedInvoice = InvoiceWithLines & {
  organisation: Prisma.OrganisationGetPayload<object>;
  customer: Prisma.CustomerGetPayload<object> | null;
};

async function loadOwnedInvoice(
  id: string,
  userId: string,
): Promise<LoadedInvoice> {
  const invoice = await prisma.invoice.findFirst({
    where: { id, organisation: { userId } },
    include: invoiceInclude,
  });

  // 404, not 403. See ownership.ts.
  if (!invoice) throw notFound("Invoice not found.");
  return invoice;
}

/**
 * Which seller and recipient a document is drawn from.
 *
 * An issued invoice uses the snapshot frozen when it was issued; a draft uses
 * the live organisation and customer. This is the rule that stops a later
 * correction to the organisation's address from rewriting documents that have
 * already been sent and filed.
 */
function partiesFor(invoice: LoadedInvoice): {
  seller: Party;
  buyer?: Party;
} {
  if (invoice.status !== "draft" && invoice.issuedSnapshot !== null) {
    const snapshot = snapshotFromJson(invoice.issuedSnapshot);
    if (snapshot) return snapshot;
    // Falls through on an unreadable snapshot rather than failing: a
    // degraded answer from the live rows beats an invoice nobody can open.
  }

  return {
    seller: partyFromOrganisation(invoice.organisation),
    ...(invoice.customer ? { buyer: partyFromCustomer(invoice.customer) } : {}),
  };
}

function toCore(invoice: LoadedInvoice): ParsedInvoice {
  const { seller, buyer } = partiesFor(invoice);
  return invoiceToCore(invoice, seller, buyer);
}

/* -------------------------------------------------------------------------- */
/* Totals: computed here, never accepted                                      */
/* -------------------------------------------------------------------------- */

/**
 * Builds the domain object from a request body and totals it.
 *
 * The client's own totals, if it sent any, are compared against this and the
 * request is rejected on any disagreement. They are never stored. A total is
 * the one field a client has no business deciding: it is derived from the
 * lines, the server has the lines, and accepting a figure would let a browser
 * bug — or someone with curl — put an invoice on file whose tax does not
 * match its own line items.
 *
 * Disagreement is a 409 rather than a quiet correction, because if the
 * browser and the server have computed different VAT on the same lines, the
 * user needs to know before the document is issued.
 */
function totalInvoice(
  body: UpdateInvoiceInput,
  seller: Party,
  buyer: Party | undefined,
  invoiceNumber: string,
): { parsed: ParsedInvoice; totals: InvoiceTotals } {
  const input: CoreInvoice = {
    invoiceNumber,
    invoiceTypeCode: body.invoiceTypeCode,
    issueDate: body.issueDate,
    supplyDate: body.supplyDate,
    ...(body.paymentDueDate ? { paymentDueDate: body.paymentDueDate } : {}),
    simplified: body.simplified,
    currencyCode: body.currencyCode,
    ...(body.exchangeRateToAed
      ? { exchangeRateToAed: body.exchangeRateToAed }
      : {}),
    seller,
    ...(buyer ? { buyer } : {}),
    ...(body.transactionFlags
      ? { transactionFlags: body.transactionFlags }
      : {}),
    reverseCharge: body.reverseCharge,
    ...(body.reverseChargeNote
      ? { reverseChargeNote: body.reverseChargeNote }
      : {}),
    paymentMeansCode: body.paymentMeansCode,
    ...(body.paymentTerms ? { paymentTerms: body.paymentTerms } : {}),
    ...(body.notes ? { notes: body.notes } : {}),
    lines: body.lines.map((line) => ({
      id: line.id,
      name: line.name,
      ...(line.nameAr ? { nameAr: line.nameAr } : {}),
      ...(line.description ? { description: line.description } : {}),
      ...(line.descriptionAr ? { descriptionAr: line.descriptionAr } : {}),
      quantity: line.quantity,
      unitCode: line.unitCode,
      unitPrice: line.unitPrice,
      discountFils: line.discountFils,
      taxCategoryCode: line.taxCategoryCode,
      taxRatePercent: line.taxRatePercent,
    })),
  };

  // parseInvoice, not a cast: this is a trust boundary, and everything
  // downstream is entitled to assume a ParsedInvoice was validated.
  const parsed = parseInvoice(input);
  const totals = computeTotals(parsed);

  const expected = body.expectedTotals;
  if (expected) {
    const disagreements: Record<string, { client: number; server: number }> =
      {};

    const compare = (
      field: "taxExclusiveFils" | "taxTotalFils" | "taxInclusiveFils",
    ) => {
      const claimed = expected[field];
      if (claimed !== undefined && claimed !== totals[field]) {
        disagreements[field] = { client: claimed, server: totals[field] };
      }
    };

    compare("taxExclusiveFils");
    compare("taxTotalFils");
    compare("taxInclusiveFils");

    if (Object.keys(disagreements).length > 0) {
      throw conflict(
        "The totals you sent do not match the totals computed from the lines.",
        { disagreements },
      );
    }
  }

  return { parsed, totals };
}

/** The columns written for both create and update. */
function invoiceWriteData(
  body: UpdateInvoiceInput,
  parsed: ParsedInvoice,
  totals: InvoiceTotals,
) {
  return {
    invoiceTypeCode: body.invoiceTypeCode,
    issueDate: isoToDate(body.issueDate),
    supplyDate: isoToDate(body.supplyDate),
    paymentDueDate: body.paymentDueDate ? isoToDate(body.paymentDueDate) : null,
    simplified: body.simplified,
    currencyCode: body.currencyCode,
    exchangeRateToAed: body.exchangeRateToAed ?? null,
    reverseCharge: body.reverseCharge,
    reverseChargeNote: body.reverseChargeNote ?? null,
    paymentMeansCode: body.paymentMeansCode,
    paymentTerms: body.paymentTerms ?? null,
    notes: body.notes ?? null,

    flagFreeTradeZone: parsed.transactionFlags.freeTradeZone,
    flagDeemedSupply: parsed.transactionFlags.deemedSupply,
    flagMarginScheme: parsed.transactionFlags.marginScheme,
    flagSummaryInvoice: parsed.transactionFlags.summaryInvoice,
    flagContinuousSupply: parsed.transactionFlags.continuousSupply,
    flagDisclosedAgentBilling: parsed.transactionFlags.disclosedAgentBilling,
    flagECommerce: parsed.transactionFlags.eCommerce,
    flagExports: parsed.transactionFlags.exports,

    taxExclusiveFils: BigInt(totals.taxExclusiveFils),
    taxTotalFils: BigInt(totals.taxTotalFils),
    taxInclusiveFils: BigInt(totals.taxInclusiveFils),
    amountDueFils: BigInt(totals.amountDueFils),
    aedTaxTotalFils: totals.aed ? BigInt(totals.aed.taxTotalFils) : null,
    aedTaxInclusiveFils: totals.aed
      ? BigInt(totals.aed.taxInclusiveFils)
      : null,
  };
}

function lineWriteData(parsed: ParsedInvoice, totals: InvoiceTotals) {
  return parsed.lines.map((line, index) => ({
    position: index,
    lineId: line.id,
    name: line.name,
    nameAr: line.nameAr ?? null,
    description: line.description ?? null,
    descriptionAr: line.descriptionAr ?? null,
    quantity: line.quantity,
    unitCode: line.unitCode,
    unitPriceScaled: BigInt(line.unitPrice),
    discountFils: BigInt(line.discountFils),
    taxCategoryCode: line.taxCategoryCode,
    taxRatePercent: line.taxRatePercent,
    netFils: BigInt(totals.lines[index]?.netFils ?? 0),
  }));
}

/** Resolves the customer for an invoice, checking it is in the same org. */
async function resolveCustomer(
  customerId: string | null | undefined,
  organisationId: string,
) {
  if (!customerId) return null;

  const customer = await prisma.customer.findFirst({
    where: { id: customerId, organisationId },
  });

  // A customer id from another organisation is not a 403 — it is a customer
  // this organisation does not have.
  if (!customer) throw notFound("Customer not found.");
  return customer;
}

/* -------------------------------------------------------------------------- */
/* Routes                                                                     */
/* -------------------------------------------------------------------------- */

invoicesRouter.get("/", async (req, res) => {
  const { userId } = requireAuth(req);
  const query = listInvoicesQuerySchema.parse(req.query);

  await requireOwnedOrganisation(query.organisationId, userId);

  if (query.from && query.to && query.from > query.to) {
    throw badRequest("The start of the date range is after its end.");
  }

  const where: Prisma.InvoiceWhereInput = {
    organisationId: query.organisationId,
    ...(query.status ? { status: query.status } : {}),
    ...(query.from || query.to
      ? {
          issueDate: {
            ...(query.from ? { gte: isoToDate(query.from) } : {}),
            ...(query.to ? { lte: isoToDate(query.to) } : {}),
          },
        }
      : {}),
  };

  // Counted and fetched in one round trip. The count is what lets a client
  // render a pager rather than guessing whether another page exists.
  const [total, invoices] = await Promise.all([
    prisma.invoice.count({ where }),
    prisma.invoice.findMany({
      where,
      include: { lines: true },
      // Issue date first for the reader, then created-at so the order is
      // stable: without a tiebreak, two invoices on the same date can swap
      // places between pages and one of them is never seen.
      orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);

  res.json({
    invoices: invoices.map((invoice) => presentInvoice(invoice)),
    pagination: {
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    },
  });
});

invoicesRouter.post("/", async (req, res) => {
  const { userId } = requireAuth(req);
  const body = createInvoiceSchema.parse(req.body);

  await requireOwnedOrganisation(body.organisationId, userId);

  const organisation = await prisma.organisation.findUniqueOrThrow({
    where: { id: body.organisationId },
  });
  const customer = await resolveCustomer(body.customerId, body.organisationId);

  const seller = partyFromOrganisation(organisation);
  const buyer = customer ? partyFromCustomer(customer) : undefined;

  // A draft has no number yet; one is allocated at issue. The placeholder
  // only ever reaches the totaller, which does not look at it.
  const { parsed, totals } = totalInvoice(body, seller, buyer, "DRAFT");

  const invoice = await prisma.invoice.create({
    data: {
      organisationId: body.organisationId,
      customerId: customer?.id ?? null,
      status: "draft",
      ...invoiceWriteData(body, parsed, totals),
      lines: { create: lineWriteData(parsed, totals) },
    },
    include: { lines: true },
  });

  res.status(201).json({
    invoice: presentInvoice(invoice, {
      totals,
      findings: checkCompliance(parsed),
    }),
  });
});

invoicesRouter.get("/:id", async (req, res) => {
  const { userId } = requireAuth(req);
  const { id } = idParam.parse(req.params);

  const invoice = await loadOwnedInvoice(id, userId);
  const parsed = toCore(invoice);

  // Totals and findings are recomputed on read rather than served from the
  // cached columns. They are cheap, and it means the compliance panel can
  // never show a user a stale verdict.
  res.json({
    invoice: presentInvoice(invoice, {
      totals: computeTotals(parsed),
      findings: checkCompliance(parsed),
    }),
  });
});

/**
 * Editing is allowed on a draft only.
 *
 * An issued tax invoice is a record of a document that has been sent and may
 * already have been filed. Correcting one is a credit note, not an edit —
 * that is what Article 60 is for — so the API refuses rather than quietly
 * rewriting history.
 */
invoicesRouter.patch("/:id", async (req, res) => {
  const { userId } = requireAuth(req);
  const { id } = idParam.parse(req.params);
  const body = updateInvoiceSchema.parse(req.body);

  const existing = await loadOwnedInvoice(id, userId);

  if (existing.status !== "draft") {
    throw conflict(
      "An issued invoice cannot be edited. Issue a credit note instead.",
    );
  }

  const customer = await resolveCustomer(
    body.customerId,
    existing.organisationId,
  );

  const seller = partyFromOrganisation(existing.organisation);
  const buyer = customer ? partyFromCustomer(customer) : undefined;

  const { parsed, totals } = totalInvoice(body, seller, buyer, "DRAFT");

  // Lines are replaced wholesale inside a transaction. A patch that deleted
  // the old lines and then failed to write the new ones would leave an
  // invoice with no lines at all, which no amount of client retry logic can
  // put right.
  const invoice = await prisma.$transaction(async (tx) => {
    await tx.invoiceLine.deleteMany({ where: { invoiceId: id } });

    return tx.invoice.update({
      where: { id },
      data: {
        customerId: customer?.id ?? null,
        ...invoiceWriteData(body, parsed, totals),
        lines: { create: lineWriteData(parsed, totals) },
      },
      include: { lines: true },
    });
  });

  res.json({
    invoice: presentInvoice(invoice, {
      totals,
      findings: checkCompliance(parsed),
    }),
  });
});

invoicesRouter.delete("/:id", async (req, res) => {
  const { userId } = requireAuth(req);
  const { id } = idParam.parse(req.params);

  const invoice = await loadOwnedInvoice(id, userId);

  if (invoice.status !== "draft") {
    throw conflict(
      "An issued invoice cannot be deleted. Tax records must be retained.",
    );
  }

  await prisma.invoice.delete({ where: { id } });

  res.status(204).end();
});

/**
 * Issue: allocate a number, check compliance, freeze the parties.
 *
 * All of it inside one transaction, and the order matters. The number is
 * allocated first so that it is locked against concurrent issues, but the
 * compliance check happens before the commit — so a refusal rolls the
 * allocation back and the number goes to the next attempt instead of leaving
 * a gap in the sequence.
 */
invoicesRouter.post("/:id/issue", async (req, res) => {
  const { userId } = requireAuth(req);
  const { id } = idParam.parse(req.params);

  // Read once outside the transaction purely to learn which series this
  // invoice belongs to, so the sequence row can be created before any
  // transaction opens. Ownership is still enforced inside the transaction
  // below, which is the check that counts.
  const target = await prisma.invoice.findFirst({
    where: { id, organisation: { userId } },
    select: { organisationId: true, invoiceTypeCode: true, issueDate: true },
  });

  if (!target) throw notFound("Invoice not found.");

  await ensureSequenceExists(
    target.organisationId,
    sequencePrefixFor(target.invoiceTypeCode, target.issueDate),
  );

  const result = await withDeadlockRetry(() =>
    prisma.$transaction(async (tx) => {
      const invoice = await tx.invoice.findFirst({
        where: { id, organisation: { userId } },
        include: invoiceInclude,
      });

      if (!invoice) throw notFound("Invoice not found.");

      if (invoice.status !== "draft") {
        throw conflict(
          invoice.status === "issued"
            ? `This invoice was already issued as ${invoice.invoiceNumber}.`
            : "A void invoice cannot be issued.",
        );
      }

      const seller = partyFromOrganisation(invoice.organisation);
      const buyer = invoice.customer
        ? partyFromCustomer(invoice.customer)
        : undefined;

      const invoiceNumber = await allocateInvoiceNumber(
        tx,
        invoice.organisationId,
        sequencePrefixFor(invoice.invoiceTypeCode, invoice.issueDate),
      );

      // Compliance is checked on the invoice as it will be issued, with its
      // real number — a missing invoice number is itself a finding, so
      // checking before allocation would report a problem that is about to
      // stop being one.
      const parsed = invoiceToCore(
        { ...invoice, invoiceNumber },
        seller,
        buyer,
      );
      const findings = checkCompliance(parsed);

      if (!isCompliant(findings)) {
        // Throwing rolls back the allocation. The findings travel with the
        // error so the compliance panel can show exactly what to fix.
        throw unprocessable(
          "This invoice cannot be issued until the errors below are resolved.",
          { findings },
        );
      }

      const totals = computeTotals(parsed);

      const updated = await tx.invoice.update({
        where: { id },
        data: {
          status: "issued",
          invoiceNumber,
          issuedAt: new Date(),
          // Frozen now. Later edits to the organisation or the customer will
          // not change this document.
          issuedSnapshot: snapshotToJson({
            seller,
            ...(buyer ? { buyer } : {}),
          }),
          taxExclusiveFils: BigInt(totals.taxExclusiveFils),
          taxTotalFils: BigInt(totals.taxTotalFils),
          taxInclusiveFils: BigInt(totals.taxInclusiveFils),
          amountDueFils: BigInt(totals.amountDueFils),
          aedTaxTotalFils: totals.aed ? BigInt(totals.aed.taxTotalFils) : null,
          aedTaxInclusiveFils: totals.aed
            ? BigInt(totals.aed.taxInclusiveFils)
            : null,
        },
        include: { lines: true },
      });

      return { updated, totals, findings };
    }),
  );

  res.json({
    invoice: presentInvoice(result.updated, {
      totals: result.totals,
      // Warnings survive issue and are worth showing: they did not block it,
      // but the user should still see them.
      findings: result.findings,
    }),
  });
});

/**
 * The PINT AE (UBL 2.1) XML.
 *
 * Under the mandate this, not the PDF, is the invoice. It is generated by the
 * serializer in @qayd/core — the same code the test suite exercises — rather
 * than assembled here.
 */
invoicesRouter.get("/:id/xml", async (req, res) => {
  const { userId } = requireAuth(req);
  const { id } = idParam.parse(req.params);

  const invoice = await loadOwnedInvoice(id, userId);

  if (invoice.status === "draft") {
    // A draft has no invoice number, and a document served as
    // application/xml with a placeholder where its number belongs is one
    // somebody will eventually send.
    throw conflict("Issue the invoice before downloading its XML.");
  }

  const xml = toPintAeXml(toCore(invoice));

  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${invoice.invoiceNumber ?? invoice.id}.xml"`,
  );
  res.send(xml);
});

/**
 * Compliance findings on their own, without the invoice.
 *
 * The editor asks for this on every meaningful change, and sending the whole
 * invoice back each time to read six findings off it is wasteful.
 */
invoicesRouter.get("/:id/compliance", async (req, res) => {
  const { userId } = requireAuth(req);
  const { id } = idParam.parse(req.params);

  const invoice = await loadOwnedInvoice(id, userId);
  const parsed = toCore(invoice);
  const findings = checkCompliance(parsed);

  res.json({
    findings,
    compliant: isCompliant(findings),
    issueDate: dateToIso(invoice.issueDate),
  });
});
