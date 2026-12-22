# Chapy Money versi Vercel

Dokumen ini menjelaskan aplikasi Chapy Money, cara menjalankannya di
komputer sendiri, dan cara men-deploy-nya ke Vercel dari GitHub. Baca
bagian deploy sampai selesai sebelum mulai, urutannya penting: database
dibuat dan dimigrasi dulu, environment variables diisi, baru deploy.

## Aplikasi ini apa

Chapy Money adalah catatan uang pribadi dalam Rupiah untuk satu pengguna
per akun. Fiturnya:

- Ringkasan: sisa bulan ini, jatah aman per hari, arus kas, dan kategori
  pengeluaran terbesar.
- Transaksi: catat pemasukan dan pengeluaran dengan nominal format ribuan
  Rupiah, daftar per hari, cari dan filter, ubah dan hapus.
- Anggaran per kategori dengan peringatan saat mendekati dan melewati
  batas.
- Target tabungan: nama, target, dan jumlah terkumpul.
- Laporan: grafik arus kas 6 bulan, rincian kategori, dan tren harian.
- Ekspor dan impor CSV.
- Data contoh yang bisa dimuat untuk mencoba, lalu dihapus tanpa
  menyentuh data asli. Baris contoh ditandai di server, bukan berdasarkan
  teks catatannya.
- Akun: daftar dengan nama tampilan, username unik, email, dan kata
  sandi. Masuk bisa memakai email atau username. Nama masuk terakhir
  diingat di perangkat bila pilihan ingat aktif, kata sandi tidak pernah
  disimpan aplikasi.
- Pengaturan: foto profil, ganti nama tampilan, username, dan email,
  tema terang, gelap, atau mengikuti sistem, ganti kata sandi, daftar
  sesi aktif dan pencabutannya, keluar dari semua perangkat, verifikasi
  dua langkah TOTP dengan kode pemulihan, hapus semua data, dan hapus
  akun dengan konfirmasi kata sandi.
- Tampilan responsif: sidebar di desktop, navigation bar bawah di HP
  dengan tombol Catat di tengah, label form selalu di atas kotak input,
  target sentuh minimal 44 piksel, manifest dan ikon untuk layar utama.

Kategori pengeluaran: Makan, Transportasi, Kos dan tagihan, Kuliah,
Belanja, Hiburan, Kesehatan, Kirim orang tua, Lainnya. Kategori
pemasukan: Uang saku, Freelance, Beasiswa, Lainnya. Akun uang: Tunai,
Rekening bank, E-wallet.

## Arsitektur

Satu project Next.js App Router dengan TypeScript, tanpa pengaturan
build khusus di Vercel.

- Frontend: React di `src/components/App.tsx`, gaya Tailwind CSS di
  `src/app/globals.css` dengan palet kertas hangat dan hijau tua, font
  Plus Jakarta Sans dan Inter.
- Autentikasi: Better Auth di server (`src/lib/auth.ts`) dengan plugin
  username dan twoFactor. Kata sandi di-hash oleh Better Auth, sesi
  disimpan di database dan dikirim sebagai cookie httpOnly Secure
  SameSite, percobaan masuk dan daftar dibatasi rate limit bawaan
  Better Auth, pesan error login bersifat umum.
- Database: Drizzle ORM dengan Turso atau libSQL (`src/lib/schema.ts`,
  `src/lib/db.ts`). Produksi memakai Turso, pengembangan lokal memakai
  file SQLite `local.db`.
- API data: satu endpoint `POST /api/actions` di
  `src/app/api/actions/route.ts`. Setiap permintaan memeriksa sesi,
  memvalidasi Origin untuk mutasi, memvalidasi input dengan zod, dan
  memfilter setiap query berdasarkan pengguna yang masuk. Respons
  memakai Cache-Control no-store.
- Cache: payload dashboard di-cache singkat di memori proses per
  pengguna dan dibuang pada setiap mutasi pengguna itu. Respons
  autentikasi dan data antar pengguna tidak pernah di-cache bersama.
- Header keamanan dipasang di `next.config.ts`: nosniff, penolakan
  frame, referrer policy, permissions policy, dan HSTS.

Tidak ada dependensi platform Muse di versi ini. Semua paket berasal
dari registry npm publik.

## Environment variables

Empat variabel, daftar namanya ada di `.env.example`:

| Nama | Isi | Wajib |
| --- | --- | --- |
| `TURSO_DATABASE_URL` | URL database Turso, contoh `libsql://chapy-money-namakamu.turso.io` | Ya di Vercel |
| `TURSO_AUTH_TOKEN` | Token akses database Turso | Ya di Vercel |
| `BETTER_AUTH_SECRET` | String acak panjang untuk menandatangani sesi | Ya |
| `BETTER_AUTH_URL` | Alamat publik aplikasi tanpa garis miring di akhir, contoh `https://chapy-money.vercel.app` | Ya di Vercel |

Membuat `BETTER_AUTH_SECRET` acak:

```bash
openssl rand -base64 32
```

Salin hasilnya sebagai nilai variabel. Jangan memakai kata sandi yang
gampang ditebak, jangan menulis nilai aslinya di kode, dan jangan
meng-commit file `.env` atau `.env.local` ke GitHub. File `.gitignore`
di project ini sudah mengecualikan keduanya.

## Menjalankan lokal

Syarat: Node.js 20 atau lebih baru.

```bash
npm install
cp .env.example .env.local
```

Buka `.env.local`, isi `BETTER_AUTH_SECRET` dengan hasil
`openssl rand -base64 32`, dan biarkan `BETTER_AUTH_URL` bernilai
`http://localhost:3000`. Variabel Turso boleh kosong untuk lokal,
aplikasi memakai file `local.db`.

```bash
npm run db:migrate
npm run dev
```

Buka http://localhost:3000, daftar akun, lalu catat saldo awal sebagai
pemasukan supaya sisa bulan ini tidak langsung minus. Perintah
`npm run db:migrate` aman dijalankan berulang kali.

## Membuat database Turso

1. Daftar atau masuk di turso.tech.
2. Buat database baru, misalnya bernama `chapy-money`. Lewat dashboard
   atau CLI:

   ```bash
   turso db create chapy-money
   turso db show chapy-money --url
   turso db tokens create chapy-money
   ```

3. URL dari perintah kedua adalah nilai `TURSO_DATABASE_URL`.
4. Token dari perintah ketiga adalah nilai `TURSO_AUTH_TOKEN`. Simpan
   token ini seperti kata sandi, jangan dimasukkan ke GitHub.

## Migrasi database produksi

Migrasi membuat semua tabel. Jalankan dari komputermu sebelum deploy
pertama, atau sesudah deploy pertama sebelum ada yang mendaftar.
Urutannya yang aman: buat database Turso, jalankan migrasi, isi
environment variables di Vercel, lalu deploy.

Cara menjalankan migrasi ke Turso dari lokal: isi
`TURSO_DATABASE_URL` dan `TURSO_AUTH_TOKEN` di `.env.local`, lalu:

```bash
npm run db:migrate
```

Skrip membaca `.env.local` dan menjalankan `drizzle/0001_init.sql`.
Semua perintahnya memakai IF NOT EXISTS, jadi menjalankannya dua kali
tidak merusak data. Untuk perubahan skema di masa depan, ubah
`src/lib/schema.ts`, buat migrasi baru dengan `npm run db:generate`,
periksa SQL-nya, lalu jalankan ke database tujuan.

## Push ke GitHub

Dari folder project ini:

```bash
git init
git add .
git commit -m "Chapy Money versi Vercel"
git branch -M main
git remote add origin https://github.com/USERNAME/NAMA-REPO.git
git push -u origin main
```

Ganti USERNAME dan NAMA-REPO dengan repository kamu. Pastikan
`git status` tidak menampilkan `.env.local`, `local.db`, `node_modules`,
atau `.next`. Semuanya sudah ada di `.gitignore`.

Kalau repository lama yang berisi versi Muse mau dipakai lagi, timpa
isinya dengan folder project ini lalu commit dan push. Yang penting
file `package.json` di akar repository adalah milik versi ini, tanpa
dependensi beralamat file lokal.

## Deploy ke Vercel langkah demi langkah

1. Selesaikan dulu bagian Turso dan migrasi di atas.
2. Buka vercel.com, masuk memakai akun GitHub.
3. Klik **Add New**, lalu **Project**.
4. Pilih repository Chapy Money, klik **Import**. Vercel mendeteksi
   Next.js sendiri. Framework Preset biarkan Next.js, Build Command
   dan Install Command biarkan bawaan.
5. **Root Directory**: biarkan akar repository, kecuali folder project
   ini ada di dalam subfolder repository. Kalau begitu, arahkan Root
   Directory ke subfolder tersebut.
6. Sebelum menekan Deploy, buka bagian **Environment Variables** di
   layar impor itu, atau deploy dulu lalu isi lewat Settings. Isi
   empat variabel dari tabel di atas untuk **Production** dan
   **Preview**:
   - `TURSO_DATABASE_URL` dan `TURSO_AUTH_TOKEN` dari Turso.
   - `BETTER_AUTH_SECRET` hasil `openssl rand -base64 32`.
   - `BETTER_AUTH_URL` alamat aplikasi kamu. Kalau belum tahu alamat
     finalnya, pakai tebakan nama project, misalnya
     `https://chapy-money.vercel.app`, lalu perbaiki setelah deploy
     pertama bila alamatnya berbeda.
7. Klik **Deploy** dan tunggu sampai selesai.
8. Buka alamat aplikasinya, daftar akun pertama, catat satu transaksi,
   keluar, lalu masuk lagi. Itu tanda backend, database, dan sesi
   cookie bekerja.
9. Kalau `BETTER_AUTH_URL` tadi belum sama persis dengan alamat asli,
   perbaiki di **Settings**, **Environment Variables**, lalu buka
   **Deployments**, klik titik tiga pada deployment terakhir, pilih
   **Redeploy**. Environment variables hanya dibaca saat deployment
   baru dibuat, jadi setiap mengubah variabel wajib redeploy.

Setelah terhubung, setiap push ke branch `main` otomatis menjadi
deployment produksi baru, dan branch lain mendapat URL preview.

Catatan soal Preview: deployment preview memakai environment variables
Preview. Kalau variabel Preview menunjuk database Turso yang sama,
data percobaan di preview masuk ke database produksi. Untuk pemakaian
pribadi itu biasanya tidak masalah, tetapi lebih aman membuat database
Turso kedua khusus preview.

## Batasan yang masih ada, ditulis apa adanya

- Belum ada pengiriman email. Akibatnya verifikasi email tidak
  diwajibkan, ganti email langsung aktif setelah kata sandi benar, dan
  reset kata sandi lewat email belum tersedia. Lupa kata sandi berarti
  kata sandi harus diatur ulang langsung di database oleh pemilik
  project. Verifikasi dua langkah TOTP tersedia dan teruji.
- Foto profil disimpan sebagai data URL di kolom database, bukan di
  penyimpanan objek. Cukup untuk foto kecil hasil kompres antarmuka,
  tetapi bukan pola untuk aplikasi besar.
- Cache dashboard berada di memori tiap instance serverless dengan TTL
  30 detik. Mutasi membuang cache di instance yang menangani mutasi
  itu, instance lain bisa menyajikan data lama paling lama 30 detik.
- Siklus ringkasan mengikuti bulan kalender. Tanggal gajian sebagai
  awal siklus belum diterapkan.
- Belum ada service worker, jadi belum ada mode offline. Manifest dan
  ikon tersedia untuk dipasang di layar utama HP.
- Rate limit Better Auth memakai penyimpanan bawaan. Pada banyak
  instance serverless, hitungannya per instance, bukan global.
- Ekspor CSV dibuat di peramban dari data yang sudah dimuat, impor CSV
  divalidasi ulang di server dengan batas 2000 baris sekali impor.

## Struktur folder

```text
src/app/            halaman, layout, dan API routes
src/app/api/auth/   handler Better Auth
src/app/api/actions endpoint data aplikasi
src/components/     antarmuka Chapy Money
src/lib/            auth, database, skema, klien API, helper Rupiah
drizzle/            SQL migrasi
scripts/migrate.mts skrip npm run db:migrate
public/             manifest dan ikon
```
