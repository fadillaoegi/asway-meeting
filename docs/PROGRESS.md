# Progres Asway Meeting

Terakhir diperbarui: 2 Januari 2027

## Tujuan

Aplikasi rapat online dengan fitur dan perilaku seperti Zoom, memakai TypeScript dan clean architecture.
Identitas visual milik Asway sendiri; logo, nama, dan aset Zoom tidak ditiru.

## Keputusan dari pemilik proyek

- Login dan pendaftaran memakai **PostgreSQL 18 di Docker** (30 Desember 2026). Sebelumnya sengaja ditunda supaya aplikasi mudah dicek.
- Setiap pekerjaan selesai dicatat di file MD agar agent AI lain bisa melanjutkan.
- Rekaman cloud dan live streaming **dikerjakan lebih dulu** dari fitur AI, dan rekamannya disimpan di komputer ini dulu, bukan di penyimpanan cloud.
- Pengelola paket adalah **pnpm**, bukan npm. Jangan menambah `package-lock.json` lagi.
- Logo aplikasi memakai logo ASWAY group dari pemilik proyek. Warna antarmuka tetap teal.
- Pemilik proyek berkomunikasi dalam bahasa Indonesia; teks aplikasi memakai istilah Zoom yang sudah umum (Mute, Share Screen, Waiting room).
- Aplikasi tersedia dalam **bahasa Indonesia dan Inggris**. Bawaannya mengikuti bahasa komputer atau pengaturan bahasa di browser.

## Status

| Tahap | Isi | Status |
| ----- | --- | ------ |
| 1 | Akun (daftar, masuk, keluar), jadwal, prejoin, audio, video dan layout, share screen, chat, reaksi, peran, keamanan | Selesai, kecuali daftar di bawah |
| 2 | Breakout rooms, rekaman lokal, polling/kuis, whiteboard, live caption dan terjemahannya, interpretasi bahasa, laporan kehadiran | Selesai |
| 2 | Rekaman cloud, live streaming (RTMP) | Selesai, file disimpan di `.data/recordings` |
| 3 | AI Companion: ringkasan, action item, tanya jawab, smart recording | Belum |
| Di luar rencana | Webinar, Team Chat, Phone, Mail, Rooms, Marketplace | Tidak dikerjakan |

### Bagian Tahap 1 yang belum ada

- Lupa password dan verifikasi email (butuh layanan pengirim email), ganti password, hapus akun, SSO, dan registrasi peserta rapat.
- Remote control: tidak mungkin dari browser, butuh aplikasi desktop.

### Bagian Tahap 2 yang belum ada

- Rekaman cloud: penyimpanan di S3 atau sejenisnya, file audio terpisah, transkrip, dan chat yang ikut disimpan.

### Batasan yang disengaja

- **Yang tidak diterjemahkan**: teks buatan pengguna (topik, nama, chat, polling) dan pemberitahuan yang sudah telanjur tampil saat bahasa diganti. Bahasa caption diatur terpisah di menu Captions.
- **Terjemahan caption** hanya di Chrome komputer dan hanya untuk bahasa yang didukung Chrome (Jawa, misalnya, tidak).
- **E2EE** melindungi video, suara, dan share screen. Chat, reaksi, whiteboard, dan file tetap melewati server; live caption dimatikan.
- **Interpretasi bahasa** mengatur volume di browser pendengar. Semua saluran tetap terkirim, jadi ini bukan pembatasan akses.
- **Breakout yang disiapkan** mencocokkan nama saat masuk, karena peserta boleh bergabung tanpa akun. Siapa pun yang memakai nama itu ikut ditempatkan; host tetap melihat dan bisa memindahkannya.
- **Share ke semua room** tidak berlaku untuk whiteboard, dan anotasinya hanya terlihat di ruangan asal.
- **Immersive view** memotong latar di browser penonton. Yang memakai avatar tetap tampil dalam bingkai, karena model hanya mengenali orang. Rekaman lokal tetap memakai susunan biasa, bukan ruangan bersama.
- **Rekaman cloud dan live streaming** hanya aktif lewat `pnpm run dev:cloud` (`CLOUD_RECORDING=1`); tanpa itu menunya tidak muncul. Hanya ruang utama yang direkam, tidak tersedia pada rapat E2EE, dan memakai suara asli (tanpa penerjemah).
- **Rekaman cloud yang dijeda** menghasilkan beberapa bagian, karena LiveKit Egress tidak bisa menjeda. Melanjutkan butuh beberapa detik.
- **Link rekaman** bisa dibuka siapa pun yang memegangnya, tanpa passcode, sampai host berhenti membagikan. Menghapus rapat ikut menghapus rekamannya.
- **Whiteboard yang tersimpan** hanya milik host/co-host di ruang utama, supaya isinya tidak bocor ke peserta rapat berikutnya. Pada rapat E2EE tidak disimpan.

## Keputusan teknis

- **Custom server (`server.ts`)**: route handler Next.js 16 tidak mendukung WebSocket. SSE dihindari karena browser membatasi 6 koneksi per situs di HTTP/1.1, sehingga menguji dengan banyak tab akan macet.
- **LiveKit** untuk audio/video. Semua pemakaiannya terkurung di `src/infrastructure/livekit-media-gateway.ts` (server) serta `src/client/gateways/media-room.ts`, `video-effects.ts`, `effect-processor.ts`, dan `src/client/settings/use-camera-preview.ts` (browser).
- **Pembatasan ditegakkan di server**: `MeetingSession.mediaPermissions()` menentukan hak, lalu `SessionRunner` menyamakannya di LiveKit. Jangan hanya menyembunyikan tombol.
- **Akun seperti Zoom**: membuat dan mengelola rapat butuh akun, bergabung tidak. Aturannya di `src/domain/account` dan `src/application/use-cases/accounts.ts`; route-nya `/api/auth/{register,login,logout,me}`. Pemilik rapat (`Meeting.ownerId`) dikenali dari cookie, juga di WebSocket (`SocketGateway` membacanya saat koneksi dibuka).
- **Login**: password diacak dengan scrypt bawaan Node (ongkosnya ikut disimpan, jadi bisa dinaikkan). Cookie `asway_session` berisi token acak, HttpOnly, SameSite=Lax, berlaku 30 hari; database hanya menyimpan sidik jari SHA-256-nya. `Secure` dipasang bila permintaannya HTTPS, jadi **proxy di production harus mengirim `X-Forwarded-Proto`**. Salah password dibatasi 10 kali per email per 15 menit; hitungannya di memori.
- **Postgres** (`src/infrastructure/postgres`) memakai `pg` tanpa ORM. Tabel dibuat `migrations.ts` saat server menyala; tambah migrasi baru di ujung, jangan mengubah yang lama. Container-nya milik proyek ini sendiri (`asway-meeting-postgres-1`, port 5433), memakai image `postgres:18-alpine` yang sudah ada. Container `mmivf-postgres-1` milik proyek lain, jangan dipakai.
- **Rapat dari sebelum ada login** disalin sekali dari `.data/meetings.json` ke tabel `meetings` dengan `claim_token`. Saat pembuatnya masuk di browser lamanya, `meetingsApi.claimLegacy()` menukar bukti di localStorage menjadi kepemilikan akun. File JSON-nya dibiarkan sebagai cadangan dan tidak dibaca lagi.
- **Alamat kembali setelah masuk** disimpan di sessionStorage (`openSignIn`), bukan di URL, karena link rapat bisa memuat kunci E2EE.
- **Identitas peserta**: `tabId` membuktikan peserta yang sama setelah refresh; `deviceId` dipakai untuk memblokir yang dikeluarkan. Peserta yang memakai browser atau perangkat lain tetap bisa lolos dari blokir, karena bergabung tidak butuh akun.
- **Breakout room = ruang LiveKit terpisah** (`<ruang utama>-<id room>`), jadi suara dan video benar-benar terisolasi. Tempat setiap orang ada di `Participant.room`; chat, share, reaksi, caption, dan "mute all" hanya berlaku untuk yang seruangan (`MeetingSession.peersOf`). Saat pindah, server mengirim `admitted` dengan kredensial baru, dan klien menyambung ulang.
- **Rekaman lokal** disusun di browser perekam (`src/client/meeting/recorder.ts`): kanvas 1280x720 dan campuran semua suara, lalu diunduh. Hanya Chrome/Edge. Peserta butuh izin host, dan semua orang diberi tahu.
- **Live caption** memakai pengenal suara browser (`src/client/gateways/speech.ts`): setiap orang hanya mentranskrip mikrofonnya sendiri. Di Chrome, suara itu **diproses server Google**. Peserta diberi tahu dan bisa mematikannya di menu Captions.
- **Kunci jawaban kuis** tidak dikirim ke peserta sebelum hasil dibagikan (`src/application/session-view.ts`).
- **Kunci E2EE** dibuat di browser pembuat rapat (`src/client/gateways/e2ee.ts`), disimpan di localStorage, dan dibagikan lewat bagian `#key=` pada link, yang tidak dikirim browser ke server. **Jangan pernah memasukkannya ke permintaan HTTP atau WebSocket.** Tes e2e memeriksa hal ini. Link Google Calendar sengaja tidak memuatnya. Tanpa kunci, klien menolak masuk dan tidak turun ke mode biasa.
- **Deploy ke VPS** meniru MMI Beauty Studio (`../beauty-studio-mmi/deploy/vps`): `pnpm release` membuat zip, `deploy/vps/install-vps.sh` memasangnya di AlmaLinux di belakang Nginx, dan `.github/workflows/deploy-vps.yml` (tombol manual) memperbaruinya lewat `update-vps.sh` dengan rollback otomatis. Panduannya `deploy/vps/PANDUAN-VPS.md`. Bedanya: ada LiveKit (`asway-livekit.service`, satu domain lewat `/rtc`, media di 7882/udp dan 7881/tcp) dan PostgreSQL 18 dari repo PGDG (hanya lewat soket, login peer, tanpa password); tidak ada password situs, karena peserta bergabung lewat link.
- **Isi zip rilis** (`scripts/build-release.mjs`): `server.ts` dan `next.config.ts` dibundel esbuild, ditambah `.next` dan `node_modules` rata tanpa link. Mode `standalone` Next tidak dipakai, karena dokumentasinya menyatakan tidak bisa digabung dengan server sendiri. Kompiler Next (`@next/swc-*`) dibuang, jadi `next.config.mjs` di zip harus sudah JavaScript. Paket baru yang dipakai saat berjalan harus ada di `dependencies`.
- **`LIVEKIT_INTERNAL_URL`** dipakai server untuk mengatur ruangan, sehingga API LiveKit tidak perlu dibuka ke internet; browser memakai `LIVEKIT_URL`. `BIND_ADDRESS=127.0.0.1` membuat aplikasi hanya bisa dibuka lewat Nginx. `/api/health` memeriksa database dan menyebut versi (`APP_BUILD`).
- **Berbagi link rapat** (`src/client/invite/share-invite.tsx`) dipakai di undangan beranda dan di "Info rapat dan undangan": link yang bisa diklik, salin, WhatsApp, email, dan menu berbagi bawaan perangkat. Kiriman WhatsApp sengaja tanpa kunci E2EE, karena teksnya menjadi bagian URL `wa.me`. Di localhost tampil keterangan bahwa linknya hanya terbuka di komputer itu.
- **Terjemahan caption** memakai Translator API bawaan Chrome (`src/client/gateways/translator.ts`), jadi teks diterjemahkan di perangkat. Paket bahasa hanya bisa diunduh setelah klik pengguna, karena itu `translateCaptions` dipanggil langsung dari menu.
- **Share ke semua room** memakai ruang LiveKit tersendiri (`<ruang utama>-all`) yang hanya berisi share. Penonton tidak diberi akses ke ruang utama, karena dengan begitu mereka bisa ikut mendengarnya. Lihat `SessionRunner.syncRoomShare` dan `MediaRoom.joinRoomShare`.
- **Bahan rapat** (polling, susunan breakout, whiteboard) ada di `.data/materials.json`. `MeetingSession.materialsVersion` naik saat berubah, lalu `SessionRunner` menyimpannya. Menu "Siapkan polling" dan "Siapkan breakout rooms" di beranda ditolak selama rapat dibuka, karena sesi memegang salinannya sendiri.
- **MediaPipe disajikan dari server sendiri**: mesinnya dari `node_modules` lewat `/vision/<versi>/<file>`, modelnya di `public/models`. Efek latar, avatar, dan immersive view jadi tidak butuh internet. Versi `@mediapipe/tasks-vision` dikunci; bila diubah, samakan `VISION_VERSION` di `src/contracts/index.ts`.
- **Immersive view** (`src/client/gateways/person-cutout.ts`): mencari tepi orang mahal, jadi dilakukan bergiliran satu orang dengan jatah 35% waktu, sedangkan videonya digambar terus memakai tepi terakhir.
- **Avatar** (`src/client/avatars.ts`, `face-pose.ts`, `effect-processor.ts`) digambar di browser pengirim, jadi gambar kamera asli tidak terkirim. `Participant.avatar` memberi tahu penonton supaya tidak mencoba memotongnya. Untuk menambah karakter, isi `AVATARS` dan `LOOKS`.
- **Rekaman cloud** (`src/application/broadcasts.ts`): yang diinginkan host dicatat di `MeetingSession.broadcast`, lalu `Broadcasts` membuat mesin perekam mengikutinya dan memeriksa statusnya tiap 1,5 detik. Karena itu rekaman juga berhenti rapi saat rapat berakhir, dan rekaman yang tertinggal saat server mati dibereskan oleh `recover()`.
- **Halaman `/recorder`** (`src/client/recorder`) dibuka oleh Chrome di container egress sebagai peserta tak terlihat. Keadaan rapatnya datang dari WebSocket lewat pesan `observe` dengan kunci sekali pakai (`LiveSession.observers`), tanpa passcode rapat. Gambarnya disusun `SceneComposer`, sama dengan rekaman lokal, jadi whiteboard dan anotasi ikut terekam.
- **Stream key** hanya diteruskan ke egress; tidak disimpan, tidak masuk log, dan tidak dikirim ke peserta.
- **Ruang LiveKit yang kosong** dibiarkan terbuka 6 jam (`EMPTY_ROOM_SECONDS`). Bawaannya 20 detik, dan itu mematikan rekaman saat semua orang di breakout room.
- **File rekaman** dibuka lewat `/api/recordings/<kunci>/<bagian>`; kuncinya milik pemilik atau link berbagi, karena elemen `<video>` tidak bisa mengirim header. Untuk pindah ke S3, ganti `RecordingFiles` dan output di `LiveKitEgressExporter`.
- **Dua bahasa** (`src/client/i18n`): teks Indonesia di kode menjadi kuncinya, `t("Simpan")`, dan `en.ts` berisi padanan Inggrisnya. TypeScript menolak teks yang belum terdaftar. Bahasa dipilih dari `navigator.languages` (Jawa dan Sunda ikut Indonesia, bahasa lain ikut Inggris) atau dari pilihan pengguna di beranda dan Pengaturan > Umum.
- **Jam selalu 24 jam** di kedua bahasa (`formatTime` dan `formatDateTime` di `src/client/format.ts`; jangan memanggil `toLocaleTimeString` langsung). Kolom "Jam mulai" memakai dua pilihan (jam dan menit per 5 menit), bukan `<input type="time">`, karena kolom bawaan browser mengikuti pengaturan laptop dan bisa menampilkan AM/PM.
- **Pesan server tetap berbahasa Indonesia** dan diterjemahkan di browser penerima (`server-messages.ts`), karena satu rapat bisa berisi peserta dengan bahasa berbeda. Tes unit gagal bila ada `DomainError` baru yang belum punya padanan.
- **Foto profil**: opsional; tanpa foto yang tampil inisial nama (`src/client/photo.ts`, komponen `Avatar`). Dipilih sebelum masuk atau di Pengaturan > Profil, dipotong menjadi 256x256 di browser, dan disimpan di localStorage; belum ikut akun. Di server fotonya hanya ada di memori (`Participant.photo`) selama orangnya di rapat; tampilan rapat hanya membawa id-nya, gambarnya diambil lewat `/api/meetings/<kode>/photos/<id>`. Host bisa menyembunyikan semua foto (`allowPhotos`), dan "Suspend aktivitas peserta" ikut mematikannya. Pada rapat E2EE foto tetap melewati server.
- **Latar, filter, dan avatar** (`src/client/gateways/effect-processor.ts`, `video-effects.ts`) dipilih terpisah dan bisa dipakai bersamaan; latar gambar juga dipakai di belakang avatar. Semuanya lewat **satu** prosesor yang diganti isinya, bukan ditukar: LiveKit mengirim gambar kamera asli sesaat setiap kali prosesor ditukar, dan prosesor bawaannya juga mengirim satu gambar asli saat mulai. Efek lama tetap tampil sampai yang baru siap. Bila gambar latar gagal dimuat saat kamera dinyalakan, yang dipakai blur. Menghapus unggahan yang sedang dipakai juga menggantinya dengan blur, bukan "Tidak ada".
- **Latar diganti saat kamera mati**: track kameranya dilepas, lalu dibuat baru lengkap dengan efeknya saat dinyalakan. `MediaRoom.setCam` menunggu antrean pengaturan dulu.
- **Latar gambar, video, dan green screen** disusun `src/client/gateways/backdrop-compositor.ts`, shader WebGL sendiri di kanvas yang sama dengan pencari orang (topengnya tekstur di sana). Penyusun LiveKit hanya dipakai untuk blur: ia tidak bisa memberi hasil transparan dan membuat `ImageBitmap` baru setiap latarnya diganti, jadi tidak cocok untuk video.
- **Green screen** (`chroma-key.ts`): `greenScreen` berisi `"auto"`, warna heks, atau null. "auto" membaca tepi gambar tiap 2 detik dan hanya mengenali hijau dan biru, karena warna krem dan kayu terlalu dekat dengan kulit. Bila tidak ditemukan, orangnya dipotong seperti biasa dan pratinjau memberi tahu, supaya ruangan tidak bocor. Warna yang dipilih sendiri selalu dipakai apa adanya, termasuk bila hasilnya bolong. Blur selalu memakai pencari orang.
- **Video latar** diunduh utuh lalu diputar berulang tanpa suara di browser pengirim. Cuplikan kecilnya disimpan di localStorage (`poster`). `sea.mp4` dan `aurora.mp4` buatan sendiri, berulang tiap 8 detik.
- **Unggahan latar** (`src/application/use-cases/backgrounds.ts`, `src/infrastructure/google-drive.ts`) meniru ERP MMI (`go-mmi-entis2-dev/app/core/google_drive.go` dan `app/utils/upload_queue.go`): file ditaruh di `.data/backgrounds` dan langsung bisa dipakai, lalu antrean mengirimnya ke Google Drive dengan service account, mengulang bertahap bila gagal (30 detik sampai 30 menit), dan menghapus yang di disk. Unggahan ke Drive memakai cara dua langkah (resumable), karena cara satu langkah dibatasi 5 MB. File di Drive tetap privat dan dibuka lewat `/api/backgrounds/<id>`. Bedanya dengan ERP: antreannya di `backgrounds.json`, bukan tabel Postgres.
- **Drive aktif bila `GOOGLE_DRIVE_ROOT_FOLDER` dan `GOOGLE_DRIVE_KEY_FILE` diisi**; tanpa itu gambar tinggal di disk, dan yang tertinggal di disk dikirim begitu Drive dipasang. Di komputer ini `.env.local` (diabaikan git) memakai folder root Shared Drive ERP dan menunjuk langsung ke file kunci di proyek ERP, dengan izin pemilik proyek (30 Desember 2026). Filenya ada di subfolder `asway-meeting-backgrounds`. `pnpm start` membaca `.env`, bukan `.env.local`, jadi server production perlu diatur sendiri. Folder `keys/` diabaikan git.
- **Menghapus di Shared Drive**: service account ERP hanya boleh memindahkan ke sampah. Drive menjawab `DELETE` dengan **404** walau filenya ada, jadi 404 tidak berarti sudah terhapus; `GoogleDrive.remove` selalu melanjutkan dengan memindahkannya ke sampah.
- **Tes dan Drive**: server yang dinyalakan Playwright mematikan Drive, dan setiap tes menghapus unggahannya sendiri. Bila menguji server dev yang sudah menyala dengan `.env.local`, unggahan tes tetap sempat masuk ke Drive lalu ke sampah; lebih baik pakai server terpisah lewat `BASE_URL`.
- **Id latar adalah izinnya**: acak, dan hanya disimpan di localStorage pengunggah (`uploadedBackgrounds`); belum ikut akun. Karena tamu pun bisa mengunggah, dibatasi: gambar 5 MB (browser mengubahnya ke JPEG 1920x1080), video MP4/MOV/WebM 30 MB dan 1080p (dikirim apa adanya, termasuk suaranya), serta 300 unggahan atau 2 GB per jam untuk seluruh server. Jenisnya dikenali dari isi file, bukan dari keterangan pengirim.
- **Logo**: `public/asway-logo.png` (lengkap dengan tulisan, 322x380) dan `public/asway-mark.png` (gambarnya saja, dipakai di beranda), keduanya berlatar transparan. Ikon tab ada di `src/app/favicon.ico` dan `icon.png`; `apple-icon.png` sengaja berlatar putih karena iOS menghitamkan bagian transparan. Sumbernya screenshot, jadi buram bila diperbesar; ganti bila ada file SVG atau resolusi besar. Tulisannya cokelat tua dan tidak terbaca di latar gelap.
- **Penyimpanan**: akun, login, dan rapat di Postgres; laporan, rekaman, bahan rapat, lampiran chat, dan latar yang belum terkirim ke Drive di `.data/`; rapat berjalan di memori. Hanya aman untuk satu instance, dan rapat yang berlangsung hilang bila server dimatikan.

## Cara menambah fitur rapat

1. Aturan di `src/domain/session/meeting-session.ts`, dengan tes di `tests/unit`.
2. Perintah di `commandSchema` (`src/contracts/session.ts`) dan penanganannya di `src/application/use-cases/execute-command.ts`.
3. Kejadian baru ditambahkan ke `SessionEvent` lalu disiarkan di `src/application/session-runner.ts`.
4. Tampilan di `src/client/meeting`, dengan tes multi-browser di `tests/e2e`.
5. Teks tampilan lewat `t()` dan `src/client/i18n/en.ts`; pesan `DomainError` ke `server-messages.ts`.

## Jebakan

- Perubahan sisi server baru berlaku setelah `pnpm run dev` dijalankan ulang.
- `server.ts` dan route handler Next memuat salinan modul yang berbeda. Berbagi lewat `src/server/container.ts`, dan kenali error dengan `isDomainError()`, bukan `instanceof`.
- Tes e2e berat karena banyak encoder video. Impor `test` dari `tests/e2e/helpers.ts`, yang menutup semua browser seusai tes.
- Di tes e2e, mute peserta yang tidak memakai pengenal suara tiruan sebelum menyalakan caption. Pengenal suara Chrome yang asli mengubah bunyi bip mikrofon tiruan menjadi kata-kata.
- Kanvas bawaan `VideoTransformer` sudah dipakai WebGL; filter 2D butuh kanvas sendiri.
- `MediaRoom` membuat objek `Room` LiveKit baru untuk setiap koneksi. Jangan dipakai ulang: publikasi yang masih menggantung dari ruangan lama mengunci kamera di ruangan baru.
- `MeetingController.enter()` bisa berjalan dua kali bersamaan saat orang cepat dipindah. Setelah setiap `await`, periksa `this.credentials !== credentials`.
- `MeetingController.wanted` menyimpan mic/kamera terakhir yang diinginkan, supaya yang sudah mute tidak menyala lagi setelah pindah ruangan atau koneksi pulih.
- Kelas lebar di `Select` dan `Input` kalah dari `w-full` bawaannya; bungkus dengan `div` untuk membatasi lebar.
- `pnpm start` wajib diberi `LIVEKIT_URL`, `LIVEKIT_API_KEY`, dan `LIVEKIT_API_SECRET`. Untuk mencoba di komputer sendiri, pakai nilai dari `livekit.dev.yaml`.
- Log LiveKit "could not createOffer with closed peer connection" saat pindah room, dan sesekali 503 "no response from servers" saat peserta keluar, tidak berdampak.
- Next membuang header `Content-Encoding` dari route handler. Kirim isi asli dan biarkan Next yang mengompres.
- Egress 1.16 tetap melapor "aktif" sambil mencoba menyambung tanpa henti bila server RTMP memutus siaran, lalu bisa macet 1 sampai 2 menit. Karena itu `Broadcasts.reconnectStream` memulai pekerjaan baru begitu ada percobaan ulang: tersambung, atau langsung gagal. Siaran yang putus sebelum 30 detik tidak diulang.
- Penerima RTMP untuk tes (`ffmpeg -listen 1`) hanya menerima satu sambungan. Untuk menguji pemulihan siaran, jalankan ulang ffmpeg dalam loop.
- `docker compose up` di dalam `concurrently` tidak sempat mematikan Redis saat Ctrl+C. Karena itu `pnpm run dev:cloud` memakai `scripts/dev-cloud.sh`. Log mesin perekam: `docker compose logs -f egress`.
- `next.config.ts` memuat `allowedDevOrigins: ["host.docker.internal"]`; tanpa itu halaman perekam tidak berjalan di mode dev.
- Halaman perekam memakai meta `notranslate`. Tanpa itu, jendela Google Translate milik Chrome ikut terekam.
- Satu rekaman memakai sekitar 1 inti CPU dan 1 GB memori Docker (2 kamera). Halaman perekam sengaja dibatasi 30 gambar per detik; lebih dari itu egress menghentikan pekerjaan dengan alasan "CPU exhausted". Jalankan tes cloud dengan 2 worker, bukan 3.
- Egress menghitung jatah CPU; tiap rekaman atau siaran memakai 2 dari CPU Docker (`cpu_cost` di `docker-compose.yaml`). Bila habis, permintaan baru ditolak.
- Error hydration dengan atribut asing di `<body>` (misalnya `cz-shortcut-listen`) berasal dari ekstensi browser, bukan aplikasi. `<body>` di `src/app/layout.tsx` memakai `suppressHydrationWarning` untuk itu.
- Jangan panggil `t()` di konstanta modul, karena bahasanya terkunci saat file dimuat. Pakai `msg()` di konstantanya dan `translate()` saat ditampilkan.
- `t()` bukan hook. Pergantian bahasa menggambar ulang seluruh halaman dari `useLanguage()` di komponen teratas (Home, MeetingApp, SharedRecording). Bila nanti memakai `memo()` atau React Compiler, teks di bawahnya tidak ikut berganti kecuali komponennya memanggil `useLanguage()` sendiri.
- Tes e2e memakai `locale: "id-ID"`. `BASE_URL=http://localhost:3100 pnpm exec playwright test` menguji server lain tanpa menyentuh data di server dev. Beri server itu `DATA_DIR` dan `DATABASE_URL` sendiri (database `asway_e2e` sudah disediakan), karena setiap tes mendaftarkan akun baru.
- MediaPipe menulis pesan INFO lewat `console.error`, sehingga penanda "1 Issue" muncul di mode dev. Tidak berdampak.

## Hasil tes terakhir (30 Desember 2026 sampai 2 Januari 2027)

- `pnpm test`: 111 lolos. `pnpm run test:db`: 5 lolos, terhadap Postgres 18.4 sungguhan. `pnpm run lint` dan pemeriksaan tipe bersih. `pnpm run build` berhasil.
- Seluruh `pnpm run test:e2e` (46 skenario, termasuk 3 soal akun dan 1 soal berbagi link) lolos sekali jalan terhadap server production dan database `asway_e2e`, 3 menit (2 Januari 2027). Tombol WhatsApp dan email diperiksa dari isi linknya; mengirim sungguhan dan menu berbagi bawaan perangkat belum dicoba. 3 skenario cloud dilewati.
- **Deploy diuji di container AlmaLinux 10 ARM** (2 Januari 2027, sertifikat buatan sendiri): pemasangan dari nol dan diulang, rapat dua orang lewat HTTPS dengan video dua arah, cookie `Secure`, situs Nginx lain tidak berubah, update oleh user deploy terbatas, rollback, versi rusak kembali otomatis, dan zip berisi link ditolak. Memori sekitar 150 MB saat menganggur. **Belum diuji**: VPS sungguhan, zip x64 (baru dicek isinya), sertifikat Let's Encrypt, firewalld, SELinux, media lewat internet, dan workflow GitHub.
- **Pemasangan pertama di VPS asli gagal** (2 Januari 2027): skrip memilih Node dari nvm di `/root`, yang tidak bisa dibuka user `asway` (203/EXEC). `install-vps.sh` sekarang melewati Node di `/root` dan `/home`, lalu memasang `nodejs` dari dnf bila perlu. Diuji ulang di container dengan Node nvm di PATH: keempat pemeriksaan akhir lolos.
- **Terpasang di VPS asli** (2 Januari 2027): https://aswaymeeting.mashmoshem.tech, versi 2027-01-02T13:23. Dicek dari luar: halaman, login, `/api/health` 200, `/ws` 101, `/rtc/validate` 401, sertifikat sah, 7881/tcp terbuka, port 3220/7880/5432 tertutup, dua situs lain tetap normal. Agent VPS melaporkan `certbot renew --dry-run` lolos untuk ketiga sertifikat. **Belum diuji**: 7882/udp, rapat sungguhan lewat internet, dan deploy dari GitHub. Secrets dan `VPS_APP_DIR` sudah diisi (kunci deploy ada di `~/.ssh/asway_meeting_deploy` di Mac pemilik proyek); user `deploy-asway` sudah dibuat di VPS. Sidik jari host cocok, login dengan kunci itu berhasil, dan sudo-nya terbatas pada `update-vps.sh`. Workflow "Deploy VPS" belum dijalankan ulang setelah itu.
- **Rilis juga bisa dibuat di VPS** dari kode GitHub (diuji 2 Januari 2027 di AlmaLinux 10 ARM, Node 22.24; butuh paket `zip`). Di VPS pemilik proyek, foldernya `/opt/apps/aswaymeeting` (huruf kecil), jadi pasang dengan `--dir /opt/apps/aswaymeeting` dan isi variable GitHub `VPS_APP_DIR` dengan nilai yang sama.
- Login dicoba di luar tes tetap: rapat dari `meetings.json` pindah ke akun; Postgres dimatikan lalu dinyalakan saat server berjalan (permintaan gagal dengan pesan umum, lalu pulih sendiri); server yang dinyalakan tanpa Postgres berhenti dengan pesan yang jelas. **Belum diuji**: rapat yang sedang berlangsung saat Postgres mati.
- Tes latar unggahan mengamati gambar yang diterima peserta lain selama latar diganti-ganti dan kamera dimatikan lalu dinyalakan: tidak ada gambar kamera asli. Diulang 3 kali, 3 lolos. Pengamatnya sendiri dibuktikan dengan memilih "Tidak ada".
- Ganti latar sekitar 0,1 detik, latar pertama sekitar 1 detik (memuat model); diukur di komputer ini dengan kamera tiruan. Potongan orang dan green screen dilihat langsung memakai gambar orang buatan sebagai kamera, dengan layar hijau yang terangnya tidak rata dan dengan dinding krem. **Belum dicoba dengan green screen dan kamera sungguhan.**
- Dua skenario latar diulang 3 kali: 6 dari 6 lolos. Kelancaran di komputer ini (Mac, kamera tiruan 720p): 30 gambar per detik untuk blur, gambar, video, maupun green screen, dengan utas utama sibuk 3 sampai 7%. Laptop lama belum diukur.
- **Google Drive sungguhan diuji dengan satu gambar 23 KB**: jawaban unggah 0,07 detik, sampai di Drive 7 detik kemudian (termasuk membuat folder), dibaca lewat aplikasi 1,4 detik dengan isi yang sama, lalu dipindah ke sampah. Yang lain (pulih setelah gagal, server dinyalakan ulang, video 6 MB) hanya diuji terhadap server Google tiruan (`tests/unit/backgrounds.test.ts`). **Belum diuji**: mengirim video ke Drive sungguhan.
- Foto dan inisial juga dilihat langsung di file rekaman lokal. Rekaman cloud memakai penyusun gambar yang sama, tetapi belum dicoba ulang.
- Tes bahasa mencari kata Indonesia di layar Inggris: beranda beserta dialognya, prejoin, dan menu serta dialog utama rapat. Layar yang jarang muncul (interpreter aktif, breakout yang sedang berjalan, siaran langsung, laporan berisi data) hanya dijamin lewat kamus bertipe, belum dilihat dalam bahasa Inggris.
- Sebelum fitur bahasa, foto profil, dan latar unggahan ditambahkan, dan **belum diulang sesudahnya**:
  - `pnpm run test:e2e:cloud` (3 skenario) diulang 2 kali terhadap server production: 6 dari 6 lolos.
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

1. Uji rapat di https://aswaymeeting.mashmoshem.tech dengan HP yang memakai data seluler, lalu siapkan deploy dari GitHub (`deploy/vps/PANDUAN-VPS.md`; `VPS_APP_DIR=/opt/apps/aswaymeeting`).
2. Lupa password dan verifikasi email; tentukan dulu layanan pengirim emailnya.
3. Coba siaran ke YouTube atau Twitch dengan stream key milik pemilik proyek.
4. Tahap 3 (AI), butuh API key dan persetujuan biaya. Transkrip dari live caption di `MeetingState.captions` bisa menjadi bahan ringkasan, tetapi saat ini hanya ada di browser masing-masing.
