# Chapy Money

Catatan uang pribadi dalam Rupiah: pemasukan, pengeluaran, anggaran per
kategori, target tabungan, laporan, dan ekspor impor CSV. Aplikasi web
Next.js dengan Better Auth dan database Turso (libSQL), siap diimpor dari
GitHub ke Vercel.

Dokumentasi lengkap ada di [DESIGN.md](DESIGN.md): cara menjalankan lokal,
cara membuat database Turso, environment variables, migrasi, dan langkah
deploy ke Vercel satu per satu.

Jalan cepat lokal:

```bash
npm install
cp .env.example .env.local
# isi BETTER_AUTH_SECRET di .env.local dengan string acak panjang
npm run db:migrate
npm run dev
```

Lalu buka http://localhost:3000 dan daftar akun pertama.
