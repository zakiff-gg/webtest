import {
  BON_LOG_LIMIT,
  SCAN_LOG_KEY,
  SCAN_LOG_LIMIT,
  STORAGE_KEY,
  UNKNOWN_PROJECT,
} from './config.js';

const SERVER_ABSEN_KEY = 'absenSSP_v4_serverAbsen';

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function getTodayDateStr(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function formatTimeHHMM(tsOrDate) {
  const d = tsOrDate instanceof Date ? tsOrDate : new Date(tsOrDate);
  if (Number.isNaN(d.getTime())) return '--:--';
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function formatDateTimeID(ts) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '-';
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function formatRupiah(value) {
  const num = Number(value) || 0;
  return Math.round(num).toLocaleString('id-ID');
}

export function normalizeProjectName(item) {
  if (typeof item === 'string') return item.trim();
  if (item && typeof item === 'object') {
    return String(item.nama ?? item.name ?? item.proyek ?? '').trim();
  }
  return '';
}

export function parseQrPayload(rawText) {
  const text = String(rawText ?? '').trim();
  if (!text) return '';
  if (text.startsWith('{') && text.endsWith('}')) {
    try {
      const parsed = JSON.parse(text);
      if (parsed && parsed.uid) return String(parsed.uid).trim();
    } catch {
      // Bukan JSON valid, gunakan teks mentah
    }
  }
  return text;
}

/**
 * Pratinjau keterangan waktu di HP (server tetap penentu akhir).
 */
export function getTimePreview(jenis, date = new Date()) {
  const minutes = date.getHours() * 60 + date.getMinutes();
  if (jenis === 'Berangkat') {
    if (minutes >= 6 * 60 && minutes <= 8 * 60) {
      return { label: 'Tepat Waktu', tone: 'ok' };
    }
    return { label: 'Telat (Masuk)', tone: 'warn' };
  }

  if (minutes < 16 * 60) {
    return { label: 'Pulang - Setengah Hari', tone: 'warn' };
  }
  if (minutes <= 17 * 60) {
    return { label: 'Tepat Waktu', tone: 'ok' };
  }
  return { label: 'Lembur (Pulang)', tone: 'ok' };
}

function createEmptyState() {
  return {
    pin: '',
    karyawan: [],
    proyek: [],
    proyekDipilih: '',
    tanggal: getTodayDateStr(),
    absen: [],
    queue: [],
    syncedAt: null,
    bonQueue: [],
    bonLog: [],
    bonMenunggu: {},
  };
}

let state = loadFromStorage();
let serverAbsen = loadInitialServerAbsen();
let scanLog = loadJson(SCAN_LOG_KEY, []);
const listeners = new Set();

function loadInitialServerAbsen() {
  try {
    const raw = localStorage.getItem(SERVER_ABSEN_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    }
  } catch {
    return [];
  }

  // Migrasi dari versi lama absenSSP_v4 yang belum punya SERVER_ABSEN_KEY
  if (!Array.isArray(state.absen) || state.absen.length === 0) return [];
  const pendingPairs = new Set(
    state.queue
      .filter((q) => q.jenis === 'Berangkat' || q.jenis === 'Pulang')
      .map((q) => `${q.uid}::${q.jenis}`)
  );
  return state.absen
    .filter((a) => !pendingPairs.has(`${a.uid}::${a.jenis}`))
    .map((a) => ({ ...a }));
}

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function loadFromStorage() {
  const base = createEmptyState();
  const saved = loadJson(STORAGE_KEY, null);
  if (!saved || typeof saved !== 'object') return base;

  return {
    ...base,
    pin: typeof saved.pin === 'string' ? saved.pin : '',
    karyawan: Array.isArray(saved.karyawan) ? saved.karyawan : [],
    proyek: Array.isArray(saved.proyek) ? saved.proyek : [],
    proyekDipilih: typeof saved.proyekDipilih === 'string' ? saved.proyekDipilih : '',
    tanggal: typeof saved.tanggal === 'string' && saved.tanggal ? saved.tanggal : base.tanggal,
    absen: Array.isArray(saved.absen) ? saved.absen : [],
    queue: Array.isArray(saved.queue) ? saved.queue : [],
    syncedAt: saved.syncedAt ?? null,
    bonQueue: Array.isArray(saved.bonQueue) ? saved.bonQueue : [],
    bonLog: Array.isArray(saved.bonLog) ? saved.bonLog : [],
    bonMenunggu:
      saved.bonMenunggu && typeof saved.bonMenunggu === 'object' ? saved.bonMenunggu : {},
  };
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    localStorage.setItem(SERVER_ABSEN_KEY, JSON.stringify(serverAbsen));
    localStorage.setItem(SCAN_LOG_KEY, JSON.stringify(scanLog));
  } catch {
    // Abaikan jika kuota penyimpanan penuh
  }
}

function notify() {
  for (const fn of listeners) {
    try {
      fn(getSnapshot());
    } catch {
      // Jangan hentikan listener lain
    }
  }
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getSnapshot() {
  return {
    ...state,
    scanLog: [...scanLog],
  };
}

export function getEmployeeByUid(uid) {
  const target = String(uid ?? '').trim();
  return state.karyawan.find((k) => String(k.uid) === target) || null;
}

export function getProjectList() {
  return state.proyek.map(normalizeProjectName).filter(Boolean);
}

/**
 * Cek pergantian hari lokal. Rekap lokal dikosongkan, namun antrian lama tetap dipertahankan.
 */
export function ensureCurrentDay() {
  const today = getTodayDateStr();
  if (state.tanggal === today) return false;

  state.tanggal = today;
  state.absen = [];
  serverAbsen = [];
  scanLog = [];
  recomputeTodayAbsen();
  persist();
  notify();
  return true;
}

function applyQueueItemToRecords(records, item, karyawanList) {
  const uid = String(item.uid);
  const emp = karyawanList.find((k) => String(k.uid) === uid);
  const nama = emp?.nama || uid;
  const jam = formatTimeHHMM(item.ts);

  if (item.jenis === 'Berangkat') {
    const hasBerangkat = records.some((r) => String(r.uid) === uid && r.jenis === 'Berangkat');
    if (!hasBerangkat) {
      records.push({
        uid,
        nama,
        jenis: 'Berangkat',
        jam,
        proyek: item.proyek || UNKNOWN_PROJECT,
      });
    }
    return;
  }

  if (item.jenis === 'Pulang') {
    const hasPulang = records.some((r) => String(r.uid) === uid && r.jenis === 'Pulang');
    if (!hasPulang) {
      const berangkat = records.find((r) => String(r.uid) === uid && r.jenis === 'Berangkat');
      records.push({
        uid,
        nama,
        jenis: 'Pulang',
        jam,
        proyek: berangkat?.proyek || item.proyek || UNKNOWN_PROJECT,
      });
    }
    return;
  }

  if (item.jenis === 'Pindah') {
    for (const r of records) {
      if (String(r.uid) === uid) {
        r.proyek = item.proyek || UNKNOWN_PROJECT;
      }
    }
    return;
  }

  if (item.jenis === 'Batal') {
    if (item.target === 'Pulang') {
      for (let i = records.length - 1; i >= 0; i--) {
        if (String(records[i].uid) === uid && records[i].jenis === 'Pulang') {
          records.splice(i, 1);
        }
      }
    } else if (item.target === 'Semua') {
      for (let i = records.length - 1; i >= 0; i--) {
        if (String(records[i].uid) === uid) {
          records.splice(i, 1);
        }
      }
    }
  }
}

export function recomputeTodayAbsen() {
  const today = state.tanggal;
  const merged = serverAbsen.map((item) => ({ ...item }));

  for (const qItem of state.queue) {
    if (getTodayDateStr(new Date(qItem.ts)) !== today) continue;
    applyQueueItemToRecords(merged, qItem, state.karyawan);
  }

  state.absen = merged;
}

export function setPin(pin) {
  state.pin = String(pin ?? '').trim();
  persist();
  notify();
}

export function applySyncData(payload) {
  ensureCurrentDay();

  if (Array.isArray(payload.karyawan)) {
    state.karyawan = payload.karyawan;
  }
  if (Array.isArray(payload.proyek)) {
    state.proyek = payload.proyek;
  }
  if (Array.isArray(payload.absensi)) {
    serverAbsen = payload.absensi.map((a) => ({
      uid: String(a.uid),
      nama: String(a.nama ?? a.uid),
      jenis: a.jenis,
      jam: String(a.jam ?? ''),
      proyek: a.proyek || UNKNOWN_PROJECT,
    }));
  }
  if (payload.bonMenunggu && typeof payload.bonMenunggu === 'object') {
    state.bonMenunggu = payload.bonMenunggu;
  }
  state.syncedAt = Date.now();

  recomputeTodayAbsen();
  persist();
  notify();
}

export function getWorkerTodayStatus(uid) {
  const target = String(uid);
  const berangkat = state.absen.find((r) => String(r.uid) === target && r.jenis === 'Berangkat') || null;
  const pulang = state.absen.find((r) => String(r.uid) === target && r.jenis === 'Pulang') || null;
  return { berangkat, pulang };
}

function generateId(prefix = 'ABS') {
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `${prefix}-${Date.now()}-${rand}`;
}

function pushScanLog(entry) {
  scanLog = [entry, ...scanLog.filter((item) => item.id !== entry.id)].slice(0, SCAN_LOG_LIMIT);
}

export function updateScanLogStatus(id, status, pesan = '') {
  let changed = false;
  scanLog = scanLog.map((item) => {
    if (item.id !== id) return item;
    changed = true;
    return { ...item, status, pesan: pesan || item.pesan || '' };
  });
  if (changed) {
    persist();
    notify();
  }
}

export function enqueueAbsen({ uid, nama, jenis, proyek, target = '' }) {
  ensureCurrentDay();
  const ts = Date.now();
  const item = {
    id: generateId('ABS'),
    uid: String(uid),
    jenis,
    proyek: proyek || '',
    ts,
    target,
  };

  state.queue.push(item);
  if (jenis === 'Berangkat' && proyek) {
    state.proyekDipilih = proyek;
  }

  if (jenis === 'Berangkat' || jenis === 'Pulang') {
    pushScanLog({
      id: item.id,
      uid: item.uid,
      nama: nama || item.uid,
      jenis,
      proyek: item.proyek || UNKNOWN_PROJECT,
      ts,
      status: 'mengirim',
      pesan: '',
    });
  }

  recomputeTodayAbsen();
  persist();
  notify();
  return item;
}

/**
 * Pindah proyek pekerja hari ini:
 * Jika Berangkat masih di antrian, ubah langsung item antrian; jika sudah terkirim, antrikan Pindah.
 */
export function moveWorkerProject(uid, newProject) {
  ensureCurrentDay();
  const target = String(uid);
  const unsentBerangkat = state.queue.find(
    (q) => String(q.uid) === target && q.jenis === 'Berangkat' && getTodayDateStr(new Date(q.ts)) === state.tanggal
  );

  if (unsentBerangkat) {
    unsentBerangkat.proyek = newProject;
    for (const q of state.queue) {
      if (String(q.uid) === target && q.jenis === 'Pulang' && getTodayDateStr(new Date(q.ts)) === state.tanggal) {
        q.proyek = newProject;
      }
    }
    scanLog = scanLog.map((s) =>
      s.id === unsentBerangkat.id ? { ...s, proyek: newProject } : s
    );
    state.proyekDipilih = newProject;
    recomputeTodayAbsen();
    persist();
    notify();
    return { mode: 'updated_queue' };
  }

  const emp = getEmployeeByUid(target);
  enqueueAbsen({
    uid: target,
    nama: emp?.nama || target,
    jenis: 'Pindah',
    proyek: newProject,
    target: '',
  });
  state.proyekDipilih = newProject;
  persist();
  notify();
  return { mode: 'enqueued' };
}

/**
 * Batalkan absen pekerja hari ini ('Pulang' atau 'Semua').
 */
export function cancelWorkerAbsen(uid, targetMode) {
  ensureCurrentDay();
  const target = String(uid);
  const today = state.tanggal;

  const hasTodayServerBerangkat = serverAbsen.some(
    (r) => String(r.uid) === target && r.jenis === 'Berangkat'
  );
  const hasTodayServerPulang = serverAbsen.some(
    (r) => String(r.uid) === target && r.jenis === 'Pulang'
  );

  if (targetMode === 'Pulang') {
    const removedIds = [];
    state.queue = state.queue.filter((q) => {
      const match =
        String(q.uid) === target &&
        q.jenis === 'Pulang' &&
        getTodayDateStr(new Date(q.ts)) === today;
      if (match) removedIds.push(q.id);
      return !match;
    });

    for (const id of removedIds) {
      scanLog = scanLog.map((s) => (s.id === id ? { ...s, status: 'dibatalkan' } : s));
    }

    if (hasTodayServerPulang) {
      const emp = getEmployeeByUid(target);
      enqueueAbsen({
        uid: target,
        nama: emp?.nama || target,
        jenis: 'Batal',
        proyek: '',
        target: 'Pulang',
      });
    } else {
      recomputeTodayAbsen();
      persist();
      notify();
    }
    return { removedIds, sentToServer: hasTodayServerPulang };
  }

  // targetMode === 'Semua'
  const removedIds = [];
  state.queue = state.queue.filter((q) => {
    const match =
      String(q.uid) === target &&
      (q.jenis === 'Berangkat' || q.jenis === 'Pulang' || q.jenis === 'Pindah') &&
      getTodayDateStr(new Date(q.ts)) === today;
    if (match) removedIds.push(q.id);
    return !match;
  });

  for (const id of removedIds) {
    scanLog = scanLog.map((s) => (s.id === id ? { ...s, status: 'dibatalkan' } : s));
  }

  const needServerCancel = hasTodayServerBerangkat || hasTodayServerPulang;
  if (needServerCancel) {
    const emp = getEmployeeByUid(target);
    enqueueAbsen({
      uid: target,
      nama: emp?.nama || target,
      jenis: 'Batal',
      proyek: '',
      target: 'Semua',
    });
  } else {
    recomputeTodayAbsen();
    persist();
    notify();
  }
  return { removedIds, sentToServer: needServerCancel };
}

export function resolveAbsenBatchResults(hasilList) {
  const handledIds = new Set();
  for (const h of hasilList) {
    if (!h || !h.id) continue;
    handledIds.add(h.id);
    const ok = h.status === 'SUKSES';
    updateScanLogStatus(h.id, ok ? 'terkirim' : 'gagal', h.pesan || h.status || '');
  }

  if (handledIds.size > 0) {
    state.queue = state.queue.filter((item) => !handledIds.has(item.id));
    persist();
    notify();
  }
}

export function hasPendingBonForWorker(uid) {
  const target = String(uid);
  const queued = state.bonQueue.find((b) => String(b.uid) === target);
  if (queued) {
    return { blocked: true, amount: Number(queued.jumlah) || 0, source: 'queue' };
  }
  const serverAmount = Number(state.bonMenunggu?.[target]) || 0;
  if (serverAmount > 0) {
    return { blocked: true, amount: serverAmount, source: 'server' };
  }
  return { blocked: false, amount: 0, source: null };
}

function trimBonLog(logs, bonQueue) {
  const pendingIds = new Set(bonQueue.map((b) => b.id));
  const pending = [];
  const settled = [];
  for (const entry of logs) {
    if (pendingIds.has(entry.id)) {
      pending.push(entry);
    } else {
      settled.push(entry);
    }
  }
  const allowedSettledCount = Math.max(0, BON_LOG_LIMIT - pending.length);
  const keptIds = new Set([
    ...pending.map((p) => p.id),
    ...settled.slice(0, allowedSettledCount).map((s) => s.id),
  ]);
  return logs.filter((entry) => keptIds.has(entry.id));
}

export function enqueueBon({ uid, nama, jumlah }) {
  const ts = Date.now();
  const id = generateId('BON');
  const item = {
    id,
    uid: String(uid),
    jumlah: Number(jumlah),
    ts,
  };

  state.bonQueue.push(item);
  state.bonLog = trimBonLog(
    [
      {
        id,
        uid: item.uid,
        nama: nama || item.uid,
        jumlah: item.jumlah,
        ts,
        status: 'mengirim',
        pesan: '',
        peringatan: '',
      },
      ...state.bonLog,
    ],
    state.bonQueue
  );

  persist();
  notify();
  return item;
}

export function resolveBonBatchResults(hasilList) {
  const handledIds = new Set();
  const resultMap = new Map();

  for (const h of hasilList) {
    if (!h || !h.id) continue;
    handledIds.add(h.id);
    resultMap.set(h.id, h);
  }

  if (handledIds.size === 0) return;

  for (const qItem of state.bonQueue) {
    const h = resultMap.get(qItem.id);
    if (h && h.status === 'SUKSES') {
      // Catat sementara di bonMenunggu lokal sampai webSync berikutnya menyegarkan angka server
      const key = String(qItem.uid);
      if (!(Number(state.bonMenunggu[key]) > 0)) {
        state.bonMenunggu[key] = Number(qItem.jumlah) || 0;
      }
    }
  }

  state.bonQueue = state.bonQueue.filter((item) => !handledIds.has(item.id));
  state.bonLog = trimBonLog(
    state.bonLog.map((entry) => {
      const h = resultMap.get(entry.id);
      if (!h) return entry;
      const ok = h.status === 'SUKSES';
      return {
        ...entry,
        status: ok ? 'terkirim' : 'gagal',
        pesan: h.pesan || '',
        peringatan: h.peringatan || '',
      };
    }),
    state.bonQueue
  );

  persist();
  notify();
}

export function clearPinOnly() {
  state.pin = '';
  persist();
  notify();
}

export function clearAllLocalData() {
  state = createEmptyState();
  serverAbsen = [];
  scanLog = [];
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(SERVER_ABSEN_KEY);
    localStorage.removeItem(SCAN_LOG_KEY);
  } catch {
    // Abaikan error storage
  }
  notify();
}
