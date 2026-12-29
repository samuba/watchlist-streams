import assert from "node:assert/strict";
import test from "node:test";
import { sendCode } from "../src/lib/server/mail.js";

const env = { RESEND_API_KEY: "fake-key", EMAIL_FROM: "sender@example.com" };
const send = (request) =>
  sendCode(env, "recipient@example.com", "123456", request);
test("Resend acceptance requires a message ID", async () => {
  assert.deepEqual(
    await send(async () => Response.json({ id: "message-id" })),
    { accepted: true, status: 200, messageId: "message-id" },
  );
  assert.equal((await send(async () => Response.json({}))).accepted, false);
});
test("The sign-in code is sent on its own line in large bold type", async () => {
  let payload;
  await send(async (_url, init) => {
    payload = JSON.parse(init.body);
    return Response.json({ id: "message-id" });
  });
  assert.match(payload.text, /\n\n123456\n\n/);
  assert.match(
    payload.html,
    /font-size:32px;font-weight:700[^>]*>123456<\/p>/,
  );
});
test("A rejected sender logs its category without the original message or secrets", async () => {
  const result = await send(async () =>
    Response.json(
      {
        name: "validation_error",
        message:
          "The example.com domain is not verified. recipient@example.com 123456",
      },
      { status: 403 },
    ),
  );
  assert.deepEqual(result, {
    accepted: false,
    status: 403,
    reason: "sender_domain_not_verified",
    code: "validation_error",
  });
});
test("Network failure and non-JSON responses fail closed", async () => {
  assert.deepEqual(
    await send(async () => {
      throw Error("fake-key");
    }),
    { accepted: false, reason: "network_error" },
  );
  assert.equal(
    (await send(async () => new Response("Unavailable", { status: 503 })))
      .accepted,
    false,
  );
});
