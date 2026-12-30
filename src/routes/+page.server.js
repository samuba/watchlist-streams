import { env } from "cloudflare:workers";
import { identity } from "#lib/server/auth.js";
import { countries } from "#lib/shared.js";
import { readLists } from "#lib/server/lists.js";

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
  const requestedList = url.searchParams.get("list");
  const savedList = cookies.get("list");
  const selected =
    lists.find((l) => l.id === requestedList) ||
    lists.find((l) => l.id === savedList) ||
    lists[0];
  if (selected) {
    if (savedList !== selected.id) {
      cookies.set("list", selected.id, { path: "/", maxAge: 31536000 });
    }
  } else if (savedList) {
    cookies.delete("list", { path: "/" });
  }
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
