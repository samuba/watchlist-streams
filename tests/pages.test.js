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
