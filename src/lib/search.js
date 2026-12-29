export function normalizeSearch(text) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
    .normalize("NFC")
    .replace(/[\p{P}\s]+/gu, " ")
    .trim();
}

export function searchIndex(film) {
  return [
    film.title,
    ...(film.alternativeTitles ?? []),
    ...(film.directors ?? []),
    ...(film.cast ?? []),
  ]
    .map(normalizeSearch)
    .join("\n");
}
