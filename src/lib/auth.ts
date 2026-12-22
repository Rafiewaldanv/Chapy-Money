import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { twoFactor, username } from "better-auth/plugins";
import { db, schema } from "./db";

// Better Auth berjalan penuh di server ini: kata sandi di-hash oleh Better
// Auth, sesi disimpan di database dan dikirim sebagai cookie httpOnly
// Secure SameSite, percobaan masuk dibatasi rate limit bawaan.
export const auth = betterAuth({
  appName: "Chapy Money",
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL,
  trustedOrigins: process.env.BETTER_AUTH_URL ? [process.env.BETTER_AUTH_URL] : undefined,
  database: drizzleAdapter(db, {
    provider: "sqlite",
    schema: {
      user: schema.user,
      session: schema.session,
      account: schema.account,
      verification: schema.verification,
      twoFactor: schema.twoFactor,
    },
  }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 10,
    maxPasswordLength: 128,
    // Belum ada pengiriman email, jadi verifikasi email tidak diwajibkan.
    requireEmailVerification: false,
    revokeSessionsOnPasswordReset: true,
  },
  user: {
    additionalFields: {
      theme: { type: "string", required: false, defaultValue: "system", input: false },
      starterBudgetsSeeded: { type: "number", required: false, defaultValue: 0, input: false },
    },
    deleteUser: { enabled: true },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
    // Cookie cache dimatikan supaya pencabutan sesi langsung berlaku.
    cookieCache: { enabled: false },
  },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 10 },
      "/sign-in/username": { window: 60, max: 10 },
      "/sign-up/email": { window: 60, max: 10 },
    },
  },
  advanced: {
    useSecureCookies: process.env.NODE_ENV === "production",
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    },
  },
  plugins: [
    username({
      minUsernameLength: 3,
      maxUsernameLength: 30,
      usernameValidator: (value) => /^[a-zA-Z0-9._]+$/.test(value),
    }),
    twoFactor({ issuer: "Chapy Money" }),
  ],
});
