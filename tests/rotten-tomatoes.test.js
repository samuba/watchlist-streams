import test from "node:test";
import assert from "node:assert/strict";
import { matchMovie, scorecard } from "../src/lib/server/rotten-tomatoes.js";
import { lookup } from "../src/lib/server/lookup.js";

const row = (slug, year) => `<search-page-media-row release-year="${year}">
  <a slot="title" href="https://www.rottentomatoes.com/m/${slug}">Dune</a>
</search-page-media-row>`;

test("matches the correct movie year and skips ambiguous titles", () => {
  const html = row("dune", 1984) + row("dune_2021", 2021);
  assert.equal(matchMovie(html, "DUNE", "2021"), "dune_2021");
  assert.equal(matchMovie(html, "Dune", 2020), undefined);
  assert.equal(
    matchMovie(html + row("another", 2021), "Dune", 2021),
    undefined,
  );
});

test("keeps zero and distinguishes missing audience scores", () => {
  const html = `<script id="media-scorecard-json">{"criticsScore":{"scorePercent":"0%"},"audienceScore":{"scorePercent":"--"}}</script>`;
  assert.deepEqual(scorecard(html), { critics: 0, audience: undefined });
});

test("lookup stores both scores and tolerates a failed refresh", async (t) => {
  const html = `<script id="media-scorecard-json">{"criticsScore":{"scorePercent":"90%"},"audienceScore":{"scorePercent":"100%"}}</script>`;
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    requests.push(url);
    if (requests.length > 2) throw Error("offline");
    return new Response(requests.length === 1 ? row("dune_2021", 2021) : html);
  });
  const film = await lookup({ title: "Dune", year: 2021 }, {});
  assert.deepEqual(film.rt, { slug: "dune_2021", critics: 90, audience: 100 });
  assert.equal(requests[1], "https://www.rottentomatoes.com/m/dune_2021");
  assert.deepEqual(await lookup(film, {}), film);
});
