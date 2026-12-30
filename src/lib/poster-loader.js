export function createPosterLoader({
  nearRootMargin = "100% 0px 200% 0px",
  Observer = typeof IntersectionObserver === "function"
    ? IntersectionObserver
    : null,
} = {}) {
  const entries = new Map();
  const loadedUrls = new Set();
  const visiblePending = new Set();

  function activate(entry) {
    if (entry.activated) return;
    entry.activated = true;
    if (entry.inViewport && !loadedUrls.has(entry.url)) {
      visiblePending.add(entry.url);
    }
    entry.onActivate(entry.inViewport ? "high" : "low");
  }

  function hasUncheckedEntries() {
    for (const entry of entries.values()) {
      if (!entry.viewportChecked) return true;
    }
    return false;
  }

  function flushNearZone() {
    if (visiblePending.size > 0 || hasUncheckedEntries()) return;
    for (const entry of entries.values()) {
      if (entry.inNearZone && !entry.activated) {
        activate(entry);
      }
    }
  }

  function rebuildVisiblePending(url) {
    if (loadedUrls.has(url)) {
      visiblePending.delete(url);
      return;
    }
    for (const entry of entries.values()) {
      if (entry.url === url && entry.inViewport && entry.activated) {
        visiblePending.add(url);
        return;
      }
    }
    visiblePending.delete(url);
  }

  const viewportObserver = Observer
    ? new Observer(
        (observerEntries) => {
          for (const item of observerEntries) {
            const entry = entries.get(item.target);
            if (!entry) continue;
            entry.viewportChecked = true;
            entry.inViewport = item.isIntersecting;
            if (item.isIntersecting) {
              if (entry.activated) {
                if (!loadedUrls.has(entry.url)) visiblePending.add(entry.url);
              } else {
                activate(entry);
              }
            } else {
              rebuildVisiblePending(entry.url);
            }
          }
          flushNearZone();
        },
        { rootMargin: "0px" },
      )
    : null;

  const nearObserver = Observer
    ? new Observer(
        (observerEntries) => {
          for (const item of observerEntries) {
            const entry = entries.get(item.target);
            if (!entry) continue;
            entry.inNearZone = item.isIntersecting;
          }
          flushNearZone();
        },
        { rootMargin: nearRootMargin },
      )
    : null;

  function observe(node, url, onActivate) {
    if (!url) return () => {};
    if (!Observer) {
      onActivate("auto");
      return () => {};
    }
    if (loadedUrls.has(url)) {
      onActivate("low");
      return () => {};
    }
    const entry = {
      url,
      onActivate,
      inViewport: false,
      inNearZone: false,
      viewportChecked: false,
      activated: false,
    };
    entries.set(node, entry);
    viewportObserver.observe(node);
    nearObserver.observe(node);
    return () => {
      entries.delete(node);
      viewportObserver.unobserve(node);
      nearObserver.unobserve(node);
      rebuildVisiblePending(url);
      flushNearZone();
    };
  }

  function markSettled(url) {
    if (!url || loadedUrls.has(url)) return;
    loadedUrls.add(url);
    visiblePending.delete(url);
    flushNearZone();
  }

  function isLoaded(url) {
    return loadedUrls.has(url);
  }

  function destroy() {
    viewportObserver?.disconnect();
    nearObserver?.disconnect();
    entries.clear();
    visiblePending.clear();
  }

  return {
    observe,
    markSettled,
    isLoaded,
    destroy,
  };
}
