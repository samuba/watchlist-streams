import { env } from "cloudflare:workers";
import { json } from "@sveltejs/kit";

import { identity } from "#lib/server/auth.js";
export async function GET(event) {
  const id = event.url.searchParams.get("id");
  if (!id) return json({ message: "Invalid list" }, { status: 400 });
  const user = await identity(event);
  const list = await env.DB.prepare(
    `select c.data from lists l join list_comments c on l.id=c.list_id
     where l.id=? and (l.public=1 or l.owner=?)`,
  )
    .bind(id, user?.id || "")
    .first();
  if (!list) return json({ message: "Discussion not found" }, { status: 404 });
  event.setHeaders({ "cache-control": "private, no-store" });
  return json(JSON.parse(list.data));
}
