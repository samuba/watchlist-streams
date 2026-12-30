import test from "node:test";
import assert from "node:assert/strict";
import { lookup } from "../src/lib/server/lookup.js";
import { offers } from "../src/lib/shared.js";

function json(data, status = 200) {
  return Response.json(data, { status });
}

function movieDetails(overrides = {}) {
  return {
    title: "Dune: Part Two",
    original_title: "Dune: Part Two",
    imdb_id: "tt15239678",
    release_date: "2024-02-27",
    runtime: 166,
    overview: "Movie overview",
    poster_path: "/dune.jpg",
    genres: [{ name: "Science Fiction" }],
    production_countries: [{ iso_3166_1: "US" }],
    credits: {
      cast: [{ name: "Timothée Chalamet" }],
      crew: [{ name: "Denis Villeneuve", job: "Director", id: 1 }],
    },
    alternative_titles: { titles: [] },
    translations: { translations: [] },
    "watch/providers": {
      results: {
        DE: {
          link: "https://www.themoviedb.org/movie/693134-dune-part-two/watch?locale=DE",
          flatrate: [{ provider_name: "Netflix" }],
        },
      },
    },
    ...overrides,
  };
}

function tvDetails(overrides = {}) {
  return {
    name: "Orange",
    original_name: "orange",
    first_air_date: "2016-07-04",
    episode_run_time: [24],
    overview: "Series overview",
    poster_path: "/orange.jpg",
    origin_country: ["JP"],
    genres: [{ name: "Animation" }],
    created_by: [{ name: "Kazuhiro Ozawa", id: 2 }],
    credits: { cast: [{ name: "Kana Hanazawa" }], crew: [] },
    alternative_titles: { results: [{ title: "Orange" }] },
    translations: { translations: [{ data: { name: "オレンジ" } }] },
    external_ids: { imdb_id: "tt5839732" },
    "watch/providers": {
      results: {
        DE: {
          link: "https://www.themoviedb.org/tv/66958-orange/watch?locale=DE",
          flatrate: [{ provider_name: "Crunchyroll" }],
        },
      },
    },
    ...overrides,
  };
}

test("lookup keeps the existing movie details path", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    const href = String(url);
    if (href.includes("/movie/693134")) {
      assert.equal(
        url.searchParams.get("append_to_response"),
        "watch/providers,credits,alternative_titles,translations,release_dates,videos",
      );
      return json(
        movieDetails({
          backdrop_path: "/desert.jpg",
          videos: {
            results: [
              { type: "Teaser", site: "Vimeo", key: "123", official: true },
              { type: "Trailer", site: "Vimeo", key: "456" },
              {
                type: "Trailer",
                site: "YouTube",
                key: "Way9Dexny3w",
                official: true,
              },
            ],
          },
          production_companies: [{ name: "Legendary", id: 4 }],
          credits: {
            cast: [{ name: "Timothée Chalamet", id: 3 }, { name: "Unknown" }],
            crew: [
              { name: "Denis Villeneuve", job: "Director", id: 1 },
              { name: "Hans Zimmer", job: "Original Music Composer", id: 5 },
            ],
          },
          release_dates: {
            results: [
              {
                iso_3166_1: "US",
                release_dates: [
                  {
                    release_date: "2024-03-01T00:00:00Z",
                    type: 3,
                    certification: "PG-13",
                  },
                ],
              },
            ],
          },
        }),
      );
    }
    if (href.includes("cinemeta.strem.io/meta/movie/tt15239678"))
      return json({ meta: { imdbRating: "8.4" } });
    if (href.includes("rottentomatoes.com")) return new Response("");
    throw Error("unexpected " + href);
  });
  const result = await lookup(
    { tmdb: 693134, title: "Dune: Part Two", year: "2024", lb: 4.4, rank: 7 },
    { TMDB_TOKEN: "test" },
  );
  assert.equal(result.kind, "movie");
  assert.ok(!("rank" in result));
  assert.equal(result.tmdb, 693134);
  assert.equal(result.trailer, "https://www.youtube.com/watch?v=Way9Dexny3w");
  assert.equal(result.backdrop, "https://image.tmdb.org/t/p/w1280/desert.jpg");
  assert.deepEqual(result.crew, { Composer: ["Hans Zimmer"] });
  assert.deepEqual(result.releases, [
    {
      country: "US",
      date: "2024-03-01",
      format: "Theatrical",
      rating: "PG-13",
    },
  ]);
  assert.deepEqual(result.personIds, {
    "Timothée Chalamet": 3,
    "Denis Villeneuve": 1,
    "Hans Zimmer": 5,
  });
  assert.deepEqual(result.studioIds, { Legendary: 4 });
  assert.equal(result.runtime, 166);
  assert.deepEqual(result.directors, ["Denis Villeneuve"]);
  assert.deepEqual(result.regions.DE.flatrate, ["Netflix"]);
  assert.equal(result.rating, "8.4");
});

test("Letterboxd pages with an empty TMDB movie ID still resolve the IMDb series", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    const href = String(url);
    if (href.includes("letterboxd.com/film/orange-2016"))
      return new Response(
        '<body data-tmdb-type="movie" data-tmdb-id=""></body><a href="https://www.imdb.com/title/tt5839732/">IMDb</a>',
      );
    if (href.includes("/find/tt5839732"))
      return json({
        movie_results: [],
        tv_results: [
          { id: 66958, name: "Orange", first_air_date: "2016-07-04" },
        ],
      });
    if (href.includes("/tv/66958")) return json(tvDetails());
    if (href.includes("cinemeta.strem.io/meta/series/tt5839732"))
      return json({ meta: { imdbRating: "7.7" } });
    if (href.includes("rottentomatoes.com")) return new Response("");
    throw Error("unexpected " + href);
  });
  const result = await lookup(
    { slug: "orange-2016", title: "Orange", year: "2016" },
    { TMDB_TOKEN: "test" },
  );
  assert.equal(result.kind, "tv");
  assert.equal(result.tmdb, 66958);
  assert.equal(result.imdb, "tt5839732");
});

test("lookup resolves a TV series from an IMDb ID and stores series availability", async (t) => {
  const seen = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    const href = String(url);
    seen.push(href);
    if (href.includes("/find/tt5839732"))
      return json({
        movie_results: [],
        tv_results: [
          { id: 66958, name: "Orange", first_air_date: "2016-07-04" },
        ],
      });
    if (href.includes("/tv/66958")) {
      assert.equal(
        url.searchParams.get("append_to_response"),
        "watch/providers,credits,alternative_titles,translations,external_ids,videos",
      );
      return json(tvDetails());
    }
    if (href.includes("cinemeta.strem.io/meta/series/tt5839732"))
      return json({ meta: { imdbRating: "7.7" } });
    if (href.includes("cinemeta.strem.io/meta/movie/"))
      throw Error("TV lookups must not use the Cinemeta movie endpoint");
    if (href.includes("letterboxd.com/tmdb/"))
      throw Error("TV lookups must not open a movie Letterboxd TMDB URL");
    if (href.includes("rottentomatoes.com")) return new Response("");
    throw Error("unexpected " + href);
  });
  const result = await lookup(
    { title: "Orange", year: "2016", imdb: "tt5839732", lb: 3.8 },
    { TMDB_TOKEN: "test" },
  );
  assert.equal(result.kind, "tv");
  assert.equal(result.tmdb, 66958);
  assert.equal(result.runtime, 24);
  assert.equal(result.personIds["Kazuhiro Ozawa"], 2);
  assert.deepEqual(result.directors, ["Kazuhiro Ozawa"]);
  assert.deepEqual(result.regions.DE.flatrate, ["Crunchyroll"]);
  assert.equal(
    offers(result, "DE").link,
    "https://www.themoviedb.org/tv/66958-orange/watch?locale=DE",
  );
  assert.equal(result.rating, "7.7");
  assert.equal(
    seen.some((href) => href.includes("/movie/")),
    false,
  );
});

test("an invalid movie ID falls back to a matching series from IMDb", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    const href = String(url);
    if (href.includes("/movie/178421"))
      return json({ status_code: 34 }, 404);
    if (href.includes("/find/tt1223917"))
      return json({
        movie_results: [],
        tv_results: [
          {
            id: 37131,
            name: "In the Face of Crime",
            original_name: "Im Angesicht des Verbrechens",
            first_air_date: "2010-04-27",
          },
        ],
      });
    if (href.includes("/tv/37131"))
      return json(
        tvDetails({
          name: "In the Face of Crime",
          original_name: "Im Angesicht des Verbrechens",
          first_air_date: "2010-04-27",
          origin_country: ["DE"],
          created_by: [{ name: "Rolf Basedow", id: 3 }],
          credits: { cast: [{ name: "Max Riemelt" }], crew: [] },
          external_ids: { imdb_id: "tt1223917" },
          "watch/providers": {
            results: {
              DE: {
                link: "https://www.themoviedb.org/tv/37131/watch?locale=DE",
                flatrate: [{ provider_name: "ARD Plus" }],
              },
            },
          },
        }),
      );
    if (href.includes("cinemeta.strem.io/meta/series/tt1223917"))
      return json({ meta: { imdbRating: "8.0" } });
    if (href.includes("rottentomatoes.com")) return new Response("");
    throw Error("unexpected " + href);
  });
  const result = await lookup(
    {
      tmdb: 178421,
      imdb: "tt1223917",
      title: "In the Face of Crime",
      year: "2010",
      lb: 4,
    },
    { TMDB_TOKEN: "test" },
  );
  assert.equal(result.kind, "tv");
  assert.equal(result.tmdb, 37131);
  assert.deepEqual(result.regions.DE.flatrate, ["ARD Plus"]);
});

test("an invalid movie ID does not attach an unrelated series that shares the number", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    const href = String(url);
    if (href.includes("/movie/550")) return json({ status_code: 34 }, 404);
    if (href.includes("/tv/550"))
      return json(
        tvDetails({
          name: "Unrelated Show",
          original_name: "Unrelated Show",
          first_air_date: "1999-01-01",
        }),
      );
    if (href.includes("search/movie")) return json({ results: [] });
    if (href.includes("search/tv")) return json({ results: [] });
    throw Error("unexpected " + href);
  });
  await assert.rejects(
    () =>
      lookup(
        { tmdb: 550, title: "Fight Club", year: "1999", lb: 4 },
        { TMDB_TOKEN: "test" },
      ),
    (error) => error.unmatched && /No matching movie or series/.test(error.message),
  );
});

test("fallback search refuses an ambiguous title even when the year matches", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    const href = String(url);
    if (href.includes("/find/tt8101850"))
      return json({ movie_results: [], tv_results: [] });
    if (href.includes("search/movie"))
      return json({
        results: [
          { id: 1, title: "Undone", release_date: "2019-01-01" },
          { id: 2, title: "Undone", release_date: "2019-06-01" },
        ],
      });
    if (href.includes("search/tv"))
      return json({
        results: [
          { id: 86340, name: "Undone", first_air_date: "2019-09-13" },
          { id: 99, name: "Undone", first_air_date: "2019-01-01" },
        ],
      });
    throw Error("unexpected " + href);
  });
  await assert.rejects(
    () =>
      lookup(
        { title: "Undone", year: "2019", imdb: "tt8101850", lb: 4 },
        { TMDB_TOKEN: "test" },
      ),
    (error) => error.unmatched,
  );
});

test("fallback search accepts one exact title and year match", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    const href = String(url);
    if (href.includes("/movie/1225767")) return json({ status_code: 34 }, 404);
    if (href.includes("/find/tt3539986"))
      return json({
        movie_results: [],
        tv_results: [],
        tv_episode_results: [{ id: 1, name: "The Shadow That Devours the Sun" }],
      });
    if (href.includes("search/movie") && href.includes("Mushi-Shi"))
      return json({ results: [] });
    if (href.includes("search/movie"))
      return json({
        results: [
          {
            id: 555001,
            title: "蟲師 特別篇「日蝕む翳」",
            original_title: "蟲師 特別篇「日蝕む翳」",
            release_date: "2014-01-04",
          },
        ],
      });
    if (href.includes("/tv/1225767")) return json({ status_code: 34 }, 404);
    if (href.includes("/movie/555001"))
      return json(
        movieDetails({
          title: "Mushi-Shi: The Shadow That Devours the Sun",
          original_title: "蟲師 特別篇「日蝕む翳」",
          imdb_id: "tt3539986",
          release_date: "2014-01-04",
          runtime: 44,
          "watch/providers": {
            results: {
              DE: {
                link: "https://www.themoviedb.org/movie/555001/watch?locale=DE",
                flatrate: [{ provider_name: "Crunchyroll" }],
              },
            },
          },
        }),
      );
    if (href.includes("letterboxd.com/film/mushi-shi"))
      return new Response(
        '<body data-tmdb-id="1225767"></body><a href="https://www.imdb.com/title/tt3539986/">IMDb</a><h2 class="originalname" lang="ja"><em class="quoted-creative-work-title">蟲師 特別篇「日蝕む翳」</em></h2>',
      );
    if (href.includes("cinemeta.strem.io/meta/movie/tt3539986"))
      return json({ meta: { imdbRating: "8.6" } });
    if (href.includes("rottentomatoes.com")) return new Response("");
    throw Error("unexpected " + href);
  });
  const result = await lookup(
    {
      slug: "mushi-shi-the-shadow-that-devours-the-sun",
      title: "Mushi-Shi: The Shadow That Devours the Sun",
      year: "2014",
    },
    { TMDB_TOKEN: "test" },
  );
  assert.equal(result.kind, "movie");
  assert.equal(result.tmdb, 555001);
  assert.equal(result.runtime, 44);
});

test("TMDB auth and rate-limit errors stay hard failures", async (t) => {
  t.mock.method(globalThis, "fetch", async () => json({ status_code: 7 }, 401));
  await assert.rejects(
    () => lookup({ tmdb: 693134, title: "Dune: Part Two" }, { TMDB_TOKEN: "bad" }),
    (error) => error.status === 401 && !error.unmatched,
  );
});

test("offers falls back to a TV watch URL when a series has no region link", () => {
  assert.equal(
    offers({ tmdb: 66958, kind: "tv" }, "DE").link,
    "https://www.themoviedb.org/tv/66958/watch?locale=DE",
  );
  assert.equal(
    offers({ tmdb: 693134 }, "DE").link,
    "https://www.themoviedb.org/movie/693134/watch?locale=DE",
  );
});

test("lookup uses the TV endpoint directly when a TMDB list item has kind tv", async (t) => {
  const seen = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    const href = String(url);
    seen.push(href);
    if (href.includes("/3/tv/1399?"))
      return json({
        id: 1399,
        name: "Game of Thrones",
        original_name: "Game of Thrones",
        first_air_date: "2011-04-17",
        episode_run_time: [57],
        external_ids: { imdb_id: "tt0944947" },
        "watch/providers": {
          results: {
            DE: {
              link: "https://www.themoviedb.org/tv/1399/watch?locale=DE",
              flatrate: [{ provider_name: "WOW" }],
            },
          },
        },
      });
    if (href.includes("cinemeta.strem.io/meta/series/tt0944947"))
      return json({ meta: { imdbRating: "9.2" } });
    if (href.includes("rottentomatoes.com")) return new Response("");
    throw Error("unexpected " + href);
  });
  const result = await lookup(
    { tmdb: 1399, kind: "tv", title: "Game of Thrones", year: "2011" },
    { TMDB_TOKEN: "test" },
  );
  assert.equal(result.kind, "tv");
  assert.equal(result.tmdb, 1399);
  assert.equal(result.imdb, "tt0944947");
  assert.equal(
    seen.some((u) => u.includes("/3/movie/1399")),
    false,
  );
});
