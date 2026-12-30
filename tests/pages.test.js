import test from "node:test";
import assert from "node:assert/strict";
import { fetchFilms, pageSize } from "../src/lib/pages.js";

test("large lists preserve order and fetch up to four pages at once", async () => {
  const items = Array.from({ length: 457 }, (_, i) => i);
  let active = 0,
    peak = 0,
    calls = 0;
  const result = await fetchFilms(async (offset) => {
    calls++;
    peak = Math.max(peak, ++active);
    await new Promise((resolve) => setTimeout(resolve, offset === 0 ? 10 : 1));
    active--;
    return items.slice(offset, offset + pageSize);
  }, items.length);
  assert.deepEqual(result, items);
  assert.equal(calls, Math.ceil(items.length / pageSize));
  assert.ok(peak <= 4);
});

test("onBatch emits the first page immediately before remaining pages settle", async () => {
  const items = Array.from({ length: 200 }, (_, i) => i);
  const batches = [];
  const result = await fetchFilms(
    async (offset) => {
      await new Promise((resolve) => setTimeout(resolve, offset === 0 ? 1 : 25));
      return items.slice(offset, offset + pageSize);
    },
    items.length,
    { onBatch: (batch) => batches.push(batch.length) },
  );
  assert.deepEqual(result, items);
  assert.deepEqual(batches, [pageSize, 200]);
});

test("abort signal stops fetching additional batches", async () => {
  const controller = new AbortController();
  let calls = 0;
  const batches = [];
  const result = await fetchFilms(
    async (offset) => {
      calls++;
      if (offset === 0) controller.abort();
      return [offset];
    },
    500,
    {
      signal: controller.signal,
      onBatch: (batch) => batches.push(batch),
    },
  );
  assert.deepEqual(result, []);
  assert.deepEqual(batches, []);
  assert.equal(calls, 4);
});
