import { env } from "cloudflare:workers";
import { json } from "@sveltejs/kit";
import { identity } from "#lib/server/auth.js";
import {
  encodeComments,
  listComments,
  saveComments,
} from "#lib/server/comments.js";

export async function GET(event) {
  const id = event.url.searchParams.get("id");
  if (!id) return json({ message: "Invalid list" }, { status: 400 });
  const user = await identity(event);
  const list = await env.DB.prepare(
    `select l.source,c.data from lists l left join list_comments c on l.id=c.list_id
     where l.id=? and (l.public=1 or l.owner=?)`,
  )
    .bind(id, user?.id || "")
    .first();
  if (!list?.source)
    return json({ message: "List not found" }, { status: 404 });
  event.setHeaders({ "cache-control": "private, no-store" });
  if (list.data) return json(JSON.parse(list.data));
  try {
    const comments = await listComments(list.source);
    try {
      await saveComments(env.DB, id, list.source, encodeComments(comments));
    } catch {
      console.warn("Could not cache Letterboxd comments");
    }
    return json(comments);
  } catch {
    return json(
      { message: "Could not load Letterboxd comments." },
      { status: 502 },
    );
  }
}
