export async function fetchTMDB(token, path) {
  const u = new URL("https://api.themoviedb.org/3/" + path);
  const headers = {};
  if (token.length === 32) u.searchParams.set("api_key", token);
  else headers.Authorization = "Bearer " + token;
  const r = await fetch(u, { headers, signal: AbortSignal.timeout(9000) });
  if (!r.ok) {
    const error = Error("TMDB returned " + r.status);
    error.status = r.status;
    throw error;
  }
  return r.json();
}
