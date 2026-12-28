import { env } from "cloudflare:workers";
import { json, error } from "@sveltejs/kit";
import { saved, updateFilms } from "#lib/server/films.js";
import { importUrl } from "#lib/server/import.js";
export async function POST({ request }) {
  const db = env.DB;
  if (
    !env.SYNC_SECRET ||
    request.headers.get("authorization") !== "Bearer " + env.SYNC_SECRET
  )
    error(401, "Unauthorized");
  const { id, offset } = await request.json();
  if (!id)
    return json({
      ids: [
        "starter",
        ...(await db.prepare("select id from lists").all()).results.map(
          (x) => x.id,
        ),
      ],
    });
  let warning = false;
  if (!offset) {
    const list = await db
      .prepare("select source from lists where id=?")
      .bind(id)
      .first();
    if (list?.source) {
      try {
        const result = await importUrl(list.source);
        if (result.items.length > 3000) throw Error();
        await db
          .prepare("update lists set items=?,updated=?,warning=null where id=?")
          .bind(JSON.stringify(result.items), Date.now(), id)
          .run();
      } catch {
        warning = true;
        await db
          .prepare("update lists set warning=? where id=?")
          .bind("Could not reload the source. Showing the last saved list.", id)
          .run();
      }
    }
  }
  const items = await saved(db, id);
  const failed = await updateFilms(db, items.slice(offset, offset + 5), env);
  return json({
    failed,
    warning,
    more: offset + 5 < items.length,
    live: !!env.TMDB_TOKEN,
  });
}
