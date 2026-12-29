import { env } from "cloudflare:workers";
import { error, json } from "@sveltejs/kit";
import { identity } from "#lib/server/auth.js";
import { hydrate, readPage } from "#lib/server/films.js";
import { countries } from "#lib/shared.js";
import { pageSize } from "#lib/pages.js";

export async function GET(event) {
  const params = event.url.searchParams;
  const id = params.get("id"),
    country = params.get("country"),
    offset = Number(params.get("offset"));
  if (
    !id ||
    !countries.includes(country) ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset >= 3000
  )
    error(400, "Invalid film page");
  const db = env.DB;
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
