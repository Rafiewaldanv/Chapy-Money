import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "./schema";

// Produksi di Vercel memakai Turso lewat TURSO_DATABASE_URL dan
// TURSO_AUTH_TOKEN. Pengembangan lokal tanpa variabel itu memakai file
// SQLite local.db di folder project.
const url = process.env.TURSO_DATABASE_URL || process.env.DATABASE_URL || "file:local.db";
const authToken = process.env.TURSO_AUTH_TOKEN || undefined;

export const client = createClient({ url, authToken });
export const db = drizzle(client, { schema });
export { schema };
