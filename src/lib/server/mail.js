export async function sendCode(env, email, otp, request = fetch) {
  let response;
  try {
    response = await request("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + env.RESEND_API_KEY,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        from: env.EMAIL_FROM,
        to: [email],
        subject: "Your Watchlist Streams sign-in code",
        text:
          "Your Watchlist Streams sign-in code:\n\n" +
          otp +
          "\n\nThis code expires in 10 minutes. If you did not request this, ignore this email.",
        html:
          "<p>Your Watchlist Streams sign-in code:</p>" +
          '<p style="font-size:32px;font-weight:700;letter-spacing:0.12em;margin:20px 0;line-height:1.2;">' +
          String(otp)
            .replaceAll("&", "&amp;")
            .replaceAll("<", "&lt;")
            .replaceAll(">", "&gt;") +
          "</p>" +
          "<p>This code expires in 10 minutes. If you did not request this, ignore this email.</p>",
      }),
    });
  } catch {
    return { accepted: false, reason: "network_error" };
  }
  const body = await response.json().catch(() => null);
  const status = response.status;
  if (response.ok && typeof body?.id === "string" && body.id) {
    return { accepted: true, status, messageId: body.id };
  }
  const message = String(body?.message ?? "");
  const reason = /domain.*not verified|verify.*domain/i.test(message)
    ? "sender_domain_not_verified"
    : /domain.*(match|allow|restrict)|restricted.*domain/i.test(message)
      ? "sender_domain_restricted"
      : /testing emails/i.test(message)
        ? "test_mode_restriction"
        : "provider_rejected";
  return {
    accepted: false,
    status,
    reason,
    code:
      typeof body?.name === "string" && /^[a-z_]{1,60}$/.test(body.name)
        ? body.name
        : "unknown",
  };
}
