import { chromium } from "playwright";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { basename } from "node:path";
import films from "../tests/fixtures/films.json" with { type: "json" };

const listId = crypto.randomUUID();
const secondListId = crypto.randomUUID();
function localQuery(sql) {
  execFileSync(
    "wrangler",
    ["d1", "execute", "DB", "--local", "--command", sql],
    {
      env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
      stdio: "pipe",
    },
  );
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1250, height: 800 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const byName = (name) => page.getByRole("button", { name, exact: true });
const key = (name) => page.keyboard.press(name);
const waitForFilms = async (n) =>
  page.waitForFunction(
    (count) => document.querySelectorAll(".movie").length === count,
    n,
  );
page.setDefaultTimeout(5000);
try {
  films.forEach((film, index) => (film.rank = index + 101));
  Object.assign(films[0], {
    backdrop: "/test-backdrop.svg",
    tagline: "Long live the fighters.",
    crew: { Composer: ["Hans Zimmer"], Editor: ["Joe Walker"] },
    studios: ["Legendary Pictures"],
    personIds: { "Timothée Chalamet": 1190668, "Hans Zimmer": 947 },
    studioIds: { "Legendary Pictures": 923 },
    language: "en",
    trailer: "https://www.youtube.com/watch?v=Way9Dexny3w",
    releases: [{ country: "US", format: "Theatrical", date: "2024-03-01" }],
  });
  await page.route("**/test-backdrop.svg", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><rect width="100%" height="100%" fill="#bf7640"/></svg>',
    }),
  );
  const shortCast = films.find((f) => f.title === "Perfect Days");
  shortCast.cast = shortCast.cast.slice(0, 3);
  const description =
    '<p>A <i>formatted</i> test list with a <a href="https://letterboxd.com/">source link</a>.</p><p>' +
    "These notes run long enough to wrap past four lines on desktop and mobile. ".repeat(
      12,
    ) +
    "</p>";
  const listName =
    "Test watchlist with a very long title that stays readable without being truncated on narrower screens";
  localQuery(
    `INSERT INTO lists(id, name, description, source, source_owner, public, items) VALUES ('${listId}', '${listName}', '${description.replaceAll("'", "''")}', 'https://letterboxd.com/dave/list/favorites/', 'Dave Vis', 1, '${JSON.stringify(films).replaceAll("'", "''")}')`,
  );
  await page.route("**/posters/*.jpg", (route) =>
    route.fulfill({
      path: "tests/fixtures/posters/" + basename(route.request().url()),
    }),
  );
  const origin = process.env.TEST_ORIGIN || "http://localhost:5190";
  await page.goto(origin + "/?list=" + listId, {
    waitUntil: "networkidle",
    timeout: 60000,
  });
  await waitForFilms(16);
  const manifestHref = await page
    .locator('link[rel="manifest"]')
    .getAttribute("href");
  assert.equal(manifestHref, "/manifest.webmanifest");
  const manifestRes = await page.request.get(origin + manifestHref);
  assert.equal(manifestRes.status(), 200);
  const manifest = await manifestRes.json();
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.icons.length >= 2);
  for (const icon of manifest.icons) {
    const iconRes = await page.request.get(origin + icon.src);
    assert.equal(iconRes.status(), 200, icon.src);
    assert.match(iconRes.headers()["content-type"], /^image\/png/);
  }
  const appleIconHref = await page
    .locator('link[rel="apple-touch-icon"]')
    .getAttribute("href");
  const appleIconUrl = new URL(appleIconHref, origin);
  assert.equal(appleIconUrl.pathname, "/apple-touch-icon.png");
  assert.equal((await page.request.get(appleIconUrl.href)).status(), 200);
  const swRes = await page.request.get(origin + "/sw.js");
  assert.equal(swRes.status(), 200);
  assert.equal(await byName("Install app").count(), 0);
  await page.evaluate(() => {
    window.__installCalls = 0;
    const event = new Event("beforeinstallprompt", { cancelable: true });
    event.prompt = async () => {
      window.__installCalls += 1;
    };
    event.userChoice = Promise.resolve({ outcome: "accepted" });
    window.dispatchEvent(event);
  });
  await byName("Install app").waitFor();
  await page.setViewportSize({ width: 375, height: 800 });
  const installMobileBox = await byName("Install app").boundingBox();
  assert.ok(
    installMobileBox &&
      installMobileBox.x >= 0 &&
      installMobileBox.x + installMobileBox.width <= 375,
  );
  await page.setViewportSize({ width: 1250, height: 800 });
  await byName("Install app").click();
  await byName("Install app").waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => window.__installCalls), 1);
  const headingLogo = page.locator(".heading .source-logo.dots");
  await headingLogo.waitFor();
  const headingTrigger = page.locator(".heading");
  const headingChevron = page.locator(".heading .heading-chevron svg");
  await headingChevron.waitFor();
  assert.equal(await headingTrigger.getAttribute("aria-haspopup"), "listbox");
  assert.equal(await headingTrigger.getAttribute("aria-expanded"), "false");
  const titleEl = page.locator(".heading h1");
  const titleStyles = await titleEl.evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      fontSize: Number.parseFloat(s.fontSize),
      whiteSpace: s.whiteSpace,
      textOverflow: s.textOverflow,
    };
  });
  assert.ok(titleStyles.fontSize <= 28, `Title font size: ${titleStyles.fontSize}`);
  assert.notEqual(titleStyles.whiteSpace, "nowrap");
  assert.notEqual(titleStyles.textOverflow, "ellipsis");
  assert.match(await titleEl.innerText(), new RegExp(listName));
  assert.doesNotMatch(await titleEl.innerText(), /list of films/i);
  const byEl = page.locator(".list-meta .list-by");
  assert.equal(await byEl.innerText(), "by Dave Vis");
  const byStyles = await byEl.evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      fontSize: Number.parseFloat(s.fontSize),
      color: s.color,
    };
  });
  assert.ok(
    byStyles.fontSize < titleStyles.fontSize,
    `Byline font size: ${byStyles.fontSize}`,
  );
  assert.notEqual(byStyles.color, await titleEl.evaluate((el) => getComputedStyle(el).color));
  const logoBox = await headingLogo.boundingBox();
  const titleBox = await titleEl.boundingBox();
  const chevronBox = await headingChevron.boundingBox();
  const addBox = await byName("Add list").boundingBox();
  const countBox = await page.locator(".list-meta .count").boundingBox();
  assert.ok(logoBox.x + logoBox.width <= titleBox.x + 1);
  assert.ok(chevronBox.x >= titleBox.x + titleBox.width - 1);
  assert.ok(chevronBox.width > 0 && chevronBox.height > 0);
  assert.ok(addBox.x >= chevronBox.x + chevronBox.width);
  const checkByline = async () => {
    const logo = await headingLogo.boundingBox();
    const title = await titleEl.boundingBox();
    const by = await byEl.boundingBox();
    assert.ok(Math.abs(by.x - logo.x) < 1);
    const gap = by.y - title.y - title.height;
    assert.ok(gap >= 0 && gap <= 5, `Byline gap: ${gap}px`);
  };
  await checkByline();
  assert.ok(countBox.y >= titleBox.y + titleBox.height - 2);
  await headingTrigger.click();
  await page.getByRole("listbox").waitFor();
  assert.equal(await headingTrigger.getAttribute("aria-expanded"), "true");
  assert.notEqual(await headingTrigger.getAttribute("data-open"), null);
  assert.notEqual(
    await headingChevron.evaluate((el) => getComputedStyle(el).transform),
    "none",
  );
  await key("Escape");
  await page.getByRole("listbox").waitFor({ state: "detached" });
  assert.equal(await headingTrigger.getAttribute("aria-expanded"), "false");
  const notes = page.locator(".list-notes");
  await notes.waitFor();
  assert.match(await notes.innerText(), /formatted test list/);
  assert.equal(await notes.locator("i").innerText(), "formatted");
  assert.equal(
    await notes.locator("a").getAttribute("href"),
    "https://letterboxd.com/",
  );
  const about = page.locator(".list-about");
  const expandNotes = about.locator(".list-notes-trigger");
  await expandNotes.waitFor();
  assert.equal(await expandNotes.innerText(), "Show more");
  const clampedHeight = await notes.evaluate((el) => el.clientHeight);
  const lineHeight = await notes.evaluate((el) =>
    Number.parseFloat(getComputedStyle(el).lineHeight),
  );
  assert.ok(clampedHeight <= lineHeight * 4 + 2);
  await expandNotes.click();
  assert.equal(await expandNotes.getAttribute("aria-expanded"), "true");
  assert.equal(await expandNotes.innerText(), "Show less");
  assert.ok((await notes.evaluate((el) => el.clientHeight)) > clampedHeight);
  await expandNotes.click();
  assert.equal(await expandNotes.getAttribute("aria-expanded"), "false");
  await page.setViewportSize({ width: 375, height: 800 });
  await expandNotes.waitFor();
  assert.equal(await page.locator(".list-meta .count").isVisible(), true);
  await checkByline();
  const mobileChevronBox = await headingChevron.boundingBox();
  assert.ok(
    mobileChevronBox.x >= 0 &&
      mobileChevronBox.x + mobileChevronBox.width <= 375,
  );
  for (const width of [320, 375, 760]) {
    await page.setViewportSize({ width, height: 800 });
    const mobileSearchBox = await page.locator(".search").boundingBox();
    const mobileAddBox = await byName("Add list").boundingBox();
    assert.ok(mobileSearchBox && mobileAddBox);
    assert.ok(
      Math.abs(
        mobileSearchBox.y +
          mobileSearchBox.height / 2 -
          (mobileAddBox.y + mobileAddBox.height / 2),
      ) < 2,
      `Add list sits on the search row at ${width}px`,
    );
    assert.ok(mobileAddBox.x >= mobileSearchBox.x + mobileSearchBox.width);
    assert.ok(mobileAddBox.x + mobileAddBox.width <= width);
    assert.equal(await byName("Add list").count(), 1);
  }
  await page.setViewportSize({ width: 375, height: 800 });
  assert.ok(
    (await notes.evaluate((el) => el.clientHeight)) <=
      (await notes.evaluate((el) =>
        Number.parseFloat(getComputedStyle(el).lineHeight),
      )) *
        4 +
        2,
  );
  await page.setViewportSize({ width: 1250, height: 800 });
  await page.mouse.move(0, 0);
  for (const [width, columns] of [
    [375, 3],
    [570, 3],
    [720, 3],
    [1024, 4],
    [1920, 4],
    [1250, 4],
  ]) {
    await page.setViewportSize({ width, height: 800 });
    const firstRow = await page
      .locator(".movie")
      .evaluateAll(
        (cards) =>
          cards.filter((card) => card.offsetTop === cards[0].offsetTop).length,
      );
    assert.equal(firstRow, columns, `Poster columns at ${width}px`);
    const poster = await page.locator(".movie .poster").first().boundingBox();
    assert.ok(poster.height <= 310, `Poster height at ${width}px`);
    assert.ok(Math.abs(poster.height - poster.width * 1.5) < 1);
    if (width === 1920) assert.ok(poster.height > 309);
  }
  const picker = page.getByLabel("Posters per row");
  const checkColumns = async (count) => {
    await picker.getByText(count + " per row").waitFor();
    assert.equal(
      await page.locator(".movies").evaluate(
        (grid) => getComputedStyle(grid).gridTemplateColumns.split(" ").length,
      ),
      count,
    );
  };
  await picker.click();
  await page.getByRole("option", { name: "5 per row" }).click();
  await checkColumns(5);
  await page.setViewportSize({ width: 375, height: 800 });
  await checkColumns(3);
  for (const count of [1, 2, 3, 4]) {
    await picker.click();
    assert.equal(await page.getByRole("option").count(), 4);
    await page.getByRole("option", { name: count + " per row" }).click();
    await checkColumns(count);
    if (count === 1) {
      for (const width of [320, 760, 375]) {
        await page.setViewportSize({ width, height: 800 });
        const poster = await page.locator(".movie .poster").first().boundingBox();
        assert.ok(Math.abs(poster.width - width * 0.8) < 1);
        assert.ok(Math.abs(poster.x - width * 0.1) < 1);
        assert.ok(Math.abs(poster.height - poster.width * 1.5) < 1);
      }
    }
    if (count >= 3) {
      const icons = page.locator(".movie .ratings").first().locator(
        '.dots, .imdb, .rotten > [aria-hidden="true"]',
      );
      const muted = await icons.evaluateAll((items) =>
        items.length === 3 && items.every((icon) => {
          const style = getComputedStyle(icon);
          return style.filter === "grayscale(0.85)" && style.opacity === "0.8";
        }),
      );
      assert.ok(muted, `Rating icons stay muted in ${count} columns`);
      for (const width of [320, 430, 570, 760, 375]) {
        await page.setViewportSize({ width, height: 800 });
        const aligned = await page.locator(".movie .ratings").evaluateAll((rows) =>
          rows.every((row) => {
            const scores = Array.from(row.children, (item) => {
              const range = document.createRange();
              const value = Array.from(item.childNodes).find(
                (node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim(),
              );
              range.selectNodeContents(value);
              return range.getBoundingClientRect();
            });
            return (
              row.scrollWidth <= row.clientWidth &&
              scores.length === 3 &&
              scores.every((score, i) =>
                score.width > 0 &&
                Math.abs(score.top - scores[0].top) < 1 &&
                (!i || scores[i - 1].right <= score.left)
              )
            );
          }),
        );
        assert.ok(aligned, `Ratings fit one line at ${width}px, ${count} columns`);
      }
    }
  }
  await page.reload({ waitUntil: "networkidle" });
  await checkColumns(4);
  await page.setViewportSize({ width: 1250, height: 800 });
  await checkColumns(5);
  await picker.click();
  await page.getByRole("option", { name: "4 per row" }).click();
  assert.equal(
    await page
      .getByRole("radio", { name: "Streaming", exact: true })
      .isChecked(),
    true,
  );
  assert.deepEqual(
    await page.locator(".toolbar .pill[role=radio]").allInnerTexts(),
    ["Streaming", "Rent or buy", "All films"],
  );
  const dune = page.locator(".movie").first();
  assert.equal(await dune.locator(".poster-rank").innerText(), "101");
  const glow = dune.locator(".poster-glow");
  const glowStyle = async (el) => {
    await Promise.all(el.getAnimations().map((animation) => animation.finished));
    const { opacity, filter } = getComputedStyle(el);
    return { opacity, filter };
  };
  const badgeOpacity = () =>
    dune.locator(".badges").evaluate((el) => getComputedStyle(el).opacity);
  await page.mouse.move(0, 0);
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector(".badges")).opacity === "0",
  );
  assert.equal(await badgeOpacity(), "0");
  assert.equal((await glow.evaluate(glowStyle)).opacity, "0");
  assert.equal(await glow.getAttribute("src"), films[0].poster);
  await dune.hover();
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector(".badges")).opacity === "1",
  );
  const hoverGlow = await glow.evaluate(glowStyle);
  assert.equal(hoverGlow.opacity, "0.62");
  assert.match(hoverGlow.filter, /blur\(18px\)/);
  assert.match(hoverGlow.filter, /saturate\(1\.8\)/);
  const critics = dune.getByRole("link", { name: /Rotten Tomatoes critics/ });
  assert.match(await critics.innerText(), /92%/);
  assert.equal(
    await critics.getAttribute("href"),
    "https://www.rottentomatoes.com/m/dune_part_two",
  );
  assert.equal(await dune.locator(".ratings > *").count(), 3);
  await page.getByRole("radio", { name: "All films" }).click();
  await waitForFilms(18);
  const search = page.getByLabel("Search films");
  await search.focus();
  assert.equal(
    await search.evaluate((el) => getComputedStyle(el).outlineStyle),
    "none",
  );
  assert.equal(
    await page
      .locator(".search")
      .evaluate((el) => getComputedStyle(el).borderTopColor),
    "rgb(141, 245, 199)",
  );
  for (const [term, title] of [
    ["기생충", "Parasite"],
    ["Parasitos", "Parasite"],
    ["denis villeneuve", "Dune: Part Two"],
    ["timothee chalamet", "Dune: Part Two"],
  ]) {
    await search.fill(term);
    await page.locator(".movie").filter({ hasText: title }).first().waitFor();
    assert.equal(
      await page.locator(".movie").filter({ hasText: "Whiplash" }).count(),
      0,
    );
  }
  await dune.locator(".movie-trigger").click();
  const dialogPoster = page.locator(".poster-trigger");
  assert.deepEqual(
    await dialogPoster.locator(".poster-glow").evaluate(glowStyle),
    hoverGlow,
  );
  assert.equal(await dialogPoster.locator(".poster-rank").innerText(), "101");
  const radius = (el) => getComputedStyle(el).borderRadius;
  assert.equal(
    await dialogPoster.evaluate(radius),
    await dune.locator(".poster").evaluate(radius),
  );
  assert.equal(
    await dialogPoster.locator(".poster-glow").getAttribute("src"),
    films[0].poster,
  );
  assert.equal(
    (await page.locator(".film-genres").textContent()).trim(),
    "Science Fiction · Adventure",
  );
  const cast = page.locator(".credits-toggle");
  await cast.waitFor();
  const hero = page.locator(".film-backdrop");
  await hero.waitFor();
  assert.equal(await hero.getAttribute("src"), films[0].backdrop);
  assert.equal(
    await page
      .getByRole("link", { name: "Watch trailer" })
      .getAttribute("href"),
    films[0].trailer,
  );
  const tab = (name) => page.getByRole("tab", { name, exact: true });
  const preview = page.locator(".credit-window");
  const checkLink = async (name, path) => {
    const link = preview.getByRole("link", { name, exact: true });
    assert.equal(await link.getAttribute("href"), "https://www.themoviedb.org/" + path);
  };
  await checkLink("Timothée Chalamet", "person/1190668");
  const checkPreview = async () => {
    assert.equal(await cast.getAttribute("aria-expanded"), "false");
    assert.equal(
      await preview.locator("li").first().innerText(),
      "Timothée Chalamet",
    );
    const rows = await preview.evaluate((el) => {
      const bottom = el.getBoundingClientRect().bottom;
      return new Set(
        [...el.querySelectorAll("li")]
          .map((item) => item.getBoundingClientRect().bottom)
          .filter((y) => y <= bottom + 0.1),
      ).size;
    });
    assert.equal(rows, 3);
  };
  await checkPreview();
  const entriesInDialog = await page.evaluate(async () => {
    const { agent } = await import("/src/lib/ui-test-bridge.js");
    return agent.snapshot().map((entry) => entry.label);
  });
  assert.ok(entriesInDialog.includes("Film information"));
  assert.equal(await tab("Genres").count(), 0);
  await tab("Crew").click();
  await preview.getByText("Hans Zimmer").waitFor();
  await checkLink("Hans Zimmer", "person/947");
  assert.equal(await preview.getByRole("link", { name: "Joe Walker" }).count(), 0);
  const indicator = page.locator(".credit-indicator[data-visible]");
  await indicator.waitFor();
  await page.waitForFunction(() => {
    const marker = document.querySelector(".credit-indicator").getBoundingClientRect();
    const tab = document.querySelector(".credit-tabs [data-selected]").getBoundingClientRect();
    return Math.abs(marker.x - tab.x) < 1 && Math.abs(marker.width - tab.width) < 1;
  });
  await key("ArrowRight");
  await preview.getByText("Legendary Pictures").waitFor();
  await checkLink("Legendary Pictures", "company/923");
  await tab("Releases").click();
  await preview.getByText("United States · Theatrical").waitFor();
  await tab("Cast").click();
  await page.setViewportSize({ width: 375, height: 800 });
  const dialog = page.locator(".film-popup");
  await dialog.evaluate(async (el) =>
    Promise.all(el.getAnimations().map((a) => a.finished)),
  );
  assert.equal((await dialog.boundingBox()).height, 800);
  assert.ok(await dialog.evaluate((el) => el.scrollWidth === el.clientWidth));
  await checkPreview();
  await dialog.evaluate((el) => el.scrollTop = 0);
  const synopsis = dialog.locator(".synopsis");
  await byName("Read more").waitFor();
  assert.ok(
    await synopsis.evaluate(
      (el) =>
        Math.abs(
          el.clientHeight - 3 * parseFloat(getComputedStyle(el).lineHeight),
        ) < 1,
    ),
  );
  await synopsis.click();
  await byName("Show less").waitFor();
  await synopsis.click();
  assert.ok(await byName("Show less").isVisible());
  assert.ok(
    await synopsis.evaluate((el) => el.clientHeight === el.scrollHeight),
  );
  await byName("Show less").click();
  await byName("Read more").click();
  assert.ok(
    await synopsis.evaluate((el) => el.clientHeight === el.scrollHeight),
  );
  const backdrop = await hero.boundingBox();
  assert.ok(Math.abs(backdrop.height - (375 * 9) / 16) < 1);
  assert.ok(Math.abs(backdrop.y) < 1);
  assert.ok(
    Math.abs(
      (await dialog.locator(".poster-trigger").boundingBox()).y -
        backdrop.height,
    ) < 1,
  );
  const back = byName("Back");
  const initialBack = await back.boundingBox();
  assert.equal(initialBack.x, 16);
  assert.equal(initialBack.y, 16);
  await cast.click();
  await dialog.evaluate((el) => (el.scrollTop = el.scrollHeight));
  assert.ok(await dialog.evaluate((el) => el.scrollTop > 100));
  assert.deepEqual(await back.boundingBox(), initialBack);
  const actor = preview.getByText(films[0].cast.at(-1), { exact: true });
  assert.ok(
    await actor.evaluate(
      (el) =>
        el.getBoundingClientRect().bottom <=
        el.closest(".credit-window").getBoundingClientRect().bottom + 1,
    ),
  );
  assert.equal(await cast.getAttribute("aria-expanded"), "true");
  assert.equal(await cast.innerText(), "Show less");
  await key("Space");
  await checkPreview();
  await page.setViewportSize({ width: 1250, height: 800 });
  await key("Escape");
  await page.locator(".film-meta").waitFor({ state: "detached" });
  await search.fill("");
  await waitForFilms(18);
  for (const [title, production] of [
    ["Dune: Part Two", "United States"],
    ["Perfect Days", "Germany, Japan"],
  ]) {
    await page.locator(".movie").filter({ hasText: title }).first().click();
    const details = page.locator(".film-meta");
    assert.ok(!(await details.innerText()).includes(production));
    if (title === shortCast.title) {
      assert.deepEqual(
        await preview.locator("li").allTextContents(),
        shortCast.cast,
      );
      assert.equal(await cast.count(), 0);
      assert.equal(await hero.count(), 0);
      assert.equal(
        await page.getByRole("link", { name: "Watch trailer" }).getAttribute("href"),
        "https://www.youtube.com/results?search_query=Perfect%20Days%20trailer",
      );
    }
    await key("Escape");
    await details.waitFor({ state: "detached" });
  }
  await page
    .locator(".movie")
    .filter({ hasText: "Everything Everywhere All at Once" })
    .click();
  const credits = page.locator(".film-director a");
  assert.deepEqual(await credits.allTextContents(), [
    "Daniel Scheinert",
    "Daniel Kwan",
  ]);
  assert.equal(
    await credits.last().getAttribute("href"),
    "https://letterboxd.com/director/daniel-kwan-2/",
  );
  await key("Escape");
  await credits.first().waitFor({ state: "detached" });
  await page.getByRole("radio", { name: "Streaming", exact: true }).click();
  const entries = await page.evaluate(async () => {
    const { agent } = await import("/src/lib/ui-test-bridge.js");
    return agent
      .snapshot()
      .filter((x) => !x.offPage && !["more", "closed"].includes(x.component));
  });
  for (const e of entries) assert.ok(e.label, e.component);
  for (const label of [
    "Search films",
    "Watchlist",
    "Filter by provider",
    "Change country",
    "Availability",
    "Film layout",
    "Sort films",
    "Add list",
    "Sign in",
  ])
    assert.ok(
      entries.some((e) => e.label === label),
      label,
    );
  await page.getByRole("radio", { name: "All films" }).click();
  const result = await page.evaluate(async () => {
    const { agent } = await import("/src/lib/ui-test-bridge.js");
    return agent.act({
      steps: [
        { ref: "Search films", action: "setValue", args: ["Dune"] },
        { ref: "Sort films", action: "setValue", args: ["Title A–Z"] },
        { ref: "Film layout", action: "setValue", args: ["list"] },
      ],
    });
  });
  assert.ok(result.ok, result.error?.message);
  await waitForFilms(1);
  await page.locator(".movies.rows").waitFor();
  assert.equal(await page.locator(".rows .poster-rank").innerText(), "101");
  await dune.hover();
  assert.deepEqual(await glow.evaluate(glowStyle), hoverGlow);
  await page.mouse.move(0, 0);
  assert.equal((await glow.evaluate(glowStyle)).opacity, "0");
  await byName("Clear search").click();
  await waitForFilms(18);
  await page.getByLabel("Grid view").first().click();
  await page.locator(".movies:not(.rows)").waitFor();
  await page.locator(".sort").click();
  await page.getByRole("listbox").waitFor();
  await page.locator('[role="option"][data-highlighted]').waitFor();
  await key("End");
  await page
    .locator('[role="option"][data-highlighted]')
    .filter({ hasText: "Rotten Tomatoes audience" })
    .waitFor();
  await key("Enter");
  await page.locator(".sort").getByText("Rotten Tomatoes audience").waitFor();
  const firstTitle = page.locator(".movie strong").first();
  assert.equal(await firstTitle.innerText(), "Dune: Part Two");
  for (const [option, title] of [
    ["Rotten Tomatoes critics", "Parasite"],
    ["Oldest first", "The Truman Show"],
    ["Newest first", "Dune: Part Two"],
  ]) {
    await page.locator(".sort").click();
    await page.getByRole("option", { name: option, exact: true }).click();
    assert.equal(await firstTitle.innerText(), title);
    assert.equal(
      await page.locator(".poster-rank").first().innerText(),
      String(films.find((film) => film.title === title).rank),
    );
  }
  await page.getByRole("radio", { name: "Streaming", exact: true }).click();
  assert.equal(
    await page.locator(".filter-saved").count(),
    0,
    "selected providers summary stays off the page until the filter opens",
  );
  await page.locator(".filter").click();
  await page.getByRole("option", { name: "Netflix", exact: true }).click();
  await page.locator(".filter").getByText("Netflix").waitFor();
  await page.getByRole("radio", { name: "All films" }).click();
  await waitForFilms(18);
  assert.equal(await page.locator(".filter").count(), 0);
  await page.getByRole("radio", { name: "Streaming", exact: true }).click();
  await page.locator(".filter").getByText("Netflix").waitFor();
  await page.locator(".movie").first().click();
  const popup = page.getByRole("dialog");
  await popup.waitFor();
  assert.match(await popup.locator(".film-actions .film-runtime").innerText(), /\d+h/);
  assert.ok(await popup.locator(".film-genres").innerText());
  assert.match(
    await popup.locator(".byline").innerText(),
    /^\d{4} · Directed by$/i,
  );
  const links = popup.locator(".ratings a");
  assert.equal(await links.count(), 4);
  assert.match(
    await links.first().getAttribute("href"),
    /^https:\/\/letterboxd\.com\/film\//,
  );
  assert.match(
    await links.nth(1).getAttribute("href"),
    /^https:\/\/www\.imdb\.com\/title\/tt/,
  );
  for (const link of (await links.all()).slice(0, 2))
    assert.match(await link.innerText(), /\d\.\d/);
  for (const [index, kind] of ["critics", "audience"].entries()) {
    const link = links.nth(index + 2);
    assert.equal(await link.getAttribute("title"), "Rotten Tomatoes " + kind);
    assert.match(await link.innerText(), /\d+%/);
    assert.match(
      await link.getAttribute("href"),
      /^https:\/\/www\.rottentomatoes\.com\/m\//,
    );
  }
  assert.ok(await popup.locator(".synopsis").innerText());
  await popup.evaluate(async (el) => {
    await Promise.all(
      el.getAnimations().map((animation) => animation.finished),
    );
  });
  const trigger = page.getByRole("button", { name: /Enlarge poster/ });
  const viewer = page.locator(".poster-viewer");
  const metadata = await popup.locator(".film-meta").boundingBox();
  const desktopPoster = await trigger.boundingBox();
  assert.equal((await popup.boundingBox()).width, 888);
  assert.equal(desktopPoster.width, 224);
  assert.ok(desktopPoster.x + desktopPoster.width < metadata.x);
  assert.ok(Math.abs(metadata.y - desktopPoster.y) < 1);
  await trigger.click();
  const poster = viewer.locator("img");
  await poster.waitFor();
  assert.equal((await poster.boundingBox()).height, page.viewportSize().height);
  assert.equal(
    await poster.evaluate((el) => getComputedStyle(el).objectFit),
    "contain",
  );
  await poster.click();
  await viewer.waitFor({ state: "detached" });
  await popup.waitFor();
  await trigger.click();
  await key("Escape");
  await viewer.waitFor({ state: "detached" });
  assert.ok(await trigger.evaluate((el) => document.activeElement === el));
  const box = await popup.boundingBox();
  assert.ok(Math.abs(box.x + box.width / 2 - 625) < 2);
  await key("Escape");
  await popup.waitFor({ state: "hidden" });
  assert.ok(
    await page
      .locator(".movie-trigger")
      .first()
      .evaluate((el) => el === document.activeElement),
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator(".movie").first().click();
  assert.equal(
    await popup.evaluate((el) => getComputedStyle(el).transitionDuration),
    "0s",
  );
  await key("Escape");
  await popup.waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 375, height: 800 });
  await page.locator(".movie").first().click();
  await popup.waitFor();
  const mobileFilmBox = await popup.boundingBox();
  assert.equal(mobileFilmBox.x, 0);
  assert.equal(mobileFilmBox.width, 375);
  for (const width of [320, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 800 });
    const tabs = popup.locator(".credit-tabs");
    assert.ok(await tabs.evaluate((list) => {
      const buttons = [...list.querySelectorAll("button")];
      return list.scrollWidth <= list.clientWidth &&
        buttons.every((button) => button.offsetTop === buttons[0].offsetTop &&
          getComputedStyle(button).whiteSpace === "nowrap");
    }));
    assert.equal(await indicator.evaluate(el => getComputedStyle(el).transitionDuration), "0s");
    const genres = await popup.locator(".film-genres").boundingBox();
    const trailer = await popup.locator(".film-trailer").boundingBox();
    const scores = await popup.locator(".film-scores .ratings").boundingBox();
    assert.ok(trailer.y - (genres.y + genres.height) >= 11);
    assert.ok(scores.y - (trailer.y + trailer.height) >= 13);
    const title = await popup.locator(".film-title").boundingBox();
    const poster = await popup.locator(".poster-trigger").boundingBox();
    assert.ok(Math.abs(title.x - (width * 29) / 768) < 1);
    assert.ok(Math.abs(poster.width - (width * 180) / 768) < 1);
    assert.ok(Math.abs(poster.x + poster.width + title.x - width) < 1);
    assert.ok(
      await popup.locator(".ratings").evaluate((row) => {
        const links = [...row.children];
        return (
          row.scrollWidth <= row.clientWidth &&
          links.every(
            (link) =>
              link.offsetTop === links[0].offsetTop &&
              getComputedStyle(link).whiteSpace === "nowrap",
          )
        );
      }),
    );
    assert.match(await popup.locator(".film-runtime").innerText(), /\d+h/);
  }
  await page.setViewportSize({ width: 375, height: 800 });
  assert.equal(await byName("More film options").count(), 0);
  await byName("Back").click();
  await popup.waitFor({ state: "hidden" });
  await page.getByLabel("Change country").first().click();
  const menu = await page.getByRole("listbox").boundingBox();
  assert.ok(menu.x >= 0 && menu.x + menu.width <= 375);
  await key("Escape");
  await page.route("**/api/auth/**", (route) =>
    route.fulfill({ json: { success: true } }),
  );
  await byName("Add list").click();
  await page.getByLabel("Email", { exact: true }).fill("test@example.com");
  await byName("Send code").click();
  await page.route(
    "**/__data.json?*",
    async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      const data = json.nodes.at(-1).data;
      data[0].email = data.push("test@example.com") - 1;
      const netflixIdx = data.push("Netflix") - 1;
      const mubiIdx = data.push("MUBI") - 1;
      data[0].providers = data.push([netflixIdx, mubiIdx]) - 1;
      const selectedIdx = data[0].selected;
      if (typeof selectedIdx === "number" && data[selectedIdx]) {
        data[selectedIdx].mine = data.push(1) - 1;
      }
      await route.fulfill({ response, json });
    },
    { times: 2 },
  );
  const codeField = page.locator('[autocomplete="one-time-code"]');
  await codeField.fill("12345");
  assert.equal(
    (await page.locator(".digit").allTextContents()).join(""),
    "12345",
  );
  await codeField.press("6");
  await popup.getByRole("radio", { name: "URL" }).waitFor();
  assert.deepEqual(await popup.getByRole("radio").allInnerTexts(), [
    "URL",
    "CSV",
  ]);
  const imports = [];
  await page.route("**/api/library", (route) => {
    imports.push(route.request().postDataJSON());
    return route.fulfill(
      imports.length === 1
        ? { status: 400, json: { message: "IMDb blocked access. Use CSV." } }
        : { json: { id: listId, count: 0 } },
    );
  });
  const url = "https://www.imdb.com/de/user/p.example/watchlist/";
  await page.getByLabel("List URL").fill(url);
  await byName("Import list").click();
  await popup.getByText("IMDb blocked access. Use CSV.").waitFor();
  assert.deepEqual(imports, [{ value: url, share: true }]);
  await popup.getByRole("radio", { name: "CSV" }).click();
  await popup.locator('input[type="file"]').setInputFiles({
    name: "Watchlist.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "Const,Title,Year,Notes\ntt123,Movie,2020,Private notes",
    ),
  });
  const loaded = page.waitForResponse((r) => r.url().includes("/api/films?"));
  await byName("Import CSV").click();
  await loaded;
  await popup.waitFor({ state: "hidden" });
  assert.deepEqual(imports[1], {
    items: [{ title: "Movie", year: "2020", imdb: "tt123" }],
    name: "Watchlist",
    share: false,
  });
  await page.unroute("**/api/library");
  await page.setViewportSize({ width: 1250, height: 800 });
  const manageBtn = page.getByRole("button", { name: /Manage list/ });
  await manageBtn.waitFor();
  assert.equal(await page.locator(".filter-saved").isVisible(), false);
  await page.locator(".filter").click();
  await page.locator(".filter-saved").getByText("2 selected providers").waitFor();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("dialog").getByText("Streaming providers").waitFor();
  await key("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  const ownedCountBox = await page.locator(".list-meta .count").boundingBox();
  const manageBox = await manageBtn.boundingBox();
  assert.ok(Math.abs(ownedCountBox.y - manageBox.y) < 10);
  const accountLink = page.getByRole("link", { name: "Account", exact: true });
  await accountLink.waitFor();
  assert.equal(await accountLink.getAttribute("href"), "/account");
  const accountActions = [];
  await page.route("**/api/library", (route) => {
    const body = route.request().postDataJSON();
    accountActions.push(body);
    if (body.action === "catalogue") return route.fulfill({ json: ["Netflix", "MUBI"] });
    return route.fulfill({ json: {} });
  });
  let accountLists = [
    {
      id: "list-lb",
      name: "Letterboxd Favorites",
      sourceOwner: "Dave Vis",
      source: "https://letterboxd.com/dave/list/favorites/",
      origin: "letterboxd",
      public: 1,
      mine: 1,
      count: 18,
      warning: null,
      description: "",
    },
    {
      id: "list-imdb",
      name: "IMDb Top Picks",
      source: "https://www.imdb.com/list/ls123456/",
      origin: "imdb",
      public: 0,
      mine: 1,
      count: 5,
      warning: null,
      description: "",
    },
  ];
  await page.route("**/account/__data.json*", async (route) => {
    const response = await route.fetch();
    const payload = await response.json();
    const data = [
      {
        lists: 1,
        providers: 2,
        country: 3,
        email: 4,
        live: 5,
      },
      accountLists.map((_, idx) => 6 + idx),
      [6 + accountLists.length],
      "DE",
      "test@example.com",
      false,
    ];
    const listIndices = [];
    for (const item of accountLists) {
      const obj = {
        id: data.push(item.id) - 1,
        name: data.push(item.name) - 1,
        source: data.push(item.source) - 1,
        origin: data.push(item.origin) - 1,
        sourceOwner: data.push(item.sourceOwner ?? null) - 1,
        public: data.push(item.public) - 1,
        mine: data.push(item.mine) - 1,
        count: data.push(item.count) - 1,
        warning: data.push(item.warning) - 1,
        description: data.push(item.description) - 1,
      };
      listIndices.push(data.push(obj) - 1);
    }
    const providerIdx = data.push("Netflix") - 1;
    data[1] = listIndices;
    data[2] = [providerIdx];
    payload.nodes[payload.nodes.length - 1] = {
      type: "data",
      data,
      uses: {},
    };
    await route.fulfill({ response, json: payload });
  });
  await accountLink.click();
  await page.waitForURL("**/account");
  await page.getByRole("heading", { name: "Account", exact: true }).waitFor();
  await page.getByText("test@example.com").waitFor();
  await page.locator(".account-list-row").first().waitFor();
  const preferencesBox = await page
    .getByRole("heading", { name: "Preferences", exact: true })
    .boundingBox();
  const signOutBox = await page
    .getByRole("button", { name: "Sign out", exact: true })
    .boundingBox();
  assert.ok(
    preferencesBox && signOutBox && signOutBox.y > preferencesBox.y,
    "Sign out sits below preferences",
  );
  assert.equal(await page.locator(".account-list-row").count(), 2);
  assert.equal(await page.locator(".account-list-row .source-logo.dots").count(), 1);
  assert.equal(await page.locator(".account-list-row .source-logo.imdb").count(), 1);
  const accountBy = page.locator(".account-list-row .list-by");
  assert.equal(await accountBy.innerText(), "by Dave Vis");
  const accountLogo = page.locator(".account-list-row .source-logo.dots");
  assert.equal((await accountBy.boundingBox()).x, (await accountLogo.boundingBox()).x);
  const accountEntries = await page.evaluate(async () => {
    const { agent } = await import("/src/lib/ui-test-bridge.js");
    return agent
      .snapshot()
      .filter((x) => !x.offPage && !["more", "closed"].includes(x.component));
  });
  for (const e of accountEntries) assert.ok(e.label, e.component);
  accountLists = accountLists.map((item) =>
    item.id === "list-lb" ? { ...item, public: 0 } : item,
  );
  const shareRefreshed = page.waitForResponse((r) =>
    r.url().includes("/account/__data.json"),
  );
  await page
    .getByRole("button", { name: "Make private: Letterboxd Favorites" })
    .click();
  await shareRefreshed;
  await page
    .getByRole("button", { name: "Make public: Letterboxd Favorites" })
    .waitFor();
  assert.deepEqual(accountActions[0], { action: "share", id: "list-lb" });
  accountLists = accountLists.filter((item) => item.id !== "list-imdb");
  await page.getByRole("button", { name: "Remove IMDb Top Picks" }).click();
  await page.getByRole("button", { name: "Confirm removal" }).click();
  await page.waitForFunction(
    () => document.querySelectorAll(".account-list-row").length === 1,
  );
  assert.deepEqual(accountActions[1], { action: "remove", id: "list-imdb" });
  await page.getByRole("button", { name: /Streaming providers/ }).click();
  await page.getByRole("dialog").getByText("Streaming providers").waitFor();
  await key("Escape");
  await page.unroute("**/api/auth/**");
  await page.unroute("**/api/library");
  await page.unroute("**/account/__data.json*");
  await page.goto(origin + "/?list=" + listId, {
    waitUntil: "networkidle",
    timeout: 60000,
  });
  await waitForFilms(16);
  const onboardingActions = [];
  await page.route("**/api/auth/**", (route) => {
    const isVerify = route.request().url().includes("sign-in/email-otp");
    return route.fulfill({
      json: isVerify
        ? {
            token: "tok",
            user: { email: "newuser@example.com" },
            onboarding: true,
          }
        : { success: true },
    });
  });
  await page.route("**/onboarding/__data.json*", async (route) => {
    const payload = {
      type: "data",
      nodes: [
        { type: "skip" },
        {
          type: "data",
          data: [
            { providers: 1, country: 2, email: 3 },
            null,
            "DE",
            "newuser@example.com",
          ],
          uses: {},
        },
      ],
    };
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(payload),
    });
  });
  await page.route("**/api/library", (route) => {
    const body = route.request().postDataJSON();
    onboardingActions.push(body);
    if (body.action === "catalogue")
      return route.fulfill({ json: ["Netflix", "MUBI", "Disney Plus"] });
    if (body.action === "providers") return route.fulfill({ json: {} });
    return route.fulfill({ json: { id: listId, count: 0 } });
  });
  await byName("Sign in").click();
  await page.getByLabel("Email", { exact: true }).fill("newuser@example.com");
  await byName("Send code").click();
  await page.locator('[autocomplete="one-time-code"]').fill("654321");
  await page.waitForURL("**/onboarding");
  await page
    .getByRole("heading", { name: "Set up your watchlist", exact: true })
    .waitFor();
  const providerStep = page.getByRole("button", {
    name: "Streaming providers",
  });
  const listStep = page.getByRole("button", { name: "Import a list" });
  assert.equal(await providerStep.getAttribute("aria-current"), "step");
  const step1Entries = await page.evaluate(async () => {
    const { agent } = await import("/src/lib/ui-test-bridge.js");
    return agent
      .snapshot()
      .filter((x) => !x.offPage && !["more", "closed"].includes(x.component));
  });
  for (const e of step1Entries) assert.ok(e.label, e.component);
  for (const label of [
    "Change country",
    "Sign out",
    "Account setup",
    "Search providers",
    "Clear selection",
    "Continue",
    "Netflix",
  ])
    assert.ok(
      step1Entries.some((e) => e.label === label),
      `Onboarding step 1 missing ${label}`,
    );
  const step1Act = await page.evaluate(async () => {
    const { agent } = await import("/src/lib/ui-test-bridge.js");
    return agent.act({
      steps: [
        { ref: "Search providers", action: "setValue", args: ["MUBI"] },
        { ref: "MUBI", action: "toggle" },
        { ref: "Search providers", action: "setValue", args: [""] },
      ],
    });
  });
  assert.ok(step1Act.ok, step1Act.error?.message);
  const netflixBox = page.getByRole("checkbox", {
    name: "Netflix",
    exact: true,
  });
  await netflixBox.focus();
  await key("Space");
  await page.getByText("2 selected").waitFor();
  await page.setViewportSize({ width: 375, height: 800 });
  const mobileOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  assert.equal(mobileOverflow, false, "Onboarding mobile horizontal overflow");
  const cardBox = await page.locator(".wizard-card").boundingBox();
  const lastStepTitleBox = await page
    .locator(".wizard-step-title")
    .last()
    .boundingBox();
  assert.ok(
    lastStepTitleBox.x + lastStepTitleBox.width <= cardBox.x + cardBox.width,
    "Mobile stepper title clipped",
  );
  await page.setViewportSize({ width: 1250, height: 800 });
  await byName("Continue").click();
  await page
    .getByRole("heading", { name: "Import your first list", exact: true })
    .waitFor();
  assert.equal(await listStep.getAttribute("aria-current"), "step");
  const savedProviderAction = onboardingActions.find(
    (a) => a.action === "providers",
  );
  assert.deepEqual(savedProviderAction, {
    action: "providers",
    country: "DE",
    providers: ["MUBI", "Netflix"],
  });
  const step2Entries = await page.evaluate(async () => {
    const { agent } = await import("/src/lib/ui-test-bridge.js");
    return agent
      .snapshot()
      .filter((x) => !x.offPage && !["more", "closed"].includes(x.component));
  });
  for (const e of step2Entries) assert.ok(e.label, e.component);
  for (const label of ["Account setup", "List source", "List URL", "Import list"])
    assert.ok(
      step2Entries.some((e) => e.label === label),
      `Onboarding step 2 missing ${label}`,
    );
  await byName("Back").click();
  await page
    .getByRole("heading", {
      name: "Which streaming services do you use?",
      exact: true,
    })
    .waitFor();
  await page.getByText("2 selected").waitFor();
  await byName("Continue").click();
  await page
    .getByRole("heading", { name: "Import your first list", exact: true })
    .waitFor();
  const onboardingUrl = "https://letterboxd.com/dave/watchlist/";
  await page.getByLabel("List URL").fill(onboardingUrl);
  await byName("Import list").click();
  await page.waitForURL("**/?list=" + listId);
  await waitForFilms(16);
  assert.deepEqual(onboardingActions.at(-1), {
    value: onboardingUrl,
    share: true,
  });

  // Verify instant list switching with skeletons, cookie-backed SSR persistence,
  // and two-stage deferred poster loading (visible first, then near-fold).
  const secondListName = "Big deferred test list";
  const bigFilms = Array.from({ length: 60 }, (_, idx) => {
    const base = films[idx % films.length];
    return {
      title: `${base.title} #${idx + 1}`,
      year: base.year,
      slug: `${base.slug || "film"}-copy-${idx}`,
      poster: `/posters/deferred-${idx}.jpg`,
      regions: { DE: { flatrate: ["Netflix"] } },
      updated: 1,
    };
  });
  localQuery(
    `INSERT INTO lists(id, name, public, items) VALUES ('${secondListId}', '${secondListName}', 1, '${JSON.stringify(bigFilms).replaceAll("'", "''")}')`,
  );
  await page.reload({ waitUntil: "networkidle", timeout: 60000 });
  await waitForFilms(16);

  let releaseFilms;
  const filmsHeld = new Promise((resolve) => {
    releaseFilms = resolve;
  });
  await page.route("**/api/films?*", async (route) => {
    const reqUrl = new URL(route.request().url());
    if (reqUrl.searchParams.get("id") === secondListId) {
      await filmsHeld;
    }
    await route.continue();
  });

  let holdVisible = true;
  let releaseVisible;
  const visibleHeld = new Promise((resolve) => {
    releaseVisible = resolve;
  });
  const requestedDeferred = new Set();
  await page.route("**/posters/deferred-*.jpg", async (route) => {
    const match = route.request().url().match(/deferred-(\d+)\.jpg/);
    const idx = match ? Number(match[1]) : -1;
    requestedDeferred.add(idx);
    if (holdVisible && idx < 12) {
      await visibleHeld;
    }
    await route.fulfill({
      path:
        "tests/fixtures/posters/" +
        basename(films[idx % films.length].poster),
    });
  });

  await page.locator(".heading").click();
  await page.getByRole("option", { name: secondListName }).click();
  // Heading, count, and skeletons must switch immediately before /api/films responds.
  await page
    .locator(".heading h1")
    .filter({ hasText: secondListName })
    .waitFor();
  assert.equal(await page.locator(".list-meta .count").innerText(), "60 films");
  await page.waitForFunction(
    () => document.querySelectorAll(".movie-skeleton").length === 16,
  );
  assert.equal(await page.locator(".movie").count(), 0);

  releaseFilms();
  await waitForFilms(60);
  assert.equal(await page.locator(".movie-skeleton").count(), 0);
  assert.equal(await page.locator(".poster-rank").count(), 0);

  // Wait for visible posters to be requested while held; offscreen posters must wait.
  await page.waitForFunction(() => document.querySelectorAll(".movie img.art").length >= 4);
  await page.waitForTimeout(150);
  assert.ok(
    [...requestedDeferred].some((idx) => idx < 12),
    "Expected visible posters to be requested",
  );
  assert.equal(
    [...requestedDeferred].some((idx) => idx >= 16),
    false,
    `Offscreen posters requested before visible ones finished: ${[...requestedDeferred].join(",")}`,
  );

  // Release visible posters; near-fold posters should preload, far-bottom ones should stay deferred.
  holdVisible = false;
  releaseVisible();
  await page.waitForFunction(
    () =>
      document.querySelectorAll('.movie img.art[src*="deferred-16.jpg"]')
        .length === 1,
  );
  assert.equal(
    requestedDeferred.has(59),
    false,
    "Far-below-fold poster should not load before scrolling",
  );

  // Scrolling to the bottom loads the remaining posters.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForFunction(
    () =>
      document.querySelectorAll('.movie img.art[src*="deferred-59.jpg"]')
        .length === 1,
  );

  // Server-rendered "/" uses the saved last-list cookie automatically.
  await page.waitForURL("**/?list=" + secondListId);
  await page.unroute("**/api/films?*");
  const ssrRes = await page.request.get(origin + "/");
  assert.equal(ssrRes.status(), 200);
  const ssrHtml = await ssrRes.text();
  assert.match(ssrHtml, new RegExp("<h1[^>]*>[\\s\\S]*" + secondListName));
  assert.match(ssrHtml, /movie-skeleton/);

  await page.goto(origin + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
  await page
    .locator(".heading h1")
    .filter({ hasText: secondListName })
    .waitFor();
  await waitForFilms(60);

  assert.deepEqual(errors, []);
  console.log(
    "UI, keyboard, OTP, account page, onboarding wizard and agent checks passed",
  );
} finally {
  await browser.close();
  localQuery(`DELETE FROM lists WHERE id IN ('${listId}', '${secondListId}')`);
}
