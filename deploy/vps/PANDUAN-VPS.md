# Panduan deploy Asway Meeting di VPS (AlmaLinux + Nginx)

Caranya sama dengan MMI Beauty Studio: zip rilis dipasang dengan satu skrip, lalu update berikutnya lewat tombol di GitHub. Contoh di panduan ini memakai VPS yang sama (`189.30.160.194`, SSH port `2222`) dan domain `meeting.mashmoshem.tech`. Ganti bila berbeda.

## Cara kerjanya

```
Browser ──HTTPS──> Nginx ──> aplikasi Node di 127.0.0.1:3220 ──> PostgreSQL 18 (soket lokal)
        ──WSS /rtc─> Nginx ──> LiveKit di 127.0.0.1:7880
        ──suara & video──> LiveKit langsung, 7882/udp (cadangan 7881/tcp)
```

- **Satu domain.** Aplikasi dan LiveKit memakai domain dan sertifikat HTTPS yang sama.
- **Dua service.** `asway-meeting` (aplikasi) dan `asway-livekit` (suara dan video). Keduanya hidup lagi sendiri setelah crash atau reboot.
- **Database tanpa password.** PostgreSQL 18 dipasang dari repo resminya bila belum ada, tanpa port jaringan. Aplikasi dikenali dari user Linux-nya (`asway`). Postgres lain, misalnya di Docker, tidak disentuh.
- **Situs lain aman.** Skrip hanya menambah satu file `/etc/nginx/conf.d/asway-meeting.conf`. Bila Nginx menolaknya, file itu dikembalikan seperti semula.
- **Kunci rahasia** dibuat sendiri oleh skrip dan hanya ada di `/etc/asway-meeting/` di VPS. Tidak ada di zip maupun di GitHub.

Yang berbeda dari Beauty Studio: tidak ada password untuk seluruh situs, karena peserta harus bisa bergabung lewat link. Artinya **siapa pun yang membuka alamatnya bisa membuat akun**.

## Yang perlu disiapkan

| | Keterangan |
|---|---|
| DNS | A record `meeting` → IP VPS. Cek dengan `dig +short meeting.mashmoshem.tech`. Tanpa proxy (di Cloudflare: awan abu-abu). |
| VPS | AlmaLinux 8/9/10 dengan akses root. Sisa RAM 1 GB atau lebih dan disk 2 GB. |
| Firewall hosting | Di hPanel: *VPS → Security → Firewall*, izinkan **7882/udp** dan **7881/tcp**, selain 80 dan 443. Bila tidak ada firewall yang aktif di hPanel, lewati. |

Kebutuhan internet VPS naik mengikuti jumlah peserta, karena video setiap orang dikirim ke semua peserta lain. Perkiraan kasar: 2 Mbps per video yang dikirim ke satu penonton.

## Langkah 1: buat zip rilis (di Mac)

```bash
pnpm release
```

Hasilnya `release/asway-meeting-<waktu>.zip`, untuk Linux x64. VPS ARM: `RELEASE_CPU=arm64 pnpm release`.

## Langkah 2: kirim zip ke VPS (di Mac)

```bash
ssh -p 2222 root@189.30.160.194 mkdir -p /opt/apps/aswayMeeting/releases
scp -P 2222 release/asway-meeting-<waktu>.zip root@189.30.160.194:/opt/apps/aswayMeeting/releases/
```

Bisa juga lewat File Manager di hPanel Hostinger.

## Langkah 3: pasang (di VPS, bisa oleh agent Hostinger)

Teks di bawah bisa langsung diberikan ke agent Hostinger:

> Tolong pasang aplikasi Asway Meeting dari zip `/opt/apps/aswayMeeting/releases/asway-meeting-<waktu>.zip`:
>
> ```bash
> cd /opt/apps/aswayMeeting/releases
> mkdir asway-meeting-<waktu> && cd asway-meeting-<waktu>
> unzip -q ../asway-meeting-<waktu>.zip
> sudo bash vps/install-vps.sh --domain meeting.mashmoshem.tech --email <email-admin>
> ```
>
> Aturan:
> - Jangan mengubah situs Nginx yang lain.
> - Jangan menjalankan `docker compose up` di `/opt/apps`, dan jangan mengubah Postgres yang sudah ada.
> - Jangan menampilkan isi folder `/etc/asway-meeting`.
> - Kalau skrip berhenti dengan pesan "GAGAL", laporkan pesannya tanpa mengubah apa pun.

Di akhir, skrip memeriksa empat hal: halaman (200), aplikasi dan database (200), WebSocket rapat (101), dan LiveKit (401, karena tanpa izin). Skrip aman diulang: database, file pengaturan, dan data rapat dipertahankan.

## Langkah 4: uji

1. Buka `https://meeting.mashmoshem.tech` → **Buat akun**.
2. **Mulai rapat baru**, lalu buka linknya di HP yang memakai **data seluler** (bukan Wi-Fi yang sama).
3. Suara dan video harus mengalir dua arah. Kalau halamannya terbuka tetapi video hitam atau "Menyambung ulang…", port 7882/udp dan 7881/tcp belum terbuka di firewall hosting.

## Deploy otomatis dari GitHub (untuk update)

Setelah pemasangan pertama, semua update cukup satu tombol. GitHub menjalankan lint dan tes, membuat zip, mengirimnya ke VPS, lalu `update-vps.sh` memasangnya dengan rollback otomatis bila gagal.

### Penyiapan (sekali saja)

**a. Buat pasangan kunci SSH khusus deploy** (di Mac):

```bash
ssh-keygen -t ed25519 -N "" -C github-deploy-asway -f ~/.ssh/asway_meeting_deploy
cat ~/.ssh/asway_meeting_deploy.pub
```

Yang tercetak adalah kunci **publik**, aman dibagikan. File tanpa `.pub` adalah kunci **privat**: jangan ditempel di chat mana pun.

**b. Buat user `deploy-asway` di VPS** (boleh oleh agent Hostinger):

```bash
cd /opt/apps/aswayMeeting/releases/asway-meeting-<waktu>
sudo bash vps/setup-deploy-user.sh --key "<KUNCI-PUBLIK>" --host 189.30.160.194
```

User ini hanya bisa login dengan kunci, mengunggah ke `releases/`, dan menjalankan `update-vps.sh`. Namanya sengaja berbeda dari user `deploy` milik Beauty Studio, supaya kunci satu proyek tidak bisa men-deploy proyek lain. Di akhir, skrip mencetak isi untuk GitHub.

**c. Isi GitHub.** Buka repo → *Settings → Secrets and variables → Actions*:

| Tab | Nama | Isi |
|---|---|---|
| Secrets | `VPS_HOST` | `189.30.160.194` |
| Secrets | `VPS_USER` | `deploy-asway` |
| Secrets | `VPS_PORT` | `2222` |
| Secrets | `VPS_SSH_KEY` | seluruh isi file `~/.ssh/asway_meeting_deploy` (kunci privat) |
| Secrets | `VPS_KNOWN_HOSTS` | semua baris known_hosts yang dicetak skrip langkah b |
| Variables | `VPS_APP_DIR` | hanya bila bukan `/opt/apps/aswayMeeting` |
| Variables | `RELEASE_CPU` | hanya untuk VPS ARM: `arm64` |

Dari terminal Mac, kunci privat bisa diisi tanpa disalin: `gh secret set VPS_SSH_KEY < ~/.ssh/asway_meeting_deploy`.

**d. Commit dan push** seluruh perubahan, termasuk `.github/workflows/deploy-vps.yml`.

### Cara deploy

Repo di GitHub → tab **Actions** → **Deploy VPS** → **Run workflow**.

- Hijau: versi baru sudah berjalan.
- Merah di job *build*: VPS tidak berubah.
- Merah di job *deploy*: versi lama tetap berjalan.

**Deploy saat tidak ada rapat.** Rapat yang sedang berlangsung ada di memori, jadi terputus saat aplikasi diganti.

## Update manual dan rollback

```bash
sudo bash /opt/apps/aswayMeeting/bin/update-vps.sh /opt/apps/aswayMeeting/releases/asway-meeting-<waktu>.zip
sudo bash /opt/apps/aswayMeeting/bin/update-vps.sh --rollback
```

Sebelum setiap update, database dicadangkan ke `/var/backups/asway-meeting` (10 terakhir). Rollback hanya mengganti aplikasinya, bukan isi database.

Bila `install-vps.sh`, `update-vps.sh`, file service, atau versi LiveKit berubah, jalankan ulang `install-vps.sh` sekali sebagai root dari zip terbaru. Demi keamanan, deploy dari GitHub tidak bisa mengganti skrip yang berjalan sebagai root.

## Latar unggahan ke Google Drive (opsional)

Tanpa ini, unggahan disimpan di VPS. Kunci ini sebaiknya milik service account tersendiri yang hanya bisa membuka folder untuk aplikasi ini, bukan kunci ERP.

```bash
sudo install -m 640 -o root -g asway <file-kunci>.json /etc/asway-meeting/google-drive.json
sudo nano /etc/asway-meeting/asway-meeting.env   # isi GOOGLE_DRIVE_ROOT_FOLDER dan GOOGLE_DRIVE_KEY_FILE
sudo systemctl restart asway-meeting
```

## Yang belum termasuk

- **Rekaman cloud dan live streaming** dimatikan di VPS. Keduanya butuh Redis dan LiveKit Egress, sekitar 4 GB RAM dan 2 inti CPU per rekaman. Rekaman lokal dari browser tetap bisa.
- **Jaringan yang hanya mengizinkan port 443** (sebagian kantor dan hotel) tidak bisa menerima suara dan video. Itu butuh server TURN dengan domain tersendiri.
- **Cadangan harian.** Yang otomatis hanya sebelum update. Aktifkan backup VPS di hPanel, atau cadangkan database dan `/var/lib/asway-meeting` sendiri.

## Perintah sehari-hari

| Keperluan | Perintah |
|---|---|
| Status | `systemctl status asway-meeting asway-livekit postgresql-18` |
| Log aplikasi | `journalctl -u asway-meeting -f` |
| Log suara dan video | `journalctl -u asway-livekit -f` |
| Restart | `sudo systemctl restart asway-meeting` |
| Versi berjalan | `curl -s http://127.0.0.1:3220/api/health` |
| Cadangkan database | `cd / && sudo -u postgres /usr/pgsql-18/bin/pg_dump -h /run/postgresql -Fc asway > asway.dump` |

## Kalau ada masalah

| Gejala | Penyebab dan solusi |
|---|---|
| Halaman terbuka, tetapi suara dan video tidak masuk | 7882/udp dan 7881/tcp belum terbuka di firewall hosting, atau LiveKit salah mengenali IP. Lihat log LiveKit, lalu ulangi `install-vps.sh` dengan `--ip <IP-publik-VPS>`. |
| `GAGAL: sertifikat HTTPS gagal dibuat` | DNS belum mengarah ke VPS atau port 80 tertutup. Cek `dig +short`, lalu ulangi langkah 3. |
| `GAGAL: port ... sudah dipakai` | Ulangi dengan `--port` atau `--livekit-port` lain. Port 7881 dan 7882 tidak bisa dipakai bersama LiveKit lain. |
| `GAGAL: Node.js ... terlalu lama` | Butuh Node 22 atau lebih baru. Node lama mungkin dipakai aplikasi lain, jadi tidak diganti otomatis. |
| Log berisi `203/EXEC` dan path Node di `/root/.nvm` | Zip lama memakai Node dari nvm milik root, yang tidak bisa dibuka service. Pakai zip terbaru, atau jalankan `PATH=/usr/sbin:/usr/bin bash vps/install-vps.sh ...`. |
| `GAGAL: domain ... sudah dipakai` | Ada blok `server` lain untuk domain ini di Nginx. Hapus blok itu, lalu ulangi. |
| Langsung keluar lagi setelah masuk | Situs dibuka lewat proxy yang tidak meneruskan HTTPS. Pastikan DNS langsung ke VPS. |
| GitHub: `Host key verification failed` | `VPS_KNOWN_HOSTS` salah, atau `VPS_PORT` belum diisi. Jalankan ulang `setup-deploy-user.sh`. |
| GitHub: `Permission denied (publickey)` | `VPS_SSH_KEY` bukan pasangan kunci publik di VPS, atau `VPS_USER` salah. |
| GitHub: `sudo: a password is required` | `VPS_APP_DIR` tidak sama dengan folder pemasangan, atau `setup-deploy-user.sh` belum dijalankan. |
| 502 Bad Gateway | Aplikasi mati. Lihat `journalctl -u asway-meeting -n 50`. |

## Lokasi file di VPS

| File | Isi |
|---|---|
| `/opt/apps/aswayMeeting/` | `app` (berjalan), `app.prev` (sebelumnya), `bin`, `releases` |
| `/etc/asway-meeting/asway-meeting.env` | Pengaturan dan kunci (hanya root) |
| `/etc/asway-meeting/livekit.yaml` | Pengaturan LiveKit, dibuat ulang setiap pemasangan |
| `/var/lib/asway-meeting/` | Laporan, bahan rapat, lampiran chat, latar unggahan |
| `/var/lib/pgsql/18/data` | Database |
| `/var/backups/asway-meeting/` | Cadangan database sebelum update |
| `/etc/nginx/conf.d/asway-meeting.conf` | Situs Nginx, dibuat ulang setiap pemasangan |
| `/etc/sudoers.d/asway-meeting-deploy` | Izin user `deploy-asway` |
