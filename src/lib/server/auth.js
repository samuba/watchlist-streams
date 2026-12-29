import { env } from "cloudflare:workers";
import { betterAuth } from "better-auth";
import { emailOTP } from "better-auth/plugins";
import { dev } from "$app/env";
import { error } from "@sveltejs/kit";
import { sendCode } from "./mail.js";
export function auth(env, url, callbacks = {}) {
  const { onAccepted, onUserCreated } =
    typeof callbacks === "function" ? { onAccepted: callbacks } : callbacks;
  if (!env?.BETTER_AUTH_SECRET) error(503, "Sign-in is not configured yet.");
  return betterAuth({
    database: env.DB,
    secret: env.BETTER_AUTH_SECRET,
    baseURL: dev ? url.origin : "https://watchlist-streams.szb.workers.dev",
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    rateLimit: { enabled: true, storage: "database" },
    databaseHooks: {
      user: {
        create: {
          after: async () => {
            onUserCreated?.();
          },
        },
      },
    },
    plugins: [
      emailOTP({
        storeOTP: "hashed",
        expiresIn: 600,
        async sendVerificationOTP({ email, otp, type }) {
          if (type !== "sign-in") throw Error("Unsupported request");
          if (dev && env.LOCAL_MAIL === "true") {
            console.log("Development OTP", otp);
            onAccepted?.();
            return;
          }
          const result = await sendCode(env, email, otp);
          const event = { event: "auth.email", ...result };
          if (!result.accepted) {
            console.error(event);
            return;
          }
          console.info(event);
          onAccepted?.();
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
