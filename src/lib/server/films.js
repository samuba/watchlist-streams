import starter from "../starter.json";
import { key, lookup } from "./lookup.js";
export { fetchTMDB, key, lookup } from "./lookup.js";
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
