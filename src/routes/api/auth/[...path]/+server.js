import { env } from "cloudflare:workers";
import { auth } from "#lib/server/auth.js";
import { withOnboardingFlag } from "#lib/server/onboarding.js";
import { dev } from "$app/env";
import { error } from "@sveltejs/kit";
export async function POST({ url, request, params }) {
  if (
    ![
      "email-otp/send-verification-otp",
      "sign-in/email-otp",
      "sign-out",
    ].includes(params.path)
  )
    error(404, "Not found");
  const sending = params.path === "email-otp/send-verification-otp";
  if (
    sending &&
    !(dev && env.LOCAL_MAIL === "true") &&
    !(env.RESEND_API_KEY && env.EMAIL_FROM)
  )
    error(503, "Email delivery is not configured yet.");
  // Better Auth catches delivery errors and can return 200 even if the sender failed.
  let accepted = false;
  let created = false;
  const response = await auth(env, url, {
    onAccepted: () => {
      accepted = true;
    },
    onUserCreated: () => {
      created = true;
    },
  }).handler(request);
  if (sending && response.ok && !accepted) {
    error(502, "We couldn’t send your sign-in code. Please try again later.");
  }
  if (params.path === "sign-in/email-otp" && response.ok && created) {
    return withOnboardingFlag(response);
  }
  return response;
}
