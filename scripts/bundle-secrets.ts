/**
 * Pure helpers for scripts/check-bundle-secrets.ts: which values count as
 * secrets and where they leaked. Never returns a secret value itself.
 */

/** Variable names whose values are secrets (or carry credentials). */
const SECRET_NAME =
  /SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE|SALT|API_KEY|DATABASE_URL|CONNECTION_STRING|CANARY/i;
/** Looks like a secret, but is sent to every phone on purpose (architecture.md, variables). */
const PUBLIC_NAMES = new Set(['EXPO_PUBLIC_PACKETA_API_KEY']);
const MIN_SECRET_LENGTH = 8;

/** Generic shapes that must never ship, whatever their source. */
export const LEAK_PATTERNS: readonly { name: string; pattern: RegExp }[] = [
  { name: 'postgres URL with a password', pattern: /postgres(?:ql)?:\/\/[^\s:/@"'`]+:[^\s@/"'`]+@/i },
  // Header followed by key material; library code that merely checks for the header does not match.
  { name: 'private key block', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----\s*[A-Za-z0-9+/=]{40}/ },
];

export type Marker = { source: string; name: string; value: string };

/** Secret-looking `NAME=value` pairs of a dotenv-style file (`.env*`, `.dev.vars*`). */
export function secretMarkers(source: string, text: string): Marker[] {
  const markers: Marker[] = [];
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match) continue;
    const [, name = '', raw = ''] = match;
    const value = raw.replace(/^(['"])(.*)\1$/, '$2');
    if (SECRET_NAME.test(name) && !PUBLIC_NAMES.has(name) && value.length >= MIN_SECRET_LENGTH)
      markers.push({ source, name, value });
  }
  return markers;
}

export type Leak = { file: string; what: string };

/** Every marker or pattern found in a bundle file, described without the secret. */
export function findLeaks(file: string, content: string, markers: readonly Marker[]): Leak[] {
  const leaks: Leak[] = [];
  for (const marker of markers) {
    if (content.includes(marker.value))
      leaks.push({ file, what: `value of ${marker.name} from ${marker.source}` });
  }
  for (const { name, pattern } of LEAK_PATTERNS) {
    if (pattern.test(content)) leaks.push({ file, what: name });
  }
  return leaks;
}

/** Local env files must never be part of the static assets. */
export function isEnvFile(fileName: string): boolean {
  return /^\.env(\..*)?$|^\.dev\.vars(\..*)?$/.test(fileName);
}
