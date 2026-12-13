import './styles.css';
import {
  configureAntrian,
  startAutoSync,
  stopAutoSync,
  syncNow,
} from './antrian.js';
import { webSync } from './api.js';
import { APP_TITLE, COMPANY_NAME, isApiConfigured } from './config.js';
import { clearEl, createEl } from './dom.js';
import { closeBottomSheet, openBottomSheet, showToast } from './overlay.js';
import {
  applySyncData,
  clearAllLocalData,
  ensureCurrentDay,
  formatTimeHHMM,
  getSnapshot,
  setPin,
  subscribe,
} from './store.js';
import { initAudioUnlock } from './suara.js';
import { createAbsenTab } from './ui-absen.js';
import { createBonTab } from './ui-bon.js';

initAudioUnlock();

const appRoot = document.getElementById('app');
let activeTab = 'absen';
let isSyncing = false;

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Abaikan jika registrasi SW gagal (mis. mode dev tanpa HTTPS)
    });
  });
}

function buildLoginScreen() {
  const pinInput = createEl('input', {
    attrs: {
      type: 'password',
      inputmode: 'numeric',
      placeholder: 'Masukkan PIN petugas',
      autocomplete: 'current-password',
    },
  });
  const submitBtn = createEl('button', {
    className: 'btn btn-primary btn-block',
    text: 'Masuk',
    attrs: { type: 'submit' },
  });
  const statusEl = createEl('p', { className: 'login-status muted' });

  if (!isApiConfigured()) {
    statusEl.className = 'login-status warn';
    statusEl.innerText = 'API_URL belum diisi di src/config.js';
  }

  const form = createEl('form', { className: 'card stack' }, [
    createEl('label', { className: 'muted', text: 'PIN petugas' }),
    pinInput,
    submitBtn,
    statusEl,
  ]);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pin = pinInput.value.trim();
    if (!pin) {
      statusEl.className = 'login-status err';
      statusEl.innerText = 'PIN petugas wajib diisi';
      pinInput.focus();
      return;
    }

    submitBtn.disabled = true;
    statusEl.className = 'login-status muted';
    statusEl.innerText = 'Memeriksa PIN...';

    try {
      const res = await webSync(pin);
      if (res?.kode === 'PIN') {
        statusEl.className = 'login-status err';
        statusEl.innerText = res?.pesan || 'PIN ditolak';
        return;
      }
      if (res?.status !== 'SUKSES') {
        throw new Error(res?.pesan || 'Gagal masuk');
      }

      setPin(pin);
      applySyncData(res);
      renderShell();
      syncNow({ includeSync: true, silent: true });
    } catch (err) {
      statusEl.className = 'login-status err';
      statusEl.innerText = !navigator.onLine
        ? 'Tidak ada koneksi internet untuk memverifikasi PIN'
        : err?.message || 'Gagal terhubung ke server';
    } finally {
      submitBtn.disabled = false;
    }
  });

  return createEl('div', { className: 'login-wrap' }, [
    createEl('div', { className: 'login-header' }, [
      createEl('h1', { text: APP_TITLE }),
      createEl('p', { className: 'muted', text: COMPANY_NAME }),
    ]),
    form,
  ]);
}

function buildMainShell() {
  const statusDot = createEl('span', { className: 'status-dot ok' });
  const statusText = createEl('span', { className: 'status-text' });
  const syncBtn = createEl('button', {
    className: 'btn btn-sm',
    text: 'Sinkron',
    attrs: { type: 'button' },
  });

  const statusBar = createEl('header', { className: 'status-bar' }, [
    createEl('div', { className: 'status-info' }, [statusDot, statusText]),
    syncBtn,
  ]);

  const tabAbsenBtn = createEl('button', {
    className: 'tab-btn active',
    text: 'Absensi',
    attrs: { type: 'button' },
  });
  const tabBonBtn = createEl('button', {
    className: 'tab-btn',
    text: 'Pengajuan Bon',
    attrs: { type: 'button' },
  });
  const tabsEl = createEl('nav', { className: 'tabs' }, [tabAbsenBtn, tabBonBtn]);

  const absenTab = createAbsenTab();
  const bonTab = createBonTab();
  bonTab.el.classList.add('hidden');

  const logoutBtn = createEl('button', {
    className: 'btn btn-err btn-block',
    text: 'Keluar',
    attrs: { type: 'button' },
  });
  const logoutWrap = createEl('div', { className: 'logout-wrap' }, [logoutBtn]);

  function updateStatusBar(snap) {
    const online = navigator.onLine;
    const pendingAbsen = snap.queue.length;
    const pendingBon = snap.bonQueue.length;
    const syncLabel = snap.syncedAt ? `sinkron ${formatTimeHHMM(snap.syncedAt)}` : 'belum sinkron';

    statusText.innerText = `${online ? 'Online' : 'Offline'} · ${pendingAbsen} absen & ${pendingBon} bon menunggu kirim · ${syncLabel}`;

    statusDot.className = 'status-dot';
    if (!online) {
      statusDot.classList.add('err');
    } else if (pendingAbsen > 0 || pendingBon > 0) {
      statusDot.classList.add('warn');
    } else {
      statusDot.classList.add('ok');
    }

    syncBtn.disabled = isSyncing;
    syncBtn.innerText = isSyncing ? 'Menyinkron...' : 'Sinkron';
  }

  function switchTab(nextTab) {
    activeTab = nextTab;
    const isAbsen = nextTab === 'absen';
    tabAbsenBtn.classList.toggle('active', isAbsen);
    tabBonBtn.classList.toggle('active', !isAbsen);
    absenTab.el.classList.toggle('hidden', !isAbsen);
    bonTab.el.classList.toggle('hidden', isAbsen);

    if (!isAbsen) {
      // Membuka tab Bon menutup kamera dan memicu sinkron
      absenTab.deactivate();
      bonTab.onShow();
      syncNow({ includeSync: true, silent: true });
    }
  }

  tabAbsenBtn.addEventListener('click', () => switchTab('absen'));
  tabBonBtn.addEventListener('click', () => switchTab('bon'));

  syncBtn.addEventListener('click', () => {
    syncNow({ includeSync: true, silent: false });
  });

  logoutBtn.addEventListener('click', () => {
    const snap = getSnapshot();
    const pendingTotal = snap.queue.length + snap.bonQueue.length;

    const performLogout = () => {
      absenTab.deactivate();
      stopAutoSync();
      clearAllLocalData();
      renderShell();
    };

    if (pendingTotal === 0) {
      performLogout();
      return;
    }

    const content = createEl('div', { className: 'stack' }, [
      createEl('p', {
        className: 'muted',
        text: `Masih ada ${snap.queue.length} absen dan ${snap.bonQueue.length} bon yang belum terkirim ke server. Jika keluar, semua data di HP ini akan dihapus.`,
      }),
      createEl('button', {
        className: 'btn btn-err btn-block',
        text: 'Tetap Keluar & Hapus Data',
        attrs: { type: 'button' },
        on: {
          click: () => {
            closeBottomSheet();
            performLogout();
          },
        },
      }),
    ]);

    openBottomSheet({
      title: 'Konfirmasi Keluar',
      subtitle: 'Ada data menunggu kirim',
      content,
    });
  });

  const shell = createEl('div', { className: 'stack', attrs: { style: 'flex:1' } }, [
    statusBar,
    tabsEl,
    absenTab.el,
    bonTab.el,
    logoutWrap,
  ]);

  const unsub = subscribe((snap) => {
    updateStatusBar(snap);
    absenTab.render(snap);
    bonTab.render(snap);
  });

  const initialSnap = getSnapshot();
  updateStatusBar(initialSnap);
  absenTab.render(initialSnap);
  bonTab.render(initialSnap);

  return {
    el: shell,
    refreshStatus: () => updateStatusBar(getSnapshot()),
    destroy() {
      absenTab.deactivate();
      unsub();
    },
  };
}

let activeView = null;

function renderShell() {
  ensureCurrentDay();
  if (activeView?.destroy) {
    activeView.destroy();
  }
  closeBottomSheet();
  clearEl(appRoot);

  const snap = getSnapshot();
  if (!snap.pin) {
    stopAutoSync();
    activeTab = 'absen';
    const loginEl = buildLoginScreen();
    activeView = { el: loginEl };
    appRoot.appendChild(loginEl);
    return;
  }

  activeView = buildMainShell();
  appRoot.appendChild(activeView.el);
  startAutoSync();
}

configureAntrian({
  onPinRejected: () => {
    showToast('PIN ditolak oleh server, silakan masuk ulang', 'err');
    renderShell();
  },
  onToast: (msg, tone) => showToast(msg, tone),
  onSyncStateChange: (syncing) => {
    isSyncing = syncing;
    activeView?.refreshStatus?.();
  },
});

window.addEventListener('online', () => {
  activeView?.refreshStatus?.();
  if (getSnapshot().pin) {
    syncNow({ includeSync: true, silent: true });
  }
});

window.addEventListener('offline', () => {
  activeView?.refreshStatus?.();
  showToast('Koneksi terputus (mode offline)', 'warn');
});

registerServiceWorker();
renderShell();

if (getSnapshot().pin && navigator.onLine) {
  syncNow({ includeSync: true, silent: true });
}
