import { env } from "cloudflare:workers";
import { identity } from "#lib/server/auth.js";
import { hydrate, saved } from "#lib/server/films.js";
import starter from "#lib/starter.json";
import { countries } from "#lib/shared.js";
export async function load(event) {
  const { url, cookies, setHeaders } = event;
  setHeaders({ "cache-control": "private, no-store" });
  const user = await identity(event);
  const db = env?.DB;
  const owner = user?.id || "";
  let lists = [],
    country = cookies.get("country");
  if (db) {
    lists = (
      await db
        .prepare(
          "select id,name,public,source,owner=? as mine,warning from lists where public=1 or owner=? order by mine desc,rowid",
        )
        .bind(owner, owner)
        .all()
    ).results;
    if (user)
      country =
        (
          await db
            .prepare("select country from preferences where owner=?")
            .bind(owner)
            .first()
        )?.country || country;
  }
  lists.push({ id: "starter", name: "Staff Picks", public: 1 });
  const selected =
    lists.find((l) => l.id === url.searchParams.get("list")) || lists[0];
  country = countries.includes(country) ? country : "DE";
  const films = db
    ? await hydrate(db, await saved(db, selected.id), country)
    : starter;
  return {
    lists,
    selected,
    films,
    country,
    email: user?.email,
    live: !!env?.TMDB_TOKEN,
  };
}
