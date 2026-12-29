import test from "node:test";
import assert from "node:assert/strict";
import { withOnboardingFlag } from "../src/lib/server/onboarding.js";

test("withOnboardingFlag adds onboarding flag and preserves cookies", async () => {
  const headers = new Headers({
    "content-type": "application/json",
    "content-length": "28",
  });
  headers.append("set-cookie", "session=abc; Path=/; HttpOnly");
  headers.append("set-cookie", "prefs=1; Path=/");
  const original = new Response(
    JSON.stringify({ token: "tok", user: { email: "new@example.com" } }),
    { status: 200, headers },
  );

  const next = await withOnboardingFlag(original);
  assert.equal(next.status, 200);
  assert.equal(next.headers.get("content-length"), null);
  assert.deepEqual(next.headers.getSetCookie(), [
    "session=abc; Path=/; HttpOnly",
    "prefs=1; Path=/",
  ]);
  assert.deepEqual(await next.json(), {
    token: "tok",
    user: { email: "new@example.com" },
    onboarding: true,
  });
});

test("withOnboardingFlag leaves non-JSON responses untouched", async () => {
  const original = new Response("plain text", { status: 200 });
  const next = await withOnboardingFlag(original);
  assert.equal(next, original);
  assert.equal(await next.text(), "plain text");
});
