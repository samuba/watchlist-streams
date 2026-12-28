import { env } from "cloudflare:workers";
import { betterAuth } from "better-auth";
import { emailOTP } from "better-auth/plugins";
import { dev } from "$app/env";
import { error } from "@sveltejs/kit";
export function auth(env, url) {
  if (!env?.BETTER_AUTH_SECRET) error(503, "Sign-in is not configured yet.");
  return betterAuth({
    database: env.DB,
    secret: env.BETTER_AUTH_SECRET,
    baseURL: dev ? url.origin : "https://watchlist-streams.szb.workers.dev",
    rateLimit: { enabled: true, storage: "database" },
    plugins: [
      emailOTP({
        storeOTP: "hashed",
        expiresIn: 600,
        async sendVerificationOTP({ email, otp, type }) {
          if (type !== "sign-in") throw Error("Unsupported request");
          if (dev && env.LOCAL_MAIL === "true") {
            console.log("Development OTP", otp);
            return;
          }
          const res = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: "Bearer " + env.RESEND_API_KEY,
              "Content-Type": "application/json",
            },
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
          if (!res.ok) throw Error("Email delivery failed");
        },
      }),
    ],
  });
}
export async function identity({ url, request }) {
  if (!env?.BETTER_AUTH_SECRET || !request.headers.has("cookie")) return null;
  return (await auth(env, url).api.getSession({ headers: request.headers }))
    ?.user;
}
