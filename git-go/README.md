# Git Go

Suntik file dan folder ke repo GitHub, pilih folder tujuannya, satu commit. Ada juga panel untuk menghapus file atau folder lama dari repo — juga dalam satu commit.

## Cara deploy ke Vercel

### Cara 1 — lewat GitHub (paling gampang)

1. Buat repository baru di GitHub (boleh privat), misalnya `git-go`.
2. Unggah semua isi folder ini ke repo tersebut (tanpa folder `node_modules` dan `dist`).
3. Buka [vercel.com/new](https://vercel.com/new), pilih **Import Git Repository**, lalu pilih repo `git-go`.
4. Vercel akan mendeteksi Vite otomatis. Tidak perlu mengubah apa pun — klik **Deploy**.
5. Setelah selesai, kamu dapat alamat permanen seperti `git-go.vercel.app`.

### Cara 2 — lewat terminal

```bash
npm install -g vercel
cd git-go
vercel
```

Ikuti pertanyaannya (Enter untuk semua pilihan bawaan), lalu jalankan `vercel --prod` untuk alamat permanen.

## Menjalankan di komputer sendiri

```bash
npm install
npm run dev
```

Buka `http://localhost:3000`.

## Yang perlu kamu siapkan

Token akses GitHub (Personal Access Token) dengan izin **Contents: Read and write** pada repo yang dituju.
Aplikasi ini tidak menyimpan token di server mana pun — token hanya dipakai langsung dari browser ke GitHub.
