/** «12. 3.» this year, «12. 3. 2025» otherwise (design.md § 11.1), in the device's time zone. */
export function formatDay(date: Date, now: Date): string {
  const day = `${date.getDate()}. ${date.getMonth() + 1}.`;
  return date.getFullYear() === now.getFullYear() ? day : `${day} ${date.getFullYear()}`;
}
