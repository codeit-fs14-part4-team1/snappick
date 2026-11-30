export function formatPriceInput(digits: string) {
  const firstGroupLength = digits.length % 3 || 3;
  const groups = digits.slice(firstGroupLength).match(/\d{3}/g);
  return groups
    ? [digits.slice(0, firstGroupLength), ...groups].join(',')
    : digits;
}
