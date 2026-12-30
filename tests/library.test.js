import test from "node:test";
import assert from "node:assert/strict";
import { csvItems } from "../src/lib/csv.js";
import {
  parseSource,
  resolveSource,
  readList,
  csvFilms,
  importUrl,
} from "../src/lib/server/import.js";
import {
  imdbDescription,
  letterboxdDescription,
  sanitizeDescription,
} from "../src/lib/description.js";
import {
  listOrigin,
  presentSavedList,
  removeFilm,
} from "../src/lib/server/lists.js";
import { filmKey, offers } from "../src/lib/shared.js";

test("accepts direct public list and watchlist links only", () => {
  for (const [url, normalized] of [
    [
      "https://letterboxd.com/dave/watchlist",
      "https://letterboxd.com/dave/watchlist/",
    ],
    [
      "https://letterboxd.com/dave/list/test/?foo=1",
      "https://letterboxd.com/dave/list/test/",
    ],
    [
      "https://letterboxd.com/etolkin/list/filmlist:28697007/",
      "https://letterboxd.com/etolkin/list/filmlist:28697007/",
    ],
    [
      "https://letterboxd.com/etolkin/list/filmlist%3A28697007",
      "https://letterboxd.com/etolkin/list/filmlist:28697007/",
    ],
    [
      "https://m.imdb.com/list/ls123/?ref_=abc",
      "https://www.imdb.com/list/ls123/",
    ],
    [
      "https://imdb.com/de-DE/user/ur1234567/watchlist",
      "https://www.imdb.com/user/ur1234567/watchlist/",
    ],
    [
      "https://www.themoviedb.org/list/8215403-imdb-top-250?language=de-DE",
      "https://www.themoviedb.org/list/8215403",
    ],
    [
      "https://themoviedb.org/list/50941077760ee35e1500000c/",
      "https://www.themoviedb.org/list/50941077760ee35e1500000c",
    ],
  ])
    assert.equal(parseSource(url), normalized);
  for (const url of [
    "dave",
    "ur1234567",
    "https://letterboxd.com/dave/",
    "https://imdb.com.example.org/list/ls123",
    "https://letterboxd.com/settings/account",
    "https://www.imdb.com/user/p./watchlist/",
    "ftp://imdb.com/list/ls123",
    "https://boxd.it/jq61y",
    "https://www.themoviedb.org/u/dave/watchlist",
    "https://www.themoviedb.org/movie/550",
    "https://www.themoviedb.org/list/",
    "https://www.themoviedb.org/list/not-an-id",
    "https://themoviedb.org.example.org/list/123",
  ])
    assert.throws(() => parseSource(url));
});

test("follows Letterboxd short URLs to a public list", async (t) => {
  const source = "https://letterboxd.com/etolkin/list/filmlist:28697007/";
  const named =
    "https://letterboxd.com/jamesmorison/list/every-film-that-has-ever-been-on-the-imdb/";
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url === "https://boxd.it/jq61y")
      return new Response(null, {
        status: 302,
        headers: { location: source },
      });
    if (url === "https://boxd.it/p0iA")
      return new Response(null, {
        status: 302,
        headers: { location: named },
      });
    throw Error("unexpected fetch " + url);
  });
  assert.equal(await resolveSource("https://boxd.it/jq61y"), source);
  assert.equal(await resolveSource("http://www.boxd.it/jq61y/"), source);
  assert.equal(await resolveSource("https://boxd.it/p0iA"), named);
});

test("imports a list from a Letterboxd short URL", async (t) => {
  const short = "https://boxd.it/jq61y";
  const source = "https://letterboxd.com/dave/list/test/";
  const html =
    '<title>Example • Letterboxd</title><div data-item-name="Movie (2020)" data-item-slug="movie" data-item-link="/film/movie/"></div>';
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url === "https://boxd.it/jq61y")
      return new Response(null, {
        status: 302,
        headers: { location: source },
      });
    assert.equal(url, source);
    return new Response(html);
  });
  assert.deepEqual(await importUrl(short), {
    source,
    name: "Example",
    sourceOwner: "dave",
    items: [{ slug: "movie", title: "Movie", year: "2020" }],
    description: "",
  });
});

test("rejects Letterboxd short URLs that do not open a list", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url === "https://boxd.it/1Y6")
      return new Response(null, {
        status: 302,
        headers: { location: "https://letterboxd.com/film/adios-gringo/" },
      });
    if (url === "https://boxd.it/offsite")
      return new Response(null, {
        status: 302,
        headers: { location: "https://example.org/list" },
      });
    throw Error("unexpected fetch " + url);
  });
  await assert.rejects(
    resolveSource("https://boxd.it/1Y6"),
    /Letterboxd, TMDB, or IMDb/,
  );
  await assert.rejects(
    resolveSource("https://boxd.it/offsite"),
    /Letterboxd, TMDB, or IMDb/,
  );
});

test("localized IMDb profile links import the public watchlist without recommendations", async (t) => {
  const url =
    "https://www.imdb.com/de/user/p.abc12def3456/watchlist/?ref_=test";
  const source = "https://www.imdb.com/user/p.abc12def3456/watchlist/";
  const movie = {
    id: "tt123",
    titleText: { text: "Movie" },
    releaseYear: { year: 2024 },
    ratingsSummary: { aggregateRating: 8 },
  };
  const mainColumnData = {
    predefinedList: {
      titleListItemSearch: { total: 1, edges: [{ node: { item: movie } }] },
    },
    recommended: [{ id: "tt555", titleText: { text: "Other" } }],
  };
  const html =
    '<title>My Watchlist - IMDb</title><script id="__NEXT_DATA__">' +
    JSON.stringify({ props: { pageProps: { mainColumnData } } }) +
    "</script>";
  t.mock.method(globalThis, "fetch", async (u) => {
    assert.equal(u, source);
    return new Response(html);
  });
  assert.deepEqual(await importUrl(url), {
    source,
    name: "My Watchlist",
    sourceOwner: "",
    items: [{ imdb: "tt123", title: "Movie", year: 2024, rating: 8 }],
    description: "",
  });
});

test("IMDb challenge responses offer CSV instead of saving an empty list", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(null, { status: 202 }),
  );
  await assert.rejects(
    importUrl("https://www.imdb.com/user/p.example/watchlist/"),
    /IMDb blocked.*CSV/,
  );
});

test("IMDb reads localized list rows and structured list data", () => {
  const source = "https://www.imdb.com/list/ls123/";
  const html =
    '<a href="/title/tt999/">Unrelated</a><li class="ipc-metadata-list-summary-item"><a href="/de/title/tt123/">1. Film</a></li>';
  assert.deepEqual(
    readList(html, source).items.map((x) => x.imdb),
    ["tt123"],
  );
  const ld =
    '<script type="application/ld+json">{"itemListElement":[{"item":{"name":"Film","url":"https://www.imdb.com/title/tt123/"}}]}</script>';
  assert.equal(readList(ld, source).items[0].title, "Film");
});

test("CSV imports only keep film fields and valid IDs", () => {
  const [film] = csvFilms([
    {
      title: "Film",
      slug: "../bad",
      imdb: "tt123",
      privateNotes: "secret",
      rating: 12,
      regions: {},
    },
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(film)), {
    title: "Film",
    imdb: "tt123",
  });
  assert.throws(() => csvItems("Title,Year\n"));
});
test("Letterboxd list pagination and film metadata", () => {
  const result = readList(
    '<title>Example • Letterboxd</title><div data-item-name="Movie (2020)" data-item-slug="movie" data-item-link="/film/movie/"></div><a class="next" href="/dave/watchlist/page/2/">Next</a>',
    "https://letterboxd.com/dave/watchlist/",
  );
  assert.equal(result.name, "Watchlist");
  assert.equal(result.sourceOwner, "dave");
  assert.equal(result.next, true);
  assert.deepEqual(result.items, [
    { slug: "movie", title: "Movie", year: "2020" },
  ]);
  assert.equal(result.description, "");
});
test("Letterboxd uses displayed list numbers, never implicit poster indices", () => {
  const source = "https://letterboxd.com/dave/list/favorites/";
  const poster = (slug, index) =>
    `<div data-item-slug="${slug}" data-item-link="/film/${slug}/" data-list-index="${index}"></div>`;
  const { items } = readList(
    `<ul class="poster-list">
       <li class="posteritem numbered-list-item">${poster("one", 100)}
         <p class="list-number">101</p></li>
       <li class="posteritem numbered-list-item">${poster("two", 101)}
         <p class="list-number">102</p></li>
     </ul>${poster("one", 0)}`,
    source,
  );
  assert.deepEqual(items.map((item) => item.rank), [101, 102]);
  const plain = readList(
    `<li class="posteritem">${poster("one", 0)}</li>`,
    source,
  );
  assert.ok(!("rank" in plain.items[0]));
});
test("Letterboxd list names keep the original title and owner apart", () => {
  const result = readList(
    `<title>&lrm;IMDb Top 250, a list of films by Dave Vis &bull; Letterboxd</title>
     <meta property="og:title" content="IMDb Top 250">
     <a href="/dave/" class="name"> <span>Dave Vis</span> <span class="badge -patron -small">Patron</span> </a>
     <div data-item-name="Movie (2020)" data-item-slug="movie" data-item-link="/film/movie/"></div>`,
    "https://letterboxd.com/dave/list/imdb-top-250/",
  );
  assert.equal(result.name, "IMDb Top 250");
  assert.equal(result.sourceOwner, "Dave Vis");
  assert.doesNotMatch(result.name, /list of films|Dave Vis/);
});
test("saved Letterboxd titles drop the films-by suffix", () => {
  assert.deepEqual(
    presentSavedList({
      name: "IMDb Top 250, a list of films by Dave Vis",
      source: "https://letterboxd.com/dave/list/imdb-top-250/",
    }),
    { name: "IMDb Top 250", sourceOwner: "Dave Vis" },
  );
  assert.deepEqual(
    presentSavedList({
      name: "samuba’s Watchlist",
      source: "https://letterboxd.com/samuba/watchlist/",
    }),
    { name: "Watchlist", sourceOwner: "samuba" },
  );
});
test("keeps formatted list descriptions and drops unsafe markup", () => {
  assert.equal(
    letterboxdDescription(
      `<div id="list-notes" hidden><p>Loved by <i>some</i>.</p><p>See <a href="https://boxd.it/p0iA">this list</a>.<script>alert(1)</script></p></div>`,
    ),
    `<p>Loved by <i>some</i>.</p><p>See <a href="https://boxd.it/p0iA" target="_blank" rel="noreferrer">this list</a>.</p>`,
  );
  assert.equal(
    letterboxdDescription(
      `<div class="body-text js-collapsible-text"><p>Short notes with <a href="javascript:alert(1)">a bad link</a>.</p></div>`,
    ),
    "<p>Short notes with a bad link.</p>",
  );
  assert.equal(
    letterboxdDescription("<title>Watchlist • Letterboxd</title>"),
    "",
  );
  assert.equal(
    imdbDescription(
      '<script id="__NEXT_DATA__">' +
        JSON.stringify({
          props: {
            pageProps: {
              mainColumnData: {
                list: {
                  description: {
                    originalText: { plainText: "First line\n\nSecond line" },
                  },
                },
              },
            },
          },
        }) +
        "</script>",
    ),
    "<p>First line</p><p>Second line</p>",
  );
  assert.equal(
    sanitizeDescription('<p onclick="alert(1)">Safe</p><img src=x>'),
    "<p>Safe</p>",
  );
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

test("detects IMDb and Letterboxd list origins from source URLs or CSV items", () => {
  assert.equal(
    listOrigin({ source: "https://letterboxd.com/dave/watchlist/" }),
    "letterboxd",
  );
  assert.equal(
    listOrigin({ source: "https://www.imdb.com/list/ls123/" }),
    "imdb",
  );
  assert.equal(
    listOrigin({ source: "https://www.themoviedb.org/list/8215403" }),
    "tmdb",
  );
  assert.equal(filmKey({ tmdb: 550, kind: "movie", title: "Fight Club" }), "tmdb:movie:550");
  assert.equal(filmKey({ tmdb: 1399, kind: "tv", title: "Game of Thrones" }), "tmdb:tv:1399");
  assert.equal(listOrigin({ source: null, firstImdb: "tt0111161" }), "imdb");
  assert.equal(
    listOrigin({ source: null, firstSlug: "the-shawshank-redemption" }),
    "letterboxd",
  );
  assert.equal(
    listOrigin({
      source: null,
      firstImdb: "tt0111161",
      firstSlug: "the-shawshank-redemption",
    }),
    null,
  );
  assert.equal(listOrigin({ source: null }), null);
});

test("removes one CSV film when the saved index still matches", () => {
  const items = [
    { title: "Heat", year: "1995", imdb: "tt0113277" },
    { title: "Jackie Brown", year: "1997", slug: "jackie-brown" },
    { title: "Source Code", year: "2011" },
  ];
  assert.deepEqual(
    removeFilm(items, {
      index: 1,
      title: "Jackie Brown",
      year: "1997",
      slug: "jackie-brown",
    }),
    [
      { title: "Heat", year: "1995", imdb: "tt0113277" },
      { title: "Source Code", year: "2011" },
    ],
  );
  assert.deepEqual(
    removeFilm(items, { index: 2, title: "Source Code", year: "2011" }),
    items.slice(0, 2),
  );
  assert.throws(
    () => removeFilm(items, { index: 0, title: "Jackie Brown", year: "1997" }),
    /Film not found/,
  );
  assert.throws(
    () => removeFilm(items, { index: 9, title: "Heat" }),
    /Film not found/,
  );
});

test("imports a paginated TMDB list with movies and TV shows", async (t) => {
  const seenUrls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const href = String(url);
    seenUrls.push(href);
    assert.equal(init.headers.Authorization, "Bearer test-read-token");
    if (href.includes("/3/list/8215403?") && href.includes("page=1"))
      return new Response(
        JSON.stringify({
          name: "Favorites",
          created_by: "cinephile",
          description: "Line one\n\nLine two",
          total_pages: 2,
          items: [
            {
              id: 550,
              media_type: "movie",
              title: "Fight Club",
              release_date: "1999-10-15",
            },
            {
              id: 999,
              media_type: "person",
              name: "Ignored Person",
            },
          ],
        }),
        { headers: { "content-type": "application/json" } },
      );
    if (href.includes("/3/list/8215403?") && href.includes("page=2"))
      return new Response(
        JSON.stringify({
          total_pages: 2,
          items: [
            {
              id: 1399,
              media_type: "tv",
              name: "Game of Thrones",
              first_air_date: "2011-04-17",
            },
            {
              id: 550,
              media_type: "movie",
              title: "Fight Club",
              release_date: "1999-10-15",
            },
          ],
        }),
        { headers: { "content-type": "application/json" } },
      );
    throw Error("unexpected fetch " + href);
  });
  const result = await importUrl(
    "https://www.themoviedb.org/list/8215403-favorites?language=de-DE",
    { tmdbToken: "test-read-token" },
  );
  assert.deepEqual(result, {
    source: "https://www.themoviedb.org/list/8215403",
    name: "Favorites",
    sourceOwner: "cinephile",
    description: "<p>Line one</p><p>Line two</p>",
    items: [
      { tmdb: 550, kind: "movie", title: "Fight Club", year: "1999" },
      { tmdb: 1399, kind: "tv", title: "Game of Thrones", year: "2011" },
    ],
  });
  assert.equal(seenUrls.length, 2);
});

test("TMDB list import validates token, visibility, and page limits", async (t) => {
  await assert.rejects(
    importUrl("https://www.themoviedb.org/list/8215403"),
    /TMDB is not configured/,
  );
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(JSON.stringify({ status_code: 34 }), { status: 404 }),
  );
  await assert.rejects(
    importUrl("https://www.themoviedb.org/list/8215403", { tmdbToken: "tok" }),
    /not found or is private/,
  );
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(JSON.stringify({ name: "Huge", total_pages: 41, items: [] }), {
        headers: { "content-type": "application/json" },
      }),
  );
  await assert.rejects(
    importUrl("https://www.themoviedb.org/list/8215403", { tmdbToken: "tok" }),
    /exceeds 40 pages/,
  );
});
