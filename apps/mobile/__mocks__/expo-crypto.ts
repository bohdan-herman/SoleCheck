// jest-expo's automatic mock returns undefined; saved filters need distinct, valid ids.
let issued = 0;

export function randomUUID(): string {
  issued += 1;
  return `0193f0a0-0000-7000-8fff-${String(issued).padStart(12, '0')}`;
}
