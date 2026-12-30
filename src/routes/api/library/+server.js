import { env } from "cloudflare:workers";
import { error, json } from "@sveltejs/kit";
import { identity } from "#lib/server/auth.js";
import { countries } from "#lib/shared.js";
import { csvFilms, importUrl } from "#lib/server/import.js";
import { sanitizeDescription } from "#lib/description.js";
import {
  missingColumn,
  missingDescriptionColumn,
  removeFilm,
} from "#lib/server/lists.js";
import {
  fetchTMDB,
  updateFilms,
  hydrate,
  readPage,
} from "#lib/server/films.js";
import { enqueueImport, removeImport } from "#lib/server/importer.js";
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
        .prepare(
          "insert into preferences(owner,country) values(?,?) on conflict(owner) do update set country=excluded.country where preferences.country is not excluded.country",
        )
        .bind(user.id, b.country)
        .run();
    return json({});
  }
  if (!user) error(401, "Please sign in again.");
  if (b.action === "catalogue") {
    if (!countries.includes(b.country)) error(400, "Invalid country");
    if (!env.TMDB_TOKEN) return json([]);
    try {
      const { results } = await fetchTMDB(
        env.TMDB_TOKEN.trim(),
        "watch/providers/movie?watch_region=" + b.country,
      );
      return json(results.map((p) => p.provider_name));
    } catch {
      error(502, "Provider catalogue unavailable.");
    }
  }
  if (b.action === "providers") {
    const names = b.providers;
    if (
      !countries.includes(b.country) ||
      (names !== null &&
        (!Array.isArray(names) ||
          !names.length ||
          names.length > 1200 ||
          names.some(
            (n) => typeof n !== "string" || !n.trim() || n.length > 160,
          )))
    )
      error(400, "Invalid provider selection.");
    await db
      .prepare(
        "insert into preferences(owner,country,providers) values(?,?,?) on conflict(owner) do update set providers=excluded.providers where preferences.providers is not excluded.providers",
      )
      .bind(
        user.id,
        b.country,
        names === null ? null : JSON.stringify([...new Set(names)]),
      )
      .run();
    return json({});
  }
  if (["remove", "share"].includes(b.action)) {
    const sql =
      b.action === "remove"
        ? "delete from lists"
        : "update lists set public=1-public";
    await db
      .prepare(sql + " where id=? and owner=?")
      .bind(b.id, user.id)
      .run();
    if (b.action === "remove") await removeImport(env, b.id);
    return json({});
  }
  if (b.action === "remove-film") {
    if (typeof b.id !== "string" || !b.id) error(400, "Invalid request");
    const row = await db
      .prepare("select source, items from lists where id=? and owner=?")
      .bind(b.id, user.id)
      .first();
    if (!row) error(404, "List not found");
    if (row.source)
      error(400, "Remove this film from the original list, then refresh.");
    let items;
    try {
      items = JSON.parse(row.items);
    } catch {
      error(400, "Invalid list");
    }
    let next;
    try {
      next = removeFilm(items, b);
    } catch (e) {
      error(404, e.message);
    }
    await db
      .prepare("update lists set items=?, updated=? where id=? and owner=?")
      .bind(JSON.stringify(next), Date.now(), b.id, user.id)
      .run();
    return json({ count: next.length });
  }
  if (b.action === "resume") {
    if (typeof b.id !== "string" || !b.id) error(400, "Invalid request");
    const row = await db
      .prepare("select id from lists where id=? and (public=1 or owner=?)")
      .bind(b.id, user.id)
      .first();
    if (!row) error(404, "List not found");
    const background = await enqueueImport(env, b.id, { reset: true });
    return json({ id: b.id, background });
  }
  if (b.action === "fill") {
    if (
      !Number.isInteger(b.offset) ||
      b.offset < 0 ||
      b.offset >= 3000 ||
      !countries.includes(b.country)
    )
      error(400, "Invalid request");
    const items = await readPage(db, b.id, b.offset, 1, user.id);
    if (!items?.length) error(404, "List not found");
    const [existing] = await hydrate(db, items, b.country);
    if (existing.updated) return json(existing);
    await updateFilms(db, items, env);
    return json((await hydrate(db, items, b.country))[0]);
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
    list = b.items
      ? { items: csvFilms(b.items), name: b.name || "Imported films" }
      : await importUrl(b.value, { tmdbToken: env.TMDB_TOKEN });
  } catch (e) {
    return json({ message: e.message }, { status: 400 });
  }
  if (
    !list.items.length ||
    list.items.length > 3000 ||
    JSON.stringify(list.items).length > 1500000
  )
    error(400, "Please import between 1 and 3,000 films in a smaller file.");
  const id = crypto.randomUUID();
  const name = String(list.name).slice(0, 120);
  const sourceOwner = String(list.sourceOwner || "").slice(0, 120) || null;
  const description = sanitizeDescription(list.description) || null;
  const items = JSON.stringify(list.items);
  const stamp = Date.now();
  const share = b.share ? 1 : 0;
  async function insert(columns, values) {
    await db
      .prepare(
        "insert into lists(" +
          columns +
          ") values(" +
          columns
            .split(",")
            .map(() => "?")
            .join(",") +
          ")",
      )
      .bind(...values)
      .run();
  }
  try {
    await insert(
      "id,owner,name,description,source,source_owner,public,items,updated",
      [
        id,
        user.id,
        name,
        description,
        list.source || null,
        sourceOwner,
        share,
        items,
        stamp,
      ],
    );
  } catch (error) {
    try {
      if (missingColumn(error, "source_owner"))
        await insert("id,owner,name,description,source,public,items,updated", [
          id,
          user.id,
          name,
          description,
          list.source || null,
          share,
          items,
          stamp,
        ]);
      else if (missingDescriptionColumn(error))
        await insert("id,owner,name,source,source_owner,public,items,updated", [
          id,
          user.id,
          name,
          list.source || null,
          sourceOwner,
          share,
          items,
          stamp,
        ]);
      else throw error;
    } catch (inner) {
      if (
        !missingDescriptionColumn(inner) &&
        !missingColumn(inner, "source_owner")
      )
        throw inner;
      await insert("id,owner,name,source,public,items,updated", [
        id,
        user.id,
        name,
        list.source || null,
        share,
        items,
        stamp,
      ]);
    }
  }
  const background = await enqueueImport(env, id);
  return json({ id, count: list.items.length, background });
}
