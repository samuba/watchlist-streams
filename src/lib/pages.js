export const pageSize = 60;

export async function fetchFilms(fetchPage, count) {
  const films = [];
  for (let offset = 0; offset < count; offset += 4 * pageSize) {
    const requests = [];
    for (let i = 0; i < 4 && offset + i * pageSize < count; i++) {
      requests.push(fetchPage(offset + i * pageSize));
    }
    films.push(...(await Promise.all(requests)).flat());
  }
  return films;
}
