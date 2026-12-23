#!/usr/bin/env node
/**
 * db/migrations altındaki SQL dosyalarını ad sırasıyla uygular.
 * Kullanım: node --env-file=.env scripts/db-migrate.mjs
 */

import { readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = join(root, "db/migrations");

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL tanımlı değil: node --env-file=.env scripts/db-migrate.mjs");
  process.exit(1);
}

const client = new pg.Client({ connectionString });
await client.connect();

try {
  await client.query(`create table if not exists schema_migrations (
    name text primary key,
    applied_at timestamptz not null default now()
  )`);

  const files = (await readdir(migrationsDir))
    .filter((name) => name.endsWith(".sql"))
    .sort();

  for (const name of files) {
    const applied = await client.query("select 1 from schema_migrations where name = $1", [name]);
    if (applied.rowCount) {
      console.log(`${name}: zaten uygulandı`);
      continue;
    }
    const sql = await readFile(join(migrationsDir, name), "utf8");
    await client.query("begin");
    try {
      await client.query(sql);
      await client.query("insert into schema_migrations (name) values ($1)", [name]);
      await client.query("commit");
      console.log(`${name}: uygulandı`);
    } catch (err) {
      await client.query("rollback");
      throw err;
    }
  }
} finally {
  await client.end();
}
