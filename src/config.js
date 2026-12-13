/**
 * Konfigurasi utama Absen SSP.
 * Ganti API_URL dengan URL Web App Google Apps Script (/exec) dari file lama.
 */
export const API_URL =
  import.meta.env.VITE_API_URL ||
  'https://script.google.com/macros/s/GANTI_DENGAN_DEPLOYMENT_ID/exec';

export const APP_TITLE = 'Absen SSP - Scan QR';
export const COMPANY_NAME = 'PT Sirla Sirli Puteri';

/** Kunci localStorage wajib dipertahankan agar antrian di HP petugas tidak hilang */
export const STORAGE_KEY = 'absenSSP_v4';
/** Kunci pendamping untuk menyimpan 8 catatan scan terakhir agar tahan refresh */
export const SCAN_LOG_KEY = 'absenSSP_v4_scanLog';

export const ABSEN_BATCH_LIMIT = 10;
export const BON_BATCH_LIMIT = 5;
export const BON_LOG_LIMIT = 30;
export const SCAN_LOG_LIMIT = 8;
export const MANUAL_SEARCH_LIMIT = 8;

export const SYNC_INTERVAL_MS = 60_000;
export const PROJECT_SHEET_TIMEOUT_MS = 30_000;
export const SCAN_INTERVAL_MS = 70;
export const SCAN_MAX_WIDTH = 720;
export const BACKUP_PHOTO_MAX_DIM = 1000;
export const MIN_BON_AMOUNT = 1000;
export const UNKNOWN_PROJECT = 'Tidak Diketahui';

export function isApiConfigured() {
  return (
    typeof API_URL === 'string' &&
    API_URL.startsWith('http') &&
    !API_URL.includes('GANTI_DENGAN_DEPLOYMENT_ID')
  );
}
