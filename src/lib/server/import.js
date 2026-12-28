import { parseDocument } from "htmlparser2";
import { findAll, textContent } from "domutils";
import Papa from "papaparse";
export function parseSource(value, site) {
  let s = String(value).trim();
  if (/^[\w-]+$/.test(s)) {
    if (site === "IMDb" || /^ur\d+$/.test(s)) {
      if (!/^ur\d+$/.test(s))
        throw Error(
          "Use an IMDb user ID like ur1234567 or a public profile URL.",
        );
      s = "https://www.imdb.com/user/" + s + "/";
    } else s = "https://letterboxd.com/" + s + "/";
  }
  let u;
  try {
    u = new URL(s.includes("://") ? s : "https://" + s);
  } catch {
    throw Error("Enter a profile or public list URL.");
  }
  const host = u.hostname.replace(/^(www|m)\./, "");
  const path = u.pathname.replace(/\/+$/, "") + "/";
  if (
    host === "letterboxd.com" &&
    /^\/[\w-]+\/(?:lists\/|watchlist\/|list\/[\w-]+\/)?$/.test(path)
  )
    return "https://letterboxd.com" + path;
  if (
    host === "imdb.com" &&
    /^\/(?:user\/ur\d+\/(?:lists\/|watchlist\/)?|list\/ls\d+\/)$/.test(path)
  )
    return "https://www.imdb.com" + path;
  throw Error("Use a Letterboxd or IMDb profile, watchlist or list URL.");
}
export async function page(url) {
  const r = await fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
    headers: { "Accept-Language": "en-US" },
  });
  if (r.status === 302 || r.status === 301) {
    const target = new URL(r.headers.get("location"), url);
    if (
      target.origin === "https://letterboxd.com" &&
      /^\/film\/[\w-]+\/$/.test(target.pathname) &&
      url.includes("/tmdb/")
    )
      return page(target.href);
  }
  if (!r.ok)
    throw Error(
      "This public page could not be read. Try a direct list URL or import its CSV export.",
    );
  const html = await r.text();
  if (/<title>Just a moment/.test(html))
    throw Error("The site blocked access. Try its CSV export.");
  return html;
}
function tags(html) {
  return findAll(
    (t) => t.name === "a" || t.name === "title" || t.attribs["data-item-slug"],
    parseDocument(html).children,
  );
}
export async function discover(value, site) {
  const url = parseSource(value, site),
    base = url.replace(/lists\/$/, "");
  if (/\/(list\/[^/]+|watchlist)\/$/.test(url))
    return [{ url, name: "Import this list" }];
  const choices = new Map([[base + "watchlist/", "Watchlist"]]);
  let warning = "";
  try {
    let next = base + "lists/";
    for (let i = 0; next && i < 10; i++) {
      const nodes = tags(await page(next));
      next = null;
      for (const t of nodes) {
        const href = t.attribs.href,
          name = textContent(t).trim();
        if (!href || !name || !href.startsWith("/")) continue;
        const link = new URL(href, base).href.split("?")[0];
        if (
          link.startsWith(base + "lists/page/") &&
          t.attribs.class?.includes("next")
        )
          next = link;
        if (
          base.includes("letterboxd")
            ? link.startsWith(base + "list/")
            : link.startsWith("https://www.imdb.com/list/")
        ) {
          try {
            choices.set(parseSource(link), name.slice(0, 120));
          } catch {}
        }
      }
    }
  } catch {
    warning =
      "List discovery was blocked. Try the watchlist, a direct list URL or CSV.";
  }
  return {
    choices: [...choices].map(([url, name]) => ({ url, name })),
    warning,
  };
}
export function readList(html, source) {
  const nodes = tags(html),
    items = new Map();
  let next = false;
  for (const t of nodes) {
    const a = t.attribs,
      slug = a["data-item-slug"];
    if (slug && a["data-item-link"]?.startsWith("/film/")) {
      const name = a["data-item-name"] || slug;
      items.set(slug, {
        slug,
        title: name.replace(/ \(\d{4}\)$/, ""),
        year: name.match(/\((\d{4})\)$/)?.[1],
      });
    }
    if (a.class?.includes("next") && /\/page\/\d+/.test(a.href)) next = true;
  }
  if (source.includes("imdb.com")) {
    const script = html.match(
      /<script[^>]+id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/,
    )?.[1];
    function visit(obj) {
      if (!obj || typeof obj !== "object") return;
      if (/^tt\d+$/.test(obj.id) && obj.titleText?.text)
        items.set(obj.id, {
          imdb: obj.id,
          title: obj.titleText.text,
          year: obj.releaseYear?.year,
          rating: obj.ratingsSummary?.aggregateRating,
        });
      for (const v of Object.values(obj)) visit(v);
    }
    if (script) visit(JSON.parse(script).props?.pageProps?.mainColumnData);
    if (!items.size)
      for (const t of nodes) {
        const id = t.attribs.href?.match(/^\/title\/(tt\d+)/)?.[1],
          name = textContent(t)
            .trim()
            .replace(/^\d+\.\s*/, "");
        if (id && name && !items.has(id))
          items.set(id, { imdb: id, title: name });
      }
    const total = html.match(/([\d,]+) titles/i)?.[1];
    if (total && Number(total.replaceAll(",", "")) > items.size)
      throw Error(
        "Only part of this IMDb list was visible. Import the CSV for the complete list.",
      );
  }
  const name = textContent(nodes.find((t) => t.name === "title") || [])
    .replace(/[\u200e\u200f]/g, "")
    .split(/ • | - IMDb/)[0]
    .trim();
  return { name, items: [...items.values()], next };
}
export async function importUrl(value) {
  const source = parseSource(value);
  if (!/\/(list\/[^/]+|watchlist)\/$/.test(source))
    throw Error("Choose a list first.");
  let items = [],
    name;
  for (let i = 1; i <= 20; i++) {
    const result = readList(
      await page(i === 1 ? source : source + "page/" + i + "/"),
      source,
    );
    name ||= result.name;
    if (!result.items.length)
      throw Error(
        "No films were readable. Check that the list is public or use CSV.",
      );
    items.push(...result.items);
    if (!result.next) return { items, name: name || "Watchlist", source };
  }
  throw Error("This list exceeds 20 pages. Import it as CSV.");
}
export function csvItems(text) {
  const rows = Papa.parse(text, {
    skipEmptyLines: "greedy",
    delimiter: ",",
  }).data;
  const start = rows.findIndex(
    (r) => r.includes("Title") || r.includes("Name"),
  );
  if (start < 0)
    throw Error("Choose a Letterboxd or IMDb CSV with a Name or Title column.");
  const head = rows[start];
  return rows
    .slice(start + 1)
    .map((row) => {
      const get = (k) => row[head.indexOf(k)]?.trim();
      return {
        title: get("Name") || get("Title"),
        year: get("Year"),
        imdb: get("Const")?.match(/^tt\d+$/)?.[0],
        rating: Number(get("IMDb Rating")) || undefined,
        slug: (get("Letterboxd URI") || get("URL"))?.match(
          /letterboxd.com\/film\/([\w-]+)/,
        )?.[1],
      };
    })
    .filter((f) => f.title);
}
