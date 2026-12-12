import { Router } from "express";
import { z } from "zod";
import { conflict } from "../errors";
import { presentCustomer } from "../invoices/presenter";
import { authenticate, requireAuth } from "../middleware/authenticate";
import { requireOwnedCustomer, requireOwnedOrganisation } from "../ownership";
import { prisma } from "../prisma";
import {
  createCustomerSchema,
  updateCustomerSchema,
} from "../validation/parties";

export const customersRouter: Router = Router();

customersRouter.use(authenticate);

const idParam = z.object({ id: z.string().uuid() });
const listQuery = z.object({ organisationId: z.string().uuid() });

customersRouter.get("/", async (req, res) => {
  const { userId } = requireAuth(req);
  const { organisationId } = listQuery.parse(req.query);

  // Checked before the query rather than relying on the where clause to
  // return nothing: an empty list and "that organisation is not yours" are
  // different answers, and the second is a 404.
  await requireOwnedOrganisation(organisationId, userId);

  const customers = await prisma.customer.findMany({
    where: { organisationId },
    orderBy: { name: "asc" },
  });

  res.json({ customers: customers.map(presentCustomer) });
});

customersRouter.post("/", async (req, res) => {
  const { userId } = requireAuth(req);
  const { organisationId, ...input } = createCustomerSchema.parse(req.body);

  await requireOwnedOrganisation(organisationId, userId);

  const customer = await prisma.customer.create({
    data: { ...input, organisationId },
  });

  res.status(201).json({ customer: presentCustomer(customer) });
});

customersRouter.get("/:id", async (req, res) => {
  const { userId } = requireAuth(req);
  const { id } = idParam.parse(req.params);

  await requireOwnedCustomer(id, userId);

  const customer = await prisma.customer.findUniqueOrThrow({ where: { id } });

  res.json({ customer: presentCustomer(customer) });
});

customersRouter.patch("/:id", async (req, res) => {
  const { userId } = requireAuth(req);
  const { id } = idParam.parse(req.params);
  const patch = updateCustomerSchema.parse(req.body);

  await requireOwnedCustomer(id, userId);

  const customer = await prisma.customer.update({
    where: { id },
    data: patch,
  });

  res.json({ customer: presentCustomer(customer) });
});

/**
 * Deleting a customer is allowed, but only while they have no invoices.
 *
 * The schema nulls Invoice.customerId rather than cascading, so deleting
 * would not destroy any tax record. But it would quietly detach invoices
 * from the customer book, and a user who deletes a contact does not expect
 * to find three invoices now attributed to nobody. Refusing with a count is
 * more useful than either silently detaching them or cascading.
 */
customersRouter.delete("/:id", async (req, res) => {
  const { userId } = requireAuth(req);
  const { id } = idParam.parse(req.params);

  await requireOwnedCustomer(id, userId);

  const invoiceCount = await prisma.invoice.count({
    where: { customerId: id },
  });

  if (invoiceCount > 0) {
    throw conflict(
      `This customer has ${invoiceCount} invoice${
        invoiceCount === 1 ? "" : "s"
      } and cannot be deleted.`,
      { invoiceCount },
    );
  }

  await prisma.customer.delete({ where: { id } });

  res.status(204).end();
});
