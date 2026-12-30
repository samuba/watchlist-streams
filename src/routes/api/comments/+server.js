import { env } from "cloudflare:workers";
import { json } from "@sveltejs/kit";
import { identity } from "#lib/server/auth.js";
import { listComments } from "#lib/server/comments.js";

export async function GET(event) {
  const id = event.url.searchParams.get("id");
  if (!id) return json({ message: "Invalid list" }, { status: 400 });
  const user = await identity(event);
  const list = await env.DB.prepare(
    "select source from lists where id=? and (public=1 or owner=?)",
  )
    .bind(id, user?.id || "")
    .first();
  if (!list?.source)
    return json({ message: "List not found" }, { status: 404 });
  event.setHeaders({ "cache-control": "private, no-store" });
  try {
    return json(await listComments(list.source));
  } catch {
    return json(
      { message: "Could not load Letterboxd comments." },
      { status: 502 },
    );
  }
}
