export function missingDescriptionColumn(error) {
  return /no such column: description/i.test(String(error?.message || error));
}
