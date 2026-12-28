/**
 * Serializable transactions that raced with another one.
 */

const MAX_ATTEMPTS = 3;

/**
 * A transaction Postgres aborted because it raced with another one (40001
 * serialization failure, 40P01 deadlock): nothing was written, retry it.
 * Prisma reports it as P2034, but with the pg driver adapter it can also
 * surface raw, as a DriverAdapterError named after its kind.
 */
export function isSerializationFailure(err) {
  if (!err) return false;
  if (err.code === 'P2034' || err.cause?.kind === 'TransactionWriteConflict') return true;
  if (['40001', '40P01'].includes(err.cause?.originalCode ?? err.code)) return true;
  return /TransactionWriteConflict|write conflict|could not serialize|deadlock detected/i.test(String(err.message ?? ''));
}

/**
 * Run `transaction` again when it lost a race, up to 3 times in all. Each run
 * reads what the winner wrote. Any other error, and the last conflict, go up
 * unchanged. Pass only the transaction: whatever runs after it is not undone.
 *
 * @template T
 * @param {() => Promise<T>} transaction
 * @returns {Promise<T>}
 */
export async function retryOnConflict(transaction) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await transaction();
    } catch (err) {
      if (attempt === MAX_ATTEMPTS || !isSerializationFailure(err)) throw err;
    }
  }
}
