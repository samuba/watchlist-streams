import { env } from "cloudflare:workers";
import { identity } from "#lib/server/auth.js";
import starter from "#lib/starter.json";
import { countries } from "#lib/shared.js";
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
    lists = (
      await db
        .prepare(
          "select id,name,public,owner=? as mine,warning,json_array_length(items) as count from lists where public=1 or owner=? order by mine desc,rowid",
        )
        .bind(owner, owner)
        .all()
    ).results;
    if (user) {
      const preferences = await db
        .prepare("select country,providers from preferences where owner=?")
        .bind(owner)
        .first();
      country = preferences?.country || country;
      providers = JSON.parse(preferences?.providers ?? "null");
    }
  }
  lists.push({
    id: "starter",
    name: "Staff Picks",
    public: 1,
    count: starter.length,
  });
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
