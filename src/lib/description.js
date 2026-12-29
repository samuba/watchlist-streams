import { parseDocument } from "htmlparser2";
import { findAll, textContent } from "domutils";

const allowed = new Set([
  "p",
  "br",
  "i",
  "em",
  "b",
  "strong",
  "a",
  "ul",
  "ol",
  "li",
]);
const limit = 20000;

function escape(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function safeHref(href) {
  try {
    const url = new URL(href, "https://letterboxd.com");
    if (url.protocol === "http:" || url.protocol === "https:") return url.href;
  } catch {}
  return "";
}

function serialize(nodes) {
  let html = "";
  for (const node of nodes ?? []) {
    if (node.type === "text") html += escape(node.data);
    else if (node.name === "script" || node.name === "style") continue;
    else if (node.name === "br") html += "<br>";
    else if (node.name === "a") {
      const href = safeHref(node.attribs?.href || "");
      const inner = serialize(node.children);
      html += href
        ? `<a href="${escape(href)}" target="_blank" rel="noreferrer">${inner}</a>`
        : inner;
    } else if (allowed.has(node.name))
      html += `<${node.name}>${serialize(node.children)}</${node.name}>`;
    else html += serialize(node.children);
  }
  return html;
}

function fromPlain(text) {
  return text
    .split(/\n{2,}/)
    .map((part) => `<p>${escape(part).replaceAll("\n", "<br>")}</p>`)
    .join("");
}

export function sanitizeDescription(value) {
  if (typeof value !== "string") return "";
  const raw = value.trim().slice(0, limit * 2);
  if (!raw) return "";
  const html = /<\/?[a-z][\s\S]*>/i.test(raw)
    ? serialize(parseDocument(raw).children)
    : fromPlain(raw);
  const cleaned = html.trim().slice(0, limit);
  return textContent(parseDocument(cleaned)).trim() ? cleaned : "";
}

function classNames(node) {
  return node.attribs?.class?.split(/\s+/) ?? [];
}

function first(html, match) {
  return findAll(match, parseDocument(html).children)[0];
}

export function letterboxdDescription(html) {
  const notes =
    first(html, (node) => node.attribs?.id === "list-notes") ||
    first(html, (node) => classNames(node).includes("js-collapsible-text"));
  return notes
    ? sanitizeDescription(`<div>${serialize(notes.children)}</div>`)
    : "";
}

function imdbText(description) {
  if (!description) return "";
  if (typeof description === "string") return description;
  const original = description.originalText;
  if (typeof original === "string") return original;
  return (
    original?.plaidHtml ||
    original?.plainText ||
    description.plaidHtml ||
    description.plainText ||
    ""
  );
}

export function imdbDescription(html) {
  const script = html.match(
    /<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/,
  )?.[1];
  if (script) {
    try {
      const props = JSON.parse(script).props?.pageProps;
      const main = props?.mainColumnData;
      const list = main?.predefinedList ?? main?.list ?? props?.list ?? main;
      const text = imdbText(list?.description);
      if (text) return sanitizeDescription(text);
    } catch {}
  }
  const notes =
    first(html, (node) =>
      classNames(node).includes("ipc-html-content-inner-div"),
    ) ||
    first(
      html,
      (node) => node.attribs?.["data-testid"] === "list-page-description",
    );
  return notes
    ? sanitizeDescription(`<div>${serialize(notes.children)}</div>`)
    : "";
}
