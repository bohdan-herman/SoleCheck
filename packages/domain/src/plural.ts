type PluralForms = readonly [one: string, few: string, many: string];

/** Czech counted words of the interface (design.md § 11.1); whole numbers only. */
const FORMS = {
  pair: ['pár', 'páry', 'párů'],
  unread: ['nepřečtená', 'nepřečtené', 'nepřečtených'],
  photo: ['fotka', 'fotky', 'fotek'],
  listing: ['inzerát', 'inzeráty', 'inzerátů'],
  active: ['aktivní', 'aktivní', 'aktivních'],
} as const satisfies Record<string, PluralForms>;

/**
 * «1 pár», «3 páry», «128 párů». By hand rather than with Intl.PluralRules,
 * for the same reason as formatCzk: identical output on every engine.
 */
export function countCs(count: number, word: keyof typeof FORMS): string {
  const [one, few, many] = FORMS[word];
  if (count === 1) return `1 ${one}`;
  return `${formatCount(count)} ${count >= 2 && count <= 4 ? few : many}`;
}

/** «1 280»: thousands apart by a non-breaking space. */
export function formatCount(count: number): string {
  return String(count).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
}
