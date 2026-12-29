export async function withOnboardingFlag(response) {
  const body = await response
    .clone()
    .json()
    .catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return response;
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  return new Response(JSON.stringify({ ...body, onboarding: true }), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
