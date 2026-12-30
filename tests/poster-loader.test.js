import test from "node:test";
import assert from "node:assert/strict";
import { createPosterLoader } from "../src/lib/poster-loader.js";

function createFakeObserverClass() {
  const instances = [];
  class FakeObserver {
    constructor(callback, options = {}) {
      this.callback = callback;
      this.options = options;
      this.targets = new Set();
      instances.push(this);
    }
    observe(target) {
      this.targets.add(target);
    }
    unobserve(target) {
      this.targets.delete(target);
    }
    disconnect() {
      this.targets.clear();
    }
    emit(records) {
      this.callback(records);
    }
  }
  return { FakeObserver, instances };
}

test("loads visible posters first, then preloads near-fold posters once visible ones settle", () => {
  const { FakeObserver, instances } = createFakeObserverClass();
  const loader = createPosterLoader({ Observer: FakeObserver });
  const [viewportObserver, nearObserver] = instances;
  const activated = [];

  const nodes = ["visible-1", "visible-2", "near-1", "far-1"].map((id) => ({
    id,
    url: `https://example.test/${id}.jpg`,
  }));
  for (const node of nodes) {
    loader.observe(node, node.url, (priority) =>
      activated.push({ id: node.id, priority }),
    );
  }

  // Even if the near-fold observer fires first, nothing activates until viewport is checked.
  nearObserver.emit([
    { target: nodes[0], isIntersecting: true },
    { target: nodes[1], isIntersecting: true },
    { target: nodes[2], isIntersecting: true },
    { target: nodes[3], isIntersecting: false },
  ]);
  assert.deepEqual(activated, []);

  // Viewport observer reports which posters are on screen.
  viewportObserver.emit([
    { target: nodes[0], isIntersecting: true },
    { target: nodes[1], isIntersecting: true },
    { target: nodes[2], isIntersecting: false },
    { target: nodes[3], isIntersecting: false },
  ]);
  assert.deepEqual(activated, [
    { id: "visible-1", priority: "high" },
    { id: "visible-2", priority: "high" },
  ]);

  // Settling only one visible poster still holds back near-fold posters.
  loader.markSettled(nodes[0].url);
  assert.equal(activated.length, 2);

  // Settling the last visible poster releases near-fold posters, but not far ones.
  loader.markSettled(nodes[1].url);
  assert.deepEqual(activated, [
    { id: "visible-1", priority: "high" },
    { id: "visible-2", priority: "high" },
    { id: "near-1", priority: "low" },
  ]);

  // Scrolling brings far-1 into the near-fold zone and preloads it immediately.
  nearObserver.emit([{ target: nodes[3], isIntersecting: true }]);
  assert.deepEqual(activated, [
    { id: "visible-1", priority: "high" },
    { id: "visible-2", priority: "high" },
    { id: "near-1", priority: "low" },
    { id: "far-1", priority: "low" },
  ]);

  loader.destroy();
});

test("already-loaded posters activate immediately and unobserving pending visible posters unblocks near-fold", () => {
  const { FakeObserver, instances } = createFakeObserverClass();
  const loader = createPosterLoader({ Observer: FakeObserver });
  const [viewportObserver, nearObserver] = instances;
  const activated = [];

  const visible = { id: "v", url: "https://example.test/v.jpg" };
  const near = { id: "n", url: "https://example.test/n.jpg" };

  const stopVisible = loader.observe(visible, visible.url, (priority) =>
    activated.push({ id: "v", priority }),
  );
  loader.observe(near, near.url, (priority) =>
    activated.push({ id: "n", priority }),
  );

  nearObserver.emit([
    { target: visible, isIntersecting: true },
    { target: near, isIntersecting: true },
  ]);
  viewportObserver.emit([
    { target: visible, isIntersecting: true },
    { target: near, isIntersecting: false },
  ]);
  assert.deepEqual(activated, [{ id: "v", priority: "high" }]);

  // Unmounting the pending visible card unblocks the near-fold card.
  stopVisible();
  assert.deepEqual(activated, [
    { id: "v", priority: "high" },
    { id: "n", priority: "low" },
  ]);

  // Settled URLs activate synchronously on re-observe without waiting for observers.
  loader.markSettled(near.url);
  assert.equal(loader.isLoaded(near.url), true);
  let cachedPriority = null;
  loader.observe({ id: "n2" }, near.url, (priority) => {
    cachedPriority = priority;
  });
  assert.equal(cachedPriority, "low");

  loader.destroy();
});

test("falls back to immediate activation when IntersectionObserver is absent", () => {
  const loader = createPosterLoader({ Observer: null });
  let priority = null;
  loader.observe({}, "https://example.test/a.jpg", (p) => {
    priority = p;
  });
  assert.equal(priority, "auto");
});
