import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../prisma";
import {
  app,
  CUSTOMER_INPUT,
  ORGANISATION_INPUT,
  registerUser,
  type TestUser,
} from "../test/helpers";

/**
 * Invoices, end to end.
 *
 * The cases here are the ones where an error would be expensive and silent:
 * numbers that skip or repeat, totals a client could dictate, and one user
 * reading another's records.
 */

interface Fixture {
  user: TestUser;
  organisationId: string;
  customerId: string;
}

async function setUpOrganisation(user?: TestUser): Promise<Fixture> {
  const owner = user ?? (await registerUser());

  const organisation = await owner.agent
    .post("/organisations")
    .send(ORGANISATION_INPUT);
  expect(organisation.status).toBe(201);
  const organisationId = organisation.body.organisation.id as string;

  const customer = await owner.agent
    .post("/customers")
    .send({ ...CUSTOMER_INPUT, organisationId });
  expect(customer.status).toBe(201);

  return {
    user: owner,
    organisationId,
    customerId: customer.body.customer.id as string,
  };
}

/** A compliant invoice body: valid TRNs both sides, dates within 14 days. */
function validInvoice(fixture: Fixture, overrides: object = {}) {
  return {
    organisationId: fixture.organisationId,
    customerId: fixture.customerId,
    issueDate: "2026-07-06",
    supplyDate: "2026-07-01",
    lines: [
      {
        id: "1",
        name: "Interior design consultancy",
        quantity: 40,
        unitCode: "HUR",
        unitPrice: 350 * 10_000,
        taxCategoryCode: "S",
        taxRatePercent: 5,
      },
    ],
    ...overrides,
  };
}

describe("invoice totals", () => {
  let fixture: Fixture;

  beforeEach(async () => {
    fixture = await setUpOrganisation();
  });

  it("computes tax once per category, not per line", async () => {
    // The worked example from the README. Three lines of AED 10.10 at 5%:
    // 51 fils each rounded per line is 153, but 5% of the summed 3030 is
    // 151.5, which rounds to 152. 152 is the figure that reconciles with the
    // tax breakdown and the UBL document totals.
    const line = (id: string) => ({
      id,
      name: `Sample ${id}`,
      quantity: 1,
      unitPrice: 10.1 * 10_000,
      taxCategoryCode: "S",
      taxRatePercent: 5,
    });

    const response = await fixture.user.agent.post("/invoices").send(
      validInvoice(fixture, {
        lines: [line("1"), line("2"), line("3")],
      }),
    );

    expect(response.status).toBe(201);
    expect(response.body.invoice.totals.taxExclusiveFils).toBe(3030);
    expect(response.body.invoice.totals.taxTotalFils).toBe(152);
    expect(response.body.invoice.totals.taxTotalFils).not.toBe(153);
  });

  it("rejects totals that disagree with the lines", async () => {
    const response = await fixture.user.agent.post("/invoices").send(
      validInvoice(fixture, {
        // A client claiming the tax is zero on a standard-rated invoice.
        expectedTotals: { taxTotalFils: 0 },
      }),
    );

    expect(response.status).toBe(409);
    expect(response.body.error.details.disagreements.taxTotalFils).toEqual({
      client: 0,
      server: 70_000,
    });
  });

  it("stores the server's totals, never the client's", async () => {
    const response = await fixture.user.agent
      .post("/invoices")
      .send(validInvoice(fixture));

    const stored = await prisma.invoice.findUniqueOrThrow({
      where: { id: response.body.invoice.id as string },
    });

    // 40 hours at AED 350 is AED 14,000 = 1,400,000 fils, tax 70,000 fils.
    expect(stored.taxExclusiveFils).toBe(1_400_000n);
    expect(stored.taxTotalFils).toBe(70_000n);
    expect(stored.taxInclusiveFils).toBe(1_470_000n);
  });

  it("refuses a fractional amount rather than rounding it", async () => {
    const response = await fixture.user.agent.post("/invoices").send(
      validInvoice(fixture, {
        lines: [
          {
            id: "1",
            name: "Dirhams, not fils",
            quantity: 1,
            // 10.5 in a field that is an integer in 1/10,000 AED. Accepting
            // it would be wrong by orders of magnitude; rounding it would
            // hide that.
            unitPrice: 10.5,
          },
        ],
      }),
    );

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_FAILED");
  });
});

describe("POST /invoices/:id/issue", () => {
  let fixture: Fixture;

  beforeEach(async () => {
    fixture = await setUpOrganisation();
  });

  async function createDraft(overrides: object = {}): Promise<string> {
    const response = await fixture.user.agent
      .post("/invoices")
      .send(validInvoice(fixture, overrides));
    expect(response.status).toBe(201);
    return response.body.invoice.id as string;
  }

  it("allocates a number and marks the invoice issued", async () => {
    const id = await createDraft();

    const response = await fixture.user.agent.post(`/invoices/${id}/issue`);

    expect(response.status).toBe(200);
    expect(response.body.invoice.status).toBe("issued");
    expect(response.body.invoice.invoiceNumber).toBe("INV-2026-0001");
  });

  it("numbers sequentially with no gaps", async () => {
    const numbers: string[] = [];

    for (let index = 0; index < 3; index += 1) {
      const id = await createDraft();
      const response = await fixture.user.agent.post(`/invoices/${id}/issue`);
      numbers.push(response.body.invoice.invoiceNumber as string);
    }

    expect(numbers).toEqual([
      "INV-2026-0001",
      "INV-2026-0002",
      "INV-2026-0003",
    ]);
  });

  it("issues no duplicate numbers under concurrent requests", async () => {
    const ids = await Promise.all([
      createDraft(),
      createDraft(),
      createDraft(),
      createDraft(),
      createDraft(),
    ]);

    // All five at once. Without the row lock in allocateInvoiceNumber these
    // read the same nextValue and either collide on the unique constraint or
    // hand out the same number twice.
    const responses = await Promise.all(
      ids.map((id) => fixture.user.agent.post(`/invoices/${id}/issue`)),
    );

    for (const response of responses) {
      expect(response.status).toBe(200);
    }

    const numbers = responses
      .map((response) => response.body.invoice.invoiceNumber as string)
      .sort();

    expect(new Set(numbers).size).toBe(5);
    expect(numbers).toEqual([
      "INV-2026-0001",
      "INV-2026-0002",
      "INV-2026-0003",
      "INV-2026-0004",
      "INV-2026-0005",
    ]);
  });

  it("refuses to issue a non-compliant invoice and returns the findings", async () => {
    // Issued 20 days after the date of supply. Article 67 allows 14.
    const id = await createDraft({
      supplyDate: "2026-07-01",
      issueDate: "2026-07-21",
    });

    const response = await fixture.user.agent.post(`/invoices/${id}/issue`);

    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe("UNPROCESSABLE");

    const codes = (
      response.body.error.details.findings as { code: string }[]
    ).map((finding) => finding.code);
    expect(codes).toContain("ISSUE_DEADLINE_MISSED");

    // Still a draft, still unnumbered.
    const after = await prisma.invoice.findUniqueOrThrow({ where: { id } });
    expect(after.status).toBe("draft");
    expect(after.invoiceNumber).toBeNull();
  });

  it("burns no number when issuing is refused", async () => {
    const doomed = await createDraft({ issueDate: "2026-07-21" });
    const refused = await fixture.user.agent.post(`/invoices/${doomed}/issue`);
    expect(refused.status).toBe(422);

    // The next valid invoice must still be 0001. A gap here is the thing an
    // auditor asks about, and it is why the allocation happens inside the
    // transaction that the refusal rolls back.
    const good = await createDraft();
    const issued = await fixture.user.agent.post(`/invoices/${good}/issue`);

    expect(issued.status).toBe(200);
    expect(issued.body.invoice.invoiceNumber).toBe("INV-2026-0001");
  });

  it("freezes the seller details at issue", async () => {
    const id = await createDraft();
    await fixture.user.agent.post(`/invoices/${id}/issue`);

    // Change the organisation afterwards.
    await fixture.user.agent
      .patch(`/organisations/${fixture.organisationId}`)
      .send({ name: "Renamed Trading LLC" });

    const xml = await fixture.user.agent.get(`/invoices/${id}/xml`);

    // The issued document still carries the name it was issued under.
    expect(xml.text).toContain("Al Noor Trading &amp; Contracting LLC");
    expect(xml.text).not.toContain("Renamed Trading LLC");
  });

  it("cannot be issued twice", async () => {
    const id = await createDraft();
    await fixture.user.agent.post(`/invoices/${id}/issue`);

    const second = await fixture.user.agent.post(`/invoices/${id}/issue`);

    expect(second.status).toBe(409);
  });

  it("refuses to edit an issued invoice", async () => {
    const id = await createDraft();
    await fixture.user.agent.post(`/invoices/${id}/issue`);

    const response = await fixture.user.agent
      .patch(`/invoices/${id}`)
      .send(validInvoice(fixture));

    expect(response.status).toBe(409);
  });
});

describe("GET /invoices/:id/xml", () => {
  let fixture: Fixture;

  beforeEach(async () => {
    fixture = await setUpOrganisation();
  });

  it("serves UBL as application/xml", async () => {
    const draft = await fixture.user.agent
      .post("/invoices")
      .send(validInvoice(fixture));
    const id = draft.body.invoice.id as string;
    await fixture.user.agent.post(`/invoices/${id}/issue`);

    const response = await fixture.user.agent.get(`/invoices/${id}/xml`);

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toBe(
      "application/xml; charset=utf-8",
    );
    expect(response.text).toMatch(/^<\?xml version="1\.0" encoding="UTF-8"\?>/);
    expect(response.text).toContain("<cbc:ID>INV-2026-0001</cbc:ID>");
  });

  it("will not serve XML for a draft", async () => {
    const draft = await fixture.user.agent
      .post("/invoices")
      .send(validInvoice(fixture));

    const response = await fixture.user.agent.get(
      `/invoices/${draft.body.invoice.id as string}/xml`,
    );

    expect(response.status).toBe(409);
  });
});

/**
 * Ownership isolation.
 *
 * Every one of these asserts 404 rather than 403. A 403 would confirm the
 * record exists, and that is enough to walk a range of ids and learn how much
 * business someone else is doing.
 */
describe("ownership isolation", () => {
  let owner: Fixture;
  let stranger: TestUser;
  let invoiceId: string;

  beforeEach(async () => {
    owner = await setUpOrganisation();
    stranger = await registerUser();

    const draft = await owner.user.agent
      .post("/invoices")
      .send(validInvoice(owner));
    invoiceId = draft.body.invoice.id as string;
  });

  it("hides another user's invoice behind 404, not 403", async () => {
    const response = await stranger.agent.get(`/invoices/${invoiceId}`);

    expect(response.status).toBe(404);
    expect(response.status).not.toBe(403);
  });

  it("hides another user's organisation", async () => {
    const response = await stranger.agent.get(
      `/organisations/${owner.organisationId}`,
    );

    expect(response.status).toBe(404);
  });

  it("hides another user's customer", async () => {
    const response = await stranger.agent.get(`/customers/${owner.customerId}`);

    expect(response.status).toBe(404);
  });

  it("will not list invoices for an organisation it does not own", async () => {
    const response = await stranger.agent
      .get("/invoices")
      .query({ organisationId: owner.organisationId });

    expect(response.status).toBe(404);
  });

  it("will not issue another user's invoice", async () => {
    const response = await stranger.agent.post(`/invoices/${invoiceId}/issue`);

    expect(response.status).toBe(404);

    // And the draft is untouched.
    const after = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
    });
    expect(after.status).toBe("draft");
  });

  it("will not edit or delete another user's invoice", async () => {
    const patched = await stranger.agent
      .patch(`/invoices/${invoiceId}`)
      .send(validInvoice(owner));
    expect(patched.status).toBe(404);

    const deleted = await stranger.agent.delete(`/invoices/${invoiceId}`);
    expect(deleted.status).toBe(404);

    expect(await prisma.invoice.count({ where: { id: invoiceId } })).toBe(1);
  });

  it("will not download another user's XML", async () => {
    await owner.user.agent.post(`/invoices/${invoiceId}/issue`);

    const response = await stranger.agent.get(`/invoices/${invoiceId}/xml`);

    expect(response.status).toBe(404);
  });

  it("will not attach a customer belonging to another organisation", async () => {
    const strangerOrg = await setUpOrganisation(stranger);

    const response = await stranger.agent.post("/invoices").send({
      ...validInvoice(strangerOrg),
      // The stranger's own organisation, but somebody else's customer.
      customerId: owner.customerId,
    });

    expect(response.status).toBe(404);
  });

  it("refuses everything when not signed in", async () => {
    for (const call of [
      request(app)
        .get("/invoices")
        .query({ organisationId: owner.organisationId }),
      request(app).get(`/invoices/${invoiceId}`),
      request(app).post(`/invoices/${invoiceId}/issue`),
      request(app).get(`/invoices/${invoiceId}/xml`),
      request(app).get("/organisations"),
    ]) {
      expect((await call).status).toBe(401);
    }
  });
});
