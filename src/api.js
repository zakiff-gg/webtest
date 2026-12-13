import { API_URL, isApiConfigured } from './config.js';

const REQUEST_TIMEOUT_MS = 20_000;

/**
 * Mengirim POST URLSearchParams ke Google Apps Script Web App (/exec).
 * Tidak menggunakan header application/json agar tidak memicu preflight CORS.
 */
async function postAction(action, params = {}) {
  if (!isApiConfigured()) {
    throw new Error('API_URL belum dikonfigurasi di src/config.js');
  }

  const body = new URLSearchParams();
  body.set('action', action);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) {
      body.set(key, String(value));
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(API_URL, {
      method: 'POST',
      body,
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const text = await response.text();
    try {
      return JSON.parse(text);
    } catch {
      throw new Error('Respons server bukan JSON yang valid');
    }
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error('Koneksi ke server habis waktu');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function webSync(pin) {
  return postAction('webSync', { pin });
}

export function webAbsenBatch(pin, items) {
  return postAction('webAbsenBatch', {
    pin,
    items: JSON.stringify(items),
  });
}

export function webAjukanBonBatch(pin, items) {
  return postAction('webAjukanBonBatch', {
    pin,
    items: JSON.stringify(items),
  });
}
