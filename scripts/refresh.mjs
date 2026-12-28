const url = "https://watchlist-streams.szb.workers.dev/api/refresh";
async function call(body) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + process.env.SYNC_SECRET,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(90000),
    }).catch(() => null);
    if (r?.ok) return r.json();
    if (r?.status === 401) throw Error("Refresh authorization failed");
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  throw Error("Refresh failed after retries");
}
const { ids } = await call({});
let failures = 0;
for (const id of ids) {
  try {
    for (let offset = 0; ; offset += 5) {
      const result = await call({ id, offset });
      failures += result.failed + Number(result.warning);
      if (!result.live) throw Error("TMDB is not configured");
      if (!result.more) break;
    }
  } catch (e) {
    console.error(e.message);
    failures++;
  }
}
console.log("Lists checked:", ids.length, "Failures:", failures);
if (failures) process.exitCode = 1;
