# Absen SSP

Web app PWA offline-first untuk petugas **PT Sirla Sirli Puteri** (scan QR absensi Berangkat/Pulang & pengajuan bon).

## 1. Pengaturan Wajib Sebelum Deploy

Buka file `src/config.js` dan isi `API_URL` dengan URL `/exec` dari Google Apps Script Anda:

```js
export const API_URL = 'https://script.google.com/macros/s/DEPLOYMENT_ID_ANDA/exec';
```

> Catatan: Anda juga bisa menyetel environment variable `VITE_API_URL` saat build jika tidak ingin mengubah `src/config.js` secara langsung.

## 2. Deploy ke GitHub Pages

Proyek ini sudah dilengkapi workflow GitHub Actions (`.github/workflows/deploy.yml`).

1. Buat repository baru di GitHub, lalu push seluruh isi folder ini ke branch `main`.
2. Buka **Settings -> Pages** di repository GitHub Anda.
3. Pada bagian **Build and deployment -> Source**, pilih **GitHub Actions**.
4. Setiap kali Anda push ke branch `main`, GitHub otomatis menjalankan `npm install` + `npm run build` dan menerbitkan hasil statisnya ke GitHub Pages (HTTPS).

## 3. Pengembangan Lokal (Opsional, Memerlukan Node.js >= 18)

```bash
npm install
npm run dev
```

Untuk build produksi lokal:

```bash
npm run build
npm run preview
```

## 4. Struktur Modul

- `src/config.js` — `API_URL` dan konstanta aplikasi
- `src/api.js` — komunikasi `POST URLSearchParams` ke Apps Script (`/exec`)
- `src/store.js` — manajemen state dan `localStorage` kunci `absenSSP_v4`
- `src/antrian.js` — pemrosesan antrian latar belakang & sinkronisasi berkala
- `src/scanner.js` — kamera `facingMode: 'environment'`, decode `jsQR@1.4.0` tiap 70 ms, dan foto cadangan
- `src/suara.js` — generator WAV sinus iOS-friendly, WebAudio fallback, dan getar
- `src/ui-absen.js` — antarmuka tab Absensi, rekap per proyek, Pindah & Batalkan
- `src/ui-bon.js` — antarmuka tab Pengajuan Bon, format ribuan, validasi bon ganda
- `public/sw.js` & `public/manifest.webmanifest` — dukungan PWA offline

## 5. Daftar Uji (Gunakan Salinan Spreadsheet)

- [ ] Login dengan PIN benar dan salah
- [ ] Scan Berangkat, pilih proyek, data masuk ke sheet
- [ ] Scan kedua di hari yang sama ditolak
- [ ] Scan Pulang mengikuti proyek Berangkat
- [ ] Mode pesawat: absen dan bon tersimpan, terkirim saat online
- [ ] Pindah dan Batalkan, sebelum dan sesudah terkirim
- [ ] Bon ganda untuk orang yang sama ditolak
- [ ] Kamera, suara, dan foto cadangan di iPhone dan Android
