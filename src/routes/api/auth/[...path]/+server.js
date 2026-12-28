import { env } from "cloudflare:workers";
import { auth } from "#lib/server/auth.js";
import { dev } from "$app/env";
import { error } from "@sveltejs/kit";
export function POST({ url, request, params }) {
  if (
    ![
      "email-otp/send-verification-otp",
      "sign-in/email-otp",
      "sign-out",
    ].includes(params.path)
  )
    error(404, "Not found");
  if (
    params.path.startsWith("email-otp") &&
    !(dev && env.LOCAL_MAIL === "true") &&
    !(env.RESEND_API_KEY && env.EMAIL_FROM)
  )
    error(503, "Email delivery is not configured yet.");
  return auth(env, url).handler(request);
}
