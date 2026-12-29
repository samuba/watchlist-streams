import { env } from "cloudflare:workers";
import { redirect } from "@sveltejs/kit";
import { identity } from "#lib/server/auth.js";
import { countries } from "#lib/shared.js";

export async function load(event) {
  const { cookies, setHeaders } = event;
  setHeaders({ "cache-control": "private, no-store" });
  const user = await identity(event);
  if (!user) redirect(303, "/");
  const db = env?.DB;
  let providers = null,
    country = cookies.get("country");
  if (db) {
    const preferences = await db
      .prepare("select country,providers from preferences where owner=?")
      .bind(user.id)
      .first();
    country = preferences?.country || country;
    providers = JSON.parse(preferences?.providers ?? "null");
  }
  country = countries.includes(country) ? country : "DE";
  return {
    providers,
    country,
    email: user.email,
  };
}
