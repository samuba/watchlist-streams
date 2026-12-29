import { env } from "cloudflare:workers";
import { json, error } from "@sveltejs/kit";
import { readPage } from "#lib/server/films.js";
import { enqueueImport } from "#lib/server/importer.js";
import { sanitizeDescription } from "#lib/description.js";
import { missingDescriptionColumn } from "#lib/server/lists.js";

async function listMeta(db, id) {
  return db
    .prepare(
      "select source, owner, name, public, json_array_length(items) as count from lists where id=?",
    )
    .bind(id)
    .first();
}

export async function POST({ request }) {
  const db = env.DB;
  if (
    !env.SYNC_SECRET ||
    request.headers.get("authorization") !== "Bearer " + env.SYNC_SECRET
  )
    error(401, "Unauthorized");
  const body = await request.json();
  if (body.action === "enqueue") {
    const ids = body.id
      ? [body.id]
      : (await db.prepare("select id from lists").all()).results.map(
          (x) => x.id,
        );
    const queued = [];
    for (const id of ids) {
      if (await enqueueImport(env, id, { reset: true })) queued.push(id);
    }
    return json({ queued });
  }
  if (!body.id && body.action !== "film") {
    const results = (
      await db.prepare("select id, name, public from lists").all()
    ).results;
    return json({
      ids: results.map((x) => x.id),
      lists: results.map((x) => ({
        id: x.id,
        name: x.name,
        public: Boolean(x.public),
      })),
    });
  }
  if (body.action === "film") {
    if (
      typeof body.key !== "string" ||
      !body.key ||
      !body.film ||
      typeof body.film !== "object"
    )
      error(400, "Invalid film");
    const data = JSON.stringify(body.film);
    if (data.length > 200000) error(400, "Invalid film");
    await db
      .prepare("insert or replace into films(key,data,updated) values(?,?,?)")
      .bind(body.key, data, Date.now())
      .run();
    return json({ saved: true });
  }
  const meta = await listMeta(db, body.id);
  if (!meta) error(404, "List not found");
  if (body.action === "source") {
    if (
      !Array.isArray(body.items) ||
      !body.items.length ||
      body.items.length > 3000
    )
      error(400, "Invalid list");
    const encoded = JSON.stringify(body.items);
    if (encoded.length > 1500000) error(400, "Invalid list");
    if (
      body.description != null &&
      (typeof body.description !== "string" || body.description.length > 40000)
    )
      error(400, "Invalid list");
    if (typeof body.description === "string")
      try {
        await db
          .prepare(
            "update lists set items=?,description=?,updated=?,warning=null where id=?",
          )
          .bind(
            encoded,
            sanitizeDescription(body.description) || null,
            Date.now(),
            body.id,
          )
          .run();
      } catch (error) {
        if (!missingDescriptionColumn(error)) throw error;
        await db
          .prepare("update lists set items=?,updated=?,warning=null where id=?")
          .bind(encoded, Date.now(), body.id)
          .run();
      }
    else
      await db
        .prepare("update lists set items=?,updated=?,warning=null where id=?")
        .bind(encoded, Date.now(), body.id)
        .run();
    return json({ count: body.items.length });
  }
  if (body.action === "warning") {
    await db
      .prepare("update lists set warning=? where id=?")
      .bind(
        "Could not reload the source. Showing the last saved list.",
        body.id,
      )
      .run();
    return json({ warning: true });
  }
  const offset = body.offset ?? 0;
  if (!Number.isInteger(offset) || offset < 0 || offset >= 3000)
    error(400, "Invalid offset");
  const items = await readPage(db, body.id, offset, 1, meta.owner);
  if (!items) error(404, "List not found");
  return json({
    source: meta.source,
    name: meta.name,
    public: Boolean(meta.public),
    count: meta.count,
    item: items[0] || null,
    more: offset + 1 < meta.count,
  });
}
