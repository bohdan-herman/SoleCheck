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
