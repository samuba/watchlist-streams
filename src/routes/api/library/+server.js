import { env } from "cloudflare:workers";
import { error, json } from "@sveltejs/kit";
import { identity } from "#lib/server/auth.js";
import { countries } from "#lib/shared.js";
import { discover, csvItems, importUrl } from "#lib/server/import.js";
import { updateFilms, hydrate } from "#lib/server/films.js";
export async function POST(event) {
  const { request, cookies, url } = event;
  if (request.headers.get("origin") !== url.origin) error(403, "Forbidden");
  const db = env.DB,
    user = await identity(event);
  const b = await request.json();
  if (b.action === "country") {
    if (!countries.includes(b.country)) error(400, "Invalid request");
    cookies.set("country", b.country, { path: "/", maxAge: 31536000 });
    if (user)
      await db
        .prepare("insert or replace into preferences values(?,?)")
        .bind(user.id, b.country)
        .run();
    return json({});
  }
  if (!user) error(401, "Please sign in again.");
  if (["remove", "share"].includes(b.action)) {
    const sql =
      b.action === "remove"
        ? "delete from lists"
        : "update lists set public=1-public";
    await db
      .prepare(sql + " where id=? and owner=?")
      .bind(b.id, user.id)
      .run();
    return json({});
  }
  if (b.action === "fill") {
    const list = await db
      .prepare("select items from lists where id=? and owner=?")
      .bind(b.id, user.id)
      .first();
    if (!list || !Number.isInteger(b.offset) || b.offset < 0)
      error(400, "Invalid request");
    const items = JSON.parse(list.items);
    const pending = (
      await hydrate(db, items.slice(b.offset, b.offset + 5), "DE")
    ).filter((f) => !f.updated);
    await updateFilms(db, pending, env);
    return json({ more: b.offset + 5 < items.length });
  }
  if (
    (
      await db
        .prepare("select count(*) n from lists where owner=?")
        .bind(user.id)
        .first()
    ).n >= 50
  )
    error(400, "You can save up to 50 lists.");
  let list;
  try {
    if (b.action === "discover") {
      const result = await discover(b.value, b.site);
      return json(Array.isArray(result) ? { choices: result } : result);
    }
    list = b.csv
      ? { items: csvItems(b.csv), name: b.name || "Imported films" }
      : await importUrl(b.value);
  } catch (e) {
    error(400, e.message);
  }
  if (
    !list.items.length ||
    list.items.length > 3000 ||
    JSON.stringify(list.items).length > 1500000
  )
    error(400, "Please import between 1 and 3,000 films in a smaller file.");
  const id = crypto.randomUUID();
  await db
    .prepare(
      "insert into lists(id,owner,name,source,public,items,updated) values(?,?,?,?,?,?,?)",
    )
    .bind(
      id,
      user.id,
      String(list.name).slice(0, 120),
      list.source || null,
      b.share ? 1 : 0,
      JSON.stringify(list.items),
      Date.now(),
    )
    .run();
  await updateFilms(db, list.items.slice(0, 4), env);
  return json({ id, count: list.items.length });
}
