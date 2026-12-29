import { chromium } from "playwright";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { basename } from "node:path";
import films from "../tests/fixtures/films.json" with { type: "json" };

const listId = crypto.randomUUID();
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
  const shortCast = films.find((f) => f.title === "Perfect Days");
  shortCast.cast = shortCast.cast.slice(0, 3);
  const description =
    '<p>A <i>formatted</i> test list with a <a href="https://letterboxd.com/">source link</a>.</p><p>' +
    "These notes run long enough to wrap past four lines on desktop and mobile. ".repeat(
      12,
    ) +
    "</p>";
  localQuery(
    `INSERT INTO lists(id, name, description, public, items) VALUES ('${listId}', 'Test watchlist', '${description.replaceAll("'", "''")}', 1, '${JSON.stringify(films).replaceAll("'", "''")}')`,
  );
  await page.route("**/posters/*.jpg", (route) =>
    route.fulfill({
      path: "tests/fixtures/posters/" + basename(route.request().url()),
    }),
  );
  await page.goto("http://localhost:5190/?list=" + listId, {
    waitUntil: "networkidle",
    timeout: 60000,
  });
  await waitForFilms(16);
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
    [375, 2],
    [570, 2],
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
  const badgeOpacity = () =>
    dune.locator(".badges").evaluate((el) => getComputedStyle(el).opacity);
  await page.mouse.move(0, 0);
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector(".badges")).opacity === "0",
  );
  assert.equal(await badgeOpacity(), "0");
  await dune.hover();
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector(".badges")).opacity === "1",
  );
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
  const cast = page.locator(".cast-trigger");
  await page.locator(".cast-trigger").waitFor();
  assert.equal(await cast.getAttribute("aria-expanded"), "false");
  await page.locator(".film-summary:has(.synopsis) + .cast").waitFor();
  assert.equal(await page.locator(".cast h3").innerText(), "Cast");
  assert.equal(await page.locator(".heading svg, .cast svg").count(), 0);
  const preview = page.locator(".cast-list > ul li");
  assert.equal(await preview.first().innerText(), "Timothée Chalamet");
  assert.equal(await preview.count(), 6);
  const plotLayout = () =>
    page.locator(".film-summary").evaluate((summary) => {
      const poster = summary
        .querySelector(".poster-trigger")
        .getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(summary.querySelector(".synopsis"));
      const lines = [...range.getClientRects()];
      return {
        beside: lines[0].left >= poster.right && lines[0].top < poster.bottom,
        below: lines.some(
          (line) =>
            line.top >= poster.bottom && Math.abs(line.left - poster.left) < 1,
        ),
      };
    });
  assert.deepEqual(await plotLayout(), { beside: true, below: true });
  await page.setViewportSize({ width: 375, height: 800 });
  assert.deepEqual(await plotLayout(), { beside: false, below: true });
  await preview.nth(4).waitFor({ state: "detached" });
  assert.equal(await preview.count(), 4);
  await page.setViewportSize({ width: 1250, height: 800 });
  await cast.click();
  const actor = page
    .locator(".cast-panel")
    .getByText(films[0].cast.at(-1), { exact: true });
  await actor.waitFor();
  assert.equal(await cast.getAttribute("aria-expanded"), "true");
  assert.equal(await cast.innerText(), "Show less");
  await key("Space");
  await actor.waitFor({ state: "hidden" });
  await key("Escape");
  await page.locator(".film-meta").waitFor({ state: "detached" });
  await search.fill("");
  await waitForFilms(18);
  for (const [title, production] of [
    ["Dune: Part Two", "United States"],
    ["Perfect Days", "Germany, Japan"],
  ]) {
    await page.locator(".movie").filter({ hasText: title }).first().click();
    const details = page.locator(".film-facts");
    assert.equal((await details.innerText()).split(" · ").at(-1), production);
    if (title === shortCast.title) {
      assert.deepEqual(
        await page.locator(".cast li").allTextContents(),
        shortCast.cast,
      );
      assert.equal(await cast.count(), 0);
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
  await byName("Clear search").click();
  await waitForFilms(18);
  await page.getByLabel("Grid view").first().click();
  await page.locator(".movies:not(.rows)").waitFor();
  await page.locator(".sort").click();
  await page.getByRole("listbox").waitFor();
  await key("End");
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
  }
  await page.getByRole("radio", { name: "Streaming", exact: true }).click();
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
  assert.match(await popup.locator(".film-facts").innerText(), /\d+h/);
  assert.ok(await popup.locator(".film-genres").innerText());
  assert.match(
    await popup.locator(".film-director").innerText(),
    /^Directed by .+/,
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
  assert.ok(Math.abs(metadata.y - (await trigger.boundingBox()).y) < 1);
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
  await page.locator('[autocomplete="one-time-code"]').fill("123456");
  assert.equal(
    (await page.locator(".digit").allTextContents()).join(""),
    "123456",
  );
  await page.route(
    "**/__data.json?*",
    async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      const data = json.nodes.at(-1).data;
      data[0].email = data.push("test@example.com") - 1;
      await route.fulfill({ response, json });
    },
    { times: 1 },
  );
  await popup.getByRole("button", { name: "Sign in", exact: true }).click();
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
  assert.deepEqual(errors, []);
  console.log("UI, keyboard, OTP and agent checks passed");
} finally {
  await browser.close();
  localQuery(`DELETE FROM lists WHERE id='${listId}'`);
}
