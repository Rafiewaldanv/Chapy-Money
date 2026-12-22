import { NextRequest, NextResponse } from "next/server";
import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { db, schema } from "@/lib/db";

// Satu endpoint untuk semua aksi data aplikasi. Setiap permintaan wajib
// membawa sesi Better Auth yang sah (cookie httpOnly), Origin diperiksa
// untuk mutasi, input divalidasi zod di server, dan setiap query difilter
// user_id pengguna yang masuk. Respons tidak pernah di-cache bersama.

export const dynamic = "force-dynamic";

const MAX_AMOUNT = 1_000_000_000_000;

const txInput = z.object({
  type: z.enum(["income", "expense"]),
  amount: z.number().int().positive().max(MAX_AMOUNT),
  category: z.string().trim().min(1).max(60),
  account: z.string().trim().min(1).max(60),
  note: z.string().trim().max(200).default(""),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal harus format YYYY-MM-DD")
    .refine((d) => {
      const parsed = new Date(`${d}T00:00:00Z`);
      return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === d;
    }, "Tanggal tidak valid."),
});

const usernameField = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Username minimal 3 karakter.")
  .max(30, "Username maksimal 30 karakter.")
  .regex(/^[a-z0-9._]+$/, "Username hanya boleh huruf, angka, titik, dan garis bawah.");

const STARTER_BUDGETS = [
  { category: "Makan", monthlyLimit: 900_000 },
  { category: "Transportasi", monthlyLimit: 300_000 },
  { category: "Kos dan tagihan", monthlyLimit: 800_000 },
  { category: "Kuliah", monthlyLimit: 200_000 },
  { category: "Belanja", monthlyLimit: 300_000 },
  { category: "Hiburan", monthlyLimit: 200_000 },
  { category: "Kesehatan", monthlyLimit: 150_000 },
];

// Cache payload dashboard per pengguna di memori proses. Entri dibuang pada
// setiap mutasi pengguna itu, dan TTL pendek membatasi basi antar instance.
// Respons autentikasi tidak pernah masuk cache ini.
interface CachedState {
  expiresAt: number;
  payload: unknown;
}
const stateCache = new Map<string, CachedState>();
const STATE_CACHE_TTL_MS = 30_000;

function fail(message: string, status = 400) {
  return NextResponse.json(
    { error: message },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function ok(payload: unknown) {
  return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
}

type UserRow = typeof schema.user.$inferSelect;

function profileOf(user: UserRow) {
  return {
    email: user.email,
    username: user.username,
    displayName: user.name,
    avatarUrl: user.image,
    theme: (["system", "light", "dark"].includes(user.theme) ? user.theme : "system") as
      | "system"
      | "light"
      | "dark",
    totpEnabled: user.twoFactorEnabled === true,
  };
}

async function seedStarterBudgetsOnce(user: UserRow) {
  if (user.starterBudgetsSeeded === 1) return;
  await db
    .update(schema.user)
    .set({ starterBudgetsSeeded: 1 })
    .where(eq(schema.user.id, user.id));
  await db
    .insert(schema.budgets)
    .values(STARTER_BUDGETS.map((b) => ({ ...b, userId: user.id })))
    .onConflictDoNothing();
}

async function verifyPassword(request: NextRequest, password: string): Promise<boolean> {
  try {
    const result = await auth.api.verifyPassword({
      body: { password },
      headers: request.headers,
    });
    return result.status === true;
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  // Validasi Origin untuk mutasi: permintaan lintas situs ditolak.
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && host) {
    try {
      if (new URL(origin).host !== host) return fail("Permintaan ditolak.", 403);
    } catch {
      return fail("Permintaan ditolak.", 403);
    }
  }

  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user) return fail("Sesi tidak berlaku. Masuk lagi untuk melanjutkan.", 401);

  const [user] = await db
    .select()
    .from(schema.user)
    .where(eq(schema.user.id, session.user.id))
    .limit(1);
  if (!user) return fail("Sesi tidak berlaku. Masuk lagi untuk melanjutkan.", 401);

  let body: { action?: string; args?: Record<string, unknown> };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return fail("Permintaan tidak valid.");
  }
  const action = body.action ?? "";
  const args = (body.args ?? {}) as Record<string, unknown>;
  const invalidate = () => stateCache.delete(user.id);

  try {
    switch (action) {
      case "getSessionProfile": {
        return ok(profileOf(user));
      }

      case "getState": {
        await seedStarterBudgetsOnce(user);
        const cached = stateCache.get(user.id);
        if (cached && cached.expiresAt > Date.now()) return ok(cached.payload);
        const txs = await db
          .select()
          .from(schema.transactions)
          .where(eq(schema.transactions.userId, user.id))
          .orderBy(desc(schema.transactions.date), desc(schema.transactions.id))
          .limit(5000);
        const budgets = await db
          .select()
          .from(schema.budgets)
          .where(eq(schema.budgets.userId, user.id))
          .orderBy(asc(schema.budgets.id));
        const goals = await db
          .select()
          .from(schema.goals)
          .where(eq(schema.goals.userId, user.id))
          .orderBy(asc(schema.goals.id));
        const payload = {
          profile: profileOf(user),
          transactions: txs.map((t) => ({
            id: t.id,
            type: t.type,
            amount: t.amount,
            category: t.category,
            account: t.account,
            note: t.note,
            date: t.date,
            isDemo: t.isDemo === 1,
          })),
          budgets: budgets.map((b) => ({
            id: b.id,
            category: b.category,
            monthlyLimit: b.monthlyLimit,
          })),
          goals: goals.map((g) => ({
            id: g.id,
            name: g.name,
            target: g.target,
            saved: g.saved,
            isDemo: g.isDemo === 1,
          })),
        };
        if (stateCache.size >= 100) {
          const oldest = stateCache.keys().next().value;
          if (oldest !== undefined) stateCache.delete(oldest);
        }
        stateCache.set(user.id, { expiresAt: Date.now() + STATE_CACHE_TTL_MS, payload });
        return ok(payload);
      }

      case "addTransaction": {
        const fields = txInput.parse(args);
        const [row] = await db
          .insert(schema.transactions)
          .values({ ...fields, userId: user.id })
          .returning();
        if (!row) return fail("Transaksi gagal disimpan.", 500);
        invalidate();
        return ok({ id: row.id });
      }

      case "updateTransaction": {
        const { id, ...rest } = z.object({ id: z.number().int().positive() }).passthrough().parse(args);
        const fields = txInput.parse(rest);
        await db
          .update(schema.transactions)
          .set(fields)
          .where(and(eq(schema.transactions.id, id), eq(schema.transactions.userId, user.id)));
        invalidate();
        return ok({ ok: true });
      }

      case "deleteTransaction": {
        const { id } = z.object({ id: z.number().int().positive() }).parse(args);
        await db
          .delete(schema.transactions)
          .where(and(eq(schema.transactions.id, id), eq(schema.transactions.userId, user.id)));
        invalidate();
        return ok({ ok: true });
      }

      case "setBudget": {
        const { category, monthlyLimit } = z
          .object({
            category: z.string().trim().min(1).max(60),
            monthlyLimit: z.number().int().min(0).max(MAX_AMOUNT),
          })
          .parse(args);
        if (monthlyLimit === 0) {
          await db
            .delete(schema.budgets)
            .where(and(eq(schema.budgets.category, category), eq(schema.budgets.userId, user.id)));
        } else {
          await db
            .insert(schema.budgets)
            .values({ userId: user.id, category, monthlyLimit })
            .onConflictDoUpdate({
              target: [schema.budgets.userId, schema.budgets.category],
              set: { monthlyLimit },
            });
        }
        invalidate();
        return ok({ ok: true });
      }

      case "addGoal": {
        const fields = z
          .object({
            name: z.string().trim().min(1).max(80),
            target: z.number().int().positive().max(MAX_AMOUNT),
            saved: z.number().int().min(0).max(MAX_AMOUNT).default(0),
          })
          .parse(args);
        const [row] = await db
          .insert(schema.goals)
          .values({ ...fields, userId: user.id })
          .returning();
        if (!row) return fail("Target gagal disimpan.", 500);
        invalidate();
        return ok({ id: row.id });
      }

      case "updateGoal": {
        const { id, ...fields } = z
          .object({
            id: z.number().int().positive(),
            name: z.string().trim().min(1).max(80),
            target: z.number().int().positive().max(MAX_AMOUNT),
            saved: z.number().int().min(0).max(MAX_AMOUNT),
          })
          .parse(args);
        await db
          .update(schema.goals)
          .set(fields)
          .where(and(eq(schema.goals.id, id), eq(schema.goals.userId, user.id)));
        invalidate();
        return ok({ ok: true });
      }

      case "deleteGoal": {
        const { id } = z.object({ id: z.number().int().positive() }).parse(args);
        await db
          .delete(schema.goals)
          .where(and(eq(schema.goals.id, id), eq(schema.goals.userId, user.id)));
        invalidate();
        return ok({ ok: true });
      }

      case "importTransactions": {
        const { rows } = z.object({ rows: z.array(txInput).min(1).max(2000) }).parse(args);
        let inserted = 0;
        for (let i = 0; i < rows.length; i += 100) {
          const chunk = rows.slice(i, i + 100).map((r) => ({ ...r, userId: user.id }));
          await db.insert(schema.transactions).values(chunk);
          inserted += chunk.length;
        }
        invalidate();
        return ok({ inserted });
      }

      case "seedDemoData": {
        const existingDemo = await db
          .select({ id: schema.transactions.id })
          .from(schema.transactions)
          .where(and(eq(schema.transactions.userId, user.id), eq(schema.transactions.isDemo, 1)))
          .limit(1);
        if (existingDemo.length > 0) return ok({ inserted: 0 });
        const rows = buildDemoRows(new Date()).map((r) => ({ ...r, userId: user.id, isDemo: 1 }));
        for (let i = 0; i < rows.length; i += 100) {
          await db.insert(schema.transactions).values(rows.slice(i, i + 100));
        }
        const existingDemoGoals = await db
          .select({ id: schema.goals.id })
          .from(schema.goals)
          .where(and(eq(schema.goals.userId, user.id), eq(schema.goals.isDemo, 1)))
          .limit(1);
        if (existingDemoGoals.length === 0) {
          await db.insert(schema.goals).values({
            userId: user.id,
            name: "Contoh: laptop baru",
            target: 8_000_000,
            saved: 2_500_000,
            isDemo: 1,
          });
        }
        invalidate();
        return ok({ inserted: rows.length });
      }

      case "deleteDemoData": {
        // Hanya baris bertanda is_demo milik pengguna ini yang dihapus.
        // Transaksi, anggaran, dan target asli tidak pernah disentuh.
        const demoTxs = await db
          .select({ id: schema.transactions.id })
          .from(schema.transactions)
          .where(and(eq(schema.transactions.userId, user.id), eq(schema.transactions.isDemo, 1)));
        const demoGoals = await db
          .select({ id: schema.goals.id })
          .from(schema.goals)
          .where(and(eq(schema.goals.userId, user.id), eq(schema.goals.isDemo, 1)));
        await db
          .delete(schema.transactions)
          .where(and(eq(schema.transactions.userId, user.id), eq(schema.transactions.isDemo, 1)));
        await db
          .delete(schema.goals)
          .where(and(eq(schema.goals.userId, user.id), eq(schema.goals.isDemo, 1)));
        invalidate();
        return ok({ deletedTransactions: demoTxs.length, deletedGoals: demoGoals.length });
      }

      case "clearAllData": {
        await db.delete(schema.transactions).where(eq(schema.transactions.userId, user.id));
        await db.delete(schema.budgets).where(eq(schema.budgets.userId, user.id));
        await db.delete(schema.goals).where(eq(schema.goals.userId, user.id));
        invalidate();
        return ok({ ok: true });
      }

      case "updateProfile": {
        const { displayName, username } = z
          .object({
            displayName: z.string().trim().max(60),
            username: usernameField,
          })
          .parse(args);
        const [taken] = await db
          .select({ id: schema.user.id })
          .from(schema.user)
          .where(eq(schema.user.username, username))
          .limit(1);
        if (taken && taken.id !== user.id) {
          return fail("Username sudah dipakai. Pilih username lain.");
        }
        await db
          .update(schema.user)
          .set({ name: displayName || username, username, displayUsername: username, updatedAt: new Date() })
          .where(eq(schema.user.id, user.id));
        invalidate();
        return ok(profileOf({ ...user, name: displayName || username, username }));
      }

      case "changeEmail": {
        const { newEmail, password } = z
          .object({
            newEmail: z.string().trim().toLowerCase().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Format email tidak valid."),
            password: z.string().min(1).max(128),
          })
          .parse(args);
        if (!(await verifyPassword(request, password))) {
          return fail("Kata sandi salah.");
        }
        const [taken] = await db
          .select({ id: schema.user.id })
          .from(schema.user)
          .where(eq(schema.user.email, newEmail))
          .limit(1);
        if (taken && taken.id !== user.id) {
          return fail("Email ini tidak bisa dipakai. Coba email lain.");
        }
        // Catatan jujur: belum ada pengiriman email, jadi email baru langsung
        // aktif tanpa verifikasi lewat kotak masuk.
        await db
          .update(schema.user)
          .set({ email: newEmail, emailVerified: false, updatedAt: new Date() })
          .where(eq(schema.user.id, user.id));
        invalidate();
        return ok(profileOf({ ...user, email: newEmail }));
      }

      case "setAvatar": {
        const { dataBase64, mimeType } = z
          .object({
            dataBase64: z.string().min(100).max(600_000),
            mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
          })
          .parse(args);
        if (!/^[A-Za-z0-9+/=]+$/.test(dataBase64)) return fail("Foto tidak valid.");
        const image = `data:${mimeType};base64,${dataBase64}`;
        await db
          .update(schema.user)
          .set({ image, updatedAt: new Date() })
          .where(eq(schema.user.id, user.id));
        invalidate();
        return ok(profileOf({ ...user, image }));
      }

      case "deleteAvatar": {
        await db
          .update(schema.user)
          .set({ image: null, updatedAt: new Date() })
          .where(eq(schema.user.id, user.id));
        invalidate();
        return ok(profileOf({ ...user, image: null }));
      }

      case "setTheme": {
        const { theme } = z.object({ theme: z.enum(["system", "light", "dark"]) }).parse(args);
        await db
          .update(schema.user)
          .set({ theme, updatedAt: new Date() })
          .where(eq(schema.user.id, user.id));
        invalidate();
        return ok(profileOf({ ...user, theme }));
      }

      case "deleteAccount": {
        const { password } = z.object({ password: z.string().min(1).max(128) }).parse(args);
        if (!(await verifyPassword(request, password))) {
          return fail("Kata sandi salah.");
        }
        await db.delete(schema.transactions).where(eq(schema.transactions.userId, user.id));
        await db.delete(schema.budgets).where(eq(schema.budgets.userId, user.id));
        await db.delete(schema.goals).where(eq(schema.goals.userId, user.id));
        await db.delete(schema.session).where(eq(schema.session.userId, user.id));
        await db.delete(schema.account).where(eq(schema.account.userId, user.id));
        await db.delete(schema.twoFactor).where(eq(schema.twoFactor.userId, user.id));
        await db.delete(schema.user).where(eq(schema.user.id, user.id));
        invalidate();
        return ok({ ok: true });
      }

      default:
        return fail("Aksi tidak dikenal.", 404);
    }
  } catch (error) {
    if (error instanceof z.ZodError) {
      return fail(error.issues[0]?.message ?? "Input tidak valid.");
    }
    console.error("actions: gagal memproses", action, error);
    return fail("Terjadi kesalahan di server. Coba lagi.", 500);
  }
}

type DemoRow = z.infer<typeof txInput>;

// Baris contoh deterministik, semua catatan berawalan "Contoh:" dan tersimpan
// dengan is_demo = 1 supaya penghapusannya tidak bergantung pada teks catatan.
function buildDemoRows(now: Date): DemoRow[] {
  const rows: DemoRow[] = [];
  const today = now.getDate();
  const pad = (n: number) => String(n).padStart(2, "0");

  const expenses: Array<[number, string, string, number, string]> = [
    [2, "Kos dan tagihan", "Rekening bank", 750_000, "Contoh: kos bulanan"],
    [3, "Makan", "E-wallet", 18_000, "Contoh: nasi ayam warteg"],
    [4, "Transportasi", "Tunai", 25_000, "Contoh: bensin"],
    [5, "Makan", "E-wallet", 15_000, "Contoh: kopi"],
    [7, "Kuliah", "Tunai", 12_000, "Contoh: fotokopi dan print"],
    [9, "Makan", "E-wallet", 32_000, "Contoh: pesan makan online"],
    [11, "Transportasi", "E-wallet", 14_000, "Contoh: ojol ke kampus"],
    [13, "Belanja", "Rekening bank", 89_000, "Contoh: sabun dan kebutuhan kos"],
    [15, "Makan", "Tunai", 20_000, "Contoh: mie ayam"],
    [17, "Hiburan", "E-wallet", 49_000, "Contoh: langganan musik"],
    [19, "Makan", "E-wallet", 17_000, "Contoh: nasi padang"],
    [21, "Transportasi", "Tunai", 10_000, "Contoh: parkir"],
    [23, "Kesehatan", "Tunai", 35_000, "Contoh: vitamin"],
    [25, "Makan", "E-wallet", 22_000, "Contoh: bakso"],
    [27, "Belanja", "E-wallet", 120_000, "Contoh: kaos"],
  ];

  for (let back = 5; back >= 0; back--) {
    const base = new Date(now.getFullYear(), now.getMonth() - back, 1);
    const y = base.getFullYear();
    const m = base.getMonth();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const lastDay = back === 0 ? today : daysInMonth;
    const dateOf = (day: number) => `${y}-${pad(m + 1)}-${pad(Math.min(day, daysInMonth))}`;
    const factor = 1 + ((5 - back) % 3) * 0.08 - (back === 2 ? 0.12 : 0);

    rows.push({
      type: "income",
      amount: 1_500_000,
      category: "Uang saku",
      account: "Rekening bank",
      note: "Contoh: kiriman bulanan",
      date: dateOf(1),
    });
    if (back % 2 === 0 && lastDay >= 14) {
      rows.push({
        type: "income",
        amount: 350_000 + back * 25_000,
        category: "Freelance",
        account: "Rekening bank",
        note: "Contoh: formatting dokumen",
        date: dateOf(14),
      });
    }
    for (const [day, category, account, amount, note] of expenses) {
      if (day > lastDay) continue;
      rows.push({
        type: "expense",
        amount: Math.round((amount * factor) / 500) * 500,
        category,
        account,
        note,
        date: dateOf(day),
      });
    }
  }
  return rows;
}
