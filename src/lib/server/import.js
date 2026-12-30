import { parseDocument } from "htmlparser2";
import { findAll, textContent } from "domutils";
import { imdbDescription, letterboxdDescription } from "#lib/description.js";
const invalidSource =
  "Paste a public Letterboxd or IMDb list or watchlist URL.";
const letterboxdListPath =
  /^\/[\w-]+\/(?:watchlist|list\/(?:[\w-]+|filmlist:\d+))\/$/;
function readHttpUrl(value) {
  let url;
  try {
    url = new URL(String(value).trim());
  } catch {
    throw Error(invalidSource);
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port
  )
    throw Error(invalidSource);
  return url;
}
function sourcePath(url) {
  let path;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    throw Error(invalidSource);
  }
  return path.replace(/\/+$/, "") + "/";
}
function sourceHost(url) {
  return url.hostname.replace(/^(www|m)\./, "");
}
export function parseSource(value) {
  const url = readHttpUrl(value);
  const host = sourceHost(url);
  const path = sourcePath(url);
  if (host === "letterboxd.com" && letterboxdListPath.test(path))
    return "https://letterboxd.com" + path;
  if (host === "imdb.com") {
    const canonical = path.replace(/^\/[a-z]{2}(?:-[a-z]{2})?\//i, "/");
    if (
      /^\/(?:user\/(?:ur\d+|p\.[\w-]+)\/watchlist|list\/ls\d+)\/$/.test(
        canonical,
      )
    )
      return "https://www.imdb.com" + canonical;
  }
  throw Error(invalidSource);
}
function parseLetterboxdShort(value) {
  const url = readHttpUrl(value);
  const path = sourcePath(url);
  if (sourceHost(url) === "boxd.it" && /^\/[A-Za-z0-9]+\/$/.test(path))
    return "https://boxd.it" + path.slice(0, -1);
  return "";
}
async function followLetterboxdShort(url, hops = 0) {
  if (hops >= 3) throw Error(invalidSource);
  const r = await fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
    headers: { "Accept-Language": "en-US" },
  });
  if (
    [301, 302, 303, 307, 308].includes(r.status) &&
    r.headers.has("location")
  ) {
    let target;
    try {
      target = new URL(r.headers.get("location"), url);
    } catch {
      throw Error(invalidSource);
    }
    let short = "";
    try {
      short = parseLetterboxdShort(target.href);
    } catch {
      throw Error(invalidSource);
    }
    if (short) return followLetterboxdShort(short, hops + 1);
    try {
      return parseSource(target.href);
    } catch {
      throw Error(invalidSource);
    }
  }
  throw Error(
    "This public page could not be read. Try a direct list URL or import its CSV export.",
  );
}
export async function resolveSource(value) {
  try {
    return parseSource(value);
  } catch (error) {
    let short = "";
    try {
      short = parseLetterboxdShort(value);
    } catch {
      throw error;
    }
    if (!short) throw error;
    return followLetterboxdShort(short);
  }
}
export async function page(url, redirects = 0) {
  const r = await fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
    headers: { "Accept-Language": "en-US" },
  });
  const imdb = url.startsWith("https://www.imdb.com/");
  if (imdb && [202, 401, 403, 429].includes(r.status))
    throw Error(
      "IMDb blocked access to this list. Check that it’s public. If it is, export it from IMDb and use the CSV tab.",
    );
  if (
    redirects < 3 &&
    [301, 302, 303, 307, 308].includes(r.status) &&
    r.headers.has("location")
  ) {
    const target = new URL(r.headers.get("location"), url);
    if (imdb && target.origin === "https://www.imdb.com") {
      const next = parseSource(target.href);
      if (next !== url) return page(next, redirects + 1);
    }
    if (
      target.origin === "https://letterboxd.com" &&
      /^\/film\/[\w-]+\/$/.test(target.pathname) &&
      url.includes("/tmdb/")
    )
      return page(target.href, redirects + 1);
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
function imdbList(html) {
  const items = new Map();
  const script = html.match(
    /<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/,
  )?.[1];
  const props = script ? JSON.parse(script).props?.pageProps : null;
  const main = props?.mainColumnData;
  const list = main?.predefinedList ?? main?.list ?? props?.list ?? main;
  const results = list?.titleListItemSearch ?? list?.listItems ?? list?.items;
  if (list?.isPublic === false || list?.visibility === "PRIVATE")
    throw Error(
      "This IMDb list is private. Make it public or import the CSV export.",
    );
  function add(id, title, year, rating) {
    if (
      /^tt\d+$/.test(id) &&
      typeof title === "string" &&
      title.trim() &&
      !items.has(id)
    )
      items.set(id, { imdb: id, title: title.trim(), year, rating });
  }
  function visit(obj) {
    if (!obj || typeof obj !== "object") return;
    if (obj.titleText?.text) {
      add(
        obj.id,
        obj.titleText.text,
        obj.releaseYear?.year,
        obj.ratingsSummary?.aggregateRating,
      );
      return;
    }
    for (const v of Object.values(obj)) visit(v);
  }
  visit(results ?? list?.edges);
  const titleId = (url) =>
    url?.match(
      /^(?:https:\/\/www\.imdb\.com)?\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?title\/(tt\d+)(?:\/|\?|$)/i,
    )?.[1];
  if (!items.size) {
    for (const match of html.matchAll(
      /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
    )) {
      let data;
      try {
        data = JSON.parse(match[1]);
      } catch {
        continue;
      }
      for (const entry of data.itemListElement ?? []) {
        const movie = entry.item ?? entry;
        add(titleId(movie.url ?? movie["@id"]), movie.name);
      }
    }
  }
  if (!items.size && !results) {
    const rows = findAll(
      (t) =>
        t.name === "li" &&
        t.attribs.class?.split(" ").includes("ipc-metadata-list-summary-item"),
      parseDocument(html).children,
    );
    for (const row of rows) {
      const links = findAll(
        (t) => t.name === "a" && titleId(t.attribs.href),
        row.children,
      );
      for (const link of links)
        add(
          titleId(link.attribs.href),
          textContent(link)
            .trim()
            .replace(/^\d+\.\s*/, ""),
        );
    }
  }
  const count = html.match(/([\d.,]+)\s+(?:titles|Titel)\b/i)?.[1];
  const total =
    results?.total ??
    list?.listItemCount ??
    Number(count?.replace(/[.,]/g, ""));
  if (results?.pageInfo?.hasNextPage || total > items.size)
    throw Error(
      "Only part of this IMDb list was visible. Import the CSV for the complete list.",
    );
  return [...items.values()];
}

function decodedText(value) {
  return textContent(parseDocument(String(value || "")))
    .replace(/[\u200e\u200f]/g, "")
    .trim();
}
function pageTitle(html) {
  const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
  return decodedText(title)
    .split(/ • | - IMDb/)[0]
    .trim();
}
function metaContent(html, property) {
  const escaped = property.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tag =
    html.match(
      new RegExp(
        `<meta\\b[^>]*\\b(?:property|name)=["']${escaped}["'][^>]*>`,
        "i",
      ),
    )?.[0] ||
    html.match(
      new RegExp(
        `<meta\\b[^>]*\\bcontent=["'][^"']*["'][^>]*\\b(?:property|name)=["']${escaped}["'][^>]*>`,
        "i",
      ),
    )?.[0];
  return decodedText(tag?.match(/\bcontent=["']([^"']*)["']/i)?.[1] || "");
}
function letterboxdOwner(html, source) {
  const user = source.match(/letterboxd\.com\/([\w-]+)\//i)?.[1];
  if (!user) return "";
  const profile = new RegExp(
    "^(?:https://letterboxd\\.com)?/" + user + "/?$",
    "i",
  );
  const nodes = findAll(
    (node) => node.name === "a" && profile.test(node.attribs?.href || ""),
    parseDocument(html).children,
  );
  for (const node of nodes) {
    const classes = node.attribs.class?.split(/\s+/) ?? [];
    const parentClass = node.parent?.attribs?.class || "";
    if (!classes.includes("name") && !/\btitle-3\b/.test(parentClass)) continue;
    const label = findAll(
      (child) =>
        child.name === "span" &&
        !child.attribs.class?.split(/\s+/).includes("badge"),
      node.children,
    )[0];
    const text = decodedText(textContent(label || node));
    if (text) return text;
  }
  return user;
}
function letterboxdIdentity(html, source) {
  const title = pageTitle(html);
  const listed = title.match(/^(.*), a list of films by (.+)$/i);
  const sourceOwner = letterboxdOwner(html, source) || listed?.[2]?.trim() || "";
  if (/\/watchlist\/$/i.test(source))
    return { name: "Watchlist", sourceOwner };
  let name = metaContent(html, "og:title") || listed?.[1]?.trim() || title;
  const fromName = name.match(/^(.*), a list of films by (.+)$/i);
  if (fromName) name = fromName[1].trim();
  return { name: name || "Watchlist", sourceOwner };
}
function letterboxdRank(poster) {
  const entry = poster.parent;
  if (entry?.name !== "li") return;
  const label = entry.children.find((node) =>
    node.attribs?.class?.split(/\s+/).includes("list-number"),
  );
  if (!label) return;
  const value = textContent(label).trim();
  if (/^[1-9]\d{0,3}$/.test(value)) return Number(value);
}
export function readList(html, source) {
  const title = pageTitle(html);
  if (source.startsWith("https://www.imdb.com/"))
    return {
      name: title,
      items: imdbList(html),
      next: false,
      description: imdbDescription(html),
    };
  const { name, sourceOwner } = letterboxdIdentity(html, source);
  const nodes = findAll(
    (t) => t.name === "a" || t.attribs["data-item-slug"],
    parseDocument(html).children,
  );
  const items = new Map();
  let next = false;
  for (const t of nodes) {
    const a = t.attribs,
      slug = a["data-item-slug"];
    if (slug && a["data-item-link"]?.startsWith("/film/")) {
      const name = a["data-item-name"] || slug;
      const rank = letterboxdRank(t);
      if (!rank && items.has(slug)) continue;
      items.set(slug, {
        slug,
        title: name.replace(/ \(\d{4}\)$/, ""),
        year: name.match(/\((\d{4})\)$/)?.[1],
        ...(rank && { rank }),
      });
    }
    if (a.class?.includes("next") && /\/page\/\d+/.test(a.href)) next = true;
  }
  return {
    name,
    sourceOwner,
    items: [...items.values()],
    next,
    description: letterboxdDescription(html),
  };
}
export async function importUrl(value) {
  const source = await resolveSource(value);
  let items = [],
    name,
    sourceOwner,
    description;
  for (let i = 1; i <= 20; i++) {
    const result = readList(
      await page(i === 1 ? source : source + "page/" + i + "/"),
      source,
    );
    name ||= result.name;
    sourceOwner ||= result.sourceOwner;
    description ||= result.description;
    if (!result.items.length)
      throw Error(
        "No films were readable. Check that the list is public or use CSV.",
      );
    items.push(...result.items);
    if (!result.next)
      return {
        items,
        name: name || "Watchlist",
        sourceOwner: sourceOwner || "",
        source,
        description: description || "",
      };
  }
  throw Error("This list exceeds 20 pages. Import it as CSV.");
}

export function csvFilms(items) {
  if (!Array.isArray(items) || !items.length || items.length > 3000)
    throw Error("Please import between 1 and 3,000 films.");
  return items.map(({ title, year, imdb, slug, rating }) => {
    if (typeof title !== "string" || !title.trim())
      throw Error("Each film needs a title.");
    return {
      title: title.trim(),
      year: typeof year === "string" && /^\d{4}$/.test(year) ? year : undefined,
      imdb: typeof imdb === "string" && /^tt\d+$/.test(imdb) ? imdb : undefined,
      slug:
        typeof slug === "string" && /^[\w-]+$/.test(slug) ? slug : undefined,
      rating:
        Number.isFinite(rating) && rating > 0 && rating <= 10
          ? rating
          : undefined,
    };
  });
}
