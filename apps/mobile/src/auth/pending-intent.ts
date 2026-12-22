/**
 * The action a guest (or an unverified user) asked for before a gate
 * (design.md § 3.3): «Napsat prodejci», «Nový inzerát», «Pokračovat k
 * doručení». The gate stores where the action leads; after sign-in or
 * verification the app goes there. Kept in memory only: an intent does not
 * survive an app restart, and holds no personal data.
 */
export type GateReason = 'buy' | 'chat' | 'sell';

export type PendingIntent = { reason: GateReason; href: string };

let pending: PendingIntent | null = null;

export function setPendingIntent(intent: PendingIntent): void {
  pending = intent;
}

/** Returns the stored intent once and forgets it. */
export function takePendingIntent(): PendingIntent | null {
  const intent = pending;
  pending = null;
  return intent;
}

export function peekPendingIntent(): PendingIntent | null {
  return pending;
}

export function clearPendingIntent(): void {
  pending = null;
}
