import { directorLinks, letterboxdCredits } from "./directors.js";
import starter from "../starter.json";
import { page } from "./import.js";
export const key = (f) =>
  f.slug
    ? "lb:" + f.slug
    : f.imdb || "search:" + f.title + ":" + (f.year || "");
export async function readPage(db, id, offset, limit, owner = null) {
  if (id === "starter")
    return owner ? null : starter.slice(offset, offset + limit);
  const row = await db
    .prepare(
      `select (
    select json_group_array(json(value)) from (
      select value from json_each(lists.items) order by key limit ? offset ?
    )
  ) as items from lists where id=? and ${owner ? "owner=?" : "public=1"}`,
    )
    .bind(limit, offset, id, ...(owner ? [owner] : []))
    .first();
  return row ? JSON.parse(row.items) : null;
}

export async function hydrate(db, items, country) {
  const byKey = new Map();
  for (let i = 0; i < items.length; i += 90) {
    const keys = items.slice(i, i + 90).map(key);
    const { results } = await db
      .prepare(
        "select json_remove(data,'$.regions') data,json_extract(data,'$.regions.'||?) region,key,updated from films where key in (" +
          keys.map(() => "?").join(",") +
          ")",
      )
      .bind(country, ...keys)
      .all();
    for (const r of results)
      byKey.set(r.key, {
        ...JSON.parse(r.data),
        regions: { [country]: JSON.parse(r.region) },
        updated: r.updated,
      });
  }
  return items.map((f) => ({ ...f, ...byKey.get(key(f)) }));
}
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
      "movie/" + f.tmdb + "?append_to_response=watch/providers,credits",
    );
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
    } catch {}
  return f;
}
export async function updateFilms(db, items, env) {
  let failed = 0;
  await Promise.all(
    items.map(async (f) => {
      try {
        const result = await lookup(f, env);
        delete result.title;
        if (!result.tmdb) throw Error("Missing metadata");
        await db
          .prepare(
            "insert or replace into films(key,data,updated) values(?,?,?)",
          )
          .bind(key(f), JSON.stringify(result), Date.now())
          .run();
      } catch {
        failed++;
      }
    }),
  );
  return failed;
}
