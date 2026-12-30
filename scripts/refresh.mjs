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

function listLabel(list) {
  if (list?.public) return list.name || list.id || "public list";
  if (list?.id) return "private list " + list.id;
  return "unknown list";
}

function entryLabel(item, isPublic) {
  if (!isPublic || !item) return "";
  const title = item.title || item.slug || item.imdb;
  if (!title) return "";
  return item.year ? title + " (" + item.year + ")" : String(title);
}

function filmCount(count) {
  const n = count ?? 0;
  return n + (n === 1 ? " film" : " films");
}

function progressLine(list, done, total, item) {
  const entry = entryLabel(item, Boolean(list.public));
  return (
    listLabel(list) +
    ": " +
    done +
    "/" +
    (total ?? "?") +
    (entry ? " " + entry : "")
  );
}

export async function runRefresh(options = {}) {
  const token = (
    options.token ??
    process.env.TMDB_API_KEY ??
    process.env.TMDB_TOKEN
  )?.trim();
  const call = (body) => callRefresh(body, options);
  const lookupFilm = options.lookup ?? lookup;
  const loadSource = options.importUrl ?? importUrl;
  const wait =
    options.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const log = options.log ?? console.log;
  const logError = options.error ?? console.error;
  const listed = await call({});
  const ids = listed.ids ?? [];
  const listedById = new Map(
    (listed.lists ?? []).map((list) => [list.id, list]),
  );
  const saved = new Set();
  let failures = 0;
  log("Refreshing " + ids.length + (ids.length === 1 ? " list" : " lists"));
  for (let index = 0; index < ids.length; index++) {
    const id = ids[index];
    let info = { id, ...listedById.get(id) };
    try {
      const first = await call({ id, action: "snapshot" });
      let items = first.items;
      info = {
        id,
        name: first.name ?? info.name,
        public: first.public ?? info.public,
        count: first.count,
      };
      log(
        "List " +
          (index + 1) +
          "/" +
          ids.length +
          ": " +
          listLabel(info) +
          " (" +
          filmCount(first.count) +
          ")",
      );
      if (first.source) {
        log("Reloading source for " + listLabel(info));
        try {
          let result;
          let lastError;
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              result = await loadSource(first.source, { tmdbToken: token });
              lastError = null;
              break;
            } catch (error) {
              lastError = error;
              if (attempt < 2) await wait(3000);
            }
          }
          if (lastError) throw lastError;
          if (!result.items.length || result.items.length > 3000)
            throw Error("Source returned an invalid film list");
          await call({
            id,
            action: "source",
            items: result.items,
            description: result.description || "",
            name: result.name,
            sourceOwner: result.sourceOwner || "",
          });
          items = result.items;
          info.count = items.length;
          info.name = result.name?.trim() || info.name;
          log(
            "Reloaded " +
              listLabel(info) +
              ": " +
              filmCount(result.items.length),
          );
        } catch (error) {
          await call({ id, action: "warning" });
          logError(
            "Could not reload source for " +
              listLabel(info) +
              "; keeping the saved list" +
              (error?.message ? ": " + error.message : ""),
          );
          failures++;
        }
      }
      if (!token) {
        logError("TMDB is not configured");
        failures++;
        log("Finished " + listLabel(info));
        continue;
      }
      if (!Array.isArray(items))
        throw Error("The deployed refresh endpoint needs list snapshot support");
      for (const [offset, item] of items.entries()) {
        const line = progressLine(info, offset + 1, info.count, item);
        log(line);
        const filmKey = key(item);
        if (saved.has(filmKey)) continue;
        try {
          const film = await lookupFilm(item, { TMDB_TOKEN: token });
          delete film.title;
          if (!film.tmdb) throw Error("Missing metadata");
          await call({ action: "film", key: filmKey, film });
          saved.add(filmKey);
        } catch (error) {
          const reason = error?.message || "Lookup failed";
          if (error?.unmatched) logError("Unmatched " + line + ": " + reason);
          else {
            logError("Failed " + line + ": " + reason);
            failures++;
          }
        }
      }
      log("Finished " + listLabel(info));
    } catch (e) {
      logError(listLabel(info) + ": " + e.message);
      failures++;
    }
  }
  log("Lists checked:", ids.length, "Failures:", failures);
  return { ids: ids.length, failures };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await runRefresh();
  if (result.failures) process.exitCode = 1;
}
