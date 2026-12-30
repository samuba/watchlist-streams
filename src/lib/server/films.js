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
    .prepare(
      `select cast(je.key as integer) as idx, je.value as item
       from lists l, json_each(l.items) je
       left join films f on f.key = ${filmKeySql}
       where l.id = ? and cast(je.key as integer) >= ? and f.key is null
       order by cast(je.key as integer)
       limit 1`,
    )
    .bind(id, minOffset)
    .first();
  return row ? { idx: row.idx, item: JSON.parse(row.item) } : null;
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
        ...(r.updated && { regions: { [country]: JSON.parse(r.region) } }),
        updated: r.updated,
      });
  }
  return items.map((f) => ({ ...f, ...byKey.get(key(f)) }));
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
