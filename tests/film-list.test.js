import test from "node:test";
import assert from "node:assert/strict";
import { filmList } from "../src/lib/film-list.js";
import { offers } from "../src/lib/shared.js";

const films = [
  { title: "Unknown" },
  {
    title: "Old",
    year: "1970",
    rt: { critics: 0, audience: 92 },
    regions: { DE: { rent: ["Apple TV Store"] } },
  },
  {
    title: "New",
    year: "2020",
    rt: { critics: 90, audience: 48 },
    regions: { DE: { flatrate: ["Netflix"] } },
  },
  {
    title: "Other",
    year: "2020",
    rt: { critics: 90 },
    regions: { DE: { flatrate: ["Hulu"] } },
  },
].map((f) => ({
  ...f,
  o: offers(f, "DE", new Set(["Netflix", "Apple TV Store"])),
}));

test("All films ignores provider restrictions and includes unchecked films", () => {
  assert.deepEqual(
    filmList(films, "All films", "Netflix", "List order"),
    films,
  );
  assert.deepEqual(
    filmList(films, "Streaming", "All providers", "List order"),
    [films[2]],
  );
  assert.deepEqual(
    filmList(films, "Rent or buy", "All providers", "List order"),
    [films[1]],
  );
});

test("year and score sorts keep ties in list order and place missing data after zero", () => {
  for (const [sort, expected] of [
    ["Oldest first", ["Old", "New", "Other", "Unknown"]],
    ["Newest first", ["New", "Other", "Old", "Unknown"]],
    ["Rotten Tomatoes critics", ["New", "Other", "Old", "Unknown"]],
    ["Rotten Tomatoes audience", ["Old", "New", "Unknown", "Other"]],
    ["List order", ["Unknown", "Old", "New", "Other"]],
  ])
    assert.deepEqual(
      filmList(films, "All films", "All providers", sort).map((f) => f.title),
      expected,
    );
});
