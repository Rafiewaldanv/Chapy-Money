// Shared constants and pure helpers for the tracker. Every number shown in
// the interface is computed here or in App from the stored rows.

export type TxType = "income" | "expense";

export interface Tx {
  id: number;
  type: TxType;
  amount: number;
  category: string;
  account: string;
  note: string;
  date: string; // YYYY-MM-DD
  isDemo: boolean; // true only for server-seeded example rows
}

export interface Budget {
  id: number;
  category: string;
  monthlyLimit: number;
}

export interface Goal {
  id: number;
  name: string;
  target: number;
  saved: number;
  isDemo: boolean;
}

export const EXPENSE_CATEGORIES = [
  "Makan",
  "Transportasi",
  "Kos dan tagihan",
  "Kuliah",
  "Belanja",
  "Hiburan",
  "Kesehatan",
  "Kirim orang tua",
  "Lainnya",
];

export const INCOME_CATEGORIES = ["Uang saku", "Freelance", "Beasiswa", "Lainnya"];

export const ACCOUNTS = ["Tunai", "Rekening bank", "E-wallet"];

// One muted, adult color per category, used consistently in the breakdown
// bar, transaction dots, and the category picker. No neon, no gradient.
export const CATEGORY_COLORS: Record<string, string> = {
  Makan: "#c05621",
  Transportasi: "#2b6cb0",
  "Kos dan tagihan": "#6b46c1",
  Kuliah: "#2c7a7b",
  Belanja: "#b83280",
  Hiburan: "#975a16",
  Kesehatan: "#276749",
  "Kirim orang tua": "#4a5568",
  "Uang saku": "#15803d",
  Freelance: "#2b6cb0",
  Beasiswa: "#6b46c1",
  Lainnya: "#718096",
};
const FALLBACK_COLORS = ["#2c7a7b", "#975a16", "#4a5568", "#b83280", "#276749", "#2b6cb0"];
export function categoryColor(category: string, index: number): string {
  return CATEGORY_COLORS[category] ?? FALLBACK_COLORS[index % FALLBACK_COLORS.length] ?? "#718096";
}

// ---------- Rupiah formatting ----------

const grouper = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });

export function fmtRp(n: number): string {
  const rounded = Math.round(n);
  return rounded < 0 ? `-Rp${grouper.format(-rounded)}` : `Rp${grouper.format(rounded)}`;
}

export function fmtSigned(n: number, type: TxType): string {
  return type === "income" ? `+${fmtRp(n)}` : `-${fmtRp(n)}`;
}

// Short form for chart axes: Rp1,5jt / Rp250rb.
export function fmtShort(n: number): string {
  const abs = Math.abs(n);
  const trim = (v: number) => {
    const s = v.toFixed(1).replace(".", ",");
    return s.endsWith(",0") ? s.slice(0, -2) : s;
  };
  if (abs >= 1_000_000) return `${trim(n / 1_000_000)}jt`;
  if (abs >= 1_000) return `${trim(n / 1_000)}rb`;
  return String(Math.round(n));
}

// Amount input: keep digits only, display with thousand separators.
export function digitsOnly(s: string): string {
  return s.replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, 12);
}
export function formatDigits(digits: string): string {
  if (!digits) return "";
  return grouper.format(Number(digits));
}
export function parseDigits(digits: string): number {
  return digits ? Number(digits) : 0;
}

// ---------- Dates and months ----------

export const MONTH_NAMES = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const DAY_NAMES = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];

const pad = (n: number) => String(n).padStart(2, "0");

export function todayStr(now = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
export function monthKeyOf(date: string): string {
  return date.slice(0, 7);
}
export function currentMonthKey(now = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
}
export function shiftMonth(key: string, delta: number): string {
  const [y = 1970, m = 1] = key.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}
export function monthLabel(key: string): string {
  const [y = 1970, m = 1] = key.split("-").map(Number);
  return `${MONTH_NAMES[m - 1] ?? ""} ${y}`;
}
export function monthShortLabel(key: string): string {
  const [y = 1970, m = 1] = key.split("-").map(Number);
  const short = MONTH_SHORT[m - 1] ?? "";
  return m === 1 ? `${short} ${String(y).slice(2)}` : short;
}
export function daysInMonth(key: string): number {
  const [y = 1970, m = 1] = key.split("-").map(Number);
  return new Date(y, m, 0).getDate();
}
export function dateLabel(date: string): string {
  const d = new Date(`${date}T00:00:00`);
  return `${DAY_NAMES[d.getDay()] ?? ""}, ${d.getDate()} ${MONTH_NAMES[d.getMonth()] ?? ""} ${d.getFullYear()}`;
}
export function groupLabel(date: string, today: string): string {
  if (date === today) return "Hari ini";
  const t = new Date(`${today}T00:00:00`);
  t.setDate(t.getDate() - 1);
  if (date === todayStr(t)) return "Kemarin";
  return dateLabel(date);
}

// ---------- Aggregation ----------

export interface MonthTotals {
  income: number;
  expense: number;
  sisa: number;
}

export function totalsForMonth(txs: Tx[], key: string): MonthTotals {
  let income = 0;
  let expense = 0;
  for (const t of txs) {
    if (monthKeyOf(t.date) !== key) continue;
    if (t.type === "income") income += t.amount;
    else expense += t.amount;
  }
  return { income, expense, sisa: income - expense };
}

export function expenseByCategory(txs: Tx[], key: string): Array<{ category: string; total: number }> {
  const map = new Map<string, number>();
  for (const t of txs) {
    if (t.type !== "expense" || monthKeyOf(t.date) !== key) continue;
    map.set(t.category, (map.get(t.category) ?? 0) + t.amount);
  }
  return [...map.entries()]
    .map(([category, total]) => ({ category, total }))
    .sort((a, b) => b.total - a.total);
}

export function pctChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return ((current - previous) / previous) * 100;
}

export function fmtPct(p: number): string {
  const abs = Math.abs(p);
  const s = abs >= 100 ? String(Math.round(abs)) : abs.toFixed(1).replace(".", ",").replace(/,0$/, "");
  return `${p > 0 ? "+" : p < 0 ? "-" : ""}${s}%`;
}

// ---------- CSV ----------

export interface ImportRow {
  type: TxType;
  amount: number;
  category: string;
  account: string;
  note: string;
  date: string;
}

const CSV_HEADER = "tanggal,jenis,kategori,akun,nominal,catatan";

export function transactionsToCsv(txs: Tx[]): string {
  // Cells starting with =, +, -, @, tab, or CR can be executed as formulas
  // by spreadsheet apps (CSV injection). Prefix those with a single quote
  // so they open as plain text.
  const esc = (s: string) => {
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const lines = txs.map((t) =>
    [
      t.date,
      t.type === "income" ? "pemasukan" : "pengeluaran",
      esc(t.category),
      esc(t.account),
      String(t.amount),
      esc(t.note),
    ].join(","),
  );
  return [CSV_HEADER, ...lines].join("\n");
}

// Splits one CSV line honoring double-quoted fields.
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i] ?? "";
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

function parseImportDate(raw: string): string | null {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (m) {
    const [, d = "", mo = "", y = ""] = m;
    return `${y}-${pad(Number(mo))}-${pad(Number(d))}`;
  }
  return null;
}

function parseImportAmount(raw: string): number | null {
  const cleaned = raw.replace(/rp/i, "").replace(/[.\s]/g, "").replace(/,.*$/, "").trim();
  if (!/^\d+$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return n > 0 ? n : null;
}

function parseImportType(raw: string): TxType | null {
  const s = raw.trim().toLowerCase();
  if (["pemasukan", "income", "masuk", "in", "+"].includes(s)) return "income";
  if (["pengeluaran", "expense", "keluar", "out", "-"].includes(s)) return "expense";
  return null;
}

export function parseCsv(text: string): { rows: ImportRow[]; skipped: number } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const rows: ImportRow[] = [];
  let skipped = 0;
  let start = 0;
  const first = lines[0]?.toLowerCase() ?? "";
  if (first.includes("tanggal") || first.includes("date") || first.includes("nominal")) start = 1;
  for (let i = start; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i] ?? "");
    const [tanggal = "", jenis = "", kategori = "", akun = "", nominal = "", catatan = ""] = cells;
    const date = parseImportDate(tanggal);
    const type = parseImportType(jenis);
    const amount = parseImportAmount(nominal);
    if (!date || !type || !amount || !kategori) {
      skipped++;
      continue;
    }
    rows.push({
      type,
      amount,
      category: kategori.slice(0, 60),
      account: (akun || "Tunai").slice(0, 60),
      note: catatan.slice(0, 200),
      date,
    });
  }
  return { rows, skipped };
}
