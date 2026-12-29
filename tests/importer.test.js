import test from "node:test";
import assert from "node:assert/strict";
import {
  createImporter,
  enqueueImport,
  getImportStatus,
  removeImport,
} from "../src/lib/server/importer.js";

function memoryStorage() {
  const data = new Map();
  let alarm = null;
  return {
    get: async (k) =>
      data.has(k) ? structuredClone(data.get(k)) : undefined,
    put: async (k, v) => {
      data.set(k, structuredClone(v));
    },
    delete: async (k) => {
      data.delete(k);
    },
    getAlarm: async () => alarm,
    setAlarm: async (ts) => {
      alarm = ts;
    },
    deleteAlarm: async () => {
      alarm = null;
    },
    get currentAlarm() {
      return alarm;
    },
  };
}

test("importer processes one missing film per alarm step and stops when done", async () => {
  const storage = memoryStorage();
  const films = [
    { slug: "film-a", title: "Film A" },
    { slug: "film-b", title: "Film B" },
    { slug: "film-c", title: "Film C" },
  ];
  const saved = new Set(["film-b"]);
  const processed = [];

  const importer = createImporter({
    storage,
    db: {},
    env: {},
    now: () => 1000,
    findNext: async (_db, _id, minOffset) => {
      for (let i = minOffset; i < films.length; i++) {
        if (!saved.has(films[i].slug)) return { idx: i, item: films[i] };
      }
      return null;
    },
    processFilms: async (_db, [item]) => {
      processed.push(item.slug);
      saved.add(item.slug);
      return 0;
    },
  });

  await importer.enqueue("list-1");
  assert.equal((await importer.status("list-1")).active, true);
  assert.equal(storage.currentAlarm, 1100);

  const s1 = await importer.step();
  assert.deepEqual(s1, { done: false, id: "list-1", idx: 0, failed: 0 });
  assert.equal(storage.currentAlarm, 1150);

  const s2 = await importer.step();
  assert.deepEqual(s2, { done: false, id: "list-1", idx: 2, failed: 0 });

  const s3 = await importer.step();
  assert.deepEqual(s3, { done: true, finished: "list-1" });
  assert.equal((await importer.status("list-1")).active, false);
  assert.deepEqual(processed, ["film-a", "film-c"]);
});

test("importer advances past failed lookups without looping forever", async () => {
  const storage = memoryStorage();
  const films = [
    { title: "Unmatchable" },
    { title: "Matchable" },
  ];
  const seen = [];

  const importer = createImporter({
    storage,
    db: {},
    env: {},
    now: () => 500,
    findNext: async (_db, _id, minOffset) =>
      minOffset < films.length ? { idx: minOffset, item: films[minOffset] } : null,
    processFilms: async (_db, [item]) => {
      seen.push(item.title);
      return item.title === "Unmatchable" ? 1 : 0;
    },
  });

  await importer.enqueue("list-err");
  const s1 = await importer.step();
  assert.equal(s1.failed, 1);
  assert.equal((await importer.status("list-err")).failed, 1);

  const s2 = await importer.step();
  assert.equal(s2.failed, 0);

  const s3 = await importer.step();
  assert.equal(s3.done, true);
  assert.deepEqual(seen, ["Unmatchable", "Matchable"]);
});

test("removing a queued list cancels its pending work and alarm", async () => {
  const storage = memoryStorage();
  const importer = createImporter({
    storage,
    db: {},
    env: {},
    now: () => 100,
    findNext: async () => null,
    processFilms: async () => 0,
  });

  await importer.enqueue("list-del");
  assert.equal(storage.currentAlarm, 200);
  await importer.remove("list-del");
  assert.equal((await importer.status("list-del")).active, false);
  assert.equal(storage.currentAlarm, null);
});

test("helper functions degrade gracefully when LIST_IMPORTER binding is absent", async () => {
  assert.equal(await enqueueImport({}, "list-1"), false);
  assert.deepEqual(await getImportStatus({}, "list-1"), {
    active: false,
    failed: 0,
  });
  await removeImport({}, "list-1");
});
