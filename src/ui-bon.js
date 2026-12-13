import { triggerBackgroundFlush } from './antrian.js';
import { MANUAL_SEARCH_LIMIT, MIN_BON_AMOUNT } from './config.js';
import { clearEl, createEl } from './dom.js';
import { showToast } from './overlay.js';
import {
  enqueueBon,
  formatDateTimeID,
  formatRupiah,
  getSnapshot,
  hasPendingBonForWorker,
} from './store.js';
import { feedback } from './suara.js';

export function createBonTab() {
  let selectedWorker = null;
  let nominalDigits = '';

  const root = createEl('div', { className: 'stack' });

  // 1. Pencarian nama + form nominal
  const searchInput = createEl('input', {
    attrs: {
      type: 'search',
      placeholder: 'Cari nama karyawan untuk pengajuan bon...',
      autocomplete: 'off',
    },
  });
  const searchResultsEl = createEl('div', { className: 'stack' });

  const formWrap = createEl('form', { className: 'stack hidden' });
  const selectedNameEl = createEl('strong');
  const changeWorkerBtn = createEl('button', {
    className: 'btn btn-sm',
    text: 'Ganti',
    attrs: { type: 'button' },
  });
  const nominalInput = createEl('input', {
    className: 'nominal-input',
    attrs: {
      type: 'text',
      inputmode: 'numeric',
      placeholder: '0',
      autocomplete: 'off',
    },
  });
  const submitBtn = createEl('button', {
    className: 'btn btn-primary btn-block',
    text: 'Ajukan Bon',
    attrs: { type: 'submit' },
  });

  function updateNominalUI() {
    const amount = Number(nominalDigits) || 0;
    nominalInput.value = amount > 0 ? formatRupiah(amount) : '';
    submitBtn.innerText = amount > 0 ? `Ajukan Rp ${formatRupiah(amount)}` : 'Ajukan Bon';
  }

  function closeForm({ refocusSearch = true } = {}) {
    selectedWorker = null;
    nominalDigits = '';
    updateNominalUI();
    formWrap.classList.add('hidden');
    if (refocusSearch) {
      searchInput.value = '';
      renderSearchResults(getSnapshot());
      searchInput.focus();
    }
  }

  function openFormForWorker(emp) {
    const pending = hasPendingBonForWorker(emp.uid);
    if (pending.blocked) {
      feedback('warn');
      showToast(
        `${emp.nama} masih memiliki bon menunggu cair Rp ${formatRupiah(pending.amount)}`,
        'warn'
      );
      return;
    }

    selectedWorker = emp;
    selectedNameEl.innerText = emp.nama;
    nominalDigits = '';
    updateNominalUI();
    formWrap.classList.remove('hidden');
    clearEl(searchResultsEl);
    nominalInput.focus();
  }

  nominalInput.addEventListener('input', () => {
    nominalDigits = nominalInput.value.replace(/\D+/g, '');
    updateNominalUI();
  });

  changeWorkerBtn.addEventListener('click', () => {
    closeForm({ refocusSearch: true });
  });

  formWrap.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!selectedWorker) return;

    const amount = Number(nominalDigits) || 0;
    if (amount < MIN_BON_AMOUNT) {
      feedback('warn');
      showToast('Nominal bon minimal Rp 1.000', 'warn');
      nominalInput.focus();
      return;
    }

    const pending = hasPendingBonForWorker(selectedWorker.uid);
    if (pending.blocked) {
      feedback('warn');
      showToast(
        `${selectedWorker.nama} sudah punya bon menunggu cair Rp ${formatRupiah(pending.amount)}`,
        'warn'
      );
      closeForm({ refocusSearch: true });
      return;
    }

    const worker = selectedWorker;
    enqueueBon({
      uid: worker.uid,
      nama: worker.nama,
      jumlah: amount,
    });
    feedback('ok');
    showToast(`Bon ${worker.nama} Rp ${formatRupiah(amount)} disimpan`, 'ok');
    closeForm({ refocusSearch: true });
    triggerBackgroundFlush();
  });

  formWrap.append(
    createEl('div', { className: 'row-between' }, [
      createEl('div', { className: 'stack', attrs: { style: 'gap:2px' } }, [
        createEl('span', { className: 'muted', text: 'Karyawan dipilih' }),
        selectedNameEl,
      ]),
      changeWorkerBtn,
    ]),
    createEl('div', { className: 'nominal-wrap' }, [
      createEl('span', { className: 'nominal-prefix', text: 'Rp' }),
      nominalInput,
    ]),
    submitBtn
  );

  function renderSearchResults(snap) {
    clearEl(searchResultsEl);
    if (selectedWorker) return;

    const query = searchInput.value.trim().toLowerCase();
    if (!query) return;

    const matches = snap.karyawan
      .filter((k) => String(k.nama || '').toLowerCase().includes(query))
      .slice(0, MANUAL_SEARCH_LIMIT);

    if (matches.length === 0) {
      searchResultsEl.appendChild(
        createEl('p', { className: 'muted', text: 'Tidak ada nama yang cocok.' })
      );
      return;
    }

    for (const emp of matches) {
      const pending = hasPendingBonForWorker(emp.uid);
      const btn = createEl(
        'button',
        {
          className: 'list-item list-item-btn',
          attrs: { type: 'button' },
          on: { click: () => openFormForWorker(emp) },
        },
        [
          createEl('div', { className: 'row-between' }, [
            createEl('span', { text: emp.nama, attrs: { style: 'font-weight:600' } }),
            pending.blocked
              ? createEl('span', {
                  className: 'badge badge-warn',
                  text: `menunggu cair Rp ${formatRupiah(pending.amount)}`,
                })
              : null,
          ]),
          emp.posisi ? createEl('span', { className: 'muted', text: emp.posisi }) : null,
        ]
      );
      searchResultsEl.appendChild(btn);
    }
  }

  searchInput.addEventListener('input', () => {
    if (selectedWorker) {
      selectedWorker = null;
      formWrap.classList.add('hidden');
    }
    renderSearchResults(getSnapshot());
  });

  const formCard = createEl('div', { className: 'card stack' }, [
    createEl('h2', { className: 'section-title', text: 'Ajukan Bon Karyawan' }),
    searchInput,
    searchResultsEl,
    formWrap,
  ]);

  // 2. Daftar pengajuan terakhir (maks 30)
  const bonListEl = createEl('div', { className: 'stack' });
  const listCard = createEl('div', { className: 'card stack' }, [
    createEl('h2', { className: 'section-title', text: 'Pengajuan bon terakhir' }),
    bonListEl,
  ]);

  function renderBonLog(snap) {
    clearEl(bonListEl);
    if (!snap.bonLog.length) {
      bonListEl.appendChild(
        createEl('p', { className: 'muted', text: 'Belum ada riwayat pengajuan bon.' })
      );
      return;
    }

    const badgeMap = {
      mengirim: 'badge-warn',
      terkirim: 'badge-ok',
      gagal: 'badge-err',
    };

    for (const item of snap.bonLog) {
      const statusLabel = item.peringatan ? 'peringatan' : item.status || 'mengirim';
      const badgeClass = item.peringatan
        ? 'badge-warn'
        : badgeMap[item.status] || 'badge-soft';

      bonListEl.appendChild(
        createEl('div', { className: 'list-item' }, [
          createEl('div', { className: 'row-between' }, [
            createEl('span', { text: item.nama, attrs: { style: 'font-weight:600' } }),
            createEl('span', { className: `badge ${badgeClass}`, text: statusLabel }),
          ]),
          createEl('div', { className: 'row-between' }, [
            createEl('strong', { text: `Rp ${formatRupiah(item.jumlah)}` }),
            createEl('span', { className: 'muted', text: formatDateTimeID(item.ts) }),
          ]),
          item.peringatan
            ? createEl('span', {
                className: 'muted',
                text: item.peringatan,
                attrs: { style: 'color:var(--warn)' },
              })
            : null,
          item.pesan && item.status === 'gagal'
            ? createEl('span', {
                className: 'muted',
                text: item.pesan,
                attrs: { style: 'color:var(--err)' },
              })
            : null,
        ])
      );
    }
  }

  root.append(formCard, listCard);

  return {
    el: root,
    render(snap) {
      renderSearchResults(snap);
      renderBonLog(snap);
    },
    onShow() {
      renderSearchResults(getSnapshot());
      renderBonLog(getSnapshot());
    },
  };
}
