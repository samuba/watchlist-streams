# UI development

Before using ui-sdk, follow the `ui-sdk` skill if installed and read
`node_modules/@ui-sdk/svelte/docs/llms.txt`.

When building a new component, also search
`node_modules/@ui-sdk/svelte/docs/core.md` by heading and read
`node_modules/@ui-sdk/svelte/docs/rendering.md`.

# Cloudflare

We use Cloudflare’s free plan, so avoid repeated full-list scans and check how
many rows queries read at scale to stay within the account’s shared D1 limit of
5 million row reads per day.

# Completing work

After completing and verifying a task, always commit the changes for that task
and push them to `main` on `origin`. Leave unrelated changes untouched.
