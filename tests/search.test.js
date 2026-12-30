import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSearch, searchIndex } from "../src/lib/search.js";
import { lookup } from "../src/lib/server/lookup.js";

test("search handles missing credits and keeps names separate", () => {
  assert.equal(searchIndex({ title: "Dune: Part Two" }), "dune part two");
  assert.equal(normalizeSearch("  O’Connor  "), "o connor");
  assert.equal(normalizeSearch("Timothée Chalamet"), "timothee chalamet");
  assert.equal(normalizeSearch("기생충"), "기생충");
  assert.equal(
    searchIndex({ title: "Film", cast: ["John Doe", "Jane Doe"] }).includes(
      "doe jane",
    ),
    false,
  );
});

test("lookup indexes original, translated and alternative titles and credited people", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(
      url.searchParams.get("append_to_response"),
      "watch/providers,credits,alternative_titles,translations,release_dates,videos",
    );
    return Response.json({
      title: "Example",
      original_title: "原題",
      alternative_titles: {
        titles: [{ title: "Alternativtitel" }, { title: "Example" }],
      },
      translations: {
        translations: [
          { data: { title: "Exemple" } },
          { data: { title: "" } },
          { data: { title: "Exemple" } },
        ],
      },
      credits: {
        cast: [
          { name: "Zoë Bell" },
          { name: "Zoë Bell" },
          { name: "Chris Lee" },
        ],
        crew: [{ name: "Agnès Varda", job: "Director" }],
      },
      "watch/providers": { results: {} },
    });
  });
  const result = await lookup(
    { tmdb: 123, title: "Example", lb: 4 },
    { TMDB_TOKEN: "test" },
  );
  assert.deepEqual(result.alternativeTitles, [
    "原題",
    "Alternativtitel",
    "Exemple",
  ]);
  assert.deepEqual(result.cast, ["Zoë Bell", "Chris Lee"]);
  for (const term of [
    "原題",
    "Alternativtitel",
    "Exemple",
    "agnes varda",
    "zoe bell",
    "Chris Lee",
  ])
    assert.ok(searchIndex(result).includes(normalizeSearch(term)));
});
