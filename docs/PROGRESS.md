# Progres Asway Meeting

Terakhir diperbarui: 30 Desember 2026

## Tujuan

Aplikasi rapat online dengan fitur dan perilaku seperti Zoom, memakai TypeScript dan clean architecture.
Identitas visual milik Asway sendiri; logo, nama, dan aset Zoom tidak ditiru.

## Keputusan dari pemilik proyek

- Login **belum dibuat dulu**, supaya aplikasi mudah dicek.
- Setiap pekerjaan selesai dicatat di file MD agar agent AI lain bisa melanjutkan.
- Rekaman cloud dan live streaming **dikerjakan lebih dulu** dari fitur AI, dan rekamannya disimpan di komputer ini dulu, bukan di penyimpanan cloud.
- Pemilik proyek berkomunikasi dalam bahasa Indonesia; teks aplikasi juga berbahasa Indonesia, dengan istilah Zoom yang sudah umum (Mute, Share Screen, Waiting room).

## Status

| Tahap | Isi | Status |
| ----- | --- | ------ |
| 1 | Jadwal, prejoin, audio, video dan layout, share screen, chat, reaksi, peran, keamanan | Selesai, kecuali daftar di bawah |
| 2 | Breakout rooms, rekaman lokal, polling/kuis, whiteboard, live caption dan terjemahannya, interpretasi bahasa, laporan kehadiran | Selesai |
| 2 | Rekaman cloud, live streaming (RTMP) | Selesai, file disimpan di `.data/recordings` |
| 3 | AI Companion: ringkasan, action item, tanya jawab, smart recording | Belum |
| Di luar rencana | Webinar, Team Chat, Phone, Mail, Rooms, Marketplace | Tidak dikerjakan |

### Bagian Tahap 1 yang belum ada

- Login, SSO, dan registrasi peserta (menunggu keputusan soal login).
- Remote control: tidak mungkin dari browser, butuh aplikasi desktop.

### Bagian Tahap 2 yang belum ada

- Rekaman cloud: penyimpanan di S3 atau sejenisnya, file audio terpisah, transkrip, dan chat yang ikut disimpan.

### Batasan yang disengaja

- **Terjemahan caption** hanya di Chrome komputer dan hanya untuk bahasa yang didukung Chrome (Jawa, misalnya, tidak).
- **E2EE** melindungi video, suara, dan share screen. Chat, reaksi, whiteboard, dan file tetap melewati server; live caption dimatikan.
- **Interpretasi bahasa** mengatur volume di browser pendengar. Semua saluran tetap terkirim, jadi ini bukan pembatasan akses.
- **Breakout yang disiapkan** mencocokkan nama saat masuk, karena belum ada login. Siapa pun yang memakai nama itu ikut ditempatkan; host tetap melihat dan bisa memindahkannya.
- **Share ke semua room** tidak berlaku untuk whiteboard, dan anotasinya hanya terlihat di ruangan asal.
- **Immersive view** memotong latar di browser penonton. Yang memakai avatar tetap tampil dalam bingkai, karena model hanya mengenali orang. Rekaman lokal tetap memakai susunan biasa, bukan ruangan bersama.
- **Rekaman cloud dan live streaming** hanya aktif lewat `npm run dev:cloud` (`CLOUD_RECORDING=1`); tanpa itu menunya tidak muncul. Hanya ruang utama yang direkam, tidak tersedia pada rapat E2EE, dan memakai suara asli (tanpa penerjemah).
- **Rekaman cloud yang dijeda** menghasilkan beberapa bagian, karena LiveKit Egress tidak bisa menjeda. Melanjutkan butuh beberapa detik.
- **Link rekaman** bisa dibuka siapa pun yang memegangnya, tanpa passcode, sampai host berhenti membagikan. Menghapus rapat ikut menghapus rekamannya.
- **Whiteboard yang tersimpan** hanya milik host/co-host di ruang utama, supaya isinya tidak bocor ke peserta rapat berikutnya. Pada rapat E2EE tidak disimpan.

## Keputusan teknis

- **Custom server (`server.ts`)**: route handler Next.js 16 tidak mendukung WebSocket. SSE dihindari karena browser membatasi 6 koneksi per situs di HTTP/1.1, sehingga menguji dengan banyak tab akan macet.
- **LiveKit** untuk audio/video. Semua pemakaiannya terkurung di `src/infrastructure/livekit-media-gateway.ts` (server) serta `src/client/gateways/media-room.ts` dan `src/client/settings/use-camera-preview.ts` (browser).
- **Pembatasan ditegakkan di server**: `MeetingSession.mediaPermissions()` menentukan hak, lalu `SessionRunner` menyamakannya di LiveKit. Jangan hanya menyembunyikan tombol.
- **Identitas tanpa login**: `ownerToken` di localStorage membuktikan pembuat rapat; `tabId` membuktikan peserta yang sama setelah refresh; `deviceId` dipakai untuk memblokir yang dikeluarkan. Peserta yang memakai browser atau perangkat lain tetap bisa lolos dari blokir sampai ada login.
- **Breakout room = ruang LiveKit terpisah** (`<ruang utama>-<id room>`), jadi suara dan video benar-benar terisolasi. Tempat setiap orang ada di `Participant.room`; chat, share, reaksi, caption, dan "mute all" hanya berlaku untuk yang seruangan (`MeetingSession.peersOf`). Saat pindah, server mengirim `admitted` dengan kredensial baru, dan klien menyambung ulang.
- **Rekaman lokal** disusun di browser perekam (`src/client/meeting/recorder.ts`): kanvas 1280x720 dan campuran semua suara, lalu diunduh. Hanya Chrome/Edge. Peserta butuh izin host, dan semua orang diberi tahu.
- **Live caption** memakai pengenal suara browser (`src/client/gateways/speech.ts`): setiap orang hanya mentranskrip mikrofonnya sendiri. Di Chrome, suara itu **diproses server Google**. Peserta diberi tahu dan bisa mematikannya di menu Captions.
- **Kunci jawaban kuis** tidak dikirim ke peserta sebelum hasil dibagikan (`src/application/session-view.ts`).
- **Kunci E2EE** dibuat di browser pembuat rapat (`src/client/gateways/e2ee.ts`), disimpan di localStorage, dan dibagikan lewat bagian `#key=` pada link, yang tidak dikirim browser ke server. **Jangan pernah memasukkannya ke permintaan HTTP atau WebSocket.** Tes e2e memeriksa hal ini. Link Google Calendar sengaja tidak memuatnya. Tanpa kunci, klien menolak masuk dan tidak turun ke mode biasa.
- **Terjemahan caption** memakai Translator API bawaan Chrome (`src/client/gateways/translator.ts`), jadi teks diterjemahkan di perangkat. Paket bahasa hanya bisa diunduh setelah klik pengguna, karena itu `translateCaptions` dipanggil langsung dari menu.
- **Share ke semua room** memakai ruang LiveKit tersendiri (`<ruang utama>-all`) yang hanya berisi share. Penonton tidak diberi akses ke ruang utama, karena dengan begitu mereka bisa ikut mendengarnya. Lihat `SessionRunner.syncRoomShare` dan `MediaRoom.joinRoomShare`.
- **Bahan rapat** (polling, susunan breakout, whiteboard) ada di `.data/materials.json`. `MeetingSession.materialsVersion` naik saat berubah, lalu `SessionRunner` menyimpannya. Menu "Siapkan polling" dan "Siapkan breakout rooms" di beranda ditolak selama rapat dibuka, karena sesi memegang salinannya sendiri.
- **MediaPipe disajikan dari server sendiri**: mesinnya dari `node_modules` lewat `/vision/<versi>/<file>`, modelnya di `public/models`. Efek latar, avatar, dan immersive view jadi tidak butuh internet. Versi `@mediapipe/tasks-vision` dikunci; bila diubah, samakan `VISION_VERSION` di `src/contracts/index.ts`.
- **Immersive view** (`src/client/gateways/person-cutout.ts`): mencari tepi orang mahal, jadi dilakukan bergiliran satu orang dengan jatah 35% waktu, sedangkan videonya digambar terus memakai tepi terakhir.
- **Avatar** (`src/client/avatars.ts`, `face-pose.ts`, `video-effects.ts`) digambar di browser pengirim, jadi gambar kamera asli tidak terkirim. `Participant.avatar` memberi tahu penonton supaya tidak mencoba memotongnya. Untuk menambah karakter, isi `AVATARS` dan `LOOKS`.
- **Rekaman cloud** (`src/application/broadcasts.ts`): yang diinginkan host dicatat di `MeetingSession.broadcast`, lalu `Broadcasts` membuat mesin perekam mengikutinya dan memeriksa statusnya tiap 1,5 detik. Karena itu rekaman juga berhenti rapi saat rapat berakhir, dan rekaman yang tertinggal saat server mati dibereskan oleh `recover()`.
- **Halaman `/recorder`** (`src/client/recorder`) dibuka oleh Chrome di container egress sebagai peserta tak terlihat. Keadaan rapatnya datang dari WebSocket lewat pesan `observe` dengan kunci sekali pakai (`LiveSession.observers`), tanpa passcode rapat. Gambarnya disusun `SceneComposer`, sama dengan rekaman lokal, jadi whiteboard dan anotasi ikut terekam.
- **Stream key** hanya diteruskan ke egress; tidak disimpan, tidak masuk log, dan tidak dikirim ke peserta.
- **Ruang LiveKit yang kosong** dibiarkan terbuka 6 jam (`EMPTY_ROOM_SECONDS`). Bawaannya 20 detik, dan itu mematikan rekaman saat semua orang di breakout room.
- **File rekaman** dibuka lewat `/api/recordings/<kunci>/<bagian>`; kuncinya milik pemilik atau link berbagi, karena elemen `<video>` tidak bisa mengirim header. Untuk pindah ke S3, ganti `RecordingFiles` dan output di `LiveKitEgressExporter`.
- **Penyimpanan**: undangan, laporan, bahan rapat, dan lampiran chat di `.data/`; rapat berjalan di memori. Hanya aman untuk satu instance, dan rapat yang berlangsung hilang bila server dimatikan.

## Cara menambah fitur rapat

1. Aturan di `src/domain/session/meeting-session.ts`, dengan tes di `tests/unit`.
2. Perintah di `commandSchema` (`src/contracts/session.ts`) dan penanganannya di `src/application/use-cases/execute-command.ts`.
3. Kejadian baru ditambahkan ke `SessionEvent` lalu disiarkan di `src/application/session-runner.ts`.
4. Tampilan di `src/client/meeting`, dengan tes multi-browser di `tests/e2e`.

## Jebakan

- Perubahan sisi server baru berlaku setelah `npm run dev` dijalankan ulang.
- `server.ts` dan route handler Next memuat salinan modul yang berbeda. Berbagi lewat `src/server/container.ts`, dan kenali error dengan `isDomainError()`, bukan `instanceof`.
- Tes e2e berat karena banyak encoder video. Impor `test` dari `tests/e2e/helpers.ts`, yang menutup semua browser seusai tes.
- Di tes e2e, mute peserta yang tidak memakai pengenal suara tiruan sebelum menyalakan caption. Pengenal suara Chrome yang asli mengubah bunyi bip mikrofon tiruan menjadi kata-kata.
- Kanvas bawaan `VideoTransformer` sudah dipakai WebGL; filter 2D butuh kanvas sendiri.
- `MediaRoom` membuat objek `Room` LiveKit baru untuk setiap koneksi. Jangan dipakai ulang: publikasi yang masih menggantung dari ruangan lama mengunci kamera di ruangan baru.
- `MeetingController.enter()` bisa berjalan dua kali bersamaan saat orang cepat dipindah. Setelah setiap `await`, periksa `this.credentials !== credentials`.
- `MeetingController.wanted` menyimpan mic/kamera terakhir yang diinginkan, supaya yang sudah mute tidak menyala lagi setelah pindah ruangan atau koneksi pulih.
- Kelas lebar di `Select` dan `Input` kalah dari `w-full` bawaannya; bungkus dengan `div` untuk membatasi lebar.
- `npm start` wajib diberi `LIVEKIT_URL`, `LIVEKIT_API_KEY`, dan `LIVEKIT_API_SECRET`. Untuk mencoba di komputer sendiri, pakai nilai dari `livekit.dev.yaml`.
- Log LiveKit "could not createOffer with closed peer connection" saat pindah room, dan sesekali 503 "no response from servers" saat peserta keluar, tidak berdampak.
- Next membuang header `Content-Encoding` dari route handler. Kirim isi asli dan biarkan Next yang mengompres.
- Egress 1.16 tetap melapor "aktif" sambil mencoba menyambung tanpa henti bila server RTMP memutus siaran, lalu bisa macet 1 sampai 2 menit. Karena itu `Broadcasts.reconnectStream` memulai pekerjaan baru begitu ada percobaan ulang: tersambung, atau langsung gagal. Siaran yang putus sebelum 30 detik tidak diulang.
- Penerima RTMP untuk tes (`ffmpeg -listen 1`) hanya menerima satu sambungan. Untuk menguji pemulihan siaran, jalankan ulang ffmpeg dalam loop.
- `docker compose up` di dalam `concurrently` tidak sempat mematikan Redis saat Ctrl+C. Karena itu `npm run dev:cloud` memakai `scripts/dev-cloud.sh`. Log mesin perekam: `docker compose logs -f egress`.
- `next.config.ts` memuat `allowedDevOrigins: ["host.docker.internal"]`; tanpa itu halaman perekam tidak berjalan di mode dev.
- Halaman perekam memakai meta `notranslate`. Tanpa itu, jendela Google Translate milik Chrome ikut terekam.
- Satu rekaman memakai sekitar 1 inti CPU dan 1 GB memori Docker (2 kamera). Halaman perekam sengaja dibatasi 30 gambar per detik; lebih dari itu egress menghentikan pekerjaan dengan alasan "CPU exhausted". Jalankan tes cloud dengan 2 worker, bukan 3.
- Egress menghitung jatah CPU; tiap rekaman atau siaran memakai 2 dari CPU Docker (`cpu_cost` di `docker-compose.yaml`). Bila habis, permintaan baru ditolak.
- Error hydration dengan atribut asing di `<body>` (misalnya `cz-shortcut-listen`) berasal dari ekstensi browser, bukan aplikasi. `<body>` di `src/app/layout.tsx` memakai `suppressHydrationWarning` untuk itu.
- MediaPipe menulis pesan INFO lewat `console.error`, sehingga penanda "1 Issue" muncul di mode dev. Tidak berdampak.

## Hasil tes terakhir (30 Desember 2026)

- `npm test`: 76 lolos. `npm run lint` dan pemeriksaan tipe bersih. `npm run build` berhasil.
- Seluruh `npm run test:e2e` (33 skenario) lolos terhadap server production dalam 2,4 menit. Putaran sebelumnya gagal di 3 skenario saat komputer sangat sibuk (beban di atas 200); ketiganya lalu lolos 9 dari 9.
- `npm run test:e2e:cloud` (3 skenario) diulang 2 kali terhadap server production: 6 dari 6 lolos.
- Diuji sekali di luar tes tetap: server dimatikan paksa saat merekam (filenya tetap selesai dan bisa dibuka setelah server menyala), dan siaran yang diputus server RTMP (tersambung lagi dalam sekitar 2 detik).
- Memori mesin perekam diamati sekitar 1 menit: berhenti naik di sekitar 975 MB.
- **Rekaman cloud dan siaran belum diuji**: YouTube, Twitch, atau layanan sungguhan (tes memakai penerima RTMP di komputer ini), rekaman lebih dari 1 menit, rapat lebih dari 2 orang, share screen (whiteboard sudah), dan server Linux.

### Dari 29 Desember 2026, tidak diulang

- Empat skenario (E2EE, persiapan dan share ke semua room, whiteboard tersimpan, pindah room saat menyambung) diulang masing-masing 4 kali: 16 dari 16 lolos.
- Skenario "dipindah ke room saat media masih menyambung" lolos 40 dari 40 pengulangan. Sebelum diperbaiki, sekitar 1 dari 10 gagal.
- Pakai 3 worker (bawaan). Dengan 4 worker, tes virtual background pernah gagal karena mesin kewalahan; dijalankan sendiri lolos 4 dari 4.
- Tes caption dan "share sebagian layar" sempat gagal sesekali karena urutan langkah di tesnya, bukan aplikasinya. Setelah diperbaiki: 12 dari 12 dan 18 dari 18.
- Potongan latar dan avatar juga dilihat langsung dengan foto wajah yang digerakkan sebagai kamera. Foto itu tidak disimpan di repo.
- Pengenal suara Chrome asli terbukti mengirim caption, tetapi **ketepatannya belum diuji**. Penerjemah Chrome asli **belum diuji**; tes memakai tiruan.
- Interpretasi diuji lewat volume elemen audio, belum didengarkan orang.
- **Belum diuji**: kamera dan mikrofon fisik, Safari dan Firefox, ponsel sungguhan (baru ukuran layarnya), jaringan internet nyata, rapat lebih dari 4 orang (termasuk kelancaran immersive view yang penuh), rekaman berdurasi panjang, share "suara komputer saja", kamera kedua, dan picture-in-picture.

## Langkah berikutnya

1. Coba siaran ke YouTube atau Twitch dengan stream key milik pemilik proyek.
2. Tahap 3 (AI), butuh API key dan persetujuan biaya. Transkrip dari live caption di `MeetingState.captions` bisa menjadi bahan ringkasan, tetapi saat ini hanya ada di browser masing-masing.
