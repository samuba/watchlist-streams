export const pageSize = 60;

export async function fetchFilms(fetchPage, count, options = {}) {
  const { onBatch, signal } = options;
  const films = [];
  for (let offset = 0; offset < count; offset += 4 * pageSize) {
    if (signal?.aborted) return films;
    const requests = [];
    for (let i = 0; i < 4 && offset + i * pageSize < count; i++) {
      requests.push(fetchPage(offset + i * pageSize));
    }
    if (offset === 0 && requests.length > 1 && onBatch) {
      const [first, ...rest] = requests;
      const firstPage = await first;
      if (signal?.aborted) return films;
      films.push(...firstPage);
      onBatch(films.slice());
      const restPages = (await Promise.all(rest)).flat();
      if (signal?.aborted) return films;
      films.push(...restPages);
      onBatch(films.slice());
    } else {
      const batch = (await Promise.all(requests)).flat();
      if (signal?.aborted) return films;
      films.push(...batch);
      onBatch?.(films.slice());
    }
  }
  return films;
}
