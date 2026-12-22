"use client";

// Lapisan klien Chapy Money versi Vercel.
// Autentikasi memakai Better Auth (cookie httpOnly, kata sandi tidak pernah
// disimpan di perangkat). Data aplikasi lewat POST /api/actions yang
// memeriksa sesi di server pada setiap permintaan.
import { authClient } from "./auth-client";
import type { Budget, Goal, Tx } from "./lib";

export interface Profile {
  email: string;
  username: string | null;
  displayName: string;
  avatarUrl: string | null;
  theme: "system" | "light" | "dark";
  totpEnabled: boolean;
}

export interface AppState {
  profile: Profile;
  transactions: Tx[];
  budgets: Budget[];
  goals: Goal[];
}

export interface AuthResult extends Profile {
  token: string;
  expiresAt: string;
  needsTotp?: boolean;
}

// Token sesi sungguhan ada di cookie httpOnly dan tidak bisa dibaca
// JavaScript. Nilai ini hanya penanda di antarmuka bahwa pengguna masuk.
const COOKIE_SESSION = "cookie-session";

async function call<T>(action: string, args: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch("/api/actions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, args }),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) throw new Error(data.error ?? "Permintaan gagal. Coba lagi.");
  return data;
}

function stripToken<T extends Record<string, unknown>>(args: T): Record<string, unknown> {
  const { sessionToken: _ignored, ...rest } = args;
  return rest;
}

async function currentProfile(): Promise<Profile> {
  return call<Profile>("getSessionProfile");
}

function authError(error: { message?: string; code?: string } | null, fallback: string): Error {
  const code = error?.code ?? "";
  if (code.includes("USERNAME_IS_ALREADY_TAKEN") || code.includes("USERNAME_ALREADY")) {
    return new Error("Username sudah dipakai. Pilih username lain.");
  }
  if (code.includes("USER_ALREADY_EXISTS") || code.includes("EMAIL")) {
    return new Error("Tidak bisa mendaftar dengan email ini. Coba masuk, atau pakai email lain.");
  }
  if (code.includes("INVALID_USERNAME")) {
    return new Error("Username hanya boleh huruf, angka, titik, dan garis bawah.");
  }
  if (code.includes("PASSWORD_TOO_SHORT")) {
    return new Error("Kata sandi minimal 10 karakter.");
  }
  if (code.includes("TOO_MANY_REQUESTS") || code.includes("RATE_LIMIT")) {
    return new Error("Terlalu banyak percobaan. Coba lagi sebentar lagi.");
  }
  return new Error(fallback);
}

export const api = {
  async register(args: {
    username: string;
    displayName: string;
    email: string;
    password: string;
  }): Promise<AuthResult> {
    const { error } = await authClient.signUp.email({
      email: args.email.trim().toLowerCase(),
      password: args.password,
      name: args.displayName.trim() || args.username.trim().toLowerCase(),
      username: args.username.trim().toLowerCase(),
    });
    if (error) throw authError(error, "Pendaftaran gagal. Coba lagi.");
    const profile = await currentProfile();
    return { ...profile, token: COOKIE_SESSION, expiresAt: "" };
  },

  async login(args: {
    identifier: string;
    password: string;
    code?: string;
  }): Promise<AuthResult> {
    const identifier = args.identifier.trim().toLowerCase();
    // Tahap kedua verifikasi dua langkah: sesi sementara dari Better Auth
    // sudah ada di cookie, tinggal verifikasi kode autentikator atau
    // kode pemulihan.
    if (args.code) {
      const code = args.code.trim();
      const verify =
        code.replace(/[-\s]/g, "").length > 6
          ? authClient.twoFactor.verifyBackupCode({ code })
          : authClient.twoFactor.verifyTotp({ code });
      const { error } = await verify;
      if (error) throw new Error("Kode verifikasi salah.");
      const profile = await currentProfile();
      return { ...profile, token: COOKIE_SESSION, expiresAt: "", needsTotp: false };
    }

    const result = identifier.includes("@")
      ? await authClient.signIn.email({ email: identifier, password: args.password })
      : await authClient.signIn.username({ username: identifier, password: args.password });
    if (result.error) {
      throw authError(result.error, "Email, username, atau kata sandi salah.");
    }
    const data = result.data as { twoFactorRedirect?: boolean } | null;
    if (data?.twoFactorRedirect) {
      return {
        email: identifier.includes("@") ? identifier : "",
        username: identifier.includes("@") ? null : identifier,
        displayName: "",
        avatarUrl: null,
        theme: "system",
        totpEnabled: true,
        token: "",
        expiresAt: "",
        needsTotp: true,
      };
    }
    const profile = await currentProfile();
    return { ...profile, token: COOKIE_SESSION, expiresAt: "", needsTotp: false };
  },

  async logout(_args: { sessionToken: string }): Promise<{ ok: true }> {
    await authClient.signOut().catch(() => undefined);
    return { ok: true };
  },

  async getSessionProfile(): Promise<AuthResult | null> {
    try {
      const profile = await currentProfile();
      return { ...profile, token: COOKIE_SESSION, expiresAt: "" };
    } catch {
      return null;
    }
  },

  async changePassword(args: {
    sessionToken: string;
    currentPassword: string;
    newPassword: string;
  }): Promise<AuthResult> {
    const { error } = await authClient.changePassword({
      currentPassword: args.currentPassword,
      newPassword: args.newPassword,
      revokeOtherSessions: true,
    });
    if (error) throw authError(error, "Kata sandi saat ini salah.");
    const profile = await currentProfile();
    return { ...profile, token: COOKIE_SESSION, expiresAt: "" };
  },

  async listSessions(_args: { sessionToken: string }) {
    const [{ data, error }, sessionResult] = await Promise.all([
      authClient.listSessions(),
      authClient.getSession(),
    ]);
    if (error) throw new Error("Daftar sesi gagal dimuat.");
    const currentId = sessionResult.data?.session?.id;
    return {
      sessions: (data ?? []).map((s) => ({
        id: s.token,
        current: s.id === currentId,
        createdAt: new Date(s.createdAt).toISOString(),
        lastSeenAt: new Date(s.updatedAt).toISOString(),
        expiresAt: new Date(s.expiresAt).toISOString(),
      })),
    };
  },

  async revokeSession(args: { sessionToken: string; sessionId: string }) {
    const { error } = await authClient.revokeSession({ token: args.sessionId });
    if (error) throw new Error("Sesi gagal dicabut.");
    return { ok: true as const };
  },

  async revokeAllSessions(_args: { sessionToken: string }) {
    const { error } = await authClient.revokeSessions();
    if (error) throw new Error("Sesi gagal dicabut.");
    return { ok: true as const };
  },

  // Better Auth meminta kata sandi untuk mengaktifkan dua langkah, dan
  // langsung memberi alamat TOTP beserta kode pemulihan.
  async setupTotp(args: { sessionToken: string; password: string }) {
    const { data, error } = await authClient.twoFactor.enable({
      password: args.password,
      method: "totp",
      issuer: "Chapy Money",
    });
    if (error || !data || data.method !== "totp") throw authError(error, "Kata sandi salah.");
    const secret = new URL(data.totpURI).searchParams.get("secret") ?? "";
    return { secret, otpauthUri: data.totpURI, backupCodes: data.backupCodes ?? [] };
  },

  async confirmTotp(args: { sessionToken: string; code: string; backupCodes?: string[] }) {
    const { error } = await authClient.twoFactor.verifyTotp({ code: args.code });
    if (error) throw new Error("Kode verifikasi salah.");
    return { recoveryCodes: args.backupCodes ?? [] };
  },

  async disableTotp(args: { sessionToken: string; password: string }) {
    const { error } = await authClient.twoFactor.disable({ password: args.password });
    if (error) throw authError(error, "Kata sandi salah.");
    return { ok: true as const };
  },

  getState: (args: { sessionToken: string }) => call<AppState>("getState", stripToken(args)),
  addTransaction: (args: Record<string, unknown>) =>
    call<{ id: number }>("addTransaction", stripToken(args)),
  updateTransaction: (args: Record<string, unknown>) =>
    call<{ ok: true }>("updateTransaction", stripToken(args)),
  deleteTransaction: (args: { sessionToken: string; id: number }) =>
    call<{ ok: true }>("deleteTransaction", stripToken(args)),
  setBudget: (args: { sessionToken: string; category: string; monthlyLimit: number }) =>
    call<{ ok: true }>("setBudget", stripToken(args)),
  addGoal: (args: Record<string, unknown>) => call<{ id: number }>("addGoal", stripToken(args)),
  updateGoal: (args: Record<string, unknown>) => call<{ ok: true }>("updateGoal", stripToken(args)),
  deleteGoal: (args: { sessionToken: string; id: number }) =>
    call<{ ok: true }>("deleteGoal", stripToken(args)),
  importTransactions: (args: { sessionToken: string; rows: unknown[] }) =>
    call<{ inserted: number }>("importTransactions", stripToken(args)),
  seedDemoData: (args: { sessionToken: string }) =>
    call<{ inserted: number }>("seedDemoData", stripToken(args)),
  deleteDemoData: (args: { sessionToken: string }) =>
    call<{ deletedTransactions: number; deletedGoals: number }>(
      "deleteDemoData",
      stripToken(args),
    ),
  clearAllData: (args: { sessionToken: string }) =>
    call<{ ok: true }>("clearAllData", stripToken(args)),
  updateProfile: (args: { sessionToken: string; displayName: string; username: string }) =>
    call<Profile>("updateProfile", stripToken(args)),
  changeEmail: (args: { sessionToken: string; newEmail: string; password: string }) =>
    call<Profile>("changeEmail", stripToken(args)),
  setAvatar: (args: { sessionToken: string; dataBase64: string; mimeType: string }) =>
    call<Profile>("setAvatar", stripToken(args)),
  deleteAvatar: (args: { sessionToken: string }) =>
    call<Profile>("deleteAvatar", stripToken(args)),
  setTheme: (args: { sessionToken: string; theme: "system" | "light" | "dark" }) =>
    call<Profile>("setTheme", stripToken(args)),
  deleteAccount: (args: { sessionToken: string; password: string }) =>
    call<{ ok: true }>("deleteAccount", stripToken(args)),
};
