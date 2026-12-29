import { rottenTomatoes } from "./rotten-tomatoes.js";
import { directorLinks, letterboxdCredits } from "./directors.js";
import { page } from "./import.js";
export const key = (f) =>
  f.slug
    ? "lb:" + f.slug
    : f.imdb || "search:" + f.title + ":" + (f.year || "");
export async function fetchTMDB(token, path) {
  const u = new URL("https://api.themoviedb.org/3/" + path);
  const headers = {};
  if (token.length === 32) u.searchParams.set("api_key", token);
  else headers.Authorization = "Bearer " + token;
  const r = await fetch(u, { headers, signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw Error("TMDB returned " + r.status);
  return r.json();
}
export async function lookup(input, env) {
  const f = { ...input };
  let credits = [];
  let directors = [];
  const token = env.TMDB_TOKEN?.trim();
  const tmdb = (path) => fetchTMDB(token, path);
  async function letterboxd(path) {
    const html = await page("https://letterboxd.com/" + path + "/");
    const id = html.match(/data-tmdb-id="(\d+)"/)?.[1];
    if (f.tmdb && id !== String(f.tmdb)) return;
    credits = letterboxdCredits(html);
    f.tmdb ||= id;
    f.imdb ||= html.match(/imdb.com\/title\/(tt\d+)/)?.[1];
    f.lb = Number(html.match(/"ratingValue":\s*([\d.]+)/)?.[1]) || f.lb;
    f.poster ||= html.match(/"image":"(https:\/\/a.ltrbxd.com\/[^"]+)"/)?.[1];
    f.slug ||= html.match(/letterboxd.com\/film\/([\w-]+)\//)?.[1];
  }
  if (f.slug && !f.tmdb) await letterboxd("film/" + f.slug).catch(() => {});
  if (token) {
    if (!f.tmdb && f.imdb)
      f.tmdb = (
        await tmdb("find/" + f.imdb + "?external_source=imdb_id")
      ).movie_results?.[0]?.id;
    if (!f.tmdb && !f.imdb)
      f.tmdb = (
        await tmdb(
          "search/movie?query=" +
            encodeURIComponent(f.title) +
            "&year=" +
            encodeURIComponent(f.year || ""),
        )
      ).results?.[0]?.id;
    if (!f.tmdb) throw Error("No matching movie");
    const m = await tmdb(
      "movie/" +
        f.tmdb +
        "?append_to_response=watch/providers,credits,alternative_titles,translations",
    );
    f.alternativeTitles = [
      ...new Set(
        [
          m.title,
          m.original_title,
          ...(m.alternative_titles?.titles ?? []).map((item) => item.title),
          ...(m.translations?.translations ?? []).map(
            (item) => item.data?.title,
          ),
          ...(f.alternativeTitles ?? []),
        ].filter((title) => title && title !== f.title),
      ),
    ];
    if (m.credits?.cast?.length)
      f.cast = [
        ...new Set(m.credits.cast.map((person) => person.name).filter(Boolean)),
      ];
    f.runtime = m.runtime || f.runtime;
    f.productionCountries =
      m.production_countries
        ?.map((country) => country.iso_3166_1)
        .filter((code) => /^[A-Z]{2}$/.test(code)) ?? f.productionCountries;
    f.genres = m.genres?.map((genre) => genre.name) ?? f.genres;
    directors =
      m.credits?.crew?.filter(
        (person) => person.job === "Director" && person.name,
      ) ?? [];
    if (directors.length)
      f.directors = [...new Set(directors.map((person) => person.name))];
    f.overview = m.overview || f.overview;
    f.imdb = m.imdb_id || f.imdb;
    f.year = m.release_date?.slice(0, 4) || f.year;
    if (m.poster_path)
      f.poster = "https://image.tmdb.org/t/p/w500" + m.poster_path;
    const results = m["watch/providers"]?.results;
    if (!results) throw Error("Missing provider response");
    f.regions = Object.fromEntries(
      Object.entries(results).map(([c, r]) => [
        c,
        {
          link: r.link,
          ...Object.fromEntries(
            ["flatrate", "free", "ads", "rent", "buy"]
              .filter((k) => r[k])
              .map((k) => [k, r[k].map((p) => p.provider_name)]),
          ),
        },
      ]),
    );
  }
  const ratings = rottenTomatoes(f).catch(() => f.rt);
  if (f.tmdb && !f.lb) await letterboxd("tmdb/" + f.tmdb).catch(() => {});
  if (directors.length) {
    const missing = directors.filter(
      (person) => !f.directorLinks?.[person.name],
    );
    if (missing.length)
      f.directorLinks = {
        ...f.directorLinks,
        ...(await directorLinks(missing, credits, tmdb)),
      };
  }
  if (f.imdb)
    try {
      const meta = (
        await (
          await fetch(
            "https://v3-cinemeta.strem.io/meta/movie/" + f.imdb + ".json",
            { signal: AbortSignal.timeout(6000) },
          )
        ).json()
      ).meta;
      f.rating = meta.imdbRating || f.rating;
      f.poster ||= meta.poster;
      if (!f.cast?.length && Array.isArray(meta.cast))
        f.cast = [
          ...new Set(
            meta.cast.filter((name) => typeof name === "string" && name),
          ),
        ];
    } catch {}
  const rt = await ratings;
  if (rt) f.rt = rt;
  return f;
}
