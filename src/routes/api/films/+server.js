import { env } from "cloudflare:workers";
import { error, json } from "@sveltejs/kit";
import { identity } from "#lib/server/auth.js";
import { hydrate, listProgress, readPage } from "#lib/server/films.js";
import { getImportStatus } from "#lib/server/importer.js";
import { countries } from "#lib/shared.js";
import { pageSize } from "#lib/pages.js";

export async function GET(event) {
  const params = event.url.searchParams;
  const id = params.get("id");
  const db = env.DB;
  if (params.get("status") === "1") {
    if (!id) error(400, "Invalid list");
    const user = await identity(event);
    const accessible = await db
      .prepare("select id from lists where id=? and (public=1 or owner=?)")
      .bind(id, user?.id || "")
      .first();
    if (!accessible) return json({ message: "List not found" }, { status: 404 });
    const [progress, status] = await Promise.all([
      listProgress(db, id),
      getImportStatus(env, id),
    ]);
    return json(
      {
        total: progress?.total ?? 0,
        loaded: progress?.loaded ?? 0,
        active: status.active,
      },
      { headers: { "cache-control": "private, no-store" } },
    );
  }
  const country = params.get("country"),
    offset = Number(params.get("offset"));
  if (
    !id ||
    !countries.includes(country) ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset >= 3000
  )
    error(400, "Invalid film page");
  let items = await readPage(db, id, offset, pageSize);
  if (!items) {
    const user = await identity(event);
    if (user) items = await readPage(db, id, offset, pageSize, user.id);
  }
  if (!items) return json({ message: "List not found" }, { status: 404 });
  return json(await hydrate(db, items, country), {
    headers: { "cache-control": "private, no-store" },
  });
}
