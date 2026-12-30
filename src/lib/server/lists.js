import { sanitizeDescription } from "#lib/description.js";
import { filmKey } from "#lib/shared.js";

export function missingColumn(error, column) {
  return new RegExp("no such column: " + column, "i").test(
    String(error?.message || error),
  );
}

export function missingDescriptionColumn(error) {
  return missingColumn(error, "description");
}

export function presentSavedList({ name, source, sourceOwner }) {
  let nextName = String(name || "").trim();
  let owner =
    typeof sourceOwner === "string" && sourceOwner.trim()
      ? sourceOwner.trim()
      : null;
  const listed = nextName.match(/^(.*), a list of films by (.+)$/i);
  if (listed) {
    nextName = listed[1].trim();
    owner ||= listed[2].trim();
  }
  const watchlist = source?.match(
    /letterboxd\.com\/([\w-]+)\/watchlist\/?$/i,
  )?.[1];
  if (watchlist) {
    const possessive = nextName.match(/^(.+)['\u2019]s Watchlist$/i);
    if (possessive) {
      nextName = "Watchlist";
      owner ||= possessive[1].trim();
    } else if (/^watchlist$/i.test(nextName)) {
      nextName = "Watchlist";
      owner ||= watchlist;
    }
  }
  return { name: nextName, sourceOwner: owner };
}

export function removeFilm(items, film) {
  if (!Array.isArray(items)) throw Error("Film not found");
  const index = film?.index;
  if (!Number.isInteger(index) || index < 0 || index >= items.length)
    throw Error("Film not found");
  if (filmKey(items[index]) !== filmKey(film)) throw Error("Film not found");
  return items.toSpliced(index, 1);
}

export function listOrigin({ source, firstImdb, firstSlug }) {
  if (source) {
    if (/imdb\.com/i.test(source)) return "imdb";
    if (/letterboxd\.com/i.test(source)) return "letterboxd";
  }
  if (firstImdb && !firstSlug) return "imdb";
  if (firstSlug && !firstImdb) return "letterboxd";
  return null;
}

export async function readLists(db, owner, { onlyMine = false } = {}) {
  const where = onlyMine
    ? "from lists where owner=? order by rowid"
    : "from lists where public=1 or owner=? order by mine desc,rowid";
  const bind = onlyMine ? [owner, owner] : [owner, owner];
  const fields =
    "id,name,source,public,owner=? as mine,warning,json_array_length(items) as count,json_extract(items,'$[0].imdb') as firstImdb,json_extract(items,'$[0].slug') as firstSlug,exists(select 1 from list_comments where list_id=lists.id) as hasComments";
  async function read(extra) {
    return (
      await db
        .prepare("select " + fields + extra + " " + where)
        .bind(...bind)
        .all()
    ).results;
  }
  let rows;
  try {
    rows = await read(",description,source_owner");
  } catch (error) {
    try {
      if (missingColumn(error, "source_owner"))
        rows = await read(",description");
      else if (missingDescriptionColumn(error))
        rows = await read(",source_owner");
      else throw error;
    } catch (inner) {
      if (
        !missingDescriptionColumn(inner) &&
        !missingColumn(inner, "source_owner")
      )
        throw inner;
      rows = await read("");
    }
  }
  return rows.map(
    ({ firstImdb, firstSlug, description, source_owner, name, ...row }) => {
      const presented = presentSavedList({
        name,
        source: row.source,
        sourceOwner: source_owner,
      });
      return {
        ...row,
        ...presented,
        description: sanitizeDescription(description),
        origin: listOrigin({ source: row.source, firstImdb, firstSlug }),
      };
    },
  );
}
