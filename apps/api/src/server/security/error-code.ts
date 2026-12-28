/** What a code looks like (`P2028`, `40P01`, `ECONNREFUSED`, `FAILED_TO_GET_SESSION`): never a sentence with data. */
const CODE = /^\w{1,40}$/;
/** An error may, by mistake, be its own cause. */
const MAX_DEPTH = 5;

function property(value: unknown, name: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, name) : undefined;
}

/** Of an error of ours, of Prisma or of Better Auth (`body.code`), or of what a database driver wraps. */
function codesOf(error: unknown): string[] {
  const candidates = [property(error, 'code'), property(property(error, 'body'), 'code')];
  // Prisma's driver adapter keeps the SQLSTATE of Postgres apart from its own words.
  candidates.push(property(error, 'originalCode'));
  return candidates.filter((code): code is string => typeof code === 'string' && CODE.test(code));
}

/** What it was caused by; Prisma puts an error of the driver into `meta` instead. */
const causeOf = (error: unknown): unknown =>
  property(error, 'cause') ?? property(property(error, 'meta'), 'driverAdapterError');

/**
 * The codes along the chain of causes, from the outside in, e.g.
 * `FAILED_TO_GET_SESSION<P2028`. Only codes: messages can quote rows and
 * parameters (architecture.md § 13.5).
 */
export function errorCodeOf(error: unknown): string | undefined {
  const codes: string[] = [];
  let current = error;
  for (let depth = 0; depth < MAX_DEPTH && current != null; depth += 1) {
    codes.push(...codesOf(current));
    current = causeOf(current);
  }
  const chain = [...new Set(codes)].join('<');
  return chain === '' ? undefined : chain;
}

/** What a log line says about an error, whatever has been thrown. */
export function errorFields(error: unknown): { errorName: string; errorCode: string | undefined } {
  return { errorName: error instanceof Error ? error.name : 'unknown', errorCode: errorCodeOf(error) };
}
