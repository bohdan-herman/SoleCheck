/** The `code` of a Better Auth APIError (e.g. `INVALID_OTP`), or null for anything else. */
export function libraryErrorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('body' in error)) return null;
  const body: unknown = error.body;
  if (typeof body !== 'object' || body === null || !('code' in body)) return null;
  return typeof body.code === 'string' ? body.code : null;
}
