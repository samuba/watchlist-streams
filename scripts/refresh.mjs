import { pathToFileURL } from "node:url";
import { key, lookup } from "../src/lib/server/lookup.js";
import { importUrl } from "../src/lib/server/import.js";

const url = "https://watchlist-streams.szb.workers.dev/api/refresh";

export async function callRefresh(body, options = {}) {
  const fetchImpl = options.fetch ?? fetch;
  const endpoint = options.url ?? url;
  const secret = options.secret ?? process.env.SYNC_SECRET;
  const wait =
    options.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  let last = "Refresh failed after retries";
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + secret,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(90000),
    }).catch((error) => {
      last =
        error?.name === "TimeoutError"
          ? "Refresh request timed out"
          : "Refresh request failed";
      return null;
    });
    if (response?.ok) return response.json();
    if (response?.status === 401) throw Error("Refresh authorization failed");
    if (response)
      last =
        "Refresh returned " +
        response.status +
        " " +
        (await response.text()).slice(0, 180);
    if (attempt < 2) await wait(3000);
  }
  throw Error(last);
}

export async function runRefresh(options = {}) {
  const token = (
    options.token ??
    process.env.TMDB_API_KEY ??
    process.env.TMDB_TOKEN
  )?.trim();
  if (!token) throw Error("TMDB is not configured");
  const call = (body) => callRefresh(body, options);
  const lookupFilm = options.lookup ?? lookup;
  const loadSource = options.importUrl ?? importUrl;
  const { ids } = await call({});
  let failures = 0;
  for (const id of ids) {
    try {
      const first = await call({ id, offset: 0 });
      if (first.source) {
        try {
          const result = await loadSource(first.source);
          if (!result.items.length || result.items.length > 3000) throw Error();
          await call({
            id,
            action: "source",
            items: result.items,
            description: result.description || "",
          });
        } catch {
          await call({ id, action: "warning" });
          failures++;
        }
      }
      for (let offset = 0; ; offset++) {
        const page = await call({ id, offset });
        if (!page.item) break;
        try {
          const film = await lookupFilm(page.item, { TMDB_TOKEN: token });
          delete film.title;
          if (!film.tmdb) throw Error("Missing metadata");
          await call({ action: "film", key: key(page.item), film });
        } catch {
          failures++;
        }
        if (!page.more) break;
      }
    } catch (e) {
      console.error(e.message);
      failures++;
    }
  }
  console.log("Lists checked:", ids.length, "Failures:", failures);
  return { ids: ids.length, failures };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await runRefresh();
  if (result.failures) process.exitCode = 1;
}
