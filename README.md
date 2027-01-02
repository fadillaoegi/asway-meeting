# Asway Meeting

Rapat video di browser: Next.js + TypeScript, dengan [LiveKit](https://livekit.io) sebagai media server.
Membuat rapat butuh akun; peserta cukup membuka link dan mengisi nama. Akun dan rapat disimpan di PostgreSQL 18.

## Menjalankan

```bash
brew install livekit pnpm  # sekali saja
pnpm install
pnpm run dev           # Postgres di :5433 (Docker), aplikasi di :3000, dan LiveKit di :7880
```

Docker Desktop harus sudah menyala. Untuk memakai Postgres lain, isi `DATABASE_URL` di `.env.local`, lalu jalankan
`pnpm run dev:app` dan `pnpm run dev:media` di dua terminal. Tabelnya dibuat sendiri saat server menyala.

Rekaman cloud dan live streaming:

```bash
pnpm run dev:cloud     # pengganti pnpm run dev, ditambah Redis dan LiveKit Egress di Docker
```

Pertama kali, Docker mengunduh sekitar 1,3 GB. Hasil rekaman ada di `.data/recordings` dan bisa ditonton dari
beranda, menu rapat > Rekaman cloud. Docker sebaiknya diberi memori 4 GB atau lebih.

Untuk mencoba sendirian, mulai rapat lalu buka link undangannya di tab lain. Tab pertama menjadi host,
tab berikutnya menjadi peserta. Browser hanya memberi akses kamera di `localhost` atau HTTPS.

Tampilannya tersedia dalam bahasa Indonesia dan Inggris, mengikuti bahasa browser. Pilihannya bisa diganti di beranda
atau di Pengaturan > Umum. Teksnya ada di `src/client/i18n`.

| Perintah                  | Kegunaan |
| ------------------------- | -------- |
| `pnpm test`               | Tes aturan rapat |
| `pnpm run test:db`        | Tes penyimpanan ke Postgres sungguhan, di database sementara; butuh `pnpm run dev:db` |
| `pnpm run test:e2e`       | Tes multi-browser dengan kamera tiruan (butuh Google Chrome) |
| `pnpm run test:e2e:cloud` | Tes rekaman cloud dan live streaming; jalankan `pnpm run dev:cloud` dulu, butuh `ffmpeg` |
| `pnpm run typecheck`      | Pemeriksaan tipe |
| `pnpm run lint`           | ESLint, termasuk batas antar lapisan |

Perubahan di `server.ts`, `src/domain`, `src/application`, `src/infrastructure`, atau `src/server` baru
berlaku setelah `pnpm run dev` dijalankan ulang.

## Arsitektur

Dependensi hanya mengarah ke dalam, dan ESLint menolak impor yang melanggar.

```
src/domain          Aturan rapat murni, tanpa library (MeetingSession, Meeting, jadwal)
src/contracts       Bentuk data antara browser dan server, divalidasi dengan zod
src/application     Use case dan port
src/infrastructure  Implementasi port: Postgres, LiveKit, file JSON, memori
src/server          Perangkaian (container), konfigurasi, WebSocket
src/app             Halaman dan route HTTP Next.js
src/client          Antarmuka React; hanya mengenal contracts
server.ts           Custom server: Next.js dan WebSocket dalam satu proses
```

Perintah peserta masuk lewat WebSocket, dijalankan `MeetingSession`, lalu `SessionRunner` menyiarkan keadaan
baru dan menyesuaikan hak kirim audio/video di LiveKit. Pembatasan dari host ditegakkan di server.

## Production

Cara yang disiapkan: VPS AlmaLinux dengan Nginx, sama seperti MMI Beauty Studio. `pnpm release` membuat zip, satu skrip
memasang semuanya (aplikasi, LiveKit, PostgreSQL 18, HTTPS), lalu update berikutnya lewat tombol di GitHub Actions.
Ikuti [deploy/vps/PANDUAN-VPS.md](deploy/vps/PANDUAN-VPS.md).

Tanpa skrip itu: isi variabel di `.env.example`, lalu `pnpm run build` dan `pnpm start`. Aplikasi dan LiveKit harus memakai HTTPS/WSS, dan
proxy di depan aplikasi harus mengirim header `X-Forwarded-Proto`. Cadangkan database Postgres dan `DATA_DIR`.

Untuk rekaman cloud, jalankan LiveKit dengan Redis dan LiveKit Egress, lalu isi `CLOUD_RECORDING`,
`RECORDER_PAGE_URL`, dan `EGRESS_OUTPUT_DIR`. `docker-compose.yaml` hanya untuk pengembangan karena kuncinya terbuka.
Di Linux, folder `DATA_DIR/recordings` harus bisa ditulis oleh user 1001 (user di container egress).

Gambar dan video latar yang diunggah disimpan di `DATA_DIR/backgrounds`. Untuk memindahkannya ke Google Drive:

1. Siapkan service account dengan Google Drive API aktif, lalu unduh file kuncinya (JSON) ke folder `keys/`.
2. Bagikan sebuah folder, sebaiknya di Shared Drive, ke email service account itu dengan izin mengubah isi.
3. Isi `GOOGLE_DRIVE_ROOT_FOLDER` (ID folder dari URL-nya) dan `GOOGLE_DRIVE_KEY_FILE` di `.env.local` untuk
   development atau `.env` untuk production, lalu jalankan ulang server.

Rapat yang sedang berlangsung disimpan di memori, dan laporan serta rekaman di `DATA_DIR`, jadi jalankan **satu** instance
saja. Untuk lebih dari satu, ganti `InMemorySessionStore` dan repository di `src/server/container.ts`.
