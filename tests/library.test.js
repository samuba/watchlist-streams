import test from "node:test";
import assert from "node:assert/strict";
import { parseSource, readList, csvItems } from "../src/lib/server/import.js";
import { offers } from "../src/lib/shared.js";

test("normalizes profile IDs and public URLs", () => {
  assert.equal(parseSource("dave"), "https://letterboxd.com/dave/");
  assert.equal(
    parseSource("ur1234567"),
    "https://www.imdb.com/user/ur1234567/",
  );
  assert.equal(
    parseSource("https://m.imdb.com/list/ls123/?ref_=abc"),
    "https://www.imdb.com/list/ls123/",
  );
  assert.throws(() => parseSource("https://imdb.com.example.org/list/ls123"));
  assert.throws(() => parseSource("https://letterboxd.com/settings/account"));
});
test("Letterboxd list pagination and film metadata", () => {
  const result = readList(
    '<title>Example • Letterboxd</title><div data-item-name="Movie (2020)" data-item-slug="movie" data-item-link="/film/movie/"></div><a class="next" href="/dave/watchlist/page/2/">Next</a>',
    "https://letterboxd.com/dave/watchlist/",
  );
  assert.equal(result.name, "Example");
  assert.equal(result.next, true);
  assert.deepEqual(result.items, [
    { slug: "movie", title: "Movie", year: "2020" },
  ]);
});
test("IMDb list JSON and incomplete page detection", () => {
  const html =
    '<script id="__NEXT_DATA__">' +
    JSON.stringify({
      props: {
        pageProps: {
          mainColumnData: {
            items: [{ id: "tt1234", titleText: { text: "Film" } }],
          },
        },
      },
    }) +
    "</script>";
  assert.equal(
    readList(html, "https://www.imdb.com/list/ls123/").items[0].imdb,
    "tt1234",
  );
  assert.throws(() =>
    readList(html + "100 titles", "https://www.imdb.com/list/ls123/"),
  );
});
test("handles quoted IMDb CSV and Letterboxd metadata rows", () => {
  assert.equal(
    csvItems('Const,Title,Year\ntt123,"Big, Big",2020')[0].title,
    "Big, Big",
  );
  assert.equal(
    csvItems(
      "Letterboxd list export\nPosition,Name,Year,URL\n1,Movie,2020,https://letterboxd.com/film/movie/",
    )[0].slug,
    "movie",
  );
});
test("distinguishes included Prime from Amazon rentals by region", () => {
  const f = {
    regions: {
      DE: {
        flatrate: [
          "HBO Max",
          "Amazon Prime Video",
          "Netflix",
          "Netflix Standard with Ads",
        ],
        rent: ["Apple TV Store", "Amazon Video"],
      },
      AT: { buy: ["Amazon Video"] },
    },
  };
  assert.deepEqual(offers(f, "DE").primary, [
    "Netflix",
    "Amazon Prime Video",
    "HBO Max",
  ]);
  assert.equal(offers(f, "DE").rent[0], "Amazon Video");
  assert.deepEqual(offers(f, "AT").included, []);
  assert.deepEqual(offers(f, "AT").paid, ["Amazon Video"]);
  assert.deepEqual(offers(f, "FR").primary, []);
});

test("preferences filter every offer before choosing a fallback", () => {
  const film = {
    regions: {
      DE: {
        flatrate: ["Netflix Standard with Ads", "Amazon Prime Video"],
        free: ["Joyn"],
        ads: ["Pluto TV"],
        rent: ["Amazon Video", "Apple TV Store"],
        buy: ["Apple TV Store"],
      },
    },
  };
  const selected = offers(
    film,
    "DE",
    new Set(["Netflix", "Joyn", "Apple TV Store"]),
  );
  assert.deepEqual(selected.stream, ["Netflix"]);
  assert.deepEqual(selected.free, ["Joyn"]);
  assert.deepEqual(selected.rent, ["Apple TV Store"]);
  assert.deepEqual(selected.buy, ["Apple TV Store"]);
  assert.deepEqual(offers(film, "DE", new Set(["Amazon Video"])).primary, [
    "Amazon Video",
  ]);
  assert.deepEqual(offers(film, "DE", new Set(["Disney Plus"])).primary, []);
  assert.deepEqual(offers(film, "US", new Set(["Netflix"])).primary, []);
  assert.deepEqual(offers(film, "DE").primary, [
    "Netflix",
    "Amazon Prime Video",
    "Joyn",
    "Pluto TV",
  ]);
});
