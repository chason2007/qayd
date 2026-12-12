import { Router } from "express";
import { z } from "zod";
import { presentOrganisation } from "../invoices/presenter";
import { authenticate, requireAuth } from "../middleware/authenticate";
import { requireOwnedOrganisation } from "../ownership";
import { prisma } from "../prisma";
import {
  createOrganisationSchema,
  updateOrganisationSchema,
} from "../validation/parties";

export const organisationsRouter: Router = Router();

// Every route here needs a signed-in caller. Applied to the router rather
// than listed on each handler, so adding a route cannot accidentally leave it
// public.
organisationsRouter.use(authenticate);

const idParam = z.object({ id: z.string().uuid() });

organisationsRouter.get("/", async (req, res) => {
  const { userId } = requireAuth(req);

  const organisations = await prisma.organisation.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
  });

  res.json({ organisations: organisations.map(presentOrganisation) });
});

organisationsRouter.post("/", async (req, res) => {
  const { userId } = requireAuth(req);
  const input = createOrganisationSchema.parse(req.body);

  const organisation = await prisma.organisation.create({
    data: { ...input, userId },
  });

  res.status(201).json({ organisation: presentOrganisation(organisation) });
});

organisationsRouter.get("/:id", async (req, res) => {
  const { userId } = requireAuth(req);
  const { id } = idParam.parse(req.params);

  await requireOwnedOrganisation(id, userId);

  const organisation = await prisma.organisation.findUniqueOrThrow({
    where: { id },
  });

  res.json({ organisation: presentOrganisation(organisation) });
});

/**
 * Editing the organisation does not rewrite history.
 *
 * Issued invoices render from the snapshot frozen at issue, not from this
 * row, so correcting an address or a TRN here changes future documents and
 * leaves every filed one exactly as it was sent. That is the whole reason
 * Invoice.issuedSnapshot exists.
 */
organisationsRouter.patch("/:id", async (req, res) => {
  const { userId } = requireAuth(req);
  const { id } = idParam.parse(req.params);
  const patch = updateOrganisationSchema.parse(req.body);

  await requireOwnedOrganisation(id, userId);

  // Prisma treats undefined as "leave alone" and null as "set to NULL",
  // which is exactly the distinction the schema's .nullish() fields encode:
  // an omitted field is unchanged, an explicit null clears it.
  const organisation = await prisma.organisation.update({
    where: { id },
    data: patch,
  });

  res.json({ organisation: presentOrganisation(organisation) });
});

/**
 * There is deliberately no DELETE.
 *
 * Deleting an organisation would cascade to its invoices, and an issued tax
 * invoice is a record a business is required to retain — five years
 * generally, seven for real estate. An endpoint that destroys those on a
 * single request is not a feature worth having, and nothing in the product
 * asks for it.
 */
