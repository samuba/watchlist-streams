import test from "node:test";
import assert from "node:assert/strict";
import {
  listComments,
  readComments,
  encodeComments,
  saveComments,
} from "#lib/server/comments.js";

import { refreshComments } from "../scripts/refresh-comments.mjs";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

const source = "https://letterboxd.com/dave/list/test/";

test("loads the public Letterboxd discussion and extracts plain text in order", async () => {
  const calls = [];
  const comments = await listComments(source, async (url) => {
    calls.push(url);
    if (url === source)
      return '<div class="csi js-csi" data-src="/csi/list/595935/comments-section/?esiAllowUser=true"></div>';
    return `<section id="comments"><ul class="comment-list">
      <li class="comment edited"><a class="name">Alex &amp; Jo <span class="badge">Pro</span></a><time>1d</time>
        <div class="comment-body body-text"><p>Great <b>list</b>!</p><p>&lt;3</p></div>
      </li>
      <li class="comment comment-collapsed"><div class="comment-body">Hidden</div></li>
      <li class="comment"><div class="comment-body">Thanks!<br>Cheers</div></li>
    </ul></section>`;
  });
  assert.deepEqual(calls, [
    source,
    "https://letterboxd.com/csi/list/595935/comments-section/?esiAllowUser=true",
  ]);
  assert.deepEqual(comments, [
    { author: "Alex & Jo", date: "1d", text: "Great list!\n<3" },
    { author: "Letterboxd member", date: "", text: "Thanks!\nCheers" },
  ]);
});

test("distinguishes empty discussions from unavailable comments", () => {
  assert.deepEqual(readComments('<ul class="comment-list"></ul>'), []);
  assert.throws(() => readComments("<title>Just a moment...</title>"));
});

test("does not fetch watchlists, IMDb lists or arbitrary comment URLs", async () => {
  const calls = [];
  const load = async (url) => {
    calls.push(url);
    return '<div data-src="https://example.com/comments/"></div>';
  };
  await assert.rejects(
    listComments("https://letterboxd.com/dave/watchlist/", load),
  );
  await assert.rejects(listComments("https://www.imdb.com/list/ls123/", load));
  await assert.rejects(listComments(source, load));
  assert.deepEqual(calls, [source]);
});

test("refresh skips failed discussions, shares reads and saves confirmed empty threads", async () => {
  const sources = [
    { id: "a", source },
    { id: "b", source: source + "other/" },
    { id: "c", source: source + "other/" },
  ];
  const writes = [];
  const reads = [];
  const failures = await refreshComments(
    async (body) => {
      if (body.action === "commentSources") return { sources };
      writes.push(body);
      return { saved: true };
    },
    async (url) => {
      reads.push(url);
      if (url === source) throw Error("Blocked");
      return [];
    },
    () => {},
  );
  assert.equal(failures, 1);
  assert.equal(reads.length, 2);
  assert.deepEqual(
    writes,
    sources
      .slice(1)
      .map((list) => ({ ...list, action: "comments", comments: [] })),
  );
});

test("saved comments are replaced only for the matching list and deleted with it", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec("create table lists(id text primary key, source text)");
  db.exec(readFileSync("migrations/0005_list_comments.sql", "utf8"));
  db.prepare("insert into lists values('a',?)").run(source);
  const binding = {
    prepare: (sql) => ({
      bind: (...args) => ({ run: () => db.prepare(sql).run(...args) }),
    }),
  };
  const read = () => db.prepare("select data from list_comments").get()?.data;
  const data = encodeComments([{ author: "Sam", date: "", text: "Hello" }]);
  await saveComments(binding, "a", source, data);
  await saveComments(binding, "a", "wrong", "[]");
  assert.equal(read(), data);
  assert.throws(() => encodeComments([{ text: null }]));
  await saveComments(binding, "a", source, "[]");
  assert.equal(read(), "[]");
  db.exec("delete from lists");
  assert.equal(read(), undefined);
  db.close();
});

test("an upstream 403 warns without writing an empty discussion", async () => {
  const logs = [];
  const failures = await refreshComments(
    async ({ action }) => {
      assert.equal(action, "commentSources");
      return { sources: [{ id: "a", source }] };
    },
    async () => {
      throw Object.assign(Error("Blocked"), { status: 403 });
    },
    (line) => logs.push(line),
  );
  assert.equal(failures, 0);
  assert.match(logs[0], /^::warning::/);
});
