# Asway Meeting

Rapat video di browser: Next.js + TypeScript, dengan [LiveKit](https://livekit.io) sebagai media server.
Belum ada login. Peserta cukup mengisi nama, dan pembuat rapat dikenali dari browser yang dipakai membuatnya.

## Menjalankan

```bash
brew install livekit   # sekali saja
npm install
npm run dev            # aplikasi di :3000 dan LiveKit di :7880
```

Rekaman cloud dan live streaming butuh Docker Desktop yang sudah menyala:

```bash
npm run dev:cloud      # pengganti npm run dev, ditambah Redis dan LiveKit Egress di Docker
```

Pertama kali, Docker mengunduh sekitar 1,3 GB. Hasil rekaman ada di `.data/recordings` dan bisa ditonton dari
beranda, menu rapat > Rekaman cloud. Docker sebaiknya diberi memori 4 GB atau lebih.

Untuk mencoba sendirian, mulai rapat lalu buka link undangannya di tab lain. Tab pertama menjadi host,
tab berikutnya menjadi peserta. Browser hanya memberi akses kamera di `localhost` atau HTTPS.

| Perintah            | Kegunaan                                                         |
| ------------------- | ---------------------------------------------------------------- |
| `npm test`          | Tes aturan rapat                                                 |
| `npm run test:e2e`  | Tes multi-browser dengan kamera tiruan (butuh Google Chrome)     |
| `npm run test:e2e:cloud` | Tes rekaman cloud dan live streaming; jalankan `npm run dev:cloud` dulu, butuh `ffmpeg` |
| `npm run typecheck` | Pemeriksaan tipe                                                 |
| `npm run lint`      | ESLint, termasuk batas antar lapisan                             |

Perubahan di `server.ts`, `src/domain`, `src/application`, `src/infrastructure`, atau `src/server` baru
berlaku setelah `npm run dev` dijalankan ulang.

## Arsitektur

Dependensi hanya mengarah ke dalam, dan ESLint menolak impor yang melanggar.

```
src/domain          Aturan rapat murni, tanpa library (MeetingSession, Meeting, jadwal)
src/contracts       Bentuk data antara browser dan server, divalidasi dengan zod
src/application     Use case dan port
src/infrastructure  Implementasi port: LiveKit, file JSON, memori
src/server          Perangkaian (container), konfigurasi, WebSocket
src/app             Halaman dan route HTTP Next.js
src/client          Antarmuka React; hanya mengenal contracts
server.ts           Custom server: Next.js dan WebSocket dalam satu proses
```

Perintah peserta masuk lewat WebSocket, dijalankan `MeetingSession`, lalu `SessionRunner` menyiarkan keadaan
baru dan menyesuaikan hak kirim audio/video di LiveKit. Pembatasan dari host ditegakkan di server.

## Production

Isi variabel di `.env.example`, lalu `npm run build` dan `npm start`. Aplikasi dan LiveKit harus memakai HTTPS/WSS.

Untuk rekaman cloud, jalankan LiveKit dengan Redis dan LiveKit Egress, lalu isi `CLOUD_RECORDING`,
`RECORDER_PAGE_URL`, dan `EGRESS_OUTPUT_DIR`. `docker-compose.yaml` hanya untuk pengembangan karena kuncinya terbuka.
Di Linux, folder `DATA_DIR/recordings` harus bisa ditulis oleh user 1001 (user di container egress).

Rapat yang sedang berlangsung disimpan di memori dan undangan di `DATA_DIR`, jadi jalankan **satu** instance
saja. Untuk lebih dari satu, ganti `InMemorySessionStore` dan repository di `src/server/container.ts`.
