# Watchlist Streams

[Open Watchlist Streams](https://watchlist-streams.szb.workers.dev) to browse public film lists, search by title, filter providers and compare subscription, free, rental and purchase offers. Germany is the default. Signed-in viewers can save their country and manage their lists.

Search a list by title, international release title, director or cast member. Search ignores capitalization and Latin accents and respects availability and provider filters. Open a film and expand **Cast** to see credited actors. New lookups use TMDB titles, translations and credits, with Cinemeta as a fallback for cast names. The initial public watchlist also includes names and titles from Letterboxd.

## Provider preferences

Under **Account → Streaming providers**, select the services to include across all lists and countries. On a list, open the **Providers** filter to see how many services are selected and to edit that selection. Amazon Prime Video covers the subscription. Amazon Video covers rentals and purchases. **All films** includes every title, even when no offers match or availability is unchecked. Search and sorting still apply. The provider filter resumes when you return to **Streaming** or **Rent or buy**. Clear the selection and save to restore all providers.

## Imports

In **Add list → URL**, paste a public Letterboxd or IMDb list or watchlist link. Letterboxd short links such as `https://boxd.it/jq61y` are followed to the list. Localized IMDb links and both `ur…` and `p.…` watchlist IDs are supported. A Letterboxd list is saved under the original list name. The heading then adds **by** and the owner’s name in smaller gray text. Letterboxd watchlists are saved as **Watchlist**. If the site blocks access or only returns part of the list, export it and use **Add list → CSV**. The browser parses the CSV and sends only the list name, sharing setting and film fields. CSV imports default to private and are snapshots. Open a film and choose **Remove from list** to drop it. Their availability still refreshes daily. Publishing a list makes its contents visible to visitors.

When a Letterboxd or IMDb list has a description, it appears under the list name. Formatting such as italics, links and line breaks is kept. Longer descriptions show the first four lines, with **Show more** to read the rest. The next source refresh updates the saved description.

For Letterboxd lists imported by URL, select **Comments** beside the film count to read the public discussion. The dialog shows the last saved discussion and links to Letterboxd. If no copy exists yet, **Comments** opens the discussion directly on Letterboxd. The **Refresh Letterboxd comments** workflow runs independently at 04:13 UTC daily and supports manual dispatch. Failed requests preserve existing comments. A list blocked on every attempt will only have the Letterboxd link. Watchlists and CSV imports do not have a discussion link.

Imports support up to 3,000 films per list, 20 list pages and 50 saved lists per account. Film lookups run in the background on Cloudflare via a Durable Object (`ListImporter`), so you can close the browser tab after adding a list. If any films remain unchecked on an existing list, signed-in users can trigger **Check remaining films** to resume background lookups, and the daily refresh also checks all lists. TMDB matches by film ID where possible, then by IMDb ID, then by title and year. TV series are stored with their own TMDB ID and availability. If a Letterboxd movie ID is missing on TMDB, the lookup falls back to a matching series or another unique title-and-year match. Ambiguous titles are left unmatched rather than attached to a different work. Missing ratings appear as dashes. IMDb ratings come from Cinemeta or the supplied CSV, and Letterboxd ratings from public film pages. Rotten Tomatoes critics and audience scores come from public film pages matched by title and year. If no unique match is found, the score links to a Rotten Tomatoes search. Availability comes from [JustWatch via TMDB](https://developer.themoviedb.org/reference/movie-watch-providers). Provider links open TMDB’s regional watch page. Offers can change between checks.

## Local development

Use Node 22.23 or newer and npm. Run `npm ci`, then `npx wrangler d1 migrations apply DB --local`. Put the following in a local, untracked `.dev.vars` file, each on a separate line.

- `BETTER_AUTH_SECRET` and `SYNC_SECRET` should be independent random values, for example generated with `openssl rand -hex 32`.
- `TMDB_TOKEN` accepts a TMDB read access token or v3 API key.
- Set `LOCAL_MAIL=true` to print one-time codes in the Vite development terminal only, or set `RESEND_API_KEY` and `EMAIL_FROM` to use a verified Resend sender.

Run `npm run dev`. Use `npm test`, `npm run check` and `npm run build` for verification.

## Deployment

Cloudflare Workers Builds connects [samuba/watchlist-streams](https://github.com/samuba/watchlist-streams) to the [production Worker](https://watchlist-streams.szb.workers.dev). Every push to `main` triggers a build from the repository root, including documentation-only changes. Cloudflare uses Node 22.23.5, runs `npm run build`, then runs `npm run db:migrate && npx wrangler deploy` on success. Other branches do not deploy to production. View build logs and manage the trigger in the [Worker settings](https://dash.cloudflare.com/b8aa00ac100c685ec864d69825dcc8cc/workers/services/view/watchlist-streams/production/settings/builds).

The SvelteKit Cloudflare adapter builds the Worker and assets. The D1 binding and Worker name are in [wrangler.jsonc](wrangler.jsonc). The deploy step applies unapplied files in `migrations/` to the production database. If that database already has the initial schema but no `d1_migrations` table, the same step records the migrations that schema already includes and then applies the rest. Configure Worker secrets with `npx wrangler secret put NAME` for the five production values above, excluding LOCAL_MAIL. For a manual deployment, run `npm run deploy` using an authenticated Wrangler session. For another hostname, update the Better Auth base URL and refresh script URL too.

[GitHub Actions](.github/workflows/refresh.yml) runs daily at 04:23 UTC and supports manual dispatch. Set the repository Actions secrets `SYNC_SECRET` and `TMDB_API_KEY`. `TMDB_API_KEY` is the TMDB v3 API key used for lookups on the runner. The job reloads public list sources and looks up each film on the runner, then stores the results through the authenticated endpoint. Reloading a source replaces the saved films, so titles added or removed on Letterboxd or IMDb are added or removed here on the next refresh. The Worker only reads and writes D1, which keeps each request within the Workers Free CPU budget. A failed source fetch keeps the saved list. The Actions log shows which list is being refreshed, how far that list has progressed, and which public-list films are being looked up. Private lists are identified without names or titles. Each failed or unmatched title is logged with its reason. Titles with no unique TMDB match stay unchecked and do not fail the run. Authentication, outage and rate-limit errors still fail the job. After changing the refresh flow, deploy the Worker before the next scheduled run. TV availability is stored in the existing film JSON, so no D1 migration is required.

For personal, noncommercial use. This product uses the TMDB API but is not endorsed or certified by TMDB. Posters and provider trademarks belong to their owners. Provider icons come from TMDB. Test posters come from MetaHub.

## UI checks

The Svelte components use [ui-sdk](https://ui-sdk.dev) for interaction and focus management. Run `npx playwright install chromium` once. With the local D1 schema applied, start `npm run dev -- --port 5190` and run `npm run test:ui` in another terminal. This checks a temporary local test list in Chromium, including keyboard navigation, the ui-sdk agent API and a simulated email-code response. The test bridge is imported only by the local browser test.
