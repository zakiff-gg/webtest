import { webAbsenBatch, webAjukanBonBatch, webSync } from './api.js';
import { ABSEN_BATCH_LIMIT, BON_BATCH_LIMIT, SYNC_INTERVAL_MS } from './config.js';
import {
  applySyncData,
  clearPinOnly,
  ensureCurrentDay,
  getSnapshot,
  resolveAbsenBatchResults,
  resolveBonBatchResults,
} from './store.js';

let inFlight = null;
let pendingFollowUp = false;
let syncTimer = null;
let handlers = {
  onPinRejected: () => {},
  onToast: () => {},
  onSyncStateChange: () => {},
};

export function configureAntrian(nextHandlers) {
  handlers = { ...handlers, ...nextHandlers };
}

async function runAbsenFlush(pin) {
  while (navigator.onLine) {
    const snap = getSnapshot();
    if (!snap.queue.length || !snap.pin) break;

    const batch = snap.queue.slice(0, ABSEN_BATCH_LIMIT);
    const res = await webAbsenBatch(pin, batch);

    if (res?.kode === 'PIN') {
      clearPinOnly();
      handlers.onPinRejected();
      return { aborted: true };
    }

    if (res?.status !== 'SUKSES' || !Array.isArray(res.hasil)) {
      throw new Error(res?.pesan || 'Gagal mengirim batch absensi');
    }

    resolveAbsenBatchResults(res.hasil);

    for (const h of res.hasil) {
      if (h.status !== 'SUKSES') {
        const tone = h.status === 'SUDAH_ABSEN' ? 'warn' : 'err';
        handlers.onToast(h.pesan || `Absen ditolak (${h.status})`, tone);
      }
    }
  }
  return { aborted: false };
}

async function runBonFlush(pin) {
  while (navigator.onLine) {
    const snap = getSnapshot();
    if (!snap.bonQueue.length || !snap.pin) break;

    const batch = snap.bonQueue.slice(0, BON_BATCH_LIMIT);
    const res = await webAjukanBonBatch(pin, batch);

    if (res?.kode === 'PIN') {
      clearPinOnly();
      handlers.onPinRejected();
      return { aborted: true };
    }

    if (res?.status !== 'SUKSES' || !Array.isArray(res.hasil)) {
      throw new Error(res?.pesan || 'Gagal mengirim batch bon');
    }

    resolveBonBatchResults(res.hasil);

    for (const h of res.hasil) {
      if (h.status === 'SUKSES' && h.peringatan) {
        handlers.onToast(h.peringatan, 'warn');
      } else if (h.status !== 'SUKSES') {
        handlers.onToast(h.pesan || `Bon gagal (${h.status})`, 'err');
      }
    }
  }
  return { aborted: false };
}

/**
 * Mengirim antrian yang tertunda lalu menyinkronkan data terbaru dari server.
 */
export async function syncNow({ includeSync = true, silent = true } = {}) {
  ensureCurrentDay();
  const snap = getSnapshot();
  if (!snap.pin) return { ok: false, reason: 'NO_PIN' };

  if (!navigator.onLine) {
    if (!silent) handlers.onToast('Sedang offline, data tersimpan di HP', 'warn');
    return { ok: false, reason: 'OFFLINE' };
  }

  if (inFlight) {
    pendingFollowUp = true;
    return inFlight;
  }

  handlers.onSyncStateChange(true);
  inFlight = (async () => {
    try {
      const pin = getSnapshot().pin;
      const absenRes = await runAbsenFlush(pin);
      if (absenRes.aborted) return { ok: false, reason: 'PIN' };

      const bonRes = await runBonFlush(pin);
      if (bonRes.aborted) return { ok: false, reason: 'PIN' };

      if (includeSync) {
        const syncRes = await webSync(pin);
        if (syncRes?.kode === 'PIN') {
          clearPinOnly();
          handlers.onPinRejected();
          return { ok: false, reason: 'PIN' };
        }
        if (syncRes?.status !== 'SUKSES') {
          throw new Error(syncRes?.pesan || 'Sinkronisasi gagal');
        }
        applySyncData(syncRes);
      }

      if (!silent) {
        handlers.onToast('Sinkronisasi selesai', 'ok');
      }
      return { ok: true };
    } catch (err) {
      if (!silent) {
        handlers.onToast(err?.message || 'Gagal terhubung ke server', 'err');
      }
      return { ok: false, error: err };
    } finally {
      inFlight = null;
      handlers.onSyncStateChange(false);
      if (pendingFollowUp) {
        pendingFollowUp = false;
        syncNow({ includeSync, silent: true });
      }
    }
  })();

  return inFlight;
}

export function triggerBackgroundFlush() {
  if (!navigator.onLine) return;
  const snap = getSnapshot();
  if (!snap.pin) return;
  if (snap.queue.length === 0 && snap.bonQueue.length === 0) return;
  syncNow({ includeSync: false, silent: true });
}

export function startAutoSync() {
  stopAutoSync();
  syncTimer = setInterval(() => {
    ensureCurrentDay();
    const snap = getSnapshot();
    if (!snap.pin || !navigator.onLine) return;
    // Sesuai spesifikasi: sinkron tiap 60 detik jika antrian absen kosong
    if (snap.queue.length === 0) {
      syncNow({ includeSync: true, silent: true });
    }
  }, SYNC_INTERVAL_MS);
}

export function stopAutoSync() {
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
}
