import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { callRefresh, runRefresh } from "../scripts/refresh.mjs";

function listen(handler) {
  const server = createServer(handler);
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({
        url: "http://127.0.0.1:" + port + "/api/refresh",
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

test("refresh stores lookups from the runner and reloads list sources there", async () => {
  const films = [];
  const sources = [];
  const warnings = [];
  const lists = {
    snapshot: [{ title: "Dune: Part Two", tmdb: 693134 }],
    watchlist: [{ slug: "jackie-brown", title: "Jackie Brown", year: "1997" }],
  };
  const server = await listen(async (req, res) => {
    const body = JSON.parse(
      await new Promise((resolve) => {
        let data = "";
        req.on("data", (chunk) => (data += chunk));
        req.on("end", () => resolve(data));
      }),
    );
    res.setHeader("content-type", "application/json");
    if (req.headers.authorization !== "Bearer secret") {
      res.statusCode = 401;
      res.end(JSON.stringify({ message: "Unauthorized" }));
      return;
    }
    if (!body.id && body.action !== "film") {
      res.end(JSON.stringify({ ids: ["snapshot", "watchlist"] }));
      return;
    }
    if (body.action === "source") {
      sources.push(body);
      lists.watchlist = body.items;
      res.end(JSON.stringify({ count: body.items.length }));
      return;
    }
    if (body.action === "warning") {
      warnings.push(body.id);
      res.end(JSON.stringify({ warning: true }));
      return;
    }
    if (body.action === "film") {
      films.push(body);
      res.end(JSON.stringify({ saved: true }));
      return;
    }
    const items = lists[body.id];
    res.end(
      JSON.stringify({
        source:
          body.id === "watchlist"
            ? "https://letterboxd.com/samuba/watchlist/"
            : null,
        count: items.length,
        items,
      }),
    );
  });
  try {
    const result = await runRefresh({
      url: server.url,
      secret: "secret",
      token: "tmdb-token",
      wait: async () => {},
      importUrl: async () => ({
        items: [
          { slug: "jackie-brown", title: "Jackie Brown", year: "1997" },
          { slug: "source-code", title: "Source Code", year: "2011" },
        ],
        description: "<p>Updated notes.</p>",
        name: "Watchlist",
        sourceOwner: "samuba",
      }),
      lookup: async (item) => ({ ...item, tmdb: item.tmdb || 1, regions: {} }),
    });
    assert.equal(result.failures, 0);
    assert.equal(sources.length, 1);
    assert.equal(sources[0].items.length, 2);
    assert.equal(sources[0].description, "<p>Updated notes.</p>");
    assert.equal(sources[0].name, "Watchlist");
    assert.equal(sources[0].sourceOwner, "samuba");
    assert.deepEqual(
      films.map((entry) => entry.key),
      ["tmdb:movie:693134", "lb:jackie-brown", "lb:source-code"],
    );
    assert.equal(warnings.length, 0);
  } finally {
    await server.close();
  }
});

test("refresh replaces saved films with the current source list", async () => {
  const films = [];
  const lists = {
    watchlist: [
      { slug: "jackie-brown", title: "Jackie Brown", year: "1997" },
      { slug: "heat", title: "Heat", year: "1995" },
    ],
  };
  const server = await listen(async (req, res) => {
    const body = JSON.parse(
      await new Promise((resolve) => {
        let data = "";
        req.on("data", (chunk) => (data += chunk));
        req.on("end", () => resolve(data));
      }),
    );
    res.setHeader("content-type", "application/json");
    if (!body.id && body.action !== "film") {
      res.end(JSON.stringify({ ids: ["watchlist"] }));
      return;
    }
    if (body.action === "source") {
      lists.watchlist = body.items;
      res.end(JSON.stringify({ count: body.items.length }));
      return;
    }
    if (body.action === "film") {
      films.push(body.key);
      res.end(JSON.stringify({ saved: true }));
      return;
    }
    const items = lists.watchlist;
    res.end(
      JSON.stringify({
        source: "https://letterboxd.com/samuba/watchlist/",
        name: "Watchlist",
        public: true,
        count: items.length,
        items,
      }),
    );
  });
  try {
    const result = await runRefresh({
      url: server.url,
      secret: "secret",
      token: "tmdb-token",
      wait: async () => {},
      importUrl: async () => ({
        items: [{ slug: "jackie-brown", title: "Jackie Brown", year: "1997" }],
        name: "Watchlist",
        sourceOwner: "samuba",
      }),
      lookup: async (item) => ({ ...item, tmdb: 1, regions: {} }),
    });
    assert.equal(result.failures, 0);
    assert.deepEqual(lists.watchlist, [
      { slug: "jackie-brown", title: "Jackie Brown", year: "1997" },
    ]);
    assert.deepEqual(films, ["lb:jackie-brown"]);
  } finally {
    await server.close();
  }
});

test("refresh still replaces list membership when TMDB is not configured", async () => {
  const previousKey = process.env.TMDB_API_KEY;
  const previousToken = process.env.TMDB_TOKEN;
  delete process.env.TMDB_API_KEY;
  delete process.env.TMDB_TOKEN;
  const lists = {
    watchlist: [
      { slug: "jackie-brown", title: "Jackie Brown", year: "1997" },
      { slug: "heat", title: "Heat", year: "1995" },
    ],
  };
  const films = [];
  const server = await listen(async (req, res) => {
    const body = JSON.parse(
      await new Promise((resolve) => {
        let data = "";
        req.on("data", (chunk) => (data += chunk));
        req.on("end", () => resolve(data));
      }),
    );
    res.setHeader("content-type", "application/json");
    if (!body.id && body.action !== "film") {
      res.end(JSON.stringify({ ids: ["watchlist"] }));
      return;
    }
    if (body.action === "source") {
      lists.watchlist = body.items;
      res.end(JSON.stringify({ count: body.items.length }));
      return;
    }
    if (body.action === "film") {
      films.push(body.key);
      res.end(JSON.stringify({ saved: true }));
      return;
    }
    const items = lists.watchlist;
    res.end(
      JSON.stringify({
        source: "https://letterboxd.com/samuba/watchlist/",
        count: items.length,
        items,
      }),
    );
  });
  try {
    const result = await runRefresh({
      url: server.url,
      secret: "secret",
      wait: async () => {},
      importUrl: async () => ({
        items: [{ slug: "source-code", title: "Source Code", year: "2011" }],
      }),
      lookup: async () => {
        throw Error("lookup should not run");
      },
    });
    assert.equal(result.failures, 1);
    assert.deepEqual(lists.watchlist, [
      { slug: "source-code", title: "Source Code", year: "2011" },
    ]);
    assert.deepEqual(films, []);
  } finally {
    if (previousKey === undefined) delete process.env.TMDB_API_KEY;
    else process.env.TMDB_API_KEY = previousKey;
    if (previousToken === undefined) delete process.env.TMDB_TOKEN;
    else process.env.TMDB_TOKEN = previousToken;
    await server.close();
  }
});

test("a blocked source keeps the saved list and records a warning", async () => {
  const warnings = [];
  const films = [];
  const server = await listen(async (req, res) => {
    const body = JSON.parse(
      await new Promise((resolve) => {
        let data = "";
        req.on("data", (chunk) => (data += chunk));
        req.on("end", () => resolve(data));
      }),
    );
    res.setHeader("content-type", "application/json");
    if (!body.id && body.action !== "film") {
      res.end(JSON.stringify({ ids: ["watchlist"] }));
      return;
    }
    if (body.action === "warning") {
      warnings.push(body.id);
      res.end(JSON.stringify({ warning: true }));
      return;
    }
    if (body.action === "film") {
      films.push(body.key);
      res.end(JSON.stringify({ saved: true }));
      return;
    }
    res.end(
      JSON.stringify({
        source: "https://letterboxd.com/samuba/watchlist/",
        count: 1,
        items: [{ slug: "jackie-brown", title: "Jackie Brown" }],
      }),
    );
  });
  try {
    const result = await runRefresh({
      url: server.url,
      secret: "secret",
      token: "tmdb-token",
      wait: async () => {},
      importUrl: async () => {
        throw Error("blocked");
      },
      lookup: async (item) => ({ ...item, tmdb: 1 }),
    });
    assert.equal(result.failures, 1);
    assert.deepEqual(warnings, ["watchlist"]);
    assert.deepEqual(films, ["lb:jackie-brown"]);
  } finally {
    await server.close();
  }
});

test("refresh reports the last Worker status after retries", async () => {
  let attempts = 0;
  await assert.rejects(
    () =>
      callRefresh(
        { id: "snapshot", offset: 0 },
        {
          url: "https://example.test/api/refresh",
          secret: "secret",
          wait: async () => {},
          fetch: async () => {
            attempts++;
            return new Response("Worker exceeded CPU time limit.", {
              status: 503,
            });
          },
        },
      ),
    /Refresh returned 503 Worker exceeded CPU time limit/,
  );
  assert.equal(attempts, 3);
});

test("refresh reads TMDB_API_KEY from the environment", async () => {
  const previousKey = process.env.TMDB_API_KEY;
  const previousToken = process.env.TMDB_TOKEN;
  process.env.TMDB_API_KEY = "github-api-key";
  delete process.env.TMDB_TOKEN;
  const seen = [];
  const server = await listen(async (req, res) => {
    const body = JSON.parse(
      await new Promise((resolve) => {
        let data = "";
        req.on("data", (chunk) => (data += chunk));
        req.on("end", () => resolve(data));
      }),
    );
    res.setHeader("content-type", "application/json");
    if (!body.id && body.action !== "film") {
      res.end(JSON.stringify({ ids: ["snapshot"] }));
      return;
    }
    if (body.action === "film") {
      res.end(JSON.stringify({ saved: true }));
      return;
    }
    res.end(
      JSON.stringify({
        source: null,
        count: 1,
        items: [{ title: "Dune: Part Two", tmdb: 693134 }],
      }),
    );
  });
  try {
    const result = await runRefresh({
      url: server.url,
      secret: "secret",
      wait: async () => {},
      lookup: async (item, env) => {
        seen.push(env.TMDB_TOKEN);
        return { ...item, tmdb: item.tmdb, regions: {} };
      },
    });
    assert.equal(result.failures, 0);
    assert.deepEqual(seen, ["github-api-key"]);
  } finally {
    if (previousKey === undefined) delete process.env.TMDB_API_KEY;
    else process.env.TMDB_API_KEY = previousKey;
    if (previousToken === undefined) delete process.env.TMDB_TOKEN;
    else process.env.TMDB_TOKEN = previousToken;
    await server.close();
  }
});

test("refresh logs the current list, progress and public entries", async () => {
  const logs = [];
  const errors = [];
  const lists = {
    snapshot: {
      name: "Weekend Watchlist",
      public: true,
      items: [
        { title: "Dune: Part Two", year: "2024", tmdb: 693134 },
        { title: "Heat", year: "1995", tmdb: 949 },
      ],
    },
    hidden: {
      name: "Secret Queue",
      public: false,
      items: [{ slug: "jackie-brown", title: "Jackie Brown", year: "1997" }],
    },
  };
  const server = await listen(async (req, res) => {
    const body = JSON.parse(
      await new Promise((resolve) => {
        let data = "";
        req.on("data", (chunk) => (data += chunk));
        req.on("end", () => resolve(data));
      }),
    );
    res.setHeader("content-type", "application/json");
    if (!body.id && body.action !== "film") {
      res.end(
        JSON.stringify({
          ids: ["snapshot", "hidden"],
          lists: [
            { id: "snapshot", name: "Weekend Watchlist", public: true },
            { id: "hidden", name: "Secret Queue", public: false },
          ],
        }),
      );
      return;
    }
    if (body.action === "source") {
      lists.snapshot.items = body.items;
      res.end(JSON.stringify({ count: body.items.length }));
      return;
    }
    if (body.action === "film") {
      res.end(JSON.stringify({ saved: true }));
      return;
    }
    const list = lists[body.id];
    res.end(
      JSON.stringify({
        source:
          body.id === "snapshot"
            ? "https://letterboxd.com/samuba/watchlist/"
            : null,
        name: list.name,
        public: list.public,
        count: list.items.length,
        items: list.items,
      }),
    );
  });
  try {
    const result = await runRefresh({
      url: server.url,
      secret: "secret",
      token: "tmdb-token",
      wait: async () => {},
      log: (...args) => logs.push(args.join(" ")),
      error: (...args) => errors.push(args.join(" ")),
      importUrl: async () => ({
        items: [
          { title: "Dune: Part Two", year: "2024", tmdb: 693134 },
          { title: "Heat", year: "1995", tmdb: 949 },
          { title: "Source Code", year: "2011", tmdb: 1 },
        ],
      }),
      lookup: async (item) => ({ ...item, tmdb: item.tmdb || 1, regions: {} }),
    });
    assert.equal(result.failures, 0);
    assert.deepEqual(errors, []);
    assert.deepEqual(logs, [
      "Refreshing 2 lists",
      "List 1/2: Weekend Watchlist (2 films)",
      "Reloading source for Weekend Watchlist",
      "Reloaded Weekend Watchlist: 3 films",
      "Weekend Watchlist: 1/3 Dune: Part Two (2024)",
      "Weekend Watchlist: 2/3 Heat (1995)",
      "Weekend Watchlist: 3/3 Source Code (2011)",
      "Finished Weekend Watchlist",
      "List 2/2: private list hidden (1 film)",
      "private list hidden: 1/1",
      "Finished private list hidden",
      "Lists checked: 2 Failures: 0",
    ]);
    assert.equal(
      logs.some((line) => /Secret Queue|Jackie Brown/.test(line)),
      false,
    );
  } finally {
    await server.close();
  }
});

test("refresh logs lookup reasons and does not fail the run for unmatched titles", async () => {
  const errors = [];
  const films = [];
  const server = await listen(async (req, res) => {
    const body = JSON.parse(
      await new Promise((resolve) => {
        let data = "";
        req.on("data", (chunk) => (data += chunk));
        req.on("end", () => resolve(data));
      }),
    );
    res.setHeader("content-type", "application/json");
    if (!body.id && body.action !== "film") {
      res.end(JSON.stringify({ ids: ["watchlist"] }));
      return;
    }
    if (body.action === "film") {
      films.push(body);
      res.end(JSON.stringify({ saved: true }));
      return;
    }
    const items = [
      { title: "Orange", year: "2016", slug: "orange-2016" },
      { title: "Adventure Time: Islands", year: "2017", slug: "adventure-time-islands" },
      { title: "Heat", year: "1995", tmdb: 949 },
    ];
    res.end(
      JSON.stringify({
        source: null,
        name: "Watchlist",
        public: true,
        count: items.length,
        items,
      }),
    );
  });
  try {
    const result = await runRefresh({
      url: server.url,
      secret: "secret",
      token: "tmdb-token",
      wait: async () => {},
      error: (...args) => errors.push(args.join(" ")),
      lookup: async (item) => {
        if (item.slug === "orange-2016")
          return { ...item, tmdb: 66958, kind: "tv", regions: {} };
        if (item.slug === "adventure-time-islands") {
          const error = Error("No matching movie or series");
          error.unmatched = true;
          throw error;
        }
        throw Error("TMDB returned 429");
      },
    });
    assert.equal(result.failures, 1);
    assert.deepEqual(
      films.map((entry) => entry.key),
      ["lb:orange-2016"],
    );
    assert.deepEqual(errors, [
      "Unmatched Watchlist: 2/3 Adventure Time: Islands (2017): No matching movie or series",
      "Failed Watchlist: 3/3 Heat (1995): TMDB returned 429",
    ]);
  } finally {
    await server.close();
  }
});

test("refresh reads each list once and saves shared films once per run", async () => {
  const snapshots = [];
  const lookups = [];
  const writes = [];
  const items = Array.from({ length: 1000 }, (_, i) => ({ imdb: "tt" + i }));
  const result = await runRefresh({
    token: "test",
    log: () => {},
    lookup: async (item) => {
      lookups.push(item.imdb);
      return { tmdb: 1 };
    },
    fetch: async (_, { body }) => {
      const request = JSON.parse(body);
      if (request.action === "snapshot") {
        snapshots.push(request.id);
        return Response.json({ items, count: items.length });
      }
      if (request.action === "film") {
        writes.push(request.key);
        return Response.json({ saved: true });
      }
      assert.deepEqual(request, {});
      return Response.json({ ids: ["one", "two"] });
    },
  });
  assert.equal(result.failures, 0);
  assert.deepEqual(snapshots, ["one", "two"]);
  assert.deepEqual(lookups, items.map((item) => item.imdb));
  assert.deepEqual(writes, lookups);
});
