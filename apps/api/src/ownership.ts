import { notFound } from "./errors";
import { prisma } from "./prisma";

/**
 * Ownership checks.
 *
 * Every one of these answers 404, never 403, when a record belongs to
 * somebody else. The distinction is the whole point:
 *
 *   403 means "this exists, and it is not yours"
 *   404 means "there is nothing here"
 *
 * A 403 confirms the record exists, which is enough to walk a range of ids
 * and learn how many invoices a competitor has issued, or whether a
 * particular company has an account. 404 reveals nothing, at the cost of
 * being very slightly less helpful to a developer who mistyped an id. The
 * integration tests assert the status code specifically, so this cannot
 * regress quietly into a friendlier 403.
 *
 * Scoping lives here rather than in each route so there is one place to read
 * when the question is "can this user reach that row", and one place to
 * change if the answer ever has to involve more than a single owner.
 */

/** Resolves an organisation the user owns, or 404s. */
export async function requireOwnedOrganisation(
  organisationId: string,
  userId: string,
): Promise<{ id: string }> {
  const organisation = await prisma.organisation.findFirst({
    // Both conditions in one query. Fetching by id and then comparing the
    // owner in application code is the same thing until somebody adds an
    // early return above the comparison.
    where: { id: organisationId, userId },
    select: { id: true },
  });

  if (!organisation) throw notFound("Organisation not found.");
  return organisation;
}

/** Resolves a customer belonging to one of the user's organisations, or 404s. */
export async function requireOwnedCustomer(
  customerId: string,
  userId: string,
): Promise<{ id: string; organisationId: string }> {
  const customer = await prisma.customer.findFirst({
    where: { id: customerId, organisation: { userId } },
    select: { id: true, organisationId: true },
  });

  if (!customer) throw notFound("Customer not found.");
  return customer;
}

/** Resolves an invoice belonging to one of the user's organisations, or 404s. */
export async function requireOwnedInvoice(
  invoiceId: string,
  userId: string,
): Promise<{ id: string; organisationId: string }> {
  const invoice = await prisma.invoice.findFirst({
    where: { id: invoiceId, organisation: { userId } },
    select: { id: true, organisationId: true },
  });

  if (!invoice) throw notFound("Invoice not found.");
  return invoice;
}
