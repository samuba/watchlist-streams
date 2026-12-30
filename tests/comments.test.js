import test from "node:test";
import assert from "node:assert/strict";
import { listComments, readComments } from "#lib/server/comments.js";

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
