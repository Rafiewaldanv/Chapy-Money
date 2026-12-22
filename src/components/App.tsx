"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
Bar,
BarChart,
CartesianGrid,
ResponsiveContainer,
Tooltip,
XAxis,
YAxis,
} from "recharts";
import { api, type AppState } from "@/lib/api";
import {
ACCOUNTS,
EXPENSE_CATEGORIES,
INCOME_CATEGORIES,
categoryColor,
currentMonthKey,
dateLabel,
daysInMonth,
digitsOnly,
expenseByCategory,
fmtPct,
fmtRp,
fmtShort,
fmtSigned,
formatDigits,
groupLabel,
monthKeyOf,
monthLabel,
monthShortLabel,
parseCsv,
parseDigits,
pctChange,
shiftMonth,
todayStr,
totalsForMonth,
transactionsToCsv,
type Budget,
type Goal,
type Tx,
type TxType,
} from "@/lib/lib";

type State = AppState;
type Tab = "ringkasan" | "transaksi" | "anggaran" | "laporan" | "target" | "pengaturan";

type Profile = State["profile"];
type ThemePref = Profile["theme"];

interface AuthInfo {
  token: string;
  email: string;
  username: string | null;
  displayName: string;
  avatarUrl: string | null;
  theme: ThemePref;
  totpEnabled: boolean;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

// Only the login identifier and theme preference may live on the device,
// and only when the user opts in. Passwords and session tokens never do.
const REMEMBER_ID_KEY = "chapy-remember-id";
const THEME_KEY = "chapy-theme";

function readLocal(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function writeLocal(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable in some webviews. The app still works.
  }
}

function applyTheme(theme: ThemePref) {
  document.documentElement.dataset.theme = theme;
  writeLocal(THEME_KEY, theme);
}

function profileName(profile: Pick<Profile, "displayName" | "username" | "email">): string {
  return profile.displayName.trim() || profile.username || profile.email.split("@")[0] || "Kamu";
}

function Avatar({
  profile,
  size = 36,
}: {
  profile: Pick<Profile, "displayName" | "username" | "email" | "avatarUrl">;
  size?: number;
}) {
  const name = profileName(profile);
  if (profile.avatarUrl) {
    return (
      <img
        src={profile.avatarUrl}
        alt={`Foto profil ${name}`}
        width={size}
        height={size}
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex shrink-0 items-center justify-center rounded-full bg-[var(--accent)] font-bold text-white"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

const IN_COLOR = "#15803d";
const OUT_COLOR = "#c2410c";
const AXIS_TICK = { fill: "#8a8378", fontSize: 12 };

const inputCls =
  "w-full rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-base text-[var(--text)] placeholder:text-[var(--faint)]";
const btnPrimary =
  "rounded-[10px] bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50";
const btnGhost =
  "rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-medium text-[var(--text)] hover:bg-[var(--panel)] disabled:opacity-50";
const btnText = "px-1 py-1 text-sm font-medium text-[var(--accent)] disabled:opacity-50";

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : "Terjadi kesalahan. Coba lagi.";
}

// Mutation that refreshes tracker state on success and reports errors inline
// through the caller's onError, keeping the SDK's generic notice off.
function useMutate<TArgs, TRes>(
  fn: (args: TArgs) => Promise<TRes>,
  opts?: {
    onDone?: (res: TRes, vars: TArgs) => void;
    onError?: (msg: string) => void;
    refresh?: boolean;
  },
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (res, vars) => {
      if (opts?.refresh !== false) {
        void queryClient.invalidateQueries({ queryKey: ["state"] });
      }
      opts?.onDone?.(res, vars);
    },
    onError: (e) => opts?.onError?.(errMsg(e)),
  });
}


// Simple line icons, one stroke style. No emoji, no pastel circles.
function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const paths: Record<string, ReactNode> = {
    ringkasan: (
      <>
        <path d="M4 11.5 12 4l8 7.5" />
        <path d="M6 10v9h12v-9" />
      </>
    ),
    transaksi: (
      <>
        <path d="M5 6h14M5 12h14M5 18h9" />
      </>
    ),
    anggaran: (
      <>
        <path d="M4 20V10M10 20V4M16 20v-8M22 20H2" />
      </>
    ),
    laporan: (
      <>
        <path d="M4 19V5" />
        <path d="M4 15c3-4 6 1 9-3s5-2 7-4" />
        <path d="M4 19h16" />
      </>
    ),
    target: (
      <>
        <circle cx="12" cy="12" r="8.5" />
        <circle cx="12" cy="12" r="4.5" />
        <circle cx="12" cy="12" r="0.5" fill="currentColor" />
      </>
    ),
    pengaturan: (
      <>
        <circle cx="12" cy="12" r="3.2" />
        <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" />
      </>
    ),
    plus: <path d="M12 5v14M5 12h14" />,
    wallet: (
      <>
        <rect x="3" y="6" width="18" height="13" rx="2.5" />
        <path d="M3 10h18" />
        <circle cx="16.5" cy="14.5" r="0.8" fill="currentColor" />
      </>
    ),
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      {paths[name]}
    </svg>
  );
}

function CategoryDot({ category, index = 0 }: { category: string; index?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
      style={{ background: categoryColor(category, index) }}
    />
  );
}

function SectionHeading({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="mb-2 mt-10 flex items-baseline justify-between gap-4">
      <h2 className="text-[17px] font-bold tracking-tight">{title}</h2>
      {action}
    </div>
  );
}

function LedgerRow({
  label,
  value,
  sub,
  valueClass = "",
}: {
  label: string;
  value: string;
  sub?: string;
  valueClass?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-[var(--border)] py-3">
      <div className="min-w-0">
        <p className="text-sm text-[var(--dim)]">{label}</p>
        {sub ? <p className="mt-0.5 text-xs text-[var(--faint)]">{sub}</p> : null}
      </div>
      <p className={`num shrink-0 text-base font-semibold ${valueClass}`}>{value}</p>
    </div>
  );
}

function ThinBar({ pct, color }: { pct: number; color: string }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--panel)]" aria-hidden="true">
      <div
        className="h-full rounded-full"
        style={{ width: `${Math.min(100, Math.max(0, pct))}%`, background: color }}
      />
    </div>
  );
}

function Field({
  label,
  children,
  hint,
  error,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
  error?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold">{label}</span>
      {children}
      {error ? (
        <span role="alert" className="mt-1 block text-sm font-medium text-[var(--out)]">
          {error}
        </span>
      ) : hint ? (
        <span className="mt-1 block text-xs text-[var(--faint)]">{hint}</span>
      ) : null}
    </label>
  );
}

function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <button
        type="button"
        aria-label="Tutup"
        className="absolute inset-0 h-full w-full bg-black/45"
        onClick={onClose}
      />
      <div className="sheet-in relative max-h-[92dvh] w-full overflow-y-auto rounded-t-[16px] bg-[var(--bg)] px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-5 sm:m-4 sm:max-w-lg sm:rounded-[14px] sm:pb-6">
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 className="text-lg font-bold tracking-tight">{title}</h2>
          <button
            type="button"
            aria-label="Tutup"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-[var(--border)] bg-[var(--surface)] text-lg leading-none"
          >
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function ErrorBox({ message }: { message: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-[10px] border border-[var(--out)] bg-[var(--out-soft)] px-3 py-2 text-sm">
      {message}
    </p>
  );
}

// Rupiah amount input with automatic thousand separators.
function AmountInput({
  digits,
  onChange,
  autoFocus = false,
  big = false,
  label,
  id,
}: {
  digits: string;
  onChange: (digits: string) => void;
  autoFocus?: boolean;
  big?: boolean;
  label: string;
  id?: string;
}) {
  return (
    <div
      className={`flex items-baseline gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-3 ${
        big ? "py-3" : "py-2"
      }`}
    >
      <span className={`${big ? "text-2xl" : "text-base"} font-semibold text-[var(--dim)]`}>Rp</span>
      <input
        id={id}
        aria-label={label}
        inputMode="numeric"
        autoComplete="off"
        autoFocus={autoFocus}
        placeholder="0"
        value={formatDigits(digits)}
        onChange={(e) => onChange(digitsOnly(e.target.value))}
        className={`num w-full bg-transparent font-bold outline-none placeholder:text-[var(--faint)] ${
          big ? "text-4xl" : "text-lg"
        }`}
      />
    </div>
  );
}

function downloadCsv(filename: string, txs: Tx[]) {
  const blob = new Blob([transactionsToCsv(txs)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function ImportButton({
  token,
  setNotice,
  label = "Impor CSV",
}: {
  token: string;
  setNotice: (s: string) => void;
  label?: string;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const importMut = useMutate(
    (rows: ReturnType<typeof parseCsv>["rows"]) => api.importTransactions({ sessionToken: token, rows }),
    {
      onError: (msg) => setNotice(`Impor gagal: ${msg}`),
    },
  );

  async function onFile(file: File) {
    if (file.size > 2 * 1024 * 1024) {
      setNotice("File terlalu besar. Batas impor 2 MB per file.");
      return;
    }
    const text = await file.text();
    const { rows, skipped } = parseCsv(text);
    if (rows.length === 0) {
      setNotice("Tidak ada baris yang bisa dibaca dari file itu. Cek format CSV-nya.");
      return;
    }
    const res = await importMut.mutateAsync(rows.slice(0, 2000)).catch(() => null);
    if (res) {
      setNotice(
        `${res.inserted} transaksi masuk dari CSV${skipped > 0 ? `, ${skipped} baris dilewati karena formatnya tidak terbaca` : ""}.`,
      );
    }
  }

  return (
    <>
      <input
        ref={fileRef}
        type="file"
        accept=".csv,text/csv"
        aria-label="Pilih file CSV untuk diimpor"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void onFile(file);
        }}
      />
      <button type="button" className={btnGhost} disabled={importMut.isPending} onClick={() => fileRef.current?.click()}>
        {importMut.isPending ? "Mengimpor..." : label}
      </button>
    </>
  );
}

// ---------- Login / register ----------

function AuthPage({ onAuth, notice }: { onAuth: (info: AuthInfo) => void; notice: string }) {
  const remembered = readLocal(REMEMBER_ID_KEY);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [identifier, setIdentifier] = useState(remembered);
  const [remember, setRemember] = useState(true);
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [needsTotp, setNeedsTotp] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");

  function finishAuth(res: {
    token: string;
    email: string;
    username: string | null;
    displayName: string;
    avatarUrl: string | null;
    theme: ThemePref;
    totpEnabled: boolean;
  }) {
    writeLocal(REMEMBER_ID_KEY, remember ? identifier.trim() || res.username || res.email : null);
    applyTheme(res.theme);
    onAuth({
      token: res.token,
      email: res.email,
      username: res.username,
      displayName: res.displayName,
      avatarUrl: res.avatarUrl,
      theme: res.theme,
      totpEnabled: res.totpEnabled,
    });
  }

  const loginMut = useMutation({
    mutationFn: () =>
      api.login({
        identifier: identifier.trim(),
        password,
        ...(code.trim() ? { code: code.trim() } : {}),
      }),
    onSuccess: (res) => {
      if (res.needsTotp || !res.token) {
        setNeedsTotp(true);
        setError("");
        return;
      }
      finishAuth({ ...res, token: res.token });
    },
    onError: (e) => setError(errMsg(e)),
  });

  const registerMut = useMutation({
    mutationFn: () =>
      api.register({
        username: username.trim(),
        displayName: displayName.trim(),
        email: email.trim(),
        password,
      }),
    onSuccess: (res) => finishAuth(res),
    onError: (e) => setError(errMsg(e)),
  });

  const pending = loginMut.isPending || registerMut.isPending;

  function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (mode === "register") {
      if (!/^[a-zA-Z0-9._]{3,30}$/.test(username.trim())) {
        setError("Username 3 sampai 30 karakter, hanya huruf, angka, titik, dan garis bawah.");
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        setError("Format email tidak valid.");
        return;
      }
      if (password.length < 10) {
        setError("Kata sandi minimal 10 karakter.");
        return;
      }
      if (password !== confirm) {
        setError("Konfirmasi kata sandi tidak sama.");
        return;
      }
      registerMut.mutate();
    } else {
      if (identifier.trim().length < 3) {
        setError("Isi email atau username dulu.");
        return;
      }
      if (!password) {
        setError("Isi kata sandi dulu.");
        return;
      }
      if (needsTotp && !code.trim()) {
        setError("Isi kode verifikasi dulu.");
        return;
      }
      loginMut.mutate();
    }
  }

  function switchMode(next: "login" | "register") {
    setMode(next);
    setError("");
    setNeedsTotp(false);
    setCode("");
  }

  const passwordField = (
    <Field
      label="Kata sandi"
      hint={mode === "register" ? "Minimal 10 karakter. Campur huruf dan angka lebih baik." : undefined}
    >
      <div className="flex gap-2">
        {mode === "register" ? (
          <input
            aria-label="Kata sandi"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputCls}
          />
        ) : (
          <input
            aria-label="Kata sandi"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputCls}
          />
        )}
        <button
          type="button"
          className={`${btnGhost} shrink-0`}
          aria-label={showPassword ? "Sembunyikan kata sandi" : "Lihat kata sandi"}
          onClick={() => setShowPassword((v) => !v)}
        >
          {showPassword ? "Sembunyikan" : "Lihat"}
        </button>
      </div>
    </Field>
  );

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] lg:grid lg:grid-cols-[1fr_1.1fr]">
      
      <section className="bg-[var(--accent)] px-5 pb-10 pt-12 text-white sm:px-10 lg:flex lg:flex-col lg:justify-between lg:py-14">
        <div>
          <p className="flex items-center gap-2.5 text-lg font-extrabold tracking-tight">
            <img src="/chapy-logo.png" alt="Chapy Money" className="h-9 w-9 shrink-0 rounded-[10px] object-cover ring-1 ring-white/25" />
            <span>Chapy Money</span>
          </p>
          <p className="mt-1 text-sm text-white/70">catatan uang pribadi</p>
          <h1 className="mt-8 max-w-md text-4xl font-extrabold leading-[1.12] tracking-tight sm:text-5xl">
            Tahu sisa uangmu, setiap hari.
          </h1>
          <p className="mt-4 max-w-md leading-relaxed text-white/85">
            Catat pemasukan dan pengeluaran dalam beberapa ketukan. Satu angka utama
            menunjukkan sisa bulan ini dan jatah aman per hari.
          </p>
        </div>
        <ul className="mt-10 space-y-3 text-[15px] text-white/90 lg:mt-0">
          <li className="flex gap-3">
            <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-white/70" />
            Anggaran per kategori dengan peringatan sebelum lewat batas.
          </li>
          <li className="flex gap-3">
            <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-white/70" />
            Laporan arus kas 6 bulan dan target tabungan.
          </li>
          <li className="flex gap-3">
            <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-white/70" />
            Kata sandi di-hash scrypt di server. Data tiap akun terpisah.
          </li>
        </ul>
      </section>

      <section
        aria-label={mode === "login" ? "Form masuk" : "Form daftar"}
        className="mx-auto w-full max-w-md px-5 pb-16 pt-10 lg:self-center lg:pt-10"
      >
        <h2 className="text-[28px] font-extrabold tracking-tight">
          {mode === "login" ? "Masuk" : "Buat akun"}
        </h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          {mode === "login"
            ? "Pakai email atau username dan kata sandi akunmu."
            : "Satu akun untuk catatan uangmu sendiri."}
        </p>
        {notice ? (
          <p role="status" className="mt-4 rounded-[10px] border border-[var(--border)] bg-[var(--panel)] px-3.5 py-2.5 text-sm">
            {notice}
          </p>
        ) : null}
        <form onSubmit={submit} className="mt-6 space-y-4">
          {mode === "login" ? (
            <>
              <Field label="Email atau username">
                <input
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  placeholder="Contoh: nama@email.com"
                  aria-label="Email atau username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  className={inputCls}
                />
              </Field>
              {passwordField}
              <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--accent)]"
                />
                <span>
                  Ingat email atau username saya di perangkat ini
                  <span className="mt-0.5 block text-xs leading-relaxed text-[var(--faint)]">
                    Hanya nama masuknya yang disimpan supaya kolom ini terisi otomatis.
                    Kata sandi tidak pernah disimpan aplikasi. Pengelola kata sandi browser
                    atau HP bisa mengisinya dengan aman.
                  </span>
                </span>
              </label>
            </>
          ) : (
            <>
              <Field label="Nama tampilan" hint="Nama yang tampil di aplikasi. Boleh dikosongkan.">
                <input
                  type="text"
                  autoComplete="name"
                  placeholder="Contoh: Rafie"
                  aria-label="Nama tampilan"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field
                label="Username"
                hint="3 sampai 30 karakter: huruf, angka, titik, garis bawah. Bisa dipakai untuk masuk."
              >
                <input
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  placeholder="Contoh: rafie.waldan"
                  aria-label="Username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="Email">
                <input
                  type="email"
                  autoComplete="email"
                  placeholder="Contoh: nama@email.com"
                  aria-label="Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputCls}
                />
              </Field>
              {passwordField}
              <Field label="Ulangi kata sandi">
                <input
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  aria-label="Ulangi kata sandi"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  className={inputCls}
                />
              </Field>
              <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--accent)]"
                />
                <span>Ingat username saya di perangkat ini</span>
              </label>
            </>
          )}
          {mode === "login" && needsTotp ? (
            <Field
              label="Kode verifikasi"
              hint="Kode 6 digit dari aplikasi autentikator, atau salah satu kode pemulihanmu."
            >
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                aria-label="Kode verifikasi"
                placeholder="Contoh: 123456"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className={`${inputCls} num tracking-[0.3em]`}
              />
            </Field>
          ) : null}
          <ErrorBox message={error} />
          <button type="submit" disabled={pending} className={`${btnPrimary} w-full py-3 text-base`}>
            {pending ? "Sebentar..." : mode === "login" ? "Masuk" : "Daftar dan mulai mencatat"}
          </button>
        </form>
        <p className="mt-5 text-sm text-[var(--dim)]">
          {mode === "login" ? (
            <>
              Belum punya akun?{" "}
              <button type="button" className={btnText} onClick={() => switchMode("register")}>
                Daftar
              </button>
            </>
          ) : (
            <>
              Sudah punya akun?{" "}
              <button type="button" className={btnText} onClick={() => switchMode("login")}>
                Masuk
              </button>
            </>
          )}
        </p>
        <p className="mt-6 text-xs leading-relaxed text-[var(--faint)]">
          Demi keamanan, kamu perlu masuk lagi setiap membuka halaman ini. Catatan uangmu
          tetap tersimpan di akunmu dan muncul lagi setelah masuk.
        </p>
      </section>
    </div>
  );
}

// ---------- Shared bits for the tracker ----------

function TxRow({ tx, onOpen, showDate = false }: { tx: Tx; onOpen: (tx: Tx) => void; showDate?: boolean }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(tx)}
      aria-label={`Ubah transaksi ${tx.note || tx.category} ${fmtSigned(tx.amount, tx.type)}`}
      className="flex w-full items-center justify-between gap-4 border-b border-[var(--border)] py-3.5 text-left"
    >
      <span className="flex min-w-0 items-center gap-3">
        <CategoryDot category={tx.category} />
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-medium">{tx.note || tx.category}</span>
          <span className="mt-0.5 block text-xs text-[var(--faint)]">
            {tx.category} / {tx.account}
            {showDate ? ` / ${dateLabel(tx.date)}` : ""}
          </span>
        </span>
      </span>
      <span
        className={`num shrink-0 text-[15px] font-bold ${
          tx.type === "income" ? "text-[var(--in)]" : "text-[var(--out)]"
        }`}
      >
        {fmtSigned(tx.amount, tx.type)}
      </span>
    </button>
  );
}

// Flat stacked bar of expense by category plus a colored legend. Shared by
// the dashboard and the report so colors and numbers always agree.
function CategoryBreakdown({
  byCat,
  totalExpense,
}: {
  byCat: Array<{ category: string; total: number }>;
  totalExpense: number;
}) {
  if (byCat.length === 0) {
    return <p className="py-4 text-[var(--dim)]">Tidak ada pengeluaran tercatat di bulan ini.</p>;
  }
  const stackedDatum: Record<string, number | string> = { name: "Pengeluaran" };
  for (const c of byCat) stackedDatum[c.category] = c.total;
  return (
    <>
      <div className="h-11 w-full" role="img" aria-label="Bar bertumpuk pengeluaran per kategori">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={[stackedDatum]} layout="vertical" barCategoryGap={0} margin={{ top: 4, right: 0, bottom: 4, left: 0 }}>
            <XAxis type="number" hide domain={[0, totalExpense]} />
            <YAxis type="category" dataKey="name" hide />
            <Tooltip content={<ChartTooltip />} cursor={{ opacity: 0.08 }} />
            {byCat.map((c, i) => (
              <Bar
                key={c.category}
                dataKey={c.category}
                stackId="kategori"
                fill={categoryColor(c.category, i)}
                barSize={28}
                radius={i === 0 ? [6, 0, 0, 6] : i === byCat.length - 1 ? [0, 6, 6, 0] : [0, 0, 0, 0]}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div>
        {byCat.map((c, i) => (
          <div key={c.category} className="flex items-center justify-between gap-4 border-b border-[var(--border)] py-2.5">
            <p className="flex items-center gap-2.5 text-[15px]">
              <CategoryDot category={c.category} index={i} />
              {c.category}
            </p>
            <p className="num text-sm">
              <span className="font-bold">{fmtRp(c.total)}</span>{" "}
              <span className="text-[var(--faint)]">
                {totalExpense > 0 ? `${Math.round((c.total / totalExpense) * 100)}%` : ""}
              </span>
            </p>
          </div>
        ))}
      </div>
    </>
  );
}

interface BudgetUsage {
  budget: Budget;
  spent: number;
  pct: number;
}

function budgetUsage(budgets: Budget[], txs: Tx[], month: string): BudgetUsage[] {
  const spentByCat = new Map(expenseByCategory(txs, month).map((c) => [c.category, c.total]));
  return budgets
    .map((budget) => {
      const spent = spentByCat.get(budget.category) ?? 0;
      return { budget, spent, pct: budget.monthlyLimit > 0 ? (spent / budget.monthlyLimit) * 100 : 0 };
    })
    .sort((a, b) => b.pct - a.pct);
}

function budgetStatusText(u: BudgetUsage): { text: string; className: string } {
  const remaining = u.budget.monthlyLimit - u.spent;
  if (remaining < 0) return { text: `Lewat ${fmtRp(-remaining)} dari batas`, className: "text-[var(--out)] font-semibold" };
  if (u.pct >= 80) return { text: `Sudah ${Math.round(u.pct)}% terpakai, sisa ${fmtRp(remaining)}`, className: "text-[var(--warn)] font-semibold" };
  return { text: `Sisa ${fmtRp(remaining)}`, className: "text-[var(--dim)]" };
}

function changeSub(current: number, previous: number, prevMonth: string): string {
  const pct = pctChange(current, previous);
  if (pct === null) {
    return previous === 0 && current === 0
      ? `Tidak ada catatan di ${monthLabel(prevMonth)}`
      : `${monthLabel(prevMonth)} tidak ada catatan`;
  }
  return `${fmtPct(pct)} dari ${monthLabel(prevMonth)} (${fmtRp(previous)})`;
}


// Demo rows carry a server-side marker (isDemo), set only by the seed
// action. Presence and removal rely on that marker, never on note text,
// so the user's own records cannot be swept up with the examples.
function hasDemoData(data: State): boolean {
  return data.transactions.some((t) => t.isDemo) || data.goals.some((g) => g.isDemo);
}

function DemoBanner({
  data,
  token,
  setNotice,
}: {
  data: State;
  token: string;
  setNotice: (s: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const clearMut = useMutate(() => api.deleteDemoData({ sessionToken: token }), {
    onDone: () => {
      setConfirming(false);
      setNotice("Data contoh dihapus. Transaksi, anggaran, dan targetmu tetap ada.");
    },
    onError: (msg) => setNotice(msg),
  });
  if (!hasDemoData(data)) return null;
  return (
    <div
      role="status"
      className="mb-5 rounded-[14px] border border-[var(--warn)] bg-[var(--panel)] px-5 py-4"
    >
      <p className="font-bold">Ada data contoh di akun ini.</p>
      <p className="mt-1 max-w-lg text-sm leading-relaxed text-[var(--dim)]">
        Catatan contoh ikut terhitung di angka dan grafik. Hapus data contoh untuk
        melihat catatanmu saja.
      </p>
      {!confirming ? (
        <button
          type="button"
          className="mt-3 rounded-[10px] bg-[var(--warn)] px-4 py-2.5 text-sm font-bold text-white"
          onClick={() => setConfirming(true)}
        >
          Hapus data contoh
        </button>
      ) : (
        <div className="mt-3">
          <p className="max-w-lg text-sm leading-relaxed">
            Hanya transaksi contoh dan target contoh yang dihapus.{" "}
            <strong>Transaksi, anggaran, dan target buatanmu tetap ada.</strong> Catatan
            contoh lama yang isinya sudah kamu ubah tidak ikut terhapus, hapus manual
            kalau masih ada.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="rounded-[10px] bg-[var(--out)] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
              disabled={clearMut.isPending}
              onClick={() => clearMut.mutate(undefined)}
            >
              Ya, hapus data contoh
            </button>
            <button type="button" className={btnGhost} onClick={() => setConfirming(false)}>
              Batal
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- Ringkasan ----------

function Ringkasan({
  data,
  month,
  token,
  setNotice,
  openTx,
  openNew,
  goTab,
}: {
  data: State;
  month: string;
  token: string;
  setNotice: (s: string) => void;
  openTx: (tx: Tx) => void;
  openNew: (type: TxType) => void;
  goTab: (tab: Tab) => void;
}) {
  const txs = data.transactions;
  const demoMut = useMutate(() => api.seedDemoData({ sessionToken: token }), {
    onDone: (res) =>
      setNotice(
        res.inserted > 0
          ? "Data contoh terisi. Hapus kapan saja lewat banner di halaman ini, catatanmu tidak ikut terhapus."
          : "Data contoh sudah ada di akun ini.",
      ),
    onError: (msg) => setNotice(msg),
  });

  if (txs.length === 0) {
    return (
      <section className="pt-6">
        <p className="mb-4 text-lg font-bold tracking-tight">Halo, {profileName(data.profile)}</p>
        <div className="rounded-[14px] bg-[var(--accent)] px-6 py-8 text-white sm:px-8">
          <p className="label-caps !text-white/70">Sisa bulan ini</p>
          <p className="num mt-2 text-5xl font-extrabold tracking-tight sm:text-6xl">Rp0</p>
          <p className="mt-3 max-w-md leading-relaxed text-white/85">
            Belum ada catatan. Catat pemasukan atau pengeluaran pertamamu, angka ini
            langsung bergerak.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              className="rounded-[10px] bg-white px-4 py-2.5 text-sm font-bold text-[var(--accent)]"
              onClick={() => openNew("expense")}
            >
              Catat pengeluaran
            </button>
            <button
              type="button"
              className="rounded-[10px] border border-white/50 px-4 py-2.5 text-sm font-semibold text-white"
              onClick={() => openNew("income")}
            >
              Catat pemasukan
            </button>
          </div>
        </div>
        <div className="mt-6 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] px-6 py-5">
          <h2 className="text-[17px] font-bold">Baru pertama kali?</h2>
          <p className="mt-1.5 max-w-lg text-sm leading-relaxed text-[var(--dim)]">
            Anggaran awal per kategori sudah disiapkan dan bisa diubah di tab Anggaran.
            Kalau mau melihat grafik dan laporan saat sudah terisi, pakai data contoh.
            Semua catatannya berawalan kata Contoh dan bisa dihapus tanpa menyentuh catatanmu.
          </p>
          <button
            type="button"
            className={`${btnGhost} mt-4`}
            disabled={demoMut.isPending}
            onClick={() => demoMut.mutate(undefined)}
          >
            {demoMut.isPending ? "Mengisi..." : "Isi data contoh"}
          </button>
        </div>
      </section>
    );
  }

  const totals = totalsForMonth(txs, month);
  const prevMonth = shiftMonth(month, -1);
  const prev = totalsForMonth(txs, prevMonth);
  const isCurrent = month === currentMonthKey();
  const today = todayStr();
  const dayOfMonth = Number(today.slice(8, 10));
  const totalDays = daysInMonth(month);
  const daysLeft = isCurrent ? totalDays - dayOfMonth + 1 : 0;
  const jatahAman = isCurrent && daysLeft > 0 ? Math.max(totals.sisa, 0) / daysLeft : null;
  const elapsedDays = isCurrent ? dayOfMonth : totalDays;
  const avgPerDay = totals.expense / Math.max(elapsedDays, 1);
  const savingsRate = totals.income > 0 ? (totals.sisa / totals.income) * 100 : null;
  const byCat = expenseByCategory(txs, month);
  const topCategory = byCat[0];
  const monthExpenses = txs.filter((t) => t.type === "expense" && monthKeyOf(t.date) === month);
  const largest = monthExpenses.reduce<Tx | null>(
    (best, t) => (best === null || t.amount > best.amount ? t : best),
    null,
  );
  const keluarHariIni = txs
    .filter((t) => t.type === "expense" && t.date === today)
    .reduce((sum, t) => sum + t.amount, 0);
  const usage = budgetUsage(data.budgets, txs, month).slice(0, 3);
  const accountBalances = ACCOUNTS.map((account) => ({
    account,
    balance: txs
      .filter((t) => t.account === account)
      .reduce((sum, t) => sum + (t.type === "income" ? t.amount : -t.amount), 0),
  })).filter((a) => txs.some((t) => t.account === a.account));

  const contextLine =
    totals.income === 0 && totals.expense === 0
      ? `Tidak ada catatan di ${monthLabel(month)}.`
      : totals.income === 0
        ? `Belum ada pemasukan tercatat bulan ini, sudah keluar ${fmtRp(totals.expense)}.`
        : `Dari pemasukan ${fmtRp(totals.income)}, sudah keluar ${fmtRp(totals.expense)}.` +
          (isCurrent ? ` Sisa ${daysLeft} hari lagi bulan ini.` : "");

  return (
    <div className="pt-6">
      <p className="mb-4 text-lg font-bold tracking-tight">Halo, {profileName(data.profile)}</p>
      <DemoBanner data={data} token={token} setNotice={setNotice} />
      {/* 1. Panel saldo */}
      <section aria-label="Sisa uang bulan ini" className="rounded-[14px] bg-[var(--accent)] px-6 py-7 text-white sm:px-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="label-caps !text-white/70">
              Sisa {isCurrent ? "bulan ini" : monthLabel(month)}
            </p>
            <p className="num mt-1.5 text-5xl font-extrabold tracking-tight sm:text-6xl">
              {fmtRp(totals.sisa)}
            </p>
            <p className="mt-2.5 max-w-md leading-relaxed text-white/85">{contextLine}</p>
          </div>
          {jatahAman !== null ? (
            <div className="rounded-[12px] bg-white/10 px-4 py-3.5">
              <p className="label-caps !text-white/70">Jatah aman per hari</p>
              <p className="num mt-1 text-[28px] font-extrabold leading-none">{fmtRp(jatahAman)}</p>
              <p className="mt-1.5 max-w-44 text-xs leading-relaxed text-white/75">
                {totals.sisa < 0
                  ? "Pengeluaran sudah melewati pemasukan."
                  : `Sisa uang dibagi ${daysLeft} hari sampai akhir bulan.`}
              </p>
            </div>
          ) : null}
        </div>
      </section>

      {/* 2. Pemasukan vs pengeluaran */}
      <section aria-label="Pemasukan dan pengeluaran bulan ini" className="mt-5 grid grid-cols-2 gap-4">
        <div className="rounded-[14px] border border-[var(--border)] bg-[var(--surface)] px-5 py-4">
          <p className="label-caps">Pemasukan</p>
          <p className="num mt-1.5 text-2xl font-extrabold text-[var(--in)]">+{fmtRp(totals.income)}</p>
          <p className="mt-1 text-xs leading-relaxed text-[var(--faint)]">
            {changeSub(totals.income, prev.income, prevMonth)}
          </p>
        </div>
        <div className="rounded-[14px] border border-[var(--border)] bg-[var(--surface)] px-5 py-4">
          <p className="label-caps">Pengeluaran</p>
          <p className="num mt-1.5 text-2xl font-extrabold text-[var(--out)]">-{fmtRp(totals.expense)}</p>
          <p className="mt-1 text-xs leading-relaxed text-[var(--faint)]">
            {changeSub(totals.expense, prev.expense, prevMonth)}
          </p>
        </div>
      </section>

      <div className="grid gap-x-10 lg:grid-cols-2">
        {/* 3. Pengeluaran per kategori */}
        <section>
          <SectionHeading title="Pengeluaran per kategori" />
          <CategoryBreakdown byCat={byCat} totalExpense={totals.expense} />
        </section>

        {/* 4. Anggaran paling mendesak */}
        <section>
          <SectionHeading
            title="Anggaran paling mendesak"
            action={
              <button type="button" className={btnText} onClick={() => goTab("anggaran")}>
                Semua anggaran
              </button>
            }
          />
          {usage.length === 0 ? (
            <p className="py-4 text-[var(--dim)]">
              Belum ada anggaran.{" "}
              <button type="button" className={btnText} onClick={() => goTab("anggaran")}>
                Atur anggaran pertama
              </button>
            </p>
          ) : (
            usage.map((u) => {
              const status = budgetStatusText(u);
              return (
                <div key={u.budget.id} className="border-b border-[var(--border)] py-3.5">
                  <div className="flex items-center justify-between gap-4">
                    <p className="flex items-center gap-2.5 font-semibold">
                      <CategoryDot category={u.budget.category} />
                      {u.budget.category}
                    </p>
                    <p className="num text-sm text-[var(--dim)]">
                      {fmtRp(u.spent)} dari {fmtRp(u.budget.monthlyLimit)}
                    </p>
                  </div>
                  <div className="mt-2.5">
                    <ThinBar
                      pct={u.pct}
                      color={u.pct >= 100 ? OUT_COLOR : u.pct >= 80 ? "#d97706" : IN_COLOR}
                    />
                  </div>
                  <p className={`mt-1.5 text-sm ${status.className}`}>{status.text}</p>
                </div>
              );
            })
          )}

          {accountBalances.length > 0 ? (
            <>
              <SectionHeading title="Saldo tercatat per akun" />
              {accountBalances.map((a) => (
                <LedgerRow
                  key={a.account}
                  label={a.account}
                  value={fmtRp(a.balance)}
                  valueClass={a.balance < 0 ? "text-[var(--out)]" : ""}
                />
              ))}
              <p className="mt-2 text-xs leading-relaxed text-[var(--faint)]">
                Selisih semua pemasukan dan pengeluaran yang tercatat di akun itu. Catat
                saldo awal sebagai pemasukan kalau angkanya belum sama dengan isi dompetmu.
              </p>
            </>
          ) : null}
        </section>
      </div>

      {/* Angka pendukung */}
      <section>
        <SectionHeading title="Angka bulan ini" />
        <div className="grid gap-x-10 sm:grid-cols-2">
          <div>
            {isCurrent ? <LedgerRow label="Keluar hari ini" value={fmtRp(keluarHariIni)} /> : null}
            <LedgerRow
              label="Rata-rata pengeluaran per hari"
              value={fmtRp(avgPerDay)}
              sub={isCurrent ? `Dihitung dari ${elapsedDays} hari berjalan` : `Dihitung dari ${totalDays} hari`}
            />
          </div>
          <div>
            <LedgerRow
              label="Tingkat tabungan"
              value={savingsRate === null ? "Belum bisa dihitung" : `${Math.round(savingsRate)}%`}
              sub={savingsRate === null ? "Perlu pemasukan tercatat dulu" : "Bagian pemasukan yang masih tersisa"}
            />
            {largest ? (
              <LedgerRow
                label="Pengeluaran terbesar"
                value={fmtRp(largest.amount)}
                sub={`${largest.note || largest.category}, ${dateLabel(largest.date)}`}
              />
            ) : topCategory ? (
              <LedgerRow
                label="Kategori terbesar"
                value={`${topCategory.category} ${fmtRp(topCategory.total)}`}
              />
            ) : null}
          </div>
        </div>
      </section>

      {/* 5. Transaksi terakhir */}
      <section>
        <SectionHeading
          title="Transaksi terakhir"
          action={
            <button type="button" className={btnText} onClick={() => goTab("transaksi")}>
              Lihat semua
            </button>
          }
        />
        {txs.slice(0, 6).map((tx) => (
          <TxRow key={tx.id} tx={tx} onOpen={openTx} showDate />
        ))}
      </section>
    </div>
  );
}

// ---------- Transaksi ----------

function Transaksi({
  data,
  token,
  setNotice,
  openTx,
}: {
  data: State;
  token: string;
  setNotice: (s: string) => void;
  openTx: (tx: Tx) => void;
}) {
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | TxType>("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [accountFilter, setAccountFilter] = useState("all");
  const [monthFilter, setMonthFilter] = useState("all");

  const txs = data.transactions;
  const categories = useMemo(
    () => [...new Set([...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES, ...txs.map((t) => t.category)])],
    [txs],
  );
  const accounts = useMemo(() => [...new Set([...ACCOUNTS, ...txs.map((t) => t.account)])], [txs]);
  const months = useMemo(
    () => [...new Set(txs.map((t) => monthKeyOf(t.date)))].sort().reverse(),
    [txs],
  );

  const filtered = txs.filter((t) => {
    if (typeFilter !== "all" && t.type !== typeFilter) return false;
    if (categoryFilter !== "all" && t.category !== categoryFilter) return false;
    if (accountFilter !== "all" && t.account !== accountFilter) return false;
    if (monthFilter !== "all" && monthKeyOf(t.date) !== monthFilter) return false;
    if (query.trim()) {
      const hay = `${t.note} ${t.category} ${t.account}`.toLowerCase();
      if (!query.toLowerCase().split(/\s+/).every((word) => hay.includes(word))) return false;
    }
    return true;
  });

  const totalIn = filtered.filter((t) => t.type === "income").reduce((s, t) => s + t.amount, 0);
  const totalOut = filtered.filter((t) => t.type === "expense").reduce((s, t) => s + t.amount, 0);

  const groups = useMemo(() => {
    const map = new Map<string, Tx[]>();
    for (const t of filtered.slice(0, 400)) {
      const list = map.get(t.date) ?? [];
      list.push(t);
      map.set(t.date, list);
    }
    return [...map.entries()];
    // filtered is recomputed each render; grouping is cheap for personal data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [txs, query, typeFilter, categoryFilter, accountFilter, monthFilter]);

  const today = todayStr();
  const selectCls =
    "rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-sm text-[var(--text)]";

  return (
    <section className="pt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="text-[28px] font-extrabold tracking-tight">Transaksi</h1>
        <div className="flex gap-2">
          <button
            type="button"
            className={btnGhost}
            onClick={() => {
              downloadCsv("transaksi.csv", filtered);
              setNotice(`${filtered.length} transaksi diekspor ke CSV.`);
            }}
          >
            Ekspor CSV
          </button>
          <ImportButton token={token} setNotice={setNotice} />
        </div>
      </div>
      <p className="mt-1 text-sm text-[var(--dim)]">
        Ekspor mengikuti filter yang sedang aktif. Ketuk satu baris untuk mengubah atau menghapusnya.
      </p>

      <div className="mt-6 space-y-3">
        <Field label="Cari transaksi">
          <input
            type="search"
            aria-label="Cari transaksi"
            placeholder="Contoh: nasi ayam, Makan, E-wallet"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={inputCls}
          />
        </Field>
        <div className="flex flex-wrap gap-2">
          <div className="flex overflow-hidden rounded-[10px] border border-[var(--border)]" role="group" aria-label="Filter jenis">
            {(
              [
                ["all", "Semua"],
                ["expense", "Pengeluaran"],
                ["income", "Pemasukan"],
              ] as Array<["all" | TxType, string]>
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={typeFilter === value}
                onClick={() => setTypeFilter(value)}
                className={`px-3 py-2 text-sm font-medium ${
                  typeFilter === value
                    ? "bg-[var(--text)] text-[var(--bg)]"
                    : "bg-[var(--surface)] text-[var(--dim)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <label className="block"><span className="mb-1 block text-xs font-semibold text-[var(--dim)]">Bulan</span><select aria-label="Filter bulan" value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)} className={selectCls}>
            <option value="all">Semua bulan</option>
            {months.map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
          </select></label>
          <label className="block"><span className="mb-1 block text-xs font-semibold text-[var(--dim)]">Kategori</span><select aria-label="Filter kategori" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className={selectCls}>
            <option value="all">Semua kategori</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select></label>
          <label className="block"><span className="mb-1 block text-xs font-semibold text-[var(--dim)]">Akun</span><select aria-label="Filter akun" value={accountFilter} onChange={(e) => setAccountFilter(e.target.value)} className={selectCls}>
            <option value="all">Semua akun</option>
            {accounts.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select></label>
        </div>
      </div>

      <p className="num mt-5 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--dim)]">
        {filtered.length} transaksi. Masuk{" "}
        <span className="font-semibold text-[var(--accent)]">{fmtRp(totalIn)}</span>, keluar{" "}
        <span className="font-semibold text-[var(--out)]">{fmtRp(totalOut)}</span>, selisih{" "}
        <span className="font-semibold text-[var(--text)]">{fmtRp(totalIn - totalOut)}</span>.
      </p>

      {filtered.length === 0 ? (
        <p className="py-10 text-[var(--dim)]">
          {txs.length === 0
            ? "Belum ada transaksi. Catat yang pertama lewat tombol Catat."
            : "Tidak ada transaksi yang cocok dengan filter ini."}
        </p>
      ) : (
        groups.map(([date, list]) => {
          const net = list.reduce((s, t) => s + (t.type === "income" ? t.amount : -t.amount), 0);
          return (
            <div key={date} className="mt-6">
              <div className="flex items-baseline justify-between gap-4">
                <h2 className="label-caps !text-[12px]">{groupLabel(date, today)}</h2>
                <p className={`num text-sm font-semibold ${net < 0 ? "text-[var(--out)]" : "text-[var(--accent)]"}`}>
                  {net >= 0 ? "+" : "-"}
                  {fmtRp(Math.abs(net))}
                </p>
              </div>
              {list.map((tx) => (
                <TxRow key={tx.id} tx={tx} onOpen={openTx} />
              ))}
            </div>
          );
        })
      )}
      {filtered.length > 400 ? (
        <p className="mt-6 text-sm text-[var(--faint)]">
          Menampilkan 400 transaksi terbaru dari {filtered.length}. Persempit filter untuk melihat sisanya.
        </p>
      ) : null}
    </section>
  );
}

// ---------- Anggaran dan target tabungan ----------

function Anggaran({
  data,
  month,
  token,
  setNotice,
  goTab,
}: {
  data: State;
  month: string;
  token: string;
  setNotice: (s: string) => void;
  goTab: (tab: Tab) => void;
}) {
  const [budgetCategory, setBudgetCategory] = useState<string | null>(null);
  const [newCategory, setNewCategory] = useState("");
  const [newLimit, setNewLimit] = useState("");

  const txs = data.transactions;
  const usage = budgetUsage(data.budgets, txs, month);
  const totalLimit = usage.reduce((s, u) => s + u.budget.monthlyLimit, 0);
  const totalSpent = usage.reduce((s, u) => s + u.spent, 0);
  const spentByCat = new Map(expenseByCategory(txs, month).map((c) => [c.category, c.total]));
  const budgeted = new Set(data.budgets.map((b) => b.category));
  const unbudgeted = [...new Set([...EXPENSE_CATEGORIES, ...spentByCat.keys()])].filter(
    (c) => !budgeted.has(c),
  );

  const setBudgetMut = useMutate(
    (args: { category: string; monthlyLimit: number }) =>
      api.setBudget({ sessionToken: token, ...args }),
    { onError: (msg) => setNotice(msg) },
  );
  return (
    <section className="pt-6">
      <h1 className="text-[28px] font-extrabold tracking-tight">Anggaran {monthLabel(month)}</h1>
      <p className="mt-1 max-w-lg text-sm leading-relaxed text-[var(--dim)]">
        Batas pengeluaran per kategori dalam sebulan. Bar berubah kuning di 80% dan merah
        kalau sudah lewat batas.
      </p>

      {usage.length > 0 ? (
        <div className="mt-4">
          <LedgerRow label="Total anggaran" value={fmtRp(totalLimit)} />
          <LedgerRow
            label="Sudah terpakai"
            value={fmtRp(totalSpent)}
            sub={totalLimit > 0 ? `${Math.round((totalSpent / totalLimit) * 100)}% dari total anggaran` : undefined}
          />
          <LedgerRow
            label="Sisa anggaran"
            value={fmtRp(totalLimit - totalSpent)}
            valueClass={totalLimit - totalSpent < 0 ? "text-[var(--out)]" : ""}
          />
        </div>
      ) : (
        <p className="mt-4 text-[var(--dim)]">Belum ada anggaran. Atur batas untuk satu kategori di bawah.</p>
      )}

      <div className="mt-2">
        {usage.map((u) => {
          const status = budgetStatusText(u);
          return (
            <div key={u.budget.id} className="border-b border-[var(--border)] py-4">
              <div className="flex items-baseline justify-between gap-4">
                <p className="flex items-center gap-2.5 text-base font-semibold">
                  <CategoryDot category={u.budget.category} />
                  {u.budget.category}
                </p>
                <p className="num text-sm text-[var(--dim)]">
                  {fmtRp(u.spent)} dari {fmtRp(u.budget.monthlyLimit)}
                </p>
              </div>
              <div className="mt-2.5">
                <ThinBar pct={u.pct} color={u.pct >= 100 ? OUT_COLOR : u.pct >= 80 ? "#d97706" : IN_COLOR} />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-4">
                <p className={`text-sm ${status.className}`}>
                  {status.text} ({Math.round(u.pct)}%)
                </p>
                <button type="button" className={btnText} onClick={() => setBudgetCategory(u.budget.category)}>
                  Ubah batas
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {unbudgeted.length > 0 ? (
        <>
          <SectionHeading title="Kategori tanpa anggaran" />
          {unbudgeted.map((category) => (
            <div key={category} className="flex items-baseline justify-between gap-4 border-b border-[var(--border)] py-3">
              <div>
                <p className="font-medium">{category}</p>
                <p className="num mt-0.5 text-xs text-[var(--faint)]">
                  Keluar bulan ini {fmtRp(spentByCat.get(category) ?? 0)}
                </p>
              </div>
              <button type="button" className={btnText} onClick={() => setBudgetCategory(category)}>
                Atur anggaran
              </button>
            </div>
          ))}
        </>
      ) : null}

      <form
        className="mt-8 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const category = newCategory.trim();
          const limit = parseDigits(newLimit);
          if (!category || limit <= 0) {
            setNotice("Isi nama kategori dan batas anggarannya dulu.");
            return;
          }
          setBudgetMut.mutate(
            { category, monthlyLimit: limit },
            {
              onSuccess: () => {
                setNewCategory("");
                setNewLimit("");
                setNotice(`Anggaran ${category} diatur ${fmtRp(limit)} per bulan.`);
              },
            },
          );
        }}
      >
        <div className="min-w-44 flex-1">
          <Field label="Kategori anggaran baru">
            <input
              placeholder="Misalnya: Hobi"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              className={inputCls}
            />
          </Field>
        </div>
        <div className="min-w-44 flex-1">
          <Field label="Batas per bulan">
            <AmountInput digits={newLimit} onChange={setNewLimit} label="Batas anggaran kategori baru" />
          </Field>
        </div>
        <button type="submit" className={btnGhost} disabled={setBudgetMut.isPending}>
          Tambah
        </button>
      </form>

      <div className="mt-10 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] px-5 py-4">
        <div>
          <p className="font-bold">Target tabungan</p>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            {data.goals.length === 0
              ? "Belum ada target. Buat satu untuk dana darurat atau kebutuhan lain."
              : `${data.goals.length} target sedang berjalan.`}
          </p>
        </div>
        <button type="button" className={btnGhost} onClick={() => goTab("target")}>
          Buka target tabungan
        </button>
      </div>

      {budgetCategory !== null ? (
        <BudgetSheet
          category={budgetCategory}
          currentLimit={data.budgets.find((b) => b.category === budgetCategory)?.monthlyLimit ?? 0}
          token={token}
          setNotice={setNotice}
          onClose={() => setBudgetCategory(null)}
        />
      ) : null}
    </section>
  );
}


function TargetTabungan({
  data,
  token,
  setNotice,
}: {
  data: State;
  token: string;
  setNotice: (s: string) => void;
}) {
  const [goalSheet, setGoalSheet] = useState<{ goal: Goal | null } | null>(null);
  const [fundsGoal, setFundsGoal] = useState<Goal | null>(null);
  const [confirmDeleteGoal, setConfirmDeleteGoal] = useState<number | null>(null);
  const deleteGoalMut = useMutate((id: number) => api.deleteGoal({ sessionToken: token, id }), {
    onDone: () => {
      setConfirmDeleteGoal(null);
      setNotice("Target tabungan dihapus.");
    },
    onError: (msg) => setNotice(msg),
  });

  return (
    <section className="pt-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-extrabold tracking-tight">Target tabungan</h1>
          <p className="mt-1 max-w-lg text-sm leading-relaxed text-[var(--dim)]">
            Tujuan menabung dengan angka yang jelas. Tambahkan tabungan sedikit demi
            sedikit, bar-nya bergerak mengikuti uang yang terkumpul.
          </p>
        </div>
        <button type="button" className={btnPrimary} onClick={() => setGoalSheet({ goal: null })}>
          Target baru
        </button>
      </div>
      {data.goals.length === 0 ? (
        <p className="py-4 text-[var(--dim)]">
          Belum ada target. Buat satu, misalnya dana darurat atau laptop baru, lalu catat
          uang yang terkumpul sedikit demi sedikit.
        </p>
      ) : (
        data.goals.map((goal) => {
          const pct = goal.target > 0 ? (goal.saved / goal.target) * 100 : 0;
          const done = goal.saved >= goal.target;
          return (
            <div key={goal.id} className="border-b border-[var(--border)] py-4">
              <div className="flex items-baseline justify-between gap-4">
                <p className="text-base font-semibold">{goal.name}</p>
                <p className="num text-sm text-[var(--dim)]">
                  {fmtRp(goal.saved)} dari {fmtRp(goal.target)}
                </p>
              </div>
              <div className="mt-2.5">
                <ThinBar pct={pct} color={IN_COLOR} />
              </div>
              <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm text-[var(--dim)]">
                  {done ? "Target tercapai." : `${Math.round(pct)}% terkumpul, kurang ${fmtRp(goal.target - goal.saved)}.`}
                </p>
                <div className="flex gap-1">
                  <button type="button" className={btnText} onClick={() => setFundsGoal(goal)}>
                    Tambah tabungan
                  </button>
                  <button type="button" className={btnText} onClick={() => setGoalSheet({ goal })}>
                    Ubah
                  </button>
                  {confirmDeleteGoal === goal.id ? (
                    <button
                      type="button"
                      className="px-1 py-1 text-sm font-semibold text-[var(--out)]"
                      disabled={deleteGoalMut.isPending}
                      onClick={() => deleteGoalMut.mutate(goal.id)}
                    >
                      Yakin hapus?
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="px-1 py-1 text-sm font-medium text-[var(--out)]"
                      onClick={() => setConfirmDeleteGoal(goal.id)}
                    >
                      Hapus
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })
      )}

      {goalSheet !== null ? (
        <GoalSheet
          goal={goalSheet.goal}
          token={token}
          setNotice={setNotice}
          onClose={() => setGoalSheet(null)}
        />
      ) : null}
      {fundsGoal !== null ? (
        <FundsSheet goal={fundsGoal} token={token} setNotice={setNotice} onClose={() => setFundsGoal(null)} />
      ) : null}
    </section>
  );
}

function BudgetSheet({
  category,
  currentLimit,
  token,
  setNotice,
  onClose,
}: {
  category: string;
  currentLimit: number;
  token: string;
  setNotice: (s: string) => void;
  onClose: () => void;
}) {
  const [digits, setDigits] = useState(currentLimit > 0 ? String(currentLimit) : "");
  const [error, setError] = useState("");
  const mut = useMutate(
    (monthlyLimit: number) => api.setBudget({ sessionToken: token, category, monthlyLimit }),
    {
      onDone: (_res, monthlyLimit) => {
        setNotice(
          monthlyLimit === 0
            ? `Anggaran ${category} dihapus.`
            : `Anggaran ${category} diatur ${fmtRp(monthlyLimit)} per bulan.`,
        );
        onClose();
      },
      onError: setError,
    },
  );
  return (
    <Sheet title={`Anggaran ${category}`} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (parseDigits(digits) <= 0) {
            setError("Batas anggaran harus lebih dari Rp0.");
            return;
          }
          mut.mutate(parseDigits(digits));
        }}
      >
        <Field label="Batas pengeluaran per bulan">
          <AmountInput digits={digits} onChange={setDigits} autoFocus big label={`Batas anggaran ${category}`} />
        </Field>
        <div className="flex flex-wrap gap-2">
          {[200_000, 300_000, 500_000, 1_000_000].map((v) => (
            <button key={v} type="button" className={btnGhost} onClick={() => setDigits(String(v))}>
              {fmtRp(v)}
            </button>
          ))}
        </div>
        <ErrorBox message={error} />
        <button type="submit" className={`${btnPrimary} w-full py-3`} disabled={mut.isPending}>
          Simpan anggaran
        </button>
        {currentLimit > 0 ? (
          <button
            type="button"
            className="w-full py-2 text-sm font-medium text-[var(--out)]"
            disabled={mut.isPending}
            onClick={() => {
              setDigits("");
              mut.mutate(0);
            }}
          >
            Hapus anggaran kategori ini
          </button>
        ) : null}
      </form>
    </Sheet>
  );
}

function GoalSheet({
  goal,
  token,
  setNotice,
  onClose,
}: {
  goal: Goal | null;
  token: string;
  setNotice: (s: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(goal?.name ?? "");
  const [target, setTarget] = useState(goal ? String(goal.target) : "");
  const [saved, setSaved] = useState(goal ? String(goal.saved) : "");
  const [error, setError] = useState("");
  const mut = useMutate(
    async () => {
      const fields = { name: name.trim(), target: parseDigits(target), saved: parseDigits(saved) };
      return goal
        ? await api.updateGoal({ sessionToken: token, id: goal.id, ...fields })
        : await api.addGoal({ sessionToken: token, ...fields });
    },
    {
      onDone: () => {
        setNotice(goal ? "Target tabungan diubah." : "Target tabungan dibuat.");
        onClose();
      },
      onError: setError,
    },
  );
  return (
    <Sheet title={goal ? "Ubah target tabungan" : "Target tabungan baru"} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return setError("Nama target belum diisi.");
          if (parseDigits(target) <= 0) return setError("Target harus lebih dari Rp0.");
          mut.mutate(undefined);
        }}
      >
        <Field label="Nama target">
          <input
            placeholder="Misalnya: Dana darurat"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={inputCls}
            autoFocus
          />
        </Field>
        <Field label="Target terkumpul">
          <AmountInput digits={target} onChange={setTarget} label="Target tabungan" />
        </Field>
        <Field label="Sudah terkumpul">
          <AmountInput digits={saved} onChange={setSaved} label="Sudah terkumpul" />
        </Field>
        <ErrorBox message={error} />
        <button type="submit" className={`${btnPrimary} w-full py-3`} disabled={mut.isPending}>
          Simpan target
        </button>
      </form>
    </Sheet>
  );
}

function FundsSheet({
  goal,
  token,
  setNotice,
  onClose,
}: {
  goal: Goal;
  token: string;
  setNotice: (s: string) => void;
  onClose: () => void;
}) {
  const [digits, setDigits] = useState("");
  const [error, setError] = useState("");
  const mut = useMutate(
    (amount: number) =>
      api.updateGoal({
        sessionToken: token,
        id: goal.id,
        name: goal.name,
        target: goal.target,
        saved: goal.saved + amount,
      }),
    {
      onDone: () => {
        setNotice(`${fmtRp(parseDigits(digits))} ditambahkan ke ${goal.name}.`);
        onClose();
      },
      onError: setError,
    },
  );
  return (
    <Sheet title={`Tambah tabungan: ${goal.name}`} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (parseDigits(digits) <= 0) return setError("Nominal harus lebih dari Rp0.");
          mut.mutate(parseDigits(digits));
        }}
      >
        <p className="text-sm text-[var(--dim)]">
          Terkumpul sekarang {fmtRp(goal.saved)} dari {fmtRp(goal.target)}.
        </p>
        <Field label="Nominal yang ditabung">
          <AmountInput digits={digits} onChange={setDigits} autoFocus big label="Nominal tabungan" />
        </Field>
        <div className="flex flex-wrap gap-2">
          {[50_000, 100_000, 200_000, 500_000].map((v) => (
            <button key={v} type="button" className={btnGhost} onClick={() => setDigits(String(v))}>
              {fmtRp(v)}
            </button>
          ))}
        </div>
        <ErrorBox message={error} />
        <button type="submit" className={`${btnPrimary} w-full py-3`} disabled={mut.isPending}>
          Tambahkan
        </button>
      </form>
    </Sheet>
  );
}

// ---------- Laporan ----------

function ChartTooltip(props: {
  active?: boolean;
  label?: string;
  payload?: Array<{ name: string; value: number; color?: string; fill?: string }>;
}) {
  if (!props.active || !props.payload || props.payload.length === 0) return null;
  return (
    <div className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm shadow-none">
      {props.label ? <p className="mb-1 font-semibold">{props.label}</p> : null}
      {props.payload.map((p) => (
        <p key={p.name} className="num flex items-center gap-2">
          <span
            className="inline-block h-2.5 w-2.5 rounded-[2px]"
            style={{ background: p.color ?? p.fill ?? "#78716c" }}
          />
          {p.name}: <span className="font-semibold">{fmtRp(p.value)}</span>
        </p>
      ))}
    </div>
  );
}

function Laporan({
  data,
  month,
  goTab,
}: {
  data: State;
  month: string;
  goTab: (tab: Tab) => void;
}) {
  const txs = data.transactions;
  const totals = totalsForMonth(txs, month);
  const byCat = expenseByCategory(txs, month);
  const isCurrent = month === currentMonthKey();
  const elapsedDays = isCurrent ? Number(todayStr().slice(8, 10)) : daysInMonth(month);
  const savingsRate = totals.income > 0 ? (totals.sisa / totals.income) * 100 : null;
  const monthExpenses = txs.filter((t) => t.type === "expense" && monthKeyOf(t.date) === month);
  const largest = monthExpenses.reduce<Tx | null>(
    (best, t) => (best === null || t.amount > best.amount ? t : best),
    null,
  );
  const monthCount = txs.filter((t) => monthKeyOf(t.date) === month).length;

  const cashflow = Array.from({ length: 6 }, (_, i) => {
    const key = shiftMonth(month, i - 5);
    const t = totalsForMonth(txs, key);
    return { key, label: monthShortLabel(key), Pemasukan: t.income, Pengeluaran: t.expense };
  });
  const cashflowHasData = cashflow.some((c) => c.Pemasukan > 0 || c.Pengeluaran > 0);

  const daily = Array.from({ length: daysInMonth(month) }, (_, i) => {
    const day = i + 1;
    const date = `${month}-${String(day).padStart(2, "0")}`;
    const future = isCurrent && date > todayStr();
    return {
      day,
      label: String(day),
      Pengeluaran: future
        ? null
        : monthExpenses.filter((t) => t.date === date).reduce((s, t) => s + t.amount, 0),
    };
  });

  return (
    <section className="pt-6">
      <h1 className="text-[28px] font-extrabold tracking-tight">Laporan {monthLabel(month)}</h1>
      <p className="mt-1 max-w-lg text-sm leading-relaxed text-[var(--dim)]">
        Arus kas, kategori, dan tren harian dari catatanmu. Akun, keamanan, dan data
        ada di{" "}
        <button type="button" className={btnText} onClick={() => goTab("pengaturan")}>
          Pengaturan
        </button>
        .
      </p>

      <SectionHeading title="Arus kas 6 bulan terakhir" />
      {cashflowHasData ? (
        <>
          <div className="mb-2 flex gap-5 text-sm text-[var(--dim)]">
            <span className="flex items-center gap-2">
              <span className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: IN_COLOR }} />
              Pemasukan
            </span>
            <span className="flex items-center gap-2">
              <span className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: OUT_COLOR }} />
              Pengeluaran
            </span>
          </div>
          <div className="h-64 w-full" role="img" aria-label="Grafik batang pemasukan dan pengeluaran enam bulan terakhir">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={cashflow} margin={{ top: 8, right: 4, bottom: 0, left: 4 }} barGap={2}>
                <CartesianGrid vertical={false} stroke="currentColor" opacity={0.14} />
                <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} />
                <YAxis
                  tick={AXIS_TICK}
                  axisLine={false}
                  tickLine={false}
                  width={48}
                  domain={[0, "auto"]}
                  tickFormatter={(v: number) => fmtShort(v)}
                />
                <Tooltip content={<ChartTooltip />} cursor={{ opacity: 0.08 }} />
                <Bar dataKey="Pemasukan" fill={IN_COLOR} radius={[2, 2, 0, 0]} maxBarSize={26} />
                <Bar dataKey="Pengeluaran" fill={OUT_COLOR} radius={[2, 2, 0, 0]} maxBarSize={26} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-x-6 sm:grid-cols-6">
            {cashflow.map((c) => (
              <div key={c.key} className="border-t border-[var(--border)] py-2">
                <p className="font-mono text-xs text-[var(--faint)]">{monthLabel(c.key)}</p>
                <p className="num text-sm font-semibold">{fmtRp(c.Pemasukan - c.Pengeluaran)}</p>
              </div>
            ))}
          </div>
          <p className="mt-1 text-xs text-[var(--faint)]">Angka di bawah grafik adalah sisa tiap bulan.</p>
        </>
      ) : (
        <p className="py-6 text-[var(--dim)]">Belum ada data enam bulan terakhir untuk digambar.</p>
      )}

      <SectionHeading title={`Pengeluaran per kategori, ${monthLabel(month)}`} />
      <CategoryBreakdown byCat={byCat} totalExpense={totals.expense} />

      <SectionHeading title={`Pengeluaran harian, ${monthLabel(month)}`} />
      {totals.expense > 0 ? (
        <div className="h-52 w-full" role="img" aria-label="Grafik batang pengeluaran per hari dalam sebulan">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={daily} margin={{ top: 8, right: 4, bottom: 0, left: 4 }}>
              <CartesianGrid vertical={false} stroke="currentColor" opacity={0.14} />
              <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} interval={4} />
              <YAxis
                tick={AXIS_TICK}
                axisLine={false}
                tickLine={false}
                width={48}
                domain={[0, "auto"]}
                tickFormatter={(v: number) => fmtShort(v)}
              />
              <Tooltip
                content={<ChartTooltip />}
                cursor={{ opacity: 0.08 }}
                labelFormatter={(label: string) => `Tanggal ${label}`}
              />
              <Bar dataKey="Pengeluaran" fill={OUT_COLOR} radius={[2, 2, 0, 0]} maxBarSize={16} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="py-6 text-[var(--dim)]">Belum ada pengeluaran harian untuk digambar bulan ini.</p>
      )}

      <SectionHeading title="Angka bulan ini" />
      <LedgerRow label="Pemasukan" value={fmtRp(totals.income)} valueClass="text-[var(--accent)]" />
      <LedgerRow label="Pengeluaran" value={fmtRp(totals.expense)} valueClass="text-[var(--out)]" />
      <LedgerRow label="Sisa" value={fmtRp(totals.sisa)} valueClass={totals.sisa < 0 ? "text-[var(--out)]" : ""} />
      <LedgerRow
        label="Tingkat tabungan"
        value={savingsRate === null ? "Belum bisa dihitung" : `${Math.round(savingsRate)}%`}
      />
      <LedgerRow label="Rata-rata pengeluaran per hari" value={fmtRp(totals.expense / Math.max(elapsedDays, 1))} />
      {byCat[0] ? (
        <LedgerRow label="Kategori pengeluaran terbesar" value={`${byCat[0].category} ${fmtRp(byCat[0].total)}`} />
      ) : null}
      {largest ? (
        <LedgerRow
          label="Pengeluaran terbesar"
          value={fmtRp(largest.amount)}
          sub={`${largest.note || largest.category}, ${dateLabel(largest.date)}`}
        />
      ) : null}
      <LedgerRow label="Jumlah transaksi bulan ini" value={String(monthCount)} />

    </section>
  );
}

function Pengaturan({
  data,
  auth,
  setAuth,
  setNotice,
  onLogout,
}: {
  data: State;
  auth: AuthInfo;
  setAuth: (info: AuthInfo) => void;
  setNotice: (s: string) => void;
  onLogout: () => void;
}) {
  return (
    <section className="pt-6">
      <h1 className="text-[28px] font-extrabold tracking-tight">Pengaturan</h1>
      <p className="mt-1 max-w-lg text-sm leading-relaxed text-[var(--dim)]">
        Profil, keamanan, preferensi, dan data catatanmu.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar profile={data.profile} size={44} />
          <div className="min-w-0">
            <p className="truncate font-bold">{profileName(data.profile)}</p>
            <p className="truncate text-sm text-[var(--dim)]">
              {data.profile.username ? `@${data.profile.username}` : data.profile.email}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="min-h-11 shrink-0 rounded-[10px] border-2 border-[var(--accent)] bg-[var(--surface)] px-5 py-2.5 text-[15px] font-bold text-[var(--accent)] hover:bg-[var(--accent-soft)]"
        >
          Keluar
        </button>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-[var(--faint)]">
        Keluar mencabut sesi di server dan membersihkan data tampilan di perangkat ini.
        Catatanmu tetap tersimpan di akunmu.
      </p>
      <div className="mt-4">
        <DemoBanner data={data} token={auth.token} setNotice={setNotice} />
      </div>
      <ProfileSection data={data} auth={auth} setAuth={setAuth} setNotice={setNotice} />
      <SecuritySection auth={auth} setAuth={setAuth} setNotice={setNotice} onLogout={onLogout} />
      <PreferencesSection data={data} auth={auth} setAuth={setAuth} setNotice={setNotice} />
      <DataSection data={data} token={auth.token} setNotice={setNotice} onAccountDeleted={onLogout} />
    </section>
  );
}

// ---------- Akun dan keamanan ----------

function SecuritySection({
  auth,
  setAuth,
  setNotice,
  onLogout,
}: {
  auth: AuthInfo;
  setAuth: (info: AuthInfo) => void;
  setNotice: (s: string) => void;
  onLogout: () => void;
}) {
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");

  const [totpSetup, setTotpSetup] = useState<{ secret: string; otpauthUri: string; backupCodes: string[] } | null>(null);
  const [totpPassword, setTotpPassword] = useState("");
  const [showTotpPassword, setShowTotpPassword] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [totpError, setTotpError] = useState("");
  const [disablePassword, setDisablePassword] = useState("");
  const [showDisable, setShowDisable] = useState(false);

  const sessionsQuery = useQuery({
    queryKey: ["sessions", auth.token],
    queryFn: () => api.listSessions({ sessionToken: auth.token }),
    staleTime: 30_000,
  });
  const queryClient = useQueryClient();

  const changePasswordMut = useMutation({
    mutationFn: () =>
      api.changePassword({ sessionToken: auth.token, currentPassword, newPassword }),
    onSuccess: (res) => {
      setAuth({ token: res.token, email: res.email, username: res.username, displayName: res.displayName, avatarUrl: res.avatarUrl, theme: res.theme, totpEnabled: res.totpEnabled });
      setShowPasswordForm(false);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setNotice("Kata sandi diganti. Sesi di perangkat lain sudah dicabut.");
      void queryClient.invalidateQueries({ queryKey: ["sessions"] });
    },
    onError: (e) => setPasswordError(errMsg(e)),
  });

  const revokeMut = useMutation({
    mutationFn: (sessionId: string) => api.revokeSession({ sessionToken: auth.token, sessionId }),
    onSuccess: () => {
      setNotice("Sesi dicabut.");
      void queryClient.invalidateQueries({ queryKey: ["sessions"] });
    },
    onError: (e) => setNotice(errMsg(e)),
  });

  const revokeAllMut = useMutation({
    mutationFn: () => api.revokeAllSessions({ sessionToken: auth.token }),
    onSuccess: () => {
      setNotice("Semua sesi dicabut. Masuk lagi untuk melanjutkan.");
      onLogout();
    },
    onError: (e) => setNotice(errMsg(e)),
  });

  const setupTotpMut = useMutation({
    mutationFn: () => api.setupTotp({ sessionToken: auth.token, password: totpPassword }),
    onSuccess: (res) => {
      setTotpSetup(res);
      setTotpPassword("");
      setShowTotpPassword(false);
      setTotpError("");
    },
    onError: (e) => setTotpError(errMsg(e)),
  });

  const confirmTotpMut = useMutation({
    mutationFn: () =>
      api.confirmTotp({ sessionToken: auth.token, code: totpCode.trim(), backupCodes: totpSetup?.backupCodes ?? [] }),
    onSuccess: (res) => {
      setRecoveryCodes(res.recoveryCodes);
      setTotpSetup(null);
      setTotpCode("");
      setAuth({ ...auth, totpEnabled: true });
      setNotice("Verifikasi dua langkah aktif.");
    },
    onError: (e) => setTotpError(errMsg(e)),
  });

  const disableTotpMut = useMutation({
    mutationFn: () => api.disableTotp({ sessionToken: auth.token, password: disablePassword }),
    onSuccess: () => {
      setAuth({ ...auth, totpEnabled: false });
      setShowDisable(false);
      setDisablePassword("");
      setRecoveryCodes([]);
      setNotice("Verifikasi dua langkah dimatikan.");
    },
    onError: (e) => setTotpError(errMsg(e)),
  });

  const fmtWhen = (iso: string) =>
    new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));

  return (
    <>
      <SectionHeading title="Keamanan" />
      <LedgerRow
        label="Verifikasi dua langkah"
        value={auth.totpEnabled ? "Aktif" : "Belum aktif"}
        sub={
          auth.totpEnabled
            ? "Masuk butuh kode dari aplikasi autentikator."
            : "Tambahan kode 6 digit saat masuk, selain kata sandi."
        }
      />

      {recoveryCodes.length > 0 ? (
        <div className="mt-4 rounded-[12px] border border-[var(--border)] bg-[var(--panel)] px-4 py-3">
          <p className="font-semibold">Kode pemulihan</p>
          <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
            Simpan kode ini di tempat aman. Tiap kode hanya bisa dipakai sekali saat kamu
            kehilangan aplikasi autentikator, dan kode ini tidak akan ditampilkan lagi.
          </p>
          <ul className="num mt-3 grid grid-cols-2 gap-1 font-mono text-sm sm:grid-cols-4">
            {recoveryCodes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <button type="button" className={`${btnGhost} mt-3`} onClick={() => setRecoveryCodes([])}>
            Sudah saya simpan
          </button>
        </div>
      ) : null}

      {!auth.totpEnabled && !totpSetup && !showTotpPassword ? (
        <button type="button" className={`${btnGhost} mt-4`} onClick={() => setShowTotpPassword(true)}>
          Aktifkan verifikasi dua langkah
        </button>
      ) : null}
      {!auth.totpEnabled && !totpSetup && showTotpPassword ? (
        <form
          className="mt-4 space-y-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-4 py-4"
          onSubmit={(e) => {
            e.preventDefault();
            setupTotpMut.mutate();
          }}
        >
          <Field label="Kata sandi akun" hint="Diperlukan untuk membuat kunci verifikasi dua langkah.">
            <input
              type="password"
              autoComplete="current-password"
              aria-label="Kata sandi untuk mengaktifkan verifikasi dua langkah"
              value={totpPassword}
              onChange={(e) => setTotpPassword(e.target.value)}
              className={inputCls}
            />
          </Field>
          <ErrorBox message={totpError} />
          <div className="flex gap-2">
            <button type="submit" className={btnPrimary} disabled={setupTotpMut.isPending || !totpPassword}>
              Lanjut
            </button>
            <button type="button" className={btnGhost} onClick={() => setShowTotpPassword(false)}>
              Batal
            </button>
          </div>
        </form>
      ) : null}

      {totpSetup ? (
        <div className="mt-4 space-y-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-4 py-4">
          <p className="text-sm leading-relaxed text-[var(--dim)]">
            Masukkan kunci ini ke aplikasi autentikator (Google Authenticator, Aegis, atau
            sejenisnya) sebagai akun baru dengan jenis berbasis waktu, lalu isi kode 6 digit
            yang muncul untuk mengaktifkan.
          </p>
          <div>
            <p className="text-sm font-medium">Kunci rahasia</p>
            <p className="num mt-1 break-all font-mono text-base tracking-wider">{totpSetup.secret}</p>
          </div>
          <Field label="Atau pakai alamat penyiapan ini">
            <input readOnly aria-label="Alamat penyiapan TOTP" value={totpSetup.otpauthUri} className={`${inputCls} font-mono text-xs`} onFocus={(e) => e.target.select()} />
          </Field>
          <Field label="Kode dari aplikasi autentikator">
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              aria-label="Kode konfirmasi verifikasi dua langkah"
              placeholder="Contoh: 123456"
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              className={`${inputCls} num tracking-[0.3em]`}
            />
          </Field>
          <ErrorBox message={totpError} />
          <div className="flex gap-2">
            <button type="button" className={btnPrimary} disabled={confirmTotpMut.isPending} onClick={() => confirmTotpMut.mutate()}>
              Aktifkan
            </button>
            <button type="button" className={btnGhost} onClick={() => setTotpSetup(null)}>
              Batal
            </button>
          </div>
        </div>
      ) : null}

      {auth.totpEnabled && !showDisable ? (
        <button type="button" className={`${btnGhost} mt-4`} onClick={() => setShowDisable(true)}>
          Matikan verifikasi dua langkah
        </button>
      ) : null}
      {showDisable ? (
        <form
          className="mt-4 space-y-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-4 py-4"
          onSubmit={(e) => {
            e.preventDefault();
            disableTotpMut.mutate();
          }}
        >
          <Field label="Kata sandi akun">
            <input
              type="password"
              autoComplete="current-password"
              aria-label="Kata sandi untuk mematikan verifikasi dua langkah"
              value={disablePassword}
              onChange={(e) => setDisablePassword(e.target.value)}
              className={inputCls}
            />
          </Field>
          <ErrorBox message={totpError} />
          <div className="flex gap-2">
            <button type="submit" className={btnPrimary} disabled={disableTotpMut.isPending}>
              Matikan
            </button>
            <button type="button" className={btnGhost} onClick={() => setShowDisable(false)}>
              Batal
            </button>
          </div>
        </form>
      ) : null}

      <div className="mt-6">
        {!showPasswordForm ? (
          <button type="button" className={btnGhost} onClick={() => setShowPasswordForm(true)}>
            Ganti kata sandi
          </button>
        ) : (
          <form
            className="space-y-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-4 py-4"
            onSubmit={(e) => {
              e.preventDefault();
              setPasswordError("");
              if (newPassword.length < 10) return setPasswordError("Kata sandi baru minimal 10 karakter.");
              if (newPassword !== confirmPassword) return setPasswordError("Konfirmasi kata sandi baru tidak sama.");
              changePasswordMut.mutate();
            }}
          >
            <p className="text-sm text-[var(--dim)]">
              Mengganti kata sandi mencabut semua sesi lain. Sesi di halaman ini tetap berjalan
              dengan token baru.
            </p>
            <Field label="Kata sandi saat ini">
              <input
                type="password"
                autoComplete="current-password"
                aria-label="Kata sandi saat ini"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field label="Kata sandi baru" hint="Minimal 10 karakter.">
              <input
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field label="Ulangi kata sandi baru">
              <input
                type="password"
                autoComplete="new-password"
                aria-label="Ulangi kata sandi baru"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className={inputCls}
              />
            </Field>
            <ErrorBox message={passwordError} />
            <div className="flex gap-2">
              <button type="submit" className={btnPrimary} disabled={changePasswordMut.isPending}>
                Ganti kata sandi
              </button>
              <button type="button" className={btnGhost} onClick={() => setShowPasswordForm(false)}>
                Batal
              </button>
            </div>
          </form>
        )}
      </div>

      <SectionHeading title="Sesi aktif" />
      {sessionsQuery.isPending ? (
        <p className="py-3 text-sm text-[var(--dim)]">Memuat sesi...</p>
      ) : sessionsQuery.error ? (
        <p className="py-3 text-sm text-[var(--out)]">{errMsg(sessionsQuery.error)}</p>
      ) : (
        sessionsQuery.data.sessions.map((s) => (
          <div key={s.id} className="flex items-baseline justify-between gap-4 border-b border-[var(--border)] py-3">
            <div>
              <p className="font-medium">{s.current ? "Sesi ini" : "Sesi lain"}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-[var(--faint)]">
                Masuk {fmtWhen(s.createdAt)}. Terakhir aktif {fmtWhen(s.lastSeenAt)}. Berakhir{" "}
                {fmtWhen(s.expiresAt)}.
              </p>
            </div>
            {!s.current ? (
              <button
                type="button"
                className="shrink-0 px-1 py-1 text-sm font-medium text-[var(--out)]"
                disabled={revokeMut.isPending}
                onClick={() => revokeMut.mutate(s.id)}
              >
                Cabut
              </button>
            ) : null}
          </div>
        ))
      )}

      <div className="mt-6 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onLogout}
          className="min-h-11 rounded-[10px] border-2 border-[var(--accent)] bg-[var(--surface)] px-5 py-2.5 text-[15px] font-bold text-[var(--accent)] hover:bg-[var(--accent-soft)]"
        >
          Keluar
        </button>
        <button
          type="button"
          className={btnGhost}
          disabled={revokeAllMut.isPending}
          onClick={() => revokeAllMut.mutate(undefined)}
        >
          {revokeAllMut.isPending ? "Mencabut sesi..." : "Keluar dari semua perangkat"}
        </button>
      </div>
      <p className="mt-2 max-w-lg text-xs leading-relaxed text-[var(--faint)]">
        Keluar dari semua perangkat mencabut semua sesi aktif, termasuk sesi di
        perangkat ini. Kamu perlu masuk lagi setelahnya.
      </p>
    </>
  );
}

// ---------- Profil dan preferensi ----------

// Center-crops to a square and compresses to a small JPEG before upload,
// so profile photos stay light on phones and slow connections.
async function compressAvatar(file: File): Promise<{ dataBase64: string; mimeType: "image/jpeg" }> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx2d = canvas.getContext("2d");
  if (!ctx2d) throw new Error("Foto tidak bisa diproses di perangkat ini.");
  ctx2d.drawImage(
    bitmap,
    (bitmap.width - side) / 2,
    (bitmap.height - side) / 2,
    side,
    side,
    0,
    0,
    256,
    256,
  );
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.85),
  );
  if (!blob) throw new Error("Foto tidak bisa diproses di perangkat ini.");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return { dataBase64: bytesToBase64(bytes), mimeType: "image/jpeg" };
}

function ProfileSection({
  data,
  auth,
  setAuth,
  setNotice,
}: {
  data: State;
  auth: AuthInfo;
  setAuth: (info: AuthInfo) => void;
  setNotice: (s: string) => void;
}) {
  const profile = data.profile;
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [username, setUsername] = useState(profile.username ?? "");
  const [profileError, setProfileError] = useState("");
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [emailPassword, setEmailPassword] = useState("");
  const [emailError, setEmailError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDisplayName(profile.displayName);
    setUsername(profile.username ?? "");
  }, [profile.displayName, profile.username]);

  const applyProfile = (res: Profile) => setAuth({ ...auth, ...res });

  const saveProfileMut = useMutate(
    () =>
      api.updateProfile({
        sessionToken: auth.token,
        displayName: displayName.trim(),
        username: username.trim(),
      }),
    {
      onDone: (res) => {
        applyProfile(res);
        setProfileError("");
        setNotice("Profil disimpan.");
      },
      onError: (msg) => setProfileError(msg),
    },
  );

  const changeEmailMut = useMutate(
    () =>
      api.changeEmail({
        sessionToken: auth.token,
        newEmail: newEmail.trim(),
        password: emailPassword,
      }),
    {
      onDone: (res) => {
        applyProfile(res);
        setShowEmailForm(false);
        setNewEmail("");
        setEmailPassword("");
        setEmailError("");
        setNotice("Email akun diganti.");
      },
      onError: (msg) => setEmailError(msg),
    },
  );

  const avatarMut = useMutate(
    (payload: { dataBase64: string; mimeType: "image/jpeg" }) =>
      api.setAvatar({ sessionToken: auth.token, ...payload }),
    {
      onDone: (res) => {
        applyProfile(res);
        setNotice("Foto profil diganti.");
      },
      onError: (msg) => setNotice(msg),
    },
  );

  const deleteAvatarMut = useMutate(() => api.deleteAvatar({ sessionToken: auth.token }), {
    onDone: (res) => {
      applyProfile(res);
      setNotice("Foto profil dihapus. Avatar kembali ke inisial nama.");
    },
    onError: (msg) => setNotice(msg),
  });

  async function onPickPhoto(file: File) {
    if (!file.type.startsWith("image/")) {
      setNotice("File itu bukan gambar. Pilih foto JPG, PNG, atau WebP.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setNotice("Foto terlalu besar. Pilih foto di bawah 8 MB, nanti dikompres otomatis.");
      return;
    }
    try {
      const payload = await compressAvatar(file);
      avatarMut.mutate(payload);
    } catch {
      setNotice("Foto tidak bisa diproses. Coba foto lain.");
    }
  }

  return (
    <>
      <SectionHeading title="Profil" />
      <div className="flex flex-wrap items-center gap-4 py-2">
        <Avatar profile={profile} size={72} />
        <div className="min-w-0">
          <p className="truncate text-lg font-bold">{profileName(profile)}</p>
          <p className="truncate text-sm text-[var(--dim)]">
            {profile.username ? `@${profile.username}` : "Username belum diatur"} / {profile.email}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-label="Pilih foto profil"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void onPickPhoto(file);
              }}
            />
            <button
              type="button"
              className={btnGhost}
              disabled={avatarMut.isPending}
              onClick={() => fileRef.current?.click()}
            >
              {avatarMut.isPending ? "Mengunggah..." : profile.avatarUrl ? "Ganti foto" : "Unggah foto"}
            </button>
            {profile.avatarUrl ? (
              <button
                type="button"
                className={btnGhost}
                disabled={deleteAvatarMut.isPending}
                onClick={() => deleteAvatarMut.mutate(undefined)}
              >
                Hapus foto
              </button>
            ) : null}
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[var(--faint)]">
            Foto dipotong persegi dan dikompres di perangkatmu sebelum dikirim.
          </p>
        </div>
      </div>

      <form
        className="mt-4 grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!/^[a-zA-Z0-9._]{3,30}$/.test(username.trim())) {
            setProfileError("Username 3 sampai 30 karakter, hanya huruf, angka, titik, dan garis bawah.");
            return;
          }
          saveProfileMut.mutate(undefined);
        }}
      >
        <Field label="Nama tampilan">
          <input
            type="text"
            autoComplete="name"
            aria-label="Nama tampilan"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className={inputCls}
          />
        </Field>
        <Field label="Username" hint="Bisa dipakai untuk masuk, menggantikan email.">
          <input
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            aria-label="Username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className={inputCls}
          />
        </Field>
        <div className="sm:col-span-2">
          <ErrorBox message={profileError} />
          <button type="submit" className={`${btnPrimary} mt-1`} disabled={saveProfileMut.isPending}>
            {saveProfileMut.isPending ? "Menyimpan..." : "Simpan profil"}
          </button>
        </div>
      </form>

      <div className="mt-6 border-t border-[var(--border)] pt-4">
        <LedgerRow label="Email akun" value={profile.email} />
        {!showEmailForm ? (
          <button type="button" className={`${btnGhost} mt-3`} onClick={() => setShowEmailForm(true)}>
            Ganti email
          </button>
        ) : (
          <form
            className="mt-3 grid gap-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail.trim())) {
                setEmailError("Format email tidak valid.");
                return;
              }
              if (!emailPassword) {
                setEmailError("Isi kata sandi saat ini dulu.");
                return;
              }
              changeEmailMut.mutate(undefined);
            }}
          >
            <Field label="Email baru">
              <input
                type="email"
                autoComplete="email"
                aria-label="Email baru"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field label="Kata sandi saat ini">
              <input
                type="password"
                autoComplete="current-password"
                aria-label="Kata sandi saat ini untuk ganti email"
                value={emailPassword}
                onChange={(e) => setEmailPassword(e.target.value)}
                className={inputCls}
              />
            </Field>
            <div className="sm:col-span-2">
              <p className="mb-3 text-xs leading-relaxed text-[var(--faint)]">
                Verifikasi lewat email belum tersedia, jadi email baru langsung aktif.
                Pastikan alamatnya benar sebelum menyimpan.
              </p>
              <ErrorBox message={emailError} />
              <div className="mt-1 flex gap-2">
                <button type="submit" className={btnPrimary} disabled={changeEmailMut.isPending}>
                  {changeEmailMut.isPending ? "Menyimpan..." : "Simpan email baru"}
                </button>
                <button type="button" className={btnGhost} onClick={() => setShowEmailForm(false)}>
                  Batal
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </>
  );
}

function PreferencesSection({
  data,
  auth,
  setAuth,
  setNotice,
}: {
  data: State;
  auth: AuthInfo;
  setAuth: (info: AuthInfo) => void;
  setNotice: (s: string) => void;
}) {
  const [rememberedId, setRememberedId] = useState(() => readLocal(REMEMBER_ID_KEY));
  const themeMut = useMutate((theme: ThemePref) => api.setTheme({ sessionToken: auth.token, theme }), {
    onDone: (res) => {
      setAuth({ ...auth, ...res });
      applyTheme(res.theme);
      setNotice("Tema disimpan.");
    },
    onError: (msg) => setNotice(msg),
  });

  const themes: Array<{ id: ThemePref; label: string }> = [
    { id: "system", label: "Ikuti sistem" },
    { id: "light", label: "Terang" },
    { id: "dark", label: "Gelap" },
  ];

  return (
    <>
      <SectionHeading title="Preferensi" />
      <p className="text-sm font-medium">Tema tampilan</p>
      <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Tema tampilan">
        {themes.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={data.profile.theme === t.id}
            disabled={themeMut.isPending}
            onClick={() => themeMut.mutate(t.id)}
            className={`min-h-11 rounded-[10px] border px-4 py-2 text-sm font-semibold ${
              data.profile.theme === t.id
                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="mt-4">
        <LedgerRow label="Mata uang" value="Rupiah (Rp)" sub="Semua catatan memakai Rupiah." />
        <LedgerRow
          label="Email atau username teringat"
          value={rememberedId || "Tidak ada"}
          sub="Hanya nama masuk yang disimpan di perangkat ini. Kata sandi tidak pernah disimpan."
        />
      </div>
      {rememberedId ? (
        <button
          type="button"
          className={`${btnGhost} mt-3`}
          onClick={() => {
            writeLocal(REMEMBER_ID_KEY, null);
            setRememberedId("");
            setNotice("Nama masuk yang teringat di perangkat ini sudah dihapus.");
          }}
        >
          Lupakan nama masuk di perangkat ini
        </button>
      ) : null}
      <p className="mt-5 max-w-lg text-sm leading-relaxed text-[var(--dim)]">
        Pasang di layar utama HP: buka menu browser lalu pilih "Tambah ke layar utama"
        bila tersedia. Tampilannya menyesuaikan lebar HP, dan tombol Catat selalu dekat
        jempol.
      </p>
    </>
  );
}

// ---------- Data: ekspor, impor, contoh, hapus ----------

function DataSection({
  data,
  token,
  setNotice,
  onAccountDeleted,
}: {
  data: State;
  token: string;
  setNotice: (s: string) => void;
  onAccountDeleted: () => void;
}) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [showDeleteAccount, setShowDeleteAccount] = useState(false);
  const [deleteAccountPassword, setDeleteAccountPassword] = useState("");
  const [deleteAccountError, setDeleteAccountError] = useState("");
  const [confirmDeleteDemo, setConfirmDeleteDemo] = useState(false);
  const demoMut = useMutate(() => api.seedDemoData({ sessionToken: token }), {
    onDone: (res) =>
      setNotice(
        res.inserted > 0
          ? "Data contoh terisi. Hapus kapan saja, catatanmu tidak ikut terhapus."
          : "Data contoh sudah ada di akun ini.",
      ),
    onError: (msg) => setNotice(msg),
  });
  const clearMut = useMutate(() => api.clearAllData({ sessionToken: token }), {
    onDone: () => {
      setConfirmClear(false);
      setNotice("Semua transaksi, anggaran, dan target tabungan dihapus. Akunmu tetap ada.");
    },
    onError: (msg) => setNotice(msg),
  });
  const deleteAccountMut = useMutation({
    mutationFn: () => api.deleteAccount({ sessionToken: token, password: deleteAccountPassword }),
    onSuccess: () => {
      writeLocal(REMEMBER_ID_KEY, null);
      setNotice("Akun dan semua datanya sudah dihapus permanen.");
      onAccountDeleted();
    },
    onError: (e) => setDeleteAccountError(errMsg(e)),
  });
  const deleteDemoMut = useMutate(() => api.deleteDemoData({ sessionToken: token }), {
    onDone: () => {
      setConfirmDeleteDemo(false);
      setNotice("Data contoh dihapus. Transaksi, anggaran, dan targetmu tetap ada.");
    },
    onError: (msg) => setNotice(msg),
  });

  return (
    <>
      <SectionHeading title="Data" />
      <p className="max-w-lg text-sm leading-relaxed text-[var(--dim)]">
        Ekspor menghasilkan file CSV berisi semua transaksimu. Impor membaca CSV dengan kolom
        tanggal, jenis, kategori, akun, nominal, catatan. Jenis diisi pemasukan atau
        pengeluaran, tanggal format 2026-12-21 atau 21/12/2026, nominal boleh ditulis
        1500000 atau 1.500.000. Batas file 2 MB dan 2000 baris sekali impor.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          className={btnGhost}
          onClick={() => {
            downloadCsv("semua-transaksi.csv", data.transactions);
            setNotice(`${data.transactions.length} transaksi diekspor ke CSV.`);
          }}
        >
          Ekspor semua ke CSV
        </button>
        <ImportButton token={token} setNotice={setNotice} label="Impor dari CSV" />
        {!hasDemoData(data) ? (
          <button type="button" className={btnGhost} disabled={demoMut.isPending} onClick={() => demoMut.mutate(undefined)}>
            Isi data contoh
          </button>
        ) : null}
      </div>

      {hasDemoData(data) ? (
        <div className="mt-8 border-t border-[var(--border)] pt-5">
          <p className="font-semibold">Data contoh</p>
          <p className="mt-1 max-w-lg text-sm leading-relaxed text-[var(--dim)]">
            Menghapus data contoh hanya menghapus transaksi contoh dan target contoh.
            Transaksi, anggaran, dan target buatanmu tetap ada.
          </p>
          {!confirmDeleteDemo ? (
            <button
              type="button"
              className="mt-3 rounded-[10px] border border-[var(--warn)] px-3 py-2 text-sm font-medium text-[var(--warn)]"
              onClick={() => setConfirmDeleteDemo(true)}
            >
              Hapus data contoh
            </button>
          ) : (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">
                Hanya data contoh yang dihapus. Catatanmu tetap ada.
              </span>
              <button
                type="button"
                className="rounded-[10px] bg-[var(--warn)] px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-50"
                disabled={deleteDemoMut.isPending}
                onClick={() => deleteDemoMut.mutate(undefined)}
              >
                Ya, hapus data contoh
              </button>
              <button type="button" className={btnGhost} onClick={() => setConfirmDeleteDemo(false)}>
                Batal
              </button>
            </div>
          )}
        </div>
      ) : null}


      <div className="mt-8 border-t border-[var(--border)] pt-5">
        <p className="font-semibold">Hapus semua data</p>
        <p className="mt-1 max-w-lg text-sm leading-relaxed text-[var(--dim)]">
          Menghapus semua transaksi, anggaran, dan target tabungan di akun ini. Tidak bisa
          dibatalkan. Ekspor CSV dulu kalau masih perlu cadangannya.
        </p>
        {!confirmClear ? (
          <button
            type="button"
            className="mt-3 rounded-[10px] border border-[var(--out)] px-3 py-2 text-sm font-medium text-[var(--out)]"
            onClick={() => setConfirmClear(true)}
          >
            Hapus semua data
          </button>
        ) : (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">Yakin? Semua catatan di akun ini hilang.</span>
            <button
              type="button"
              className="rounded-[10px] bg-[var(--out)] px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-50"
              disabled={clearMut.isPending}
              onClick={() => clearMut.mutate(undefined)}
            >
              Ya, hapus semua
            </button>
            <button type="button" className={btnGhost} onClick={() => setConfirmClear(false)}>
              Batal
            </button>
          </div>
        )}
      </div>

      <div className="mt-8 border-t border-[var(--border)] pt-5">
        <p className="font-semibold">Hapus akun</p>
        <p className="mt-1 max-w-lg text-sm leading-relaxed text-[var(--dim)]">
          Menghapus akun ini permanen beserta semua transaksi, anggaran, target, foto
          profil, dan sesi. Tidak bisa dibatalkan. Ekspor CSV dulu kalau masih perlu
          cadangannya.
        </p>
        {!showDeleteAccount ? (
          <button
            type="button"
            className="mt-3 min-h-11 rounded-[10px] border border-[var(--out)] px-3 py-2 text-sm font-medium text-[var(--out)]"
            onClick={() => setShowDeleteAccount(true)}
          >
            Hapus akun
          </button>
        ) : (
          <form
            className="mt-3 max-w-md"
            onSubmit={(e) => {
              e.preventDefault();
              if (!deleteAccountPassword) {
                setDeleteAccountError("Isi kata sandi saat ini dulu.");
                return;
              }
              deleteAccountMut.mutate();
            }}
          >
            <Field label="Kata sandi saat ini" hint="Konfirmasi terakhir sebelum akun dihapus.">
              <input
                type="password"
                autoComplete="current-password"
                aria-label="Kata sandi saat ini untuk hapus akun"
                value={deleteAccountPassword}
                onChange={(e) => setDeleteAccountPassword(e.target.value)}
                className={inputCls}
              />
            </Field>
            <div className="mt-3">
              <ErrorBox message={deleteAccountError} />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="submit"
                className="min-h-11 rounded-[10px] bg-[var(--out)] px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-50"
                disabled={deleteAccountMut.isPending}
              >
                {deleteAccountMut.isPending ? "Menghapus..." : "Ya, hapus akun saya"}
              </button>
              <button type="button" className={btnGhost} onClick={() => setShowDeleteAccount(false)}>
                Batal
              </button>
            </div>
          </form>
        )}
      </div>
    </>
  );
}

// ---------- Form transaksi ----------

function TxSheet({
  tx,
  presetType,
  token,
  setNotice,
  onClose,
}: {
  tx: Tx | null;
  presetType: TxType;
  token: string;
  setNotice: (s: string) => void;
  onClose: () => void;
}) {
  const [type, setType] = useState<TxType>(tx?.type ?? presetType);
  const [digits, setDigits] = useState(tx ? String(tx.amount) : "");
  const [category, setCategory] = useState(tx?.category ?? (presetType === "income" ? "Uang saku" : "Makan"));
  const [customCategory, setCustomCategory] = useState("");
  const [useCustomCategory, setUseCustomCategory] = useState(false);
  const [account, setAccount] = useState(tx?.account ?? "E-wallet");
  const [date, setDate] = useState(tx?.date ?? todayStr());
  const [note, setNote] = useState(tx?.note ?? "");
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const baseCategories = type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const categories = baseCategories.includes(category) ? baseCategories : [category, ...baseCategories];
  const accounts = ACCOUNTS.includes(account) ? ACCOUNTS : [account, ...ACCOUNTS];

  const queryClient = useQueryClient();
  const currentFields = () => ({
    type,
    amount: parseDigits(digits),
    category: (useCustomCategory ? customCategory.trim() : category) || category,
    account,
    note: note.trim(),
    date,
  });
  const saveMut = useMutation({
    mutationFn: async () => {
      const fields = currentFields();
      return tx
        ? await api.updateTransaction({ sessionToken: token, id: tx.id, ...fields })
        : await api.addTransaction({ sessionToken: token, ...fields });
    },
    // Optimistic insert for new transactions so the balance updates at once;
    // rolled back on error and reconciled with the server on settle.
    onMutate: async () => {
      if (tx) return { previous: undefined as State | undefined };
      await queryClient.cancelQueries({ queryKey: ["state"] });
      const previous = queryClient.getQueryData<State>(["state"]);
      if (previous) {
        const fields = currentFields();
        const temp: Tx = { id: -Date.now(), ...fields, isDemo: false };
        const transactions = [temp, ...previous.transactions].sort(
          (a, b) => b.date.localeCompare(a.date) || b.id - a.id,
        );
        queryClient.setQueryData<State>(["state"], { ...previous, transactions });
      }
      return { previous };
    },
    onError: (e, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(["state"], context.previous);
      setError(errMsg(e));
    },
    onSuccess: () => {
      setNotice(
        tx
          ? "Transaksi diubah."
          : `${type === "income" ? "Pemasukan" : "Pengeluaran"} ${fmtRp(parseDigits(digits))} tercatat.`,
      );
      onClose();
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["state"] });
    },
  });

  const deleteMut = useMutate(
    () => api.deleteTransaction({ sessionToken: token, id: tx?.id ?? 0 }),
    {
      onDone: () => {
        setNotice("Transaksi dihapus.");
        onClose();
      },
      onError: setError,
    },
  );

  function switchType(next: TxType) {
    setType(next);
    const list = next === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
    if (!list.includes(category)) setCategory(list[0] ?? "Lainnya");
    setUseCustomCategory(false);
  }

  const chipCls = (active: boolean) =>
    `flex items-center justify-center gap-2 rounded-[10px] border px-3 py-2.5 text-sm font-medium ${
      active
        ? "border-[var(--text)] bg-[var(--text)] text-[var(--bg)]"
        : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"
    }`;

  return (
    <Sheet title={tx ? "Ubah transaksi" : "Catat transaksi"} onClose={onClose}>
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          setError("");
          if (parseDigits(digits) <= 0) return setError("Nominal harus lebih dari Rp0.");
          if (useCustomCategory && !customCategory.trim()) return setError("Nama kategori baru belum diisi.");
          if (!date) return setError("Tanggal belum diisi.");
          saveMut.mutate(undefined);
        }}
      >
        <div>
          <p className="mb-2 text-sm font-semibold">Jenis transaksi</p>
          <div className="grid grid-cols-2 overflow-hidden rounded-[12px] border border-[var(--border)]" role="group" aria-label="Jenis transaksi">
          {(
            [
              ["expense", "Pengeluaran"],
              ["income", "Pemasukan"],
            ] as Array<[TxType, string]>
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={type === value}
              onClick={() => switchType(value)}
              className={`py-3 text-[15px] font-bold ${
                type === value
                  ? value === "income"
                    ? "bg-[var(--accent)] text-[var(--on-accent)]"
                    : "bg-[var(--out)] text-white"
                  : "bg-[var(--surface)] text-[var(--dim)]"
              }`}
            >
              {label}
            </button>
          ))}
          </div>
        </div>

        <div>
          <label htmlFor="tx-nominal" className="mb-2 block text-sm font-semibold">
            Nominal
          </label>
          <AmountInput id="tx-nominal" digits={digits} onChange={setDigits} autoFocus big label="Nominal transaksi" />
          <div className="mt-2 flex flex-wrap gap-2">
            {[5_000, 10_000, 20_000, 50_000, 100_000].map((v) => (
              <button
                key={v}
                type="button"
                className={btnGhost}
                aria-label={`Tambah ${fmtRp(v)}`}
                onClick={() => setDigits(String(parseDigits(digits) + v))}
              >
                +{fmtShort(v)}
              </button>
            ))}
            {digits ? (
              <button type="button" className={btnGhost} onClick={() => setDigits("")}>
                Nolkan
              </button>
            ) : null}
          </div>
        </div>

        <div>
          <p className="mb-2 text-sm font-semibold">Kategori</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {categories.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={!useCustomCategory && category === c}
                className={chipCls(!useCustomCategory && category === c)}
                onClick={() => {
                  setCategory(c);
                  setUseCustomCategory(false);
                }}
              >
                <CategoryDot category={c} />
                {c}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={useCustomCategory}
              className={chipCls(useCustomCategory)}
              onClick={() => setUseCustomCategory(true)}
            >
              Kategori baru
            </button>
          </div>
          {useCustomCategory ? (
            <div className="mt-3">
              <Field label="Nama kategori baru">
                <input
                  aria-label="Nama kategori baru"
                  placeholder="Contoh: Hobi"
                  value={customCategory}
                  onChange={(e) => setCustomCategory(e.target.value)}
                  className={inputCls}
                  autoFocus
                />
              </Field>
            </div>
          ) : null}
        </div>

        <div>
          <p className="mb-2 text-sm font-semibold">Akun</p>
          <div className="flex flex-wrap gap-2">
            {accounts.map((a) => (
              <button
                key={a}
                type="button"
                aria-pressed={account === a}
                className={chipCls(account === a)}
                onClick={() => setAccount(a)}
              >
                {a}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Tanggal">
            <input
              type="date"
              aria-label="Tanggal transaksi"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={inputCls}
            />
          </Field>
          <Field label="Catatan">
            <input
              placeholder={type === "income" ? "Misalnya: kiriman bulanan" : "Misalnya: nasi ayam warteg"}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className={inputCls}
            />
          </Field>
        </div>

        <ErrorBox message={error} />
        <button type="submit" className={`${btnPrimary} w-full py-3 text-base`} disabled={saveMut.isPending}>
          {saveMut.isPending ? "Menyimpan..." : tx ? "Simpan perubahan" : "Catat"}
        </button>

        {tx ? (
          !confirmDelete ? (
            <button
              type="button"
              className="w-full py-2 text-sm font-medium text-[var(--out)]"
              onClick={() => setConfirmDelete(true)}
            >
              Hapus transaksi ini
            </button>
          ) : (
            <div className="flex items-center justify-center gap-2">
              <span className="text-sm">Yakin hapus?</span>
              <button
                type="button"
                className="rounded-[10px] bg-[var(--out)] px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-50"
                disabled={deleteMut.isPending}
                onClick={() => deleteMut.mutate(undefined)}
              >
                Ya, hapus
              </button>
              <button type="button" className={btnGhost} onClick={() => setConfirmDelete(false)}>
                Batal
              </button>
            </div>
          )
        ) : null}
      </form>
    </Sheet>
  );
}

// One-time prompt for accounts created before usernames existed.
function CompleteProfileSheet({
  auth,
  setAuth,
  setNotice,
  onSkip,
}: {
  auth: AuthInfo;
  setAuth: (info: AuthInfo) => void;
  setNotice: (s: string) => void;
  onSkip: () => void;
}) {
  const [displayName, setDisplayName] = useState(auth.displayName);
  const [username, setUsername] = useState("");
  const [error, setError] = useState("");
  const mut = useMutate(
    () =>
      api.updateProfile({
        sessionToken: auth.token,
        displayName: displayName.trim(),
        username: username.trim(),
      }),
    {
      onDone: (res) => {
        setAuth({ ...auth, ...res });
        setNotice(`Username @${res.username} tersimpan. Sekarang kamu bisa masuk memakai username itu.`);
        onSkip();
      },
      onError: (msg) => setError(msg),
    },
  );
  return (
    <Sheet title="Lengkapi profilmu" onClose={onSkip}>
      <p className="text-sm leading-relaxed text-[var(--dim)]">
        Akunmu dibuat sebelum ada username. Pilih username sekali ini supaya nanti bisa
        masuk memakai username, bukan hanya email. Catatanmu tidak berubah.
      </p>
      <form
        className="mt-4 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!/^[a-zA-Z0-9._]{3,30}$/.test(username.trim())) {
            setError("Username 3 sampai 30 karakter, hanya huruf, angka, titik, dan garis bawah.");
            return;
          }
          mut.mutate(undefined);
        }}
      >
        <Field label="Nama tampilan">
          <input
            type="text"
            autoComplete="name"
            aria-label="Nama tampilan"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className={inputCls}
          />
        </Field>
        <Field label="Username" hint="Unik, tidak peka huruf besar kecil.">
          <input
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            aria-label="Username"
            placeholder="Contoh: rafie.waldan"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className={inputCls}
          />
        </Field>
        <ErrorBox message={error} />
        <div className="flex gap-2">
          <button type="submit" className={`${btnPrimary} flex-1 py-3`} disabled={mut.isPending}>
            {mut.isPending ? "Menyimpan..." : "Simpan username"}
          </button>
          <button type="button" className={btnGhost} onClick={onSkip}>
            Nanti saja
          </button>
        </div>
      </form>
    </Sheet>
  );
}

// ---------- Kerangka aplikasi ----------

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "ringkasan", label: "Ringkasan" },
  { id: "transaksi", label: "Transaksi" },
  { id: "anggaran", label: "Anggaran" },
  { id: "laporan", label: "Laporan" },
  { id: "target", label: "Target" },
  { id: "pengaturan", label: "Pengaturan" },
];
const MOBILE_TABS_LEFT = TABS.slice(0, 2);
const MOBILE_TABS_RIGHT = TABS.slice(2, 4);

function MonthSwitcher({
  month,
  setMonth,
}: {
  month: string;
  setMonth: (m: string) => void;
}) {
  const isCurrentMonth = month >= currentMonthKey();
  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        aria-label="Bulan sebelumnya"
        className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-[var(--border)] bg-[var(--surface)] text-lg leading-none"
        onClick={() => setMonth(shiftMonth(month, -1))}
      >
        ‹
      </button>
      <span className="min-w-32 text-center text-sm font-bold">{monthLabel(month)}</span>
      <button
        type="button"
        aria-label="Bulan berikutnya"
        disabled={isCurrentMonth}
        className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-[var(--border)] bg-[var(--surface)] text-lg leading-none disabled:opacity-35"
        onClick={() => setMonth(shiftMonth(month, 1))}
      >
        ›
      </button>
      {!isCurrentMonth ? (
        <button type="button" className={btnText} onClick={() => setMonth(currentMonthKey())}>
          Bulan ini
        </button>
      ) : null}
    </div>
  );
}

export function App() {
  const [auth, setAuth] = useState<AuthInfo | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [tab, setTab] = useState<Tab>("ringkasan");
  const [month, setMonth] = useState(currentMonthKey());
  const [sheet, setSheet] = useState<{ tx: Tx | null; presetType: TxType } | null>(null);
  const [notice, setNotice] = useState("");
  const [profilePromptSkipped, setProfilePromptSkipped] = useState(false);
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);
  const queryClient = useQueryClient();

  useEffect(() => {
    let cancelled = false;
    api
      .getSessionProfile()
      .then((profile) => {
        if (!cancelled && profile) {
          applyTheme(profile.theme);
          setAuth({
            token: profile.token,
            email: profile.email,
            username: profile.username,
            displayName: profile.displayName,
            avatarUrl: profile.avatarUrl,
            theme: profile.theme,
            totpEnabled: profile.totpEnabled,
          });
        }
      })
      .finally(() => {
        if (!cancelled) setCheckingSession(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const saved = readLocal(THEME_KEY);
    if (saved === "light" || saved === "dark" || saved === "system") {
      document.documentElement.dataset.theme = saved;
    }
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 7000);
    return () => clearTimeout(t);
  }, [notice]);

  const stateQuery = useQuery({
    queryKey: ["state"],
    queryFn: () => api.getState({ sessionToken: auth?.token ?? "" }),
    enabled: auth !== null,
    // In-memory cache only (never localStorage for financial data). Tab
    // switches reuse it instantly; it revalidates in the background and is
    // invalidated immediately after every mutation.
    staleTime: 15_000,
  });

  useEffect(() => {
    if (stateQuery.data?.profile.theme) applyTheme(stateQuery.data.profile.theme);
  }, [stateQuery.data?.profile.theme]);

  useEffect(() => {
    if (stateQuery.error && errMsg(stateQuery.error).includes("Sesi tidak berlaku")) {
      setAuth(null);
      setTab("ringkasan");
      setNotice("Sesi berakhir. Masuk lagi untuk melanjutkan. Catatanmu tetap tersimpan di akunmu.");
      queryClient.clear();
    }
  }, [stateQuery.error, queryClient]);

  async function logout() {
    if (auth) {
      await api.logout({ sessionToken: auth.token }).catch(() => undefined);
    }
    setAuth(null);
    setTab("ringkasan");
    queryClient.clear();
    setNotice("Sudah keluar. Sesi di server sudah dicabut.");
  }

  if (!auth && checkingSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] text-[var(--dim)]">
        Memuat Chapy Money...
      </div>
    );
  }

  if (!auth) {
    return (
      <AuthPage
        notice={notice}
        onAuth={(info) => {
          queryClient.clear();
          setAuth(info);
          setNotice("");
          setMonth(currentMonthKey());
        }}
      />
    );
  }

  const prefetchLaporan = () => {
    void queryClient.prefetchQuery({
      queryKey: ["sessions", auth.token],
      queryFn: () => api.listSessions({ sessionToken: auth.token }),
      staleTime: 30_000,
    });
  };

  const profile: Profile = stateQuery.data?.profile ?? auth;
  const openNew = (type: TxType) => setSheet({ tx: null, presetType: type });
  const openTx = (tx: Tx) => setSheet({ tx, presetType: tx.type });

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      {/* Sidebar desktop */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r border-[var(--border)] bg-[var(--surface)] px-4 py-6 md:flex">
        <p className="flex items-center gap-2.5 px-2 text-lg font-extrabold tracking-tight">
          <img src="/chapy-logo.png" alt="Chapy Money" className="h-9 w-9 shrink-0 rounded-[10px] border border-[var(--border)] object-cover" />
          <span>
            Chapy Money
          </span>
        </p>
        <p className="mt-1 px-2 text-xs text-[var(--faint)]">catatan uang pribadi</p>

        <button
          type="button"
          className={`${btnPrimary} mt-6 flex w-full items-center justify-center gap-2 py-3 text-[15px]`}
          onClick={() => openNew("expense")}
        >
          <Icon name="plus" size={18} />
          Catat transaksi
        </button>

        <nav aria-label="Bagian utama" className="mt-6 space-y-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-current={tab === t.id ? "page" : undefined}
              onClick={() => setTab(t.id)}
              onMouseEnter={t.id === "pengaturan" ? prefetchLaporan : undefined}
              onFocus={t.id === "pengaturan" ? prefetchLaporan : undefined}
              className={`flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-[15px] font-semibold ${
                tab === t.id
                  ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "text-[var(--dim)] hover:bg-[var(--panel)] hover:text-[var(--text)]"
              }`}
            >
              <Icon name={t.id} size={20} />
              {t.label}
            </button>
          ))}
        </nav>

        <div className="mt-auto border-t border-[var(--border)] pt-4">
          <button
            type="button"
            onClick={() => setTab("pengaturan")}
            className="flex w-full items-center gap-3 rounded-[10px] px-2 py-2 text-left hover:bg-[var(--panel)]"
            aria-label="Buka profil dan pengaturan"
          >
            <Avatar profile={profile} size={38} />
            <span className="min-w-0">
              <span className="block truncate text-sm font-bold">{profileName(profile)}</span>
              <span className="block truncate text-xs text-[var(--faint)]">
                {profile.username ? `@${profile.username}` : profile.email}
              </span>
            </span>
          </button>
          <button
            type="button"
            className="mt-2 flex min-h-11 w-full items-center justify-center rounded-[10px] border-2 border-[var(--accent)] px-3 py-2 text-sm font-bold text-[var(--accent)] hover:bg-[var(--accent-soft)]"
            onClick={() => void logout()}
          >
            Keluar
          </button>
        </div>
      </aside>

      {/* Header HP */}
      <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--bg)] pt-[env(safe-area-inset-top)] md:hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2">
            <img src="/chapy-logo.png" alt="Chapy Money" className="h-8 w-8 shrink-0 rounded-[9px] border border-[var(--border)] object-cover" />
            <div className="leading-tight">
              <p className="font-extrabold tracking-tight">
                Chapy Money
              </p>
              <p className="text-[11px] text-[var(--faint)]">catatan uang pribadi</p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <div className="relative">
              <button
                type="button"
                aria-label="Menu akun"
                aria-haspopup="menu"
                aria-expanded={avatarMenuOpen}
                onClick={() => setAvatarMenuOpen((v) => !v)}
                className="flex h-11 w-11 items-center justify-center rounded-full"
              >
                <Avatar profile={profile} size={34} />
              </button>
              {avatarMenuOpen ? (
                <>
                  <button
                    type="button"
                    aria-label="Tutup menu akun"
                    className="fixed inset-0 z-40 h-full w-full cursor-default"
                    onClick={() => setAvatarMenuOpen(false)}
                  />
                  <div
                    role="menu"
                    aria-label="Menu akun"
                    className="absolute right-0 top-12 z-50 w-60 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-2 shadow-[0_8px_24px_rgba(23,33,27,0.16)]"
                  >
                    <div className="px-2.5 pb-2 pt-1.5">
                      <p className="truncate text-sm font-bold">{profileName(profile)}</p>
                      <p className="truncate text-xs text-[var(--dim)]">
                        {profile.username ? `@${profile.username}` : profile.email}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      className="flex min-h-11 w-full items-center rounded-[8px] px-2.5 text-left text-[15px] font-medium hover:bg-[var(--panel)]"
                      onClick={() => {
                        setAvatarMenuOpen(false);
                        setTab("pengaturan");
                      }}
                    >
                      Profil dan pengaturan
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="mt-1 flex min-h-11 w-full items-center justify-center rounded-[8px] border-2 border-[var(--accent)] px-2.5 text-[15px] font-bold text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                      onClick={() => {
                        setAvatarMenuOpen(false);
                        void logout();
                      }}
                    >
                      Keluar
                    </button>
                  </div>
                </>
              ) : null}
            </div>
            <button
              type="button"
              aria-label="Target tabungan"
              aria-current={tab === "target" ? "page" : undefined}
              onClick={() => setTab("target")}
              className={`flex h-11 w-11 items-center justify-center rounded-[10px] ${
                tab === "target" ? "bg-[var(--accent-soft)] text-[var(--accent)]" : "text-[var(--dim)]"
              }`}
            >
              <Icon name="target" size={20} />
            </button>
            <button
              type="button"
              aria-label="Pengaturan"
              aria-current={tab === "pengaturan" ? "page" : undefined}
              onClick={() => setTab("pengaturan")}
              className={`flex h-11 w-11 items-center justify-center rounded-[10px] ${
                tab === "pengaturan" ? "bg-[var(--accent-soft)] text-[var(--accent)]" : "text-[var(--dim)]"
              }`}
            >
              <Icon name="pengaturan" size={20} />
            </button>
          </div>
        </div>
      </header>

      <div className="md:pl-60">
        <main className="mx-auto w-full max-w-[1120px] px-4 pb-32 sm:px-6 md:pb-16">
          <div className="flex items-center justify-between gap-3 pt-5">
            <p className="label-caps !text-[12px]">
              {TABS.find((t) => t.id === tab)?.label}
            </p>
            <MonthSwitcher month={month} setMonth={setMonth} />
          </div>

          {stateQuery.isPending ? (
            <p className="py-16 text-[var(--dim)]">Memuat catatanmu...</p>
          ) : stateQuery.error ? (
            <div className="py-16">
              <p className="font-bold">Catatan gagal dimuat.</p>
              <p className="mt-1 text-sm text-[var(--dim)]">{errMsg(stateQuery.error)}</p>
              <button type="button" className={`${btnGhost} mt-4`} onClick={() => void stateQuery.refetch()}>
                Coba lagi
              </button>
            </div>
          ) : tab === "ringkasan" ? (
            <Ringkasan
              data={stateQuery.data}
              month={month}
              token={auth.token}
              setNotice={setNotice}
              openTx={openTx}
              openNew={openNew}
              goTab={setTab}
            />
          ) : tab === "transaksi" ? (
            <Transaksi data={stateQuery.data} token={auth.token} setNotice={setNotice} openTx={openTx} />
          ) : tab === "anggaran" ? (
            <Anggaran
              data={stateQuery.data}
              month={month}
              token={auth.token}
              setNotice={setNotice}
              goTab={setTab}
            />
          ) : tab === "laporan" ? (
            <Laporan data={stateQuery.data} month={month} goTab={setTab} />
          ) : tab === "target" ? (
            <TargetTabungan data={stateQuery.data} token={auth.token} setNotice={setNotice} />
          ) : (
            <Pengaturan
              data={stateQuery.data}
              auth={auth}
              setAuth={setAuth}
              setNotice={setNotice}
              onLogout={() => void logout()}
            />
          )}
        </main>
      </div>

      {/* Navigasi bawah HP, selalu terlihat dan menghormati safe-area. */}
      <nav
        aria-label="Bagian utama"
        className="fixed inset-x-0 bottom-0 pb-[env(safe-area-inset-bottom)] z-40 border-t border-[var(--border)] bg-[var(--surface)] shadow-[0_-4px_16px_rgba(23,33,27,0.08)] md:hidden"
      >
        <div className="grid grid-cols-5 items-stretch px-1">
          {MOBILE_TABS_LEFT.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-current={tab === t.id ? "page" : undefined}
              onClick={() => setTab(t.id)}
              className={`relative flex min-h-16 flex-col items-center justify-center gap-1 px-1 py-2 text-[11px] font-semibold leading-tight ${
                tab === t.id ? "text-[var(--accent)]" : "text-[var(--dim)]"
              }`}
            >
              {tab === t.id ? (
                <span aria-hidden="true" className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-[var(--accent)]" />
              ) : null}
              <Icon name={t.id} size={22} />
              {t.label}
            </button>
          ))}
          <button
            type="button"
            aria-label="Catat transaksi"
            onClick={() => openNew("expense")}
            className="flex min-h-16 flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-bold leading-tight text-[var(--accent)]"
          >
            <span className="flex h-11 w-11 -translate-y-2 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow-[0_6px_16px_rgba(20,83,45,0.35)] ring-4 ring-[var(--surface)]">
              <Icon name="plus" size={24} />
            </span>
            <span className="-mt-2">Catat</span>
          </button>
          {MOBILE_TABS_RIGHT.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-current={tab === t.id ? "page" : undefined}
              onClick={() => setTab(t.id)}
              className={`relative flex min-h-16 flex-col items-center justify-center gap-1 px-1 py-2 text-[11px] font-semibold leading-tight ${
                tab === t.id ? "text-[var(--accent)]" : "text-[var(--dim)]"
              }`}
            >
              {tab === t.id ? (
                <span aria-hidden="true" className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-[var(--accent)]" />
              ) : null}
              <Icon name={t.id} size={22} />
              {t.label}
            </button>
          ))}
        </div>
      </nav>

      {notice ? (
        <div
          role="status"
          className="fixed inset-x-4 bottom-40 z-50 mx-auto max-w-md rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm shadow-[0_4px_16px_rgba(0,0,0,0.14)] md:bottom-6"
        >
          {notice}
        </div>
      ) : null}

      {stateQuery.data && !stateQuery.data.profile.username && !profilePromptSkipped ? (
        <CompleteProfileSheet
          auth={auth}
          setAuth={setAuth}
          setNotice={setNotice}
          onSkip={() => setProfilePromptSkipped(true)}
        />
      ) : null}

      {sheet ? (
        <TxSheet
          key={sheet.tx ? `tx-${sheet.tx.id}` : `new-${sheet.presetType}`}
          tx={sheet.tx}
          presetType={sheet.presetType}
          token={auth.token}
          setNotice={setNotice}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </div>
  );
}
