import { parseDocument } from "htmlparser2";
import { findAll, findOne, textContent } from "domutils";
import { page } from "./import.js";

const origin = "https://www.rottentomatoes.com";
const normalize = (title) =>
  title
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");

export function matchMovie(html, title, year) {
  const rows = findAll(
    (node) =>
      node.name === "search-page-media-row" &&
      node.attribs["release-year"] === String(year),
    parseDocument(html).children,
  );
  const matches = new Set();
  for (const row of rows) {
    const link = findOne((node) => node.attribs.slot === "title", row.children);
    if (!link || normalize(textContent(link)) !== normalize(title)) continue;
    const slug = link.attribs.href?.match(
      /^(?:https:\/\/www\.rottentomatoes\.com)?\/m\/([\w-]+)\/?$/,
    )?.[1];
    if (slug) matches.add(slug);
  }
  if (matches.size === 1) return [...matches][0];
}

export function scorecard(html) {
  const json = html.match(
    /<script\b[^>]*id="media-scorecard-json"[^>]*>([\s\S]*?)<\/script>/,
  )?.[1];
  if (!json) return {};
  const scores = JSON.parse(json);
  const percent = (value) =>
    /^(100|\d{1,2})%$/.test(value) ? parseInt(value, 10) : undefined;
  return {
    critics: percent(scores.criticsScore?.scorePercent),
    audience: percent(scores.audienceScore?.scorePercent),
  };
}

export async function rottenTomatoes({ title, year, rt }) {
  if (!rt && (!title || !year)) return;
  const slug =
    rt?.slug ??
    matchMovie(
      await page(origin + "/search?search=" + encodeURIComponent(title)),
      title,
      year,
    );
  if (!slug) return;
  const scores = scorecard(await page(origin + "/m/" + slug));
  return {
    slug,
    critics: scores.critics ?? rt?.critics,
    audience: scores.audience ?? rt?.audience,
  };
}
