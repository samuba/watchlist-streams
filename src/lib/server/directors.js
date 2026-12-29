export function letterboxdCredits(html) {
  const script = html.match(
    /<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/i,
  )?.[1];
  if (!script) return [];
  try {
    const movie = JSON.parse(
      script.slice(script.indexOf("{"), script.lastIndexOf("}") + 1),
    );
    return [movie.director]
      .flat()
      .filter(
        (person) =>
          person?.name &&
          /^https:\/\/letterboxd\.com\/director\/[\w-]+\/$/.test(person.sameAs),
      );
  } catch {
    return [];
  }
}

function normalized(name) {
  return name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}

export async function directorLinks(crew, credits, tmdb) {
  const links = await Promise.all(
    crew.map(async ({ name, id }) => {
      const credit =
        credits.find((person) => person.name === name) ??
        credits.find((person) => normalized(person.name) === normalized(name));
      if (credit) return [name, credit.sameAs];
      if (id) {
        try {
          const { imdb_id } = await tmdb("person/" + id + "/external_ids");
          if (/^nm\d+$/.test(imdb_id))
            return [name, "https://www.imdb.com/name/" + imdb_id + "/"];
        } catch {
          // A missing person record should not prevent the film's offers from refreshing.
        }
      }
      return [
        name,
        "https://www.imdb.com/find/?s=nm&q=" + encodeURIComponent(name),
      ];
    }),
  );
  return Object.fromEntries(links);
}
