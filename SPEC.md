# Spesifikasi Rebuild Web App Absen SSP

## Ringkasan
Absen SSP adalah web app satu halaman untuk petugas **PT Sirla Sirli Puteri**. Petugas memindai QR karyawan memakai HP untuk absen Berangkat atau Pulang, dan mencatat pengajuan bon. Data disimpan dulu di HP, lalu dikirim ke Google Sheets lewat Apps Script di latar belakang.

- **Pengguna**: Petugas lapangan, login dengan PIN
- **Bentuk**: Vite + JavaScript biasa (ES modules), `jsQR 1.4.0` di-bundle via npm, PWA (Service Worker)
- **Hosting**: GitHub Pages (build statis) agar kamera live dapat dipakai via HTTPS
- **Backend**: Google Apps Script Web App (URL `/exec`) dan Google Sheets
- **Bahasa antarmuka**: Indonesia
- **Prinsip utama**: scan harus langsung berhasil tanpa menunggu server, juga saat sinyal putus.

## Token Tampilan
- `bg`: `#14112b`
- `card`: `#211a45`
- `line`: `#3a2f70`
- `ink`: `#f4eeff`
- `soft`: `#b4a6e0`
- `accent`: `#7c5cff`
- `ok`: `#35d0a3`
- `warn`: `#ffc94a`
- `err`: `#ff6b6b`
- Input berlatar `#19133a`. Sudut kartu `16 px`, tombol dan input `12 px`. Font sistem. Lebar maksimal `480 px`.

## API & Penyimpanan
Semua permintaan adalah `POST` ke URL `/exec` dengan body `URLSearchParams`, tanpa header `application/json`:
- `webSync`: kirim `pin` -> balas `status`, `karyawan[{uid,nama,posisi}]`, `proyek[]`, `absensi[{uid,nama,jenis,jam,proyek}]`, `bonMenunggu{uid:jumlah}`
- `webAbsenBatch`: kirim `pin`, `items` (JSON, maks. 10) -> balas `status`, `hasil[{id,status,pesan}]`
- `webAjukanBonBatch`: kirim `pin`, `items` (JSON, maks. 5) -> balas `status`, `hasil[{id,status,pesan,peringatan}]`

Kunci `localStorage`: `absenSSP_v4` berisi `pin`, `karyawan`, `proyek`, `proyekDipilih`, `tanggal`, `absen`, `queue`, `syncedAt`, `bonQueue`, `bonLog`, `bonMenunggu`.
