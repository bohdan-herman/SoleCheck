/**
 * The fixed list of shoe colours (architecture.md § 5.3): `products.primary_color`,
 * the contract enum `PrimaryColor` and the catalogue filter all use it.
 */
export const PRIMARY_COLORS = [
  'black',
  'white',
  'grey',
  'beige',
  'brown',
  'red',
  'orange',
  'yellow',
  'green',
  'blue',
  'purple',
  'pink',
  'multi',
] as const;
export type PrimaryColorName = (typeof PRIMARY_COLORS)[number];

/** Czech names (design.md C2). */
export const COLOR_NAMES_CS: Readonly<Record<PrimaryColorName, string>> = {
  black: 'černá',
  white: 'bílá',
  grey: 'šedá',
  beige: 'béžová',
  brown: 'hnědá',
  red: 'červená',
  orange: 'oranžová',
  yellow: 'žlutá',
  green: 'zelená',
  blue: 'modrá',
  purple: 'fialová',
  pink: 'růžová',
  multi: 'vícebarevná',
};
