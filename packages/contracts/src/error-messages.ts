import { formatCzk, PAYMENT_MAX_CZK } from '@solecheck/domain';
import type { ApiErrorCode } from './common.ts';

/**
 * Default Czech texts per error code (docs/design.md § 6.9). The API puts them
 * into `Error.message`; the app falls back to them when it has no
 * screen-specific text. Screen-specific texts stay with their screens.
 */
const GENERIC = 'Něco se pokazilo. Zkuste to znovu.';

export const ERROR_MESSAGES_CS: Readonly<Record<ApiErrorCode, string>> = {
  validation_failed: 'Zkontrolujte vyplněné údaje.',
  unauthenticated: 'Přihlášení vypršelo. Přihlaste se znovu.',
  forbidden: 'Na tuto akci nemáte oprávnění.',
  not_found: 'Tato položka už neexistuje.',
  email_not_verified: 'Nejdřív ověřte e-mail.',
  email_taken: 'Účet s tímto e-mailem už existuje.',
  weak_password: 'Toto heslo je příliš běžné. Zvolte jiné.',
  invalid_credentials: 'Nesprávný e-mail nebo heslo.',
  google_account: 'Tento účet používá přihlášení přes Google.',
  reauth_required: 'Z bezpečnostních důvodů se přihlaste znovu.',
  invalid_code: 'Kód není správný.',
  code_expired: 'Platnost kódu vypršela. Pošlete si nový.',
  too_many_attempts: 'Příliš mnoho pokusů. Pošlete si nový kód.',
  no_password: 'Tento účet nemá heslo, přihlašujete se přes Google.',
  invalid_redirect_uri: GENERIC,
  invalid_ticket: GENERIC,
  invalid_state: 'Stav se mezitím změnil.',
  version_conflict: 'Inzerát se mezitím změnil. Načetli jsme aktuální verzi.',
  reserved: 'Pár se právě kupuje. Zkuste to za pár minut.',
  photos_incomplete: 'Chybí některé fotky.',
  listing_incomplete: 'Doplňte velikost, stav a cenu.',
  product_archived: 'Tento model už nelze prodávat.',
  own_listing: 'Jde o váš vlastní inzerát.',
  own_message: 'Vlastní zprávu nelze nahlásit.',
  listing_unavailable: 'Jeden z párů už není k dispozici.',
  payment_too_large: `Najednou lze zaplatit nejvýše ${formatCzk(PAYMENT_MAX_CZK)}. Rozdělte nákup.`,
  payment_provider_error: 'Platbu se nepodařilo zpracovat. Zkuste to znovu.',
  funds_released: 'Peníze už byly uvolněny prodejci.',
  refund_in_progress: 'Vracení peněz právě probíhá. Zkuste to za chvíli.',
  insufficient_funds: 'Částka je vyšší než zůstatek',
  below_minimum: 'Minimální výplata je 200 Kč.',
  payout_open: 'Už máte otevřenou žádost o výplatu.',
  payout_details_missing: 'Doplňte bankovní účet.',
  invalid_iban: 'Neplatné číslo účtu. Zkontrolujte ho.',
  open_orders: 'Máte nedokončené objednávky.',
  wallet_not_empty: 'V peněžence ještě máte peníze.',
  last_admin: 'Jste jediný administrátor.',
  own_role: 'Svou vlastní roli změnit nelze.',
  sku_taken: 'Model s tímto SKU už existuje.',
  payload_too_large: 'Fotku se nepodařilo nahrát. Vyfoťte ji znovu.',
  unsupported_media_type: 'Fotku se nepodařilo nahrát. Vyfoťte ji znovu.',
  idempotency_mismatch: GENERIC,
  rate_limited: 'Moc rychle. Zkuste to za chvíli.',
  ai_daily_cap: 'Dnešní limit AI kontrol je vyčerpán. Koncept zůstane uložený, zkuste to zítra.',
  internal_error: GENERIC,
};
