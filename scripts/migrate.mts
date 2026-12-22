// Membuat semua tabel Chapy Money di database tujuan.
// Aman dijalankan berulang kali karena semua perintah memakai IF NOT EXISTS.
//
// Lokal:        npm run db:migrate        (memakai file local.db)
// Turso:        isi TURSO_DATABASE_URL dan TURSO_AUTH_TOKEN di .env.local
//               atau di terminal, lalu npm run db:migrate
import { readFileSync, existsSync } from "node:fs";
import { createClient } from "@libsql/client";

// Muat .env.local secara sederhana supaya skrip ini bisa jalan tanpa
// bergantung pada cara Next.js memuat environment variables.
for (const file of [".env.local", ".env"]) {
  if (!existsSync(file)) continue;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!match) continue;
    const [, key, raw] = match;
    if (key && process.env[key] === undefined) {
      process.env[key] = (raw ?? "").replace(/^["']|["']$/g, "");
    }
  }
}

const url = process.env.TURSO_DATABASE_URL || process.env.DATABASE_URL || "file:local.db";
const authToken = process.env.TURSO_AUTH_TOKEN || undefined;
const client = createClient({ url, authToken });

const sql = readFileSync("drizzle/0001_init.sql", "utf8");
const statements = sql
  .split("\n")
  .filter((line) => !line.trim().startsWith("--"))
  .join("\n")
  .split(";")
  .map((s) => s.trim())
  .filter(Boolean);

for (const statement of statements) {
  await client.execute(statement);
}

const target = url.startsWith("file:") ? `file lokal ${url.slice(5)}` : "database Turso";
console.log(`Migrasi selesai: ${statements.length} perintah dijalankan ke ${target}.`);
