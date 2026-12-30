import { parseDocument } from "htmlparser2";
import { findAll, findOne, innerText } from "domutils";
import { page, parseSource } from "./import.js";

function hasClass(name) {
  return (node) => node.attribs.class?.split(/\s+/).includes(name);
}

function commentText(node) {
  if (node.name === "br") return "\n";
  if (node.type !== "tag") return innerText(node);
  return (
    node.children.map(commentText).join("") + (node.name === "p" ? "\n" : "")
  );
}

export function readComments(html) {
  const nodes = parseDocument(html).children;
  const rows = findAll(hasClass("comment"), nodes);
  const comments = [];
  for (const row of rows) {
    if (hasClass("comment-collapsed")(row)) continue;
    const body = findOne(hasClass("comment-body"), row.children);
    if (!body) continue;
    const text = commentText(body).trim();
    if (!text) continue;
    const name = findOne(hasClass("name"), row.children);
    const author =
      name &&
      innerText(
        name.children.filter(
          (child) => !child.attribs || !hasClass("badge")(child),
        ),
      ).trim();
    const time = findOne((node) => node.name === "time", row.children);
    comments.push({
      author: author || "Letterboxd member",
      date: time ? innerText(time).trim() : "",
      text,
    });
  }
  if (
    !comments.length &&
    (rows.length ||
      !findOne(
        (node) =>
          node.attribs.id === "comments" || hasClass("comment-list")(node),
        nodes,
      ))
  )
    throw Error("Comments unavailable");
  return comments;
}

export async function listComments(source, load = page) {
  const url = parseSource(source);
  if (!url.startsWith("https://letterboxd.com/") || !url.includes("/list/"))
    throw Error("Invalid Letterboxd list");
  const html = await load(url);
  const path = html.match(
    /data-src=["'](\/csi\/list\/\d+\/comments-section\/(?:\?esiAllowUser=true)?)["']/,
  )?.[1];
  return readComments(
    path ? await load("https://letterboxd.com" + path) : html,
  );
}

export function encodeComments(comments) {
  if (
    !Array.isArray(comments) ||
    !comments.every(
      (entry) =>
        typeof entry?.author === "string" &&
        typeof entry.date === "string" &&
        typeof entry.text === "string" &&
        entry.text.trim(),
    )
  )
    throw Error("Invalid comments");
  const encoded = JSON.stringify(comments);
  if (new TextEncoder().encode(encoded).length > 1500000)
    throw Error("Discussion too large");
  return encoded;
}

export async function saveComments(db, id, source, encoded) {
  return db
    .prepare(
      `insert into list_comments(list_id,data,updated)
     select id,?,? from lists where id=? and source=?
     on conflict(list_id) do update set data=excluded.data,updated=excluded.updated`,
    )
    .bind(encoded, Date.now(), id, source)
    .run();
}
