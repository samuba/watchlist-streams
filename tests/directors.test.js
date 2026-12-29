import test from "node:test";
import assert from "node:assert/strict";
import {
  directorLinks,
  letterboxdCredits,
} from "../src/lib/server/directors.js";

test("Letterboxd links use the film's credits even when name spelling or credit order differs", async () => {
  const credits =
    letterboxdCredits(`<script type="application/ld+json">/* <![CDATA[ */
{"director":[{"name":"Daniel Kwan","sameAs":"https://letterboxd.com/director/daniel-kwan-2/"},{"name":"Agnès Varda","sameAs":"https://letterboxd.com/director/agnes-varda/"}]}
/* ]]> */</script>`);
  const result = await directorLinks(
    [{ name: "Agnes Varda" }, { name: "Daniel Kwan" }],
    credits,
  );
  assert.deepEqual(result, {
    "Agnes Varda": "https://letterboxd.com/director/agnes-varda/",
    "Daniel Kwan": "https://letterboxd.com/director/daniel-kwan-2/",
  });
});
test("An absent Letterboxd credit falls back to the director's IMDb ID", async () => {
  const result = await directorLinks(
    [{ name: "Denis Villeneuve", id: 137427 }],
    [],
    async (path) => {
      assert.equal(path, "person/137427/external_ids");
      return { imdb_id: "nm0898288" };
    },
  );
  assert.equal(
    result["Denis Villeneuve"],
    "https://www.imdb.com/name/nm0898288/",
  );
});
test("An unavailable profile lookup keeps an IMDb name search available", async () => {
  const result = await directorLinks(
    [{ name: "A & B", id: 3 }],
    [],
    async () => {
      throw Error("Unavailable");
    },
  );
  assert.equal(
    result["A & B"],
    "https://www.imdb.com/find/?s=nm&q=A%20%26%20B",
  );
});
