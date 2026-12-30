import adapter from "@sveltejs/adapter-cloudflare";
import { defineConfig } from "vite";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
export default defineConfig({
  optimizeDeps: { include: ["@ui-sdk/svelte/agent", "papaparse"] },
  environments: {
    ssr: {
      optimizeDeps: {
        // Discover these together so a cold SSR request isn't interrupted by rebundling.
        include: [
          "@lucide/svelte",
          "better-auth",
          "better-auth/plugins",
          "domutils",
          "htmlparser2",
          "papaparse",
          ...[
            "alert-dialog",
            "button",
            "checkbox",
            "collapsible",
            "dialog",
            "field",
            "file-input",
            "input",
            "menu",
            "otp-input",
            "progress",
            "segmented-control",
            "select",
            "stepper",
            "tabs",
          ].map((part) => "@ui-sdk/svelte/" + part),
        ],
      },
    },
  },
  plugins: [tailwindcss(), sveltekit({ adapter: adapter() })],
});
