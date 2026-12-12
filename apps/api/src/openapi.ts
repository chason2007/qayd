/**
 * The OpenAPI description, hand-written.
 *
 * Generating it from the zod schemas was the alternative. It would stay in
 * step automatically, at the cost of another dependency and a document whose
 * prose is whatever the generator infers — and the prose is the part worth
 * having here. A reader of these endpoints needs to know that totals are
 * recomputed and rejected rather than stored, that 404 means "not yours", and
 * that issuing is refused on a compliance error without consuming a number.
 * None of that comes out of a type.
 *
 * The request shapes are still enforced by the zod schemas in
 * src/validation; this document describes them, it does not implement them.
 */

const AMOUNT_DESCRIPTION =
  "Integer number of fils (1 AED = 100 fils). Never a decimal.";

const errorResponse = {
  type: "object",
  properties: {
    error: {
      type: "object",
      properties: {
        code: { type: "string" },
        message: { type: "string" },
        details: {},
      },
      required: ["code", "message"],
    },
  },
} as const;

const finding = {
  type: "object",
  description:
    "A compliance finding, citing the provision it comes from. Severity 'error' blocks issuing; 'warning' does not.",
  properties: {
    severity: { type: "string", enum: ["error", "warning"] },
    code: { type: "string", example: "SIMPLIFIED_OVER_LIMIT" },
    rule: { type: "string", example: "Regulation Art. 59(5)(b)" },
    message: { type: "string" },
    field: { type: "string" },
  },
} as const;

const invoiceLineInput = {
  type: "object",
  required: ["id", "name", "quantity", "unitPrice"],
  properties: {
    id: {
      type: "string",
      description:
        'The identifier shown on the document and in the XML — "1", "2", "3". Unique within the invoice.',
    },
    name: { type: "string" },
    nameAr: { type: "string", nullable: true },
    description: { type: "string", nullable: true },
    descriptionAr: { type: "string", nullable: true },
    quantity: {
      type: "number",
      description: "May be fractional, and negative on a credit note.",
    },
    unitCode: {
      type: "string",
      default: "C62",
      description: 'UN/ECE Rec 20 unit code. "C62" is each, "HUR" hour.',
    },
    unitPrice: {
      type: "integer",
      description:
        "Integer in 1/10,000 AED, giving four decimal places. Exclusive of tax, before any line discount.",
    },
    discountFils: {
      type: "integer",
      default: 0,
      description: `Article 59(1)(i). ${AMOUNT_DESCRIPTION} Cannot be negative.`,
    },
    taxCategoryCode: {
      type: "string",
      enum: ["S", "Z", "E", "O"],
      default: "S",
      description:
        "UNCL5305: S standard-rated, Z zero-rated, E exempt, O outside scope.",
    },
    taxRatePercent: { type: "number", default: 5 },
  },
} as const;

const invoiceInput = {
  type: "object",
  required: ["issueDate", "supplyDate", "lines"],
  properties: {
    customerId: { type: "string", format: "uuid", nullable: true },
    invoiceTypeCode: {
      type: "string",
      enum: ["380", "381", "383", "386"],
      default: "380",
      description: "UNCL1001. 380 invoice, 381 credit note.",
    },
    issueDate: { type: "string", format: "date" },
    supplyDate: {
      type: "string",
      format: "date",
      description:
        "Article 59(1)(f). Also the date whose Central Bank rate governs any conversion, and the date the 14-day deadline runs from.",
    },
    paymentDueDate: { type: "string", format: "date", nullable: true },
    simplified: {
      type: "boolean",
      default: false,
      description:
        "Permitted only where the recipient is not VAT-registered, or is registered and the consideration is AED 10,000 or less. Must be issued on the date of supply.",
    },
    currencyCode: {
      type: "string",
      default: "AED",
      minLength: 3,
      maxLength: 3,
    },
    exchangeRateToAed: {
      type: "number",
      nullable: true,
      description:
        "Required for a non-AED invoice. Article 69: the Central Bank of the UAE rate at the date of supply — not the invoice date.",
    },
    reverseCharge: { type: "boolean", default: false },
    reverseChargeNote: { type: "string", nullable: true },
    paymentMeansCode: { type: "string", default: "30" },
    paymentTerms: { type: "string", nullable: true },
    notes: { type: "string", nullable: true },
    transactionFlags: {
      type: "object",
      description:
        "The eight named conditions behind the invoice transaction type code. TODO(spec): the MoF field list names eight while describing the field as seven 1/0 flags.",
      additionalProperties: { type: "boolean" },
    },
    lines: { type: "array", minItems: 1, items: invoiceLineInput },
    expectedTotals: {
      type: "object",
      description:
        "Optional cross-check. Compared against the server's own computation and never stored; a disagreement is a 409.",
      properties: {
        taxExclusiveFils: { type: "integer" },
        taxTotalFils: { type: "integer" },
        taxInclusiveFils: { type: "integer" },
      },
    },
  },
} as const;

const partyFields = {
  name: { type: "string" },
  nameAr: { type: "string", nullable: true },
  trn: {
    type: "string",
    nullable: true,
    description:
      "15-digit FTA Tax Registration Number. Format-validated only: the FTA publishes no checksum algorithm, and an invented one would reject valid TRNs.",
  },
  addressLine1: { type: "string" },
  addressLine2: { type: "string", nullable: true },
  city: { type: "string" },
  countrySubdivision: { type: "string", description: "Emirate." },
  countryCode: { type: "string", minLength: 2, maxLength: 2 },
} as const;

const json = (schema: unknown) => ({
  content: { "application/json": { schema } },
});

const errors = {
  400: { description: "Validation failed.", ...json(errorResponse) },
  401: { description: "Not signed in.", ...json(errorResponse) },
  404: {
    description:
      "Not found — returned instead of 403 when a record belongs to another user, so that its existence is not confirmed.",
    ...json(errorResponse),
  },
  409: { description: "Conflict.", ...json(errorResponse) },
} as const;

export const openApiDocument = {
  openapi: "3.0.3",

  info: {
    title: "Qayd API",
    version: "1.0.0",
    description: `UAE tax invoices that reconcile.

Issues Article 59 tax invoices and emits PINT AE (UBL 2.1) XML for the UAE's electronic invoicing system.

**Money.** Every amount in this API is an integer number of fils (1 AED = 100 fils), and unit prices are integers in 1/10,000 AED. No endpoint accepts or returns a decimal amount. A fractional value in a monetary field is rejected rather than rounded, because a client sending 10.1 for a discount is working in dirhams and the error is a factor of a hundred.

**Totals are computed, not accepted.** Every write recomputes them from the lines with the core package. A client may send its own as a cross-check; they are compared and the request rejected on disagreement, never stored.

**Not certified.** This generates structurally correct UBL. Three values in the serializer are marked TODO(spec) and are not confirmed against the published PINT AE data dictionary, and the output has not been validated against the official UAE schema or schematron. See the repository README.`,
    license: { name: "MIT" },
  },

  servers: [{ url: "/", description: "This server" }],

  tags: [
    { name: "Auth", description: "Registration, login and the current user." },
    {
      name: "Organisations",
      description: "The user's own business — the seller.",
    },
    { name: "Customers", description: "The customer book." },
    {
      name: "Invoices",
      description: "Drafting, issuing and serving invoices.",
    },
    { name: "Health", description: "Liveness and readiness." },
  ],

  components: {
    securitySchemes: {
      sessionCookie: {
        type: "apiKey",
        in: "cookie",
        name: "qayd_session",
        description:
          "Set by /auth/login and /auth/register. httpOnly, SameSite=Lax, and Secure in production, so it is not readable by script. The token carries a session id, and every request checks that the session has not been revoked.",
      },
    },
    schemas: { Finding: finding, Error: errorResponse },
  },

  security: [{ sessionCookie: [] }],

  paths: {
    "/health": {
      get: {
        tags: ["Health"],
        summary: "Liveness and readiness",
        description:
          "Includes a database round-trip. A process that is running but cannot reach MySQL reports 503, because otherwise a broken deployment looks healthy.",
        security: [],
        responses: {
          200: { description: "Healthy." },
          503: { description: "The database is unreachable." },
        },
      },
    },

    "/auth/register": {
      post: {
        tags: ["Auth"],
        summary: "Create an account and sign in",
        security: [],
        requestBody: {
          required: true,
          ...json({
            type: "object",
            required: ["email", "password", "name"],
            properties: {
              email: { type: "string", format: "email" },
              password: {
                type: "string",
                minLength: 10,
                maxLength: 200,
                description:
                  "At least 10 characters. No composition rules: they push people towards Passw0rd! and no further.",
              },
              name: { type: "string" },
            },
          }),
        },
        responses: {
          201: { description: "Created, and signed in." },
          400: errors[400],
          409: {
            description: "That email already has an account.",
            ...json(errorResponse),
          },
          429: { description: "Too many attempts." },
        },
      },
    },

    "/auth/login": {
      post: {
        tags: ["Auth"],
        summary: "Sign in",
        description:
          "A wrong password and an unknown address return the same status and the same message, and take roughly the same time, so that this endpoint cannot be used to discover which addresses hold accounts.",
        security: [],
        requestBody: {
          required: true,
          ...json({
            type: "object",
            required: ["email", "password"],
            properties: {
              email: { type: "string", format: "email" },
              password: { type: "string" },
            },
          }),
        },
        responses: {
          200: { description: "Signed in." },
          401: {
            description: "Email or password is incorrect.",
            ...json(errorResponse),
          },
          429: { description: "Too many attempts." },
        },
      },
    },

    "/auth/logout": {
      post: {
        tags: ["Auth"],
        summary: "Sign out",
        description:
          "Revokes the session server-side as well as clearing the cookie, so a token that was captured stops working.",
        responses: { 204: { description: "Signed out." }, 401: errors[401] },
      },
    },

    "/auth/me": {
      get: {
        tags: ["Auth"],
        summary: "The signed-in user",
        responses: { 200: { description: "The user." }, 401: errors[401] },
      },
    },

    "/organisations": {
      get: {
        tags: ["Organisations"],
        summary: "List the user's organisations",
        responses: { 200: { description: "Organisations." }, 401: errors[401] },
      },
      post: {
        tags: ["Organisations"],
        summary: "Create an organisation",
        requestBody: {
          required: true,
          ...json({
            type: "object",
            required: [
              "name",
              "addressLine1",
              "city",
              "countrySubdivision",
              "countryCode",
            ],
            properties: {
              ...partyFields,
              legalId: { type: "string", nullable: true },
              legalIdType: {
                type: "string",
                enum: ["TL", "EID", "PAS", "CD"],
                nullable: true,
              },
            },
          }),
        },
        responses: {
          201: { description: "Created." },
          400: errors[400],
          401: errors[401],
        },
      },
    },

    "/organisations/{id}": {
      parameters: [
        {
          name: "id",
          in: "path",
          required: true,
          schema: { type: "string", format: "uuid" },
        },
      ],
      get: {
        tags: ["Organisations"],
        summary: "Fetch an organisation",
        responses: {
          200: { description: "The organisation." },
          401: errors[401],
          404: errors[404],
        },
      },
      patch: {
        tags: ["Organisations"],
        summary: "Update an organisation",
        description:
          "Does not change invoices already issued: they render from the snapshot frozen at issue, so correcting an address here affects future documents only.",
        requestBody: { required: true, ...json({ type: "object" }) },
        responses: {
          200: { description: "Updated." },
          400: errors[400],
          401: errors[401],
          404: errors[404],
        },
      },
    },

    "/customers": {
      get: {
        tags: ["Customers"],
        summary: "List customers",
        parameters: [
          {
            name: "organisationId",
            in: "query",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        responses: {
          200: { description: "Customers." },
          401: errors[401],
          404: errors[404],
        },
      },
      post: {
        tags: ["Customers"],
        summary: "Add a customer",
        requestBody: {
          required: true,
          ...json({
            type: "object",
            required: [
              "organisationId",
              "name",
              "addressLine1",
              "city",
              "countrySubdivision",
              "countryCode",
            ],
            properties: {
              organisationId: { type: "string", format: "uuid" },
              ...partyFields,
            },
          }),
        },
        responses: {
          201: { description: "Created." },
          400: errors[400],
          401: errors[401],
          404: errors[404],
        },
      },
    },

    "/customers/{id}": {
      parameters: [
        {
          name: "id",
          in: "path",
          required: true,
          schema: { type: "string", format: "uuid" },
        },
      ],
      get: {
        tags: ["Customers"],
        summary: "Fetch a customer",
        responses: {
          200: { description: "The customer." },
          401: errors[401],
          404: errors[404],
        },
      },
      patch: {
        tags: ["Customers"],
        summary: "Update a customer",
        requestBody: { required: true, ...json({ type: "object" }) },
        responses: {
          200: { description: "Updated." },
          400: errors[400],
          401: errors[401],
          404: errors[404],
        },
      },
      delete: {
        tags: ["Customers"],
        summary: "Delete a customer",
        description:
          "Refused while the customer has invoices. Nothing would be destroyed — the reference is nulled rather than cascaded — but a user who deletes a contact does not expect to find invoices attributed to nobody.",
        responses: {
          204: { description: "Deleted." },
          401: errors[401],
          404: errors[404],
          409: {
            description: "The customer has invoices.",
            ...json(errorResponse),
          },
        },
      },
    },

    "/invoices": {
      get: {
        tags: ["Invoices"],
        summary: "List invoices",
        parameters: [
          {
            name: "organisationId",
            in: "query",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "status",
            in: "query",
            schema: { type: "string", enum: ["draft", "issued", "void"] },
          },
          {
            name: "from",
            in: "query",
            description: "Issue date, inclusive.",
            schema: { type: "string", format: "date" },
          },
          {
            name: "to",
            in: "query",
            description: "Issue date, inclusive.",
            schema: { type: "string", format: "date" },
          },
          {
            name: "page",
            in: "query",
            schema: { type: "integer", default: 1 },
          },
          {
            name: "pageSize",
            in: "query",
            schema: { type: "integer", default: 25, maximum: 100 },
          },
        ],
        responses: {
          200: { description: "A page of invoices, with pagination." },
          400: errors[400],
          401: errors[401],
          404: errors[404],
        },
      },
      post: {
        tags: ["Invoices"],
        summary: "Create a draft",
        description:
          "Creates a draft. No invoice number is allocated until the invoice is issued, so drafts never consume numbers and never leave gaps in the sequence.",
        requestBody: {
          required: true,
          ...json({
            allOf: [
              {
                type: "object",
                required: ["organisationId"],
                properties: {
                  organisationId: { type: "string", format: "uuid" },
                },
              },
              invoiceInput,
            ],
          }),
        },
        responses: {
          201: { description: "The draft, with totals and findings." },
          400: errors[400],
          401: errors[401],
          404: errors[404],
          409: {
            description: "Supplied totals disagree with the lines.",
            ...json(errorResponse),
          },
          422: {
            description: "The invoice is not valid.",
            ...json(errorResponse),
          },
        },
      },
    },

    "/invoices/{id}": {
      parameters: [
        {
          name: "id",
          in: "path",
          required: true,
          schema: { type: "string", format: "uuid" },
        },
      ],
      get: {
        tags: ["Invoices"],
        summary: "Fetch an invoice",
        description:
          "Totals and compliance findings are recomputed for the response rather than read from the stored columns, so the compliance panel can never show a stale verdict.",
        responses: {
          200: { description: "The invoice, with totals and findings." },
          401: errors[401],
          404: errors[404],
        },
      },
      patch: {
        tags: ["Invoices"],
        summary: "Replace a draft's contents",
        description:
          "Drafts only. Replaces the whole body including all lines. An issued invoice is immutable: correcting one is a credit note under Article 60, not an edit.",
        requestBody: { required: true, ...json(invoiceInput) },
        responses: {
          200: { description: "Updated." },
          400: errors[400],
          401: errors[401],
          404: errors[404],
          409: {
            description: "The invoice is issued, or the totals disagree.",
            ...json(errorResponse),
          },
        },
      },
      delete: {
        tags: ["Invoices"],
        summary: "Delete a draft",
        description:
          "Drafts only. Issued invoices are tax records and must be retained.",
        responses: {
          204: { description: "Deleted." },
          401: errors[401],
          404: errors[404],
          409: {
            description: "The invoice is issued.",
            ...json(errorResponse),
          },
        },
      },
    },

    "/invoices/{id}/issue": {
      parameters: [
        {
          name: "id",
          in: "path",
          required: true,
          schema: { type: "string", format: "uuid" },
        },
      ],
      post: {
        tags: ["Invoices"],
        summary: "Issue an invoice",
        description: `Allocates the next sequential number, checks compliance, freezes the parties and marks the invoice issued — all in one transaction.

Refused with 422 on any finding of severity \`error\`, and the findings are returned so they can be shown. A refusal consumes no number: the allocation is rolled back with the transaction, so the sequence stays gapless as Article 59(1)(d) requires.`,
        responses: {
          200: {
            description:
              "Issued. Any remaining warnings are returned in findings.",
          },
          401: errors[401],
          404: errors[404],
          409: {
            description: "Already issued, or void.",
            ...json(errorResponse),
          },
          422: {
            description: "Refused — compliance errors, returned in details.",
            ...json({
              allOf: [
                errorResponse,
                {
                  type: "object",
                  properties: {
                    error: {
                      type: "object",
                      properties: {
                        details: {
                          type: "object",
                          properties: {
                            findings: {
                              type: "array",
                              items: { $ref: "#/components/schemas/Finding" },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              ],
            }),
          },
        },
      },
    },

    "/invoices/{id}/xml": {
      parameters: [
        {
          name: "id",
          in: "path",
          required: true,
          schema: { type: "string", format: "uuid" },
        },
      ],
      get: {
        tags: ["Invoices"],
        summary: "The PINT AE (UBL 2.1) XML",
        description:
          "Under the mandate this, not the PDF, is the invoice. Refused for a draft, which has no number yet.",
        responses: {
          200: {
            description: "The UBL document.",
            content: {
              "application/xml": { schema: { type: "string" } },
            },
          },
          401: errors[401],
          404: errors[404],
          409: {
            description: "The invoice is a draft.",
            ...json(errorResponse),
          },
        },
      },
    },

    "/invoices/{id}/compliance": {
      parameters: [
        {
          name: "id",
          in: "path",
          required: true,
          schema: { type: "string", format: "uuid" },
        },
      ],
      get: {
        tags: ["Invoices"],
        summary: "Compliance findings only",
        description:
          "Each finding cites the provision it comes from, so a user can go and read it.",
        responses: {
          200: {
            description: "Findings.",
            ...json({
              type: "object",
              properties: {
                compliant: { type: "boolean" },
                findings: {
                  type: "array",
                  items: { $ref: "#/components/schemas/Finding" },
                },
              },
            }),
          },
          401: errors[401],
          404: errors[404],
        },
      },
    },
  },
} as const;
