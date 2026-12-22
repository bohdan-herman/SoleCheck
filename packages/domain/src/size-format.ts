import type { SizeSystem } from './sizes/index.ts';

/** «EU 42,5»: Czech decimal comma (design.md § 11.1). */
export function formatSize(system: SizeSystem, size: number): string {
  return `${system} ${formatSizeNumber(size)}`;
}

export function formatSizeNumber(size: number): string {
  return String(size).replace('.', ',');
}

/** For screen readers: «EU 42 a půl» (design.md § 9). */
export function spokenSize(system: SizeSystem, size: number): string {
  return Number.isInteger(size) ? `${system} ${size}` : `${system} ${Math.floor(size)} a půl`;
}
