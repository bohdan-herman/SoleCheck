import { z } from 'zod';

const ApiBaseUrl = z.url({ protocol: /^https?$/ }).transform((url) => url.replace(/\/+$/, ''));

/**
 * Base URL of the Worker, inlined by Expo at bundle time (eas.json per build
 * profile, `.env` for `expo start`). Plain http is accepted only in
 * development, for the local Worker on the LAN.
 */
export function readApiBaseUrl(
  raw: string | undefined = process.env.EXPO_PUBLIC_API_BASE_URL,
  isDevelopment: boolean = __DEV__,
): string {
  const url = ApiBaseUrl.parse(raw);
  if (!isDevelopment && !url.startsWith('https://')) throw new Error('The API base URL must use https.');
  return url;
}

/** Public by design, and only of the test mode: a live key must not get into the app by mistake (architecture.md § 7.2). */
const StripeKey = z.string().regex(/^pk_test_\w+$/);
const PacketaKey = z.string().regex(/^\w{8,64}$/);

/** Null when the build has no usable key: then nothing can be paid. */
export function readStripeKey(
  raw: string | undefined = process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY,
): string | null {
  return StripeKey.safeParse(raw).data ?? null;
}

/** Null when the build has no usable key: then the pick-up point is typed in (D2-5). */
export function readPacketaKey(
  raw: string | undefined = process.env.EXPO_PUBLIC_PACKETA_API_KEY,
): string | null {
  return PacketaKey.safeParse(raw).data ?? null;
}
