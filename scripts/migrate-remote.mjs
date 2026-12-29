import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const INIT_TABLES = [
  "account",
  "films",
  "lists",
  "preferences",
  "rateLimit",
  "session",
  "user",
  "verification",
];

export function recordedMigrations({ tables, listColumns, preferenceColumns }) {
  const tableSet = new Set(tables);
  if (!INIT_TABLES.every((name) => tableSet.has(name))) return [];
  const applied = ["0001_init.sql"];
  if (new Set(preferenceColumns).has("providers")) {
    applied.push("0002_providers.sql");
  }
  if (new Set(listColumns).has("description")) {
    applied.push("0003_description.sql");
  }
  if (new Set(listColumns).has("source_owner")) {
    applied.push("0004_source_owner.sql");
  }
  return applied;
}

function wrangler(args, { json = false } = {}) {
  return execFileSync("npx", ["wrangler", ...args], {
    encoding: "utf8",
    stdio: json ? ["ignore", "pipe", "inherit"] : "inherit",
  });
}

function query(sql) {
  const stdout = wrangler(
    ["d1", "execute", "DB", "--remote", "--json", "--yes", "--command", sql],
    { json: true },
  );
  const start = stdout.indexOf("[");
  if (start < 0) throw new Error("Wrangler did not return D1 query JSON");
  const payload = JSON.parse(stdout.slice(start));
  return payload.flatMap((entry) => entry.results || []);
}

function names(rows, key = "name") {
  return rows.map((row) => row[key]);
}

export function migrateRemote() {
  const tables = names(
    query("SELECT name FROM sqlite_master WHERE type='table'"),
  );
  if (!tables.includes("d1_migrations")) {
    const listColumns = tables.includes("lists")
      ? names(query("PRAGMA table_info(lists)"))
      : [];
    const preferenceColumns = tables.includes("preferences")
      ? names(query("PRAGMA table_info(preferences)"))
      : [];
    const applied = recordedMigrations({
      tables,
      listColumns,
      preferenceColumns,
    });
    if (applied.length) {
      const values = applied.map((name) => `('${name}')`).join(", ");
      query(`CREATE TABLE IF NOT EXISTS "d1_migrations"(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE,
        applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
      );
      INSERT OR IGNORE INTO d1_migrations (name) VALUES ${values};`);
      console.log(`Recorded existing schema as applied: ${applied.join(", ")}`);
    }
  }
  wrangler(["d1", "migrations", "apply", "DB", "--remote", "--force"]);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  migrateRemote();
}
