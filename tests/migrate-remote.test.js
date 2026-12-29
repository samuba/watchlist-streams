import test from "node:test";
import assert from "node:assert/strict";
import { recordedMigrations } from "../scripts/migrate-remote.mjs";

const initTables = [
  "account",
  "films",
  "lists",
  "preferences",
  "rateLimit",
  "session",
  "user",
  "verification",
];

test("records already-applied production migrations from the live schema", () => {
  assert.deepEqual(
    recordedMigrations({
      tables: initTables,
      listColumns: [
        "id",
        "owner",
        "name",
        "source",
        "public",
        "items",
        "updated",
        "warning",
      ],
      preferenceColumns: ["owner", "country", "providers"],
    }),
    ["0001_init.sql", "0002_providers.sql"],
  );
});

test("records the description migration when that column already exists", () => {
  assert.deepEqual(
    recordedMigrations({
      tables: initTables,
      listColumns: ["id", "description"],
      preferenceColumns: ["providers"],
    }),
    ["0001_init.sql", "0002_providers.sql", "0003_description.sql"],
  );
});

test("records the source owner migration when that column already exists", () => {
  assert.deepEqual(
    recordedMigrations({
      tables: initTables,
      listColumns: ["id", "description", "source_owner"],
      preferenceColumns: ["providers"],
    }),
    [
      "0001_init.sql",
      "0002_providers.sql",
      "0003_description.sql",
      "0004_source_owner.sql",
    ],
  );
});

test("leaves an empty database for Wrangler to migrate from scratch", () => {
  assert.deepEqual(
    recordedMigrations({
      tables: [],
      listColumns: [],
      preferenceColumns: [],
    }),
    [],
  );
});
