import { formatCzk } from '@solecheck/domain';

/**
 * Czech e-mails: one-time codes (architecture.md § 10.2, design.md § 6.1
 * A3–A5), sales, cancelled orders and payouts. Plain text only: no links, nothing a mail client could
 * rewrite.
 */
export type MailTemplate =
  | 'email_verification'
  | 'password_reset'
  | 'order_sold'
  | 'order_cancelled'
  | 'payout_paid'
  | 'payout_rejected';

export type RenderedMail = { template: MailTemplate; subject: string; text: string };

const CODE_TTL_MINUTES = 15;

const FOOTER = '\n\nTým SoleCheck';

export function verificationCodeMail(code: string): RenderedMail {
  return {
    template: 'email_verification',
    subject: 'Ověřovací kód SoleCheck',
    text:
      `Dobrý den,\n\nváš kód pro ověření e-mailu je ${code}.\n\n` +
      `Kód platí ${CODE_TTL_MINUTES} minut. Pokud jste si účet na SoleCheck nezakládali, ` +
      `tento e-mail ignorujte.${FOOTER}`,
  };
}

export function passwordResetCodeMail(code: string): RenderedMail {
  return {
    template: 'password_reset',
    subject: 'Kód pro nastavení nového hesla',
    text:
      `Dobrý den,\n\nváš kód pro nastavení nového hesla je ${code}.\n\n` +
      `Kód platí ${CODE_TTL_MINUTES} minut. Pokud jste o nové heslo nežádali, tento e-mail ignorujte ` +
      `a heslo zůstane beze změny.${FOOTER}`,
  };
}

/** To the seller. The buyer's name and address stay in the app. */
export function soldMail({ models, displayNumber }: { models: string; displayNumber: string }): RenderedMail {
  return {
    template: 'order_sold',
    subject: `Prodáno: ${models}`,
    text:
      `Dobrý den,\n\nprodali jste ${models}. Objednávka ${displayNumber} je zaplacená.\n\n` +
      `Údaje pro odeslání najdete v aplikaci SoleCheck.${FOOTER}`,
  };
}

/** To the buyer. The reason is in the app: it is a text somebody has written, perhaps about a person. */
export function cancelledMail({
  models,
  displayNumber,
  totalCzk,
}: {
  models: string;
  displayNumber: string;
  totalCzk: number;
}): RenderedMail {
  return {
    template: 'order_cancelled',
    subject: `Objednávka ${displayNumber} byla zrušena`,
    text:
      `Dobrý den,\n\nobjednávka ${displayNumber} (${models}) byla zrušena. ` +
      `Peníze (${formatCzk(totalCzk)}) vrátíme na kartu.\n\n` +
      `Podrobnosti najdete v aplikaci SoleCheck.${FOOTER}`,
  };
}

/** To the seller, without a digit of the account. */
export function payoutPaidMail(amountCzk: number): RenderedMail {
  return {
    template: 'payout_paid',
    subject: `Výplata ${formatCzk(amountCzk)} byla odeslána`,
    text:
      `Dobrý den,\n\nvýplata ${formatCzk(amountCzk)} byla odeslána na váš bankovní účet.\n\n` +
      `Podrobnosti najdete v aplikaci SoleCheck.${FOOTER}`,
  };
}

/** The reason is in the app, as with a cancelled order. */
export function payoutRejectedMail(amountCzk: number): RenderedMail {
  return {
    template: 'payout_rejected',
    subject: 'Výplata byla zamítnuta',
    text:
      `Dobrý den,\n\nvýplata ${formatCzk(amountCzk)} byla zamítnuta. Peníze jsou zpět ve vaší peněžence.\n\n` +
      `Důvod najdete v aplikaci SoleCheck.${FOOTER}`,
  };
}
