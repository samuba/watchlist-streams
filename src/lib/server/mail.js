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
          "Enter " +
          otp +
          " to sign in to Watchlist Streams. This code expires in 10 minutes. If you did not request this, ignore this email.",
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
