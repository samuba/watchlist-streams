import { pathToFileURL } from "node:url";
import { callRefresh } from "./refresh.mjs";
import { listComments } from "../src/lib/server/comments.js";

export async function refreshComments(
  call = callRefresh,
  load = listComments,
  log = console.log,
) {
  const { sources } = await call({ action: "commentSources" });
  if (!Array.isArray(sources))
    throw Error("Comments refresh endpoint unavailable");
  let failures = 0;
  const discussions = new Map();
  for (const { id, source } of sources) {
    try {
      if (!discussions.has(source)) discussions.set(source, load(source));
      const comments = await discussions.get(source);
      const { saved } = await call({
        action: "comments",
        id,
        source,
        comments,
      });
      if (saved) log("Saved " + comments.length + " comments for list " + id);
    } catch (error) {
      if (error.status === 403) {
        log(
          "::warning::Letterboxd blocked comments for list " +
            id +
            ". No changes made.",
        );
        continue;
      }
      failures++;
      log(
        "Kept saved comments for list " +
          id +
          " (" +
          (error.status || "refresh failed") +
          ")",
      );
    }
  }
  log("Lists checked: " + sources.length + ", failures: " + failures);
  return failures;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (await refreshComments()) process.exitCode = 1;
}
