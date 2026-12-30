import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { nextMissingFilm, readPage } from "../src/lib/server/films.js";
import { pageSize } from "../src/lib/pages.js";

function fixture(t) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  sqlite.exec(`
    CREATE TABLE lists(id TEXT PRIMARY KEY, owner TEXT, public INTEGER, items TEXT);
    CREATE TABLE films(key TEXT PRIMARY KEY);
  `);
  const items = Array.from({ length: 123 }, (_, i) => ({ imdb: "tt" + i }));
  const insert = sqlite.prepare("INSERT INTO lists VALUES (?, 'user', ?, ?)");
  insert.run("private", 0, JSON.stringify(items));
  insert.run("public", 1, JSON.stringify(items));
  const db = {
    prepare(sql) {
      assert.doesNotMatch(sql, /json_each/i);
      const statement = sqlite.prepare(sql);
      return {
        bind: (...args) => ({
          first: () => statement.get(...args),
          all: () => ({ results: statement.all(...args) }),
        }),
      };
    },
  };
  return { db, items, sqlite };
}

test("film pages and single-film refreshes preserve access, order and list boundaries", async (t) => {
  const { db, items } = fixture(t);
  assert.equal(await readPage(db, "private", 0, pageSize), null);
  assert.equal(await readPage(db, "private", 0, 1, "other"), null);
  assert.deepEqual(await readPage(db, "private", 95, 1, "user"), [items[95]]);
  assert.deepEqual(await readPage(db, "public", 123, 1), []);
  for (const offset of [0, 60, 120, 180]) {
    assert.deepEqual(
      await readPage(db, "public", offset, pageSize),
      items.slice(offset, offset + pageSize),
    );
  }
});

test("import finds the first missing key across batches and respects its cursor", async (t) => {
  const { db, items, sqlite } = fixture(t);
  const insert = sqlite.prepare("INSERT INTO films VALUES (?)");
  items.forEach((item, i) => {
    if (i !== 1 && i !== 96) insert.run(item.imdb);
  });
  assert.deepEqual(await nextMissingFilm(db, "private"), {
    idx: 1,
    item: items[1],
  });
  assert.deepEqual(await nextMissingFilm(db, "private", 2), {
    idx: 96,
    item: items[96],
  });
  assert.equal(await nextMissingFilm(db, "private", 97), null);
  assert.equal(await nextMissingFilm(db, "deleted"), null);
});
