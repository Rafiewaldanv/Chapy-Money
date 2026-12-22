import { defineConfig } from "drizzle-kit";

// Konfigurasi untuk membuat migrasi baru di masa depan dengan
// npm run db:generate. Migrasi awal yang dipakai deploy ada di
// drizzle/0001_init.sql dan dijalankan dengan npm run db:migrate.
export default defineConfig({
  dialect: "turso",
  schema: "./src/lib/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: process.env.TURSO_DATABASE_URL || "file:local.db",
    authToken: process.env.TURSO_AUTH_TOKEN,
  },
});
