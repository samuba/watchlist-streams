import { sanitizeDescription } from "#lib/description.js";

export function missingDescriptionColumn(error) {
  return /no such column: description/i.test(String(error?.message || error));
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
    "id,name,source,public,owner=? as mine,warning,json_array_length(items) as count,json_extract(items,'$[0].imdb') as firstImdb,json_extract(items,'$[0].slug') as firstSlug";
  let rows;
  try {
    rows = (
      await db
        .prepare("select " + fields + ",description " + where)
        .bind(...bind)
        .all()
    ).results;
  } catch (error) {
    if (!missingDescriptionColumn(error)) throw error;
    rows = (
      await db
        .prepare("select " + fields + " " + where)
        .bind(...bind)
        .all()
    ).results;
  }
  return rows.map(({ firstImdb, firstSlug, description, ...row }) => ({
    ...row,
    description: sanitizeDescription(description),
    origin: listOrigin({ source: row.source, firstImdb, firstSlug }),
  }));
}
