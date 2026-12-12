import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "../prisma";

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

/**
 * Creates the sequence row if this series has never been used, OUTSIDE the
 * caller's transaction.
 *
 * This exists because of a deadlock that only appears under concurrency, and
 * only on the very first issue of a series. When no row exists yet, every
 * concurrent transaction finds nothing and races to INSERT the same unique
 * (organisationId, prefix). In InnoDB those inserts take conflicting locks on
 * the unique index while each transaction is also holding its other locks,
 * and MySQL resolves it by killing one with a deadlock error — which is not a
 * duplicate-key error, so catching P2002 does not help.
 *
 * Doing it here, in its own autocommit statement, makes the lock window a
 * single statement long. The loser gets an ordinary duplicate-key error
 * rather than a deadlock, and swallowing that is correct: somebody else
 * created the row, which is exactly the outcome wanted.
 *
 * By the time the issue transaction opens, the row is guaranteed to exist, so
 * SELECT ... FOR UPDATE always finds it and the transactions queue cleanly
 * behind one lock instead of fighting over an insert.
 */
export async function ensureSequenceExists(
  organisationId: string,
  prefix: string,
): Promise<void> {
  const existing = await prisma.numberSequence.findUnique({
    where: { organisationId_prefix: { organisationId, prefix } },
    select: { id: true },
  });

  if (existing) return;

  try {
    await prisma.numberSequence.create({
      data: { organisationId, prefix, nextValue: 1n },
    });
  } catch (error) {
    // Someone else created it between the check and the insert. Fine.
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return;
    }
    throw error;
  }
}

/**
 * Runs a transaction, retrying if MySQL kills it to break a deadlock.
 *
 * A deadlock is not a bug in itself — it is how InnoDB resolves two
 * transactions wanting the same rows in a different order, and the documented
 * remedy is to retry the whole transaction. It is safe here precisely because
 * the issue flow is all-or-nothing: a killed transaction has already been
 * rolled back, so no number was consumed and nothing was half-written.
 *
 * Only deadlocks and lock-wait timeouts are retried. A compliance refusal is
 * an HttpError and must surface on the first attempt, not be run three more
 * times.
 */
export async function withDeadlockRetry<T>(
  operation: () => Promise<T>,
  attempts = 3,
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!isRetryableDatabaseError(error) || attempt === attempts) throw error;

      lastError = error;
      // A short, growing pause. Retrying instantly tends to reproduce the
      // same collision between the same two transactions.
      await new Promise((resolve) => setTimeout(resolve, 25 * attempt));
    }
  }

  throw lastError;
}

function isRetryableDatabaseError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    // P2034: "Transaction failed due to a write conflict or a deadlock."
    if (error.code === "P2034") return true;
  }

  const message = error instanceof Error ? error.message : String(error);
  return (
    message.includes("Deadlock found") ||
    message.includes("Lock wait timeout exceeded") ||
    message.includes("try restarting transaction")
  );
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
