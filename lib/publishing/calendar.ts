export function monthDays(date: Date): Array<number | null> {
  const first = new Date(date.getFullYear(), date.getMonth(), 1);
  const count = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  return [...Array<null>(first.getDay()).fill(null), ...Array.from({ length: count }, (_, index) => index + 1)];
}

export function publicationIsInMonth(value: string, month: Date) {
  const date = new Date(value);
  return date.getFullYear() === month.getFullYear() && date.getMonth() === month.getMonth();
}
