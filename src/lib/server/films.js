import { key, lookup } from "./lookup.js";
export { fetchTMDB, key, lookup } from "./lookup.js";

const filmKeySql = `CASE
  WHEN json_extract(je.value, '$.slug') IS NOT NULL THEN 'lb:' || json_extract(je.value, '$.slug')
  WHEN json_extract(je.value, '$.imdb') IS NOT NULL THEN json_extract(je.value, '$.imdb')
  WHEN json_extract(je.value, '$.tmdb') IS NOT NULL THEN 'tmdb:' || CASE WHEN json_extract(je.value, '$.kind') = 'tv' THEN 'tv' ELSE 'movie' END || ':' || json_extract(je.value, '$.tmdb')
  ELSE 'search:' || COALESCE(json_extract(je.value, '$.title'), '') || ':' || COALESCE(json_extract(je.value, '$.year'), '')
END`;

export async function nextMissingFilm(db, id, minOffset = 0) {
  const row = await db
    .prepare("select items from lists where id=?")
    .bind(id)
    .first();
  if (!row) return null;

  const items = JSON.parse(row.items);
  // New imports often have consecutive misses. Probe the cursor before reading ahead.
  let start = minOffset;
  while (start < items.length) {
    const size = start === minOffset ? 1 : 90;
    const keys = items.slice(start, start + size).map(key);
    const { results } = await db
      .prepare(
        `select key from films where key in (${keys.map(() => "?").join(",")})`,
      )
      .bind(...keys)
      .all();
    const loaded = new Set(results.map((film) => film.key));
    const missing = keys.findIndex((k) => !loaded.has(k));
    if (missing !== -1) {
      const idx = start + missing;
      return { idx, item: items[idx] };
    }
    start += size;
  }
  return null;
}

export async function listProgress(db, id) {
  const row = await db
    .prepare(
      `select json_array_length(l.items) as total,
       (
         select count(*)
         from json_each(l.items) je
         join films f on f.key = ${filmKeySql}
       ) as loaded
       from lists l where l.id = ?`,
    )
    .bind(id)
    .first();
  return row ? { total: row.total, loaded: row.loaded } : null;
}

export async function readPage(db, id, offset, limit, owner = null) {
  // json_each bills a full list scan even for a single-film refresh.
  const paths = Array.from({ length: limit }, (_, i) => `$[${offset + i}]`);
  const extract = `json_extract(items, ${paths.map(() => "?").join(",")})`;
  const row = await db
    .prepare(
      `select ${extract} as items from lists where id=? and ${owner ? "owner=?" : "public=1"}`,
    )
    .bind(...paths, id, ...(owner ? [owner] : []))
    .first();
  if (!row) return null;
  // SQLite returns one value for a single path and a null-padded array for multiple paths.
  const items = JSON.parse(row.items);
  return (limit === 1 ? [items] : items).filter((item) => item !== null);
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
        ...(r.updated && { regions: { [country]: JSON.parse(r.region) } }),
        updated: r.updated,
      });
  }
  return items.map((f) => ({ ...f, ...byKey.get(key(f)) }));
}

export function saveFilm(db, filmKey, data) {
  return db
    .prepare(
      `insert into films(key,data,updated) values(?,?,?)
       on conflict(key) do update set data=excluded.data, updated=excluded.updated
       where films.data is not excluded.data`,
    )
    .bind(filmKey, data, Date.now())
    .run();
}

export async function updateFilms(db, items, env) {
  let failed = 0;
  await Promise.all(
    items.map(async (f) => {
      try {
        const result = await lookup(f, env);
        delete result.title;
        if (!result.tmdb) throw Error("Missing metadata");
        await saveFilm(db, key(f), JSON.stringify(result));
      } catch {
        failed++;
      }
    }),
  );
  return failed;
}
