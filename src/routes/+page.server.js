import { env } from "cloudflare:workers";
import { identity } from "#lib/server/auth.js";
import { countries } from "#lib/shared.js";
import { sanitizeDescription } from "#lib/description.js";
import { missingDescriptionColumn } from "#lib/server/lists.js";
async function readLists(db, owner) {
  const where = "from lists where public=1 or owner=? order by mine desc,rowid";
  try {
    return (
      await db
        .prepare(
          "select id,name,description,public,owner=? as mine,warning,json_array_length(items) as count " +
            where,
        )
        .bind(owner, owner)
        .all()
    ).results;
  } catch (error) {
    if (!missingDescriptionColumn(error)) throw error;
    return (
      await db
        .prepare(
          "select id,name,public,owner=? as mine,warning,json_array_length(items) as count " +
            where,
        )
        .bind(owner, owner)
        .all()
    ).results;
  }
}
export async function load(event) {
  const { url, cookies, setHeaders } = event;
  setHeaders({ "cache-control": "private, no-store" });
  const user = await identity(event);
  const db = env?.DB;
  const owner = user?.id || "";
  let lists = [],
    providers = null,
    country = cookies.get("country");
  if (db) {
    lists = await readLists(db, owner);
    if (user) {
      const preferences = await db
        .prepare("select country,providers from preferences where owner=?")
        .bind(owner)
        .first();
      country = preferences?.country || country;
      providers = JSON.parse(preferences?.providers ?? "null");
    }
  }
  for (const list of lists)
    list.description = sanitizeDescription(list.description);
  const selected =
    lists.find((l) => l.id === url.searchParams.get("list")) || lists[0];
  country = countries.includes(country) ? country : "DE";
  return {
    lists,
    selected,
    providers,
    country,
    email: user?.email,
    live: !!env?.TMDB_TOKEN,
  };
}
