import { Prisma, type PrismaClient } from "@prisma/client";

/**
 * Gapless sequential invoice numbering.
 *
 * Article 59(1)(d) requires a sequential number, or a unique number that
 * establishes the invoice's place in a sequence. Two properties follow, and
 * they are the reason this is not simply `count() + 1`:
 *
 *   No duplicates. Two requests issuing at the same moment must not be given
 *   the same number.
 *
 *   No gaps. A number must not be consumed by an attempt that then fails —
 *   an auditor asking why the books jump from 0041 to 0043 is a question
 *   nobody wants to answer with "a validation error, probably".
 *
 * Both come from doing the allocation inside the caller's transaction, with
 * the sequence row locked by SELECT ... FOR UPDATE. A second transaction
 * blocks on that lock until the first commits or rolls back, so it either
 * sees the incremented value or sees the original — never a value in
 * between, and never the same one twice.
 *
 * If the caller's transaction later rolls back, the increment rolls back with
 * it and the number is handed to the next attempt instead of being burnt.
 * That is what makes "issuing a non-compliant invoice is refused" leave no
 * gap behind.
 */

/** The transaction client Prisma hands to an interactive transaction. */
export type TransactionClient = Omit<
  PrismaClient,
  "$connect" | "$disconnect" | "$on" | "$transaction" | "$use" | "$extends"
>;

interface SequenceRow {
  id: string;
  nextValue: bigint;
  padding: number;
}

/**
 * Separate series per document type and per year.
 *
 * A credit note sharing a sequence with invoices makes the invoice numbering
 * look gappy to anyone reading only the invoices, and resetting per year is
 * what most UAE businesses already do on paper.
 */
export function sequencePrefixFor(
  invoiceTypeCode: string,
  issueDate: Date,
): string {
  const year = issueDate.getUTCFullYear();
  return invoiceTypeCode === "381" ? `CN-${year}-` : `INV-${year}-`;
}

async function lockSequence(
  tx: TransactionClient,
  organisationId: string,
  prefix: string,
): Promise<SequenceRow | undefined> {
  // Raw, because this is the one thing Prisma's query API cannot express:
  // the row must be locked for the remainder of the transaction, and
  // findFirst takes no lock at all.
  const rows = await tx.$queryRaw<SequenceRow[]>`
    SELECT id, nextValue, padding
    FROM number_sequences
    WHERE organisationId = ${organisationId} AND prefix = ${prefix}
    FOR UPDATE
  `;

  return rows[0];
}

/**
 * Takes the next number in the series, inside the caller's transaction.
 *
 * Must be called within prisma.$transaction. Called outside one, the lock
 * would be released the instant the SELECT returned and two concurrent
 * issues could read the same value.
 */
export async function allocateInvoiceNumber(
  tx: TransactionClient,
  organisationId: string,
  prefix: string,
): Promise<string> {
  let sequence = await lockSequence(tx, organisationId, prefix);

  if (!sequence) {
    // First invoice in this series. Two concurrent first issues both find no
    // row and both try to create one; the unique constraint on
    // (organisationId, prefix) lets exactly one win.
    try {
      const created = await tx.numberSequence.create({
        data: { organisationId, prefix, nextValue: 1n },
        select: { id: true, nextValue: true, padding: true },
      });
      sequence = created;
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== "P2002"
      ) {
        throw error;
      }

      // The loser of that race re-reads, now taking the lock. Recovering
      // from a failed insert inside a transaction works on MySQL, where a
      // constraint violation does not poison the transaction — on PostgreSQL
      // this would need a savepoint.
      sequence = await lockSequence(tx, organisationId, prefix);

      if (!sequence) {
        throw new Error(
          `Could not allocate an invoice number for prefix "${prefix}".`,
        );
      }
    }
  }

  const value = sequence.nextValue;

  await tx.numberSequence.update({
    where: { id: sequence.id },
    data: { nextValue: value + 1n },
  });

  return `${prefix}${String(value).padStart(sequence.padding, "0")}`;
}
