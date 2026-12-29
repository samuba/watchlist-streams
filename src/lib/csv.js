import Papa from "papaparse";

export function csvItems(text) {
  const rows = Papa.parse(text, {
    skipEmptyLines: "greedy",
    delimiter: ",",
  }).data;
  const start = rows.findIndex(
    (r) => r.includes("Title") || r.includes("Name"),
  );
  if (start < 0)
    throw Error("Choose a Letterboxd or IMDb CSV with a Name or Title column.");
  const head = rows[start];
  const films = rows
    .slice(start + 1)
    .map((row) => {
      const get = (k) => row[head.indexOf(k)]?.trim();
      return {
        title: get("Name") || get("Title"),
        year: get("Year"),
        imdb: get("Const")?.match(/^tt\d+$/)?.[0],
        rating: Number(get("IMDb Rating")) || undefined,
        slug: (get("Letterboxd URI") || get("URL"))?.match(
          /letterboxd.com\/film\/([\w-]+)/,
        )?.[1],
      };
    })
    .filter((f) => f.title);
  if (!films.length || films.length > 3000)
    throw Error("Choose a CSV with 1 to 3,000 films.");
  return films;
}
