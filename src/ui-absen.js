import { triggerBackgroundFlush } from './antrian.js';
import {
  MANUAL_SEARCH_LIMIT,
  PROJECT_SHEET_TIMEOUT_MS,
  UNKNOWN_PROJECT,
} from './config.js';
import { clearEl, createEl } from './dom.js';
import {
  closeBottomSheet,
  isBottomSheetOpen,
  openBottomSheet,
  showToast,
} from './overlay.js';
import {
  isCameraActive,
  scanBackupPhoto,
  startScanner,
  stopScanner,
} from './scanner.js';
import {
  cancelWorkerAbsen,
  enqueueAbsen,
  getEmployeeByUid,
  getProjectList,
  getSnapshot,
  getTimePreview,
  getWorkerTodayStatus,
  moveWorkerProject,
  parseQrPayload,
} from './store.js';
import { feedback, playTone } from './suara.js';

export function createAbsenTab() {
  let currentMode = 'Berangkat';
  let lastScanUid = '';
  let lastScanTime = 0;
  let detectedResetTimer = null;

  const root = createEl('div', { className: 'stack' });

  // 1. Pilihan jenis absen + petunjuk singkat
  const btnBerangkat = createEl('button', {
    className: 'mode-btn active',
    text: 'Berangkat',
    attrs: { type: 'button' },
  });
  const btnPulang = createEl('button', {
    className: 'mode-btn',
    text: 'Pulang',
    attrs: { type: 'button' },
  });
  const hintEl = createEl('div', { className: 'hint-pill' });

  function updateModeUI() {
    btnBerangkat.classList.toggle('active', currentMode === 'Berangkat');
    btnPulang.classList.toggle('active', currentMode === 'Pulang');
    const preview = getTimePreview(currentMode);
    if (currentMode === 'Berangkat') {
      hintEl.innerText = `Berangkat 06:00–08:00: Tepat Waktu · Sekarang: ${preview.label}`;
    } else {
      hintEl.innerText = `Pulang 16:00–17:00: Tepat Waktu · Sekarang: ${preview.label}`;
    }
  }

  btnBerangkat.addEventListener('click', () => {
    currentMode = 'Berangkat';
    updateModeUI();
  });
  btnPulang.addEventListener('click', () => {
    currentMode = 'Pulang';
    updateModeUI();
  });

  const modeCard = createEl('div', { className: 'card stack' }, [
    createEl('div', { className: 'mode-grid' }, [btnBerangkat, btnPulang]),
    hintEl,
  ]);

  // 2 & 3. Area kamera persegi + tombol Buka/Tutup kamera & Ambil foto QR (cadangan)
  const videoEl = createEl('video', {
    className: 'scanner-video',
    attrs: { playsinline: '', muted: '', autoplay: '' },
  });
  const overlayEl = createEl('canvas', { className: 'scanner-overlay' });
  const frameEl = createEl('div', { className: 'scanner-frame' });
  const cameraLabelEl = createEl('div', {
    className: 'scanner-label',
    text: 'Kamera belum dibuka',
  });

  const scannerBox = createEl('div', { className: 'scanner-box' }, [
    videoEl,
    overlayEl,
    frameEl,
    cameraLabelEl,
  ]);

  const toggleCameraBtn = createEl('button', {
    className: 'btn btn-primary',
    text: 'Buka kamera',
    attrs: { type: 'button' },
  });
  const backupPhotoBtn = createEl('button', {
    className: 'btn',
    text: 'Ambil foto QR (cadangan)',
    attrs: { type: 'button' },
  });
  const fileInput = createEl('input', {
    className: 'hidden',
    attrs: { type: 'file', accept: 'image/*', capture: 'environment' },
  });

  function setCameraLabel(text, detected = false) {
    cameraLabelEl.innerText = text;
    cameraLabelEl.classList.toggle('detected', detected);
  }

  function flashDetectedLabel() {
    setCameraLabel('QR terbaca ✓', true);
    if (detectedResetTimer) clearTimeout(detectedResetTimer);
    detectedResetTimer = setTimeout(() => {
      if (isCameraActive()) {
        setCameraLabel('Mencari QR...', false);
      } else {
        setCameraLabel('Kamera belum dibuka', false);
      }
    }, 1500);
  }

  function openProjectPicker({ title, subtitle, currentProject = '', onPick }) {
    const snap = getSnapshot();
    const projects = getProjectList();
    const listWrap = createEl('div', { className: 'stack' });

    if (projects.length === 0) {
      listWrap.appendChild(
        createEl('p', {
          className: 'muted',
          text: 'Daftar proyek kosong. Silakan tekan Sinkron terlebih dahulu.',
        })
      );
    } else {
      for (const proj of projects) {
        const badgeText =
          currentProject && proj === currentProject
            ? 'Saat ini'
            : proj === snap.proyekDipilih
              ? 'Terakhir dipakai'
              : '';

        const btn = createEl(
          'button',
          {
            className: 'list-item list-item-btn',
            attrs: { type: 'button' },
            on: {
              click: () => {
                closeBottomSheet();
                onPick(proj);
              },
            },
          },
          [
            createEl('div', { className: 'row-between' }, [
              createEl('span', { text: proj, attrs: { style: 'font-weight:600' } }),
              badgeText
                ? createEl('span', { className: 'badge badge-soft', text: badgeText })
                : null,
            ]),
          ]
        );
        listWrap.appendChild(btn);
      }
    }

    openBottomSheet({
      title,
      subtitle,
      content: listWrap,
      autoCloseMs: PROJECT_SHEET_TIMEOUT_MS,
    });
  }

  function processAttendance(rawCode, { fromCamera = false } = {}) {
    if (isBottomSheetOpen()) return;

    const uid = parseQrPayload(rawCode);
    if (!uid) return;

    if (fromCamera) {
      const now = Date.now();
      if (uid === lastScanUid && now - lastScanTime < 2500) {
        return;
      }
      lastScanUid = uid;
      lastScanTime = now;
    }

    const emp = getEmployeeByUid(uid);
    if (!emp) {
      feedback('err');
      showToast('QR / karyawan tidak dikenal', 'err');
      return;
    }

    const { berangkat, pulang } = getWorkerTodayStatus(emp.uid);
    const preview = getTimePreview(currentMode);

    if (currentMode === 'Berangkat') {
      if (berangkat) {
        feedback('warn');
        showToast(`${emp.nama} sudah absen Berangkat hari ini`, 'warn');
        return;
      }

      if (fromCamera) flashDetectedLabel();
      playTone('scan');

      openProjectPicker({
        title: `Pilih Proyek · ${emp.nama}`,
        subtitle: `Berangkat (${preview.label}) · otomatis tutup 30 dtk`,
        onPick: (proyek) => {
          enqueueAbsen({
            uid: emp.uid,
            nama: emp.nama,
            jenis: 'Berangkat',
            proyek,
          });
          feedback('ok');
          showToast(`${emp.nama} · Berangkat (${preview.label}) — ${proyek}`, 'ok');
          triggerBackgroundFlush();
        },
      });
      return;
    }

    // Mode Pulang
    if (pulang) {
      feedback('warn');
      showToast(`${emp.nama} sudah absen Pulang hari ini`, 'warn');
      return;
    }

    if (fromCamera) flashDetectedLabel();
    playTone('scan');

    const proyek = berangkat?.proyek || UNKNOWN_PROJECT;
    enqueueAbsen({
      uid: emp.uid,
      nama: emp.nama,
      jenis: 'Pulang',
      proyek,
    });
    feedback('ok');
    showToast(`${emp.nama} · Pulang (${preview.label}) — ${proyek}`, 'ok');
    triggerBackgroundFlush();
  }

  async function openCamera() {
    toggleCameraBtn.disabled = true;
    try {
      await startScanner({
        videoEl,
        overlayEl,
        onDetect: (code) => processAttendance(code, { fromCamera: true }),
        onError: (err) => {
          showToast(err?.message || 'Gagal membuka kamera', 'err');
        },
      });
      toggleCameraBtn.innerText = 'Tutup kamera';
      setCameraLabel('Mencari QR...', false);
    } catch {
      toggleCameraBtn.innerText = 'Buka kamera';
      setCameraLabel('Kamera gagal dibuka', false);
    } finally {
      toggleCameraBtn.disabled = false;
    }
  }

  function closeCamera() {
    stopScanner();
    toggleCameraBtn.innerText = 'Buka kamera';
    setCameraLabel('Kamera belum dibuka', false);
  }

  toggleCameraBtn.addEventListener('click', () => {
    if (isCameraActive()) {
      closeCamera();
    } else {
      openCamera();
    }
  });

  backupPhotoBtn.addEventListener('click', () => {
    fileInput.value = '';
    fileInput.click();
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    backupPhotoBtn.disabled = true;
    try {
      const data = await scanBackupPhoto(file);
      if (!data) {
        feedback('warn');
        showToast('QR tidak terbaca dari foto', 'warn');
        return;
      }
      processAttendance(data, { fromCamera: false });
    } catch (err) {
      feedback('err');
      showToast(err?.message || 'Gagal memproses foto QR', 'err');
    } finally {
      backupPhotoBtn.disabled = false;
    }
  });

  const cameraCard = createEl('div', { className: 'card stack' }, [
    scannerBox,
    createEl('div', { className: 'camera-actions' }, [toggleCameraBtn, backupPhotoBtn]),
    fileInput,
  ]);

  // 4. Absen manual: cari nama
  const manualSearchInput = createEl('input', {
    attrs: {
      type: 'search',
      placeholder: 'Cari nama karyawan (maks. 8 hasil)...',
      autocomplete: 'off',
    },
  });
  const manualResultsEl = createEl('div', { className: 'stack' });

  function renderManualResults(snap) {
    clearEl(manualResultsEl);
    const query = manualSearchInput.value.trim().toLowerCase();
    if (!query) return;

    const matches = snap.karyawan
      .filter((k) => String(k.nama || '').toLowerCase().includes(query))
      .slice(0, MANUAL_SEARCH_LIMIT);

    if (matches.length === 0) {
      manualResultsEl.appendChild(
        createEl('p', { className: 'muted', text: 'Tidak ada nama yang cocok.' })
      );
      return;
    }

    for (const emp of matches) {
      const { berangkat, pulang } = getWorkerTodayStatus(emp.uid);
      const statusText = pulang
        ? `Pulang ${pulang.jam}`
        : berangkat
          ? `Masuk ${berangkat.jam}`
          : 'Belum absen';

      const btn = createEl(
        'button',
        {
          className: 'list-item list-item-btn',
          attrs: { type: 'button' },
          on: {
            click: () => {
              processAttendance(emp.uid, { fromCamera: false });
            },
          },
        },
        [
          createEl('div', { className: 'row-between' }, [
            createEl('span', { text: emp.nama, attrs: { style: 'font-weight:600' } }),
            createEl('span', {
              className: `badge ${berangkat ? 'badge-ok' : 'badge-soft'}`,
              text: statusText,
            }),
          ]),
          emp.posisi ? createEl('span', { className: 'muted', text: emp.posisi }) : null,
        ]
      );
      manualResultsEl.appendChild(btn);
    }
  }

  manualSearchInput.addEventListener('input', () => {
    renderManualResults(getSnapshot());
  });

  const manualCard = createEl('div', { className: 'card stack' }, [
    createEl('h2', { className: 'section-title', text: 'Absen manual' }),
    manualSearchInput,
    manualResultsEl,
  ]);

  // 5. Scan terakhir (8 catatan)
  const scanLogListEl = createEl('div', { className: 'stack' });
  const scanLogCard = createEl('div', { className: 'card stack' }, [
    createEl('h2', { className: 'section-title', text: 'Scan terakhir' }),
    scanLogListEl,
  ]);

  function renderScanLog(snap) {
    clearEl(scanLogListEl);
    if (!snap.scanLog.length) {
      scanLogListEl.appendChild(
        createEl('p', { className: 'muted', text: 'Belum ada catatan scan hari ini.' })
      );
      return;
    }

    const badgeClassMap = {
      mengirim: 'badge-warn',
      terkirim: 'badge-ok',
      gagal: 'badge-err',
      dibatalkan: 'badge-soft',
    };

    for (const item of snap.scanLog) {
      const jam = new Date(item.ts).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
      });
      const badgeClass = badgeClassMap[item.status] || 'badge-soft';

      scanLogListEl.appendChild(
        createEl('div', { className: 'list-item' }, [
          createEl('div', { className: 'row-between' }, [
            createEl('span', { text: item.nama, attrs: { style: 'font-weight:600' } }),
            createEl('span', { className: `badge ${badgeClass}`, text: item.status }),
          ]),
          createEl('div', { className: 'row-between' }, [
            createEl('span', {
              className: 'muted',
              text: `${item.jenis} · ${item.proyek || UNKNOWN_PROJECT}`,
            }),
            createEl('span', { className: 'muted', text: jam }),
          ]),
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

  // 6. Rekap pekerja hari ini per proyek
  const rekapListEl = createEl('div', { className: 'stack' });
  const rekapCard = createEl('div', { className: 'card stack' }, [
    createEl('h2', { className: 'section-title', text: 'Rekap pekerja hari ini' }),
    rekapListEl,
  ]);

  function openCancelSheet(worker) {
    const content = createEl('div', { className: 'stack' });

    if (worker.pulangJam) {
      content.appendChild(
        createEl('button', {
          className: 'btn btn-warn btn-block',
          text: 'Batalkan Pulang saja',
          attrs: { type: 'button' },
          on: {
            click: () => {
              closeBottomSheet();
              cancelWorkerAbsen(worker.uid, 'Pulang');
              feedback('ok');
              showToast(`Absen Pulang ${worker.nama} dibatalkan`, 'ok');
              triggerBackgroundFlush();
            },
          },
        })
      );
    }

    content.appendChild(
      createEl('button', {
        className: 'btn btn-err btn-block',
        text: 'Batalkan semua absen hari ini',
        attrs: { type: 'button' },
        on: {
          click: () => {
            closeBottomSheet();
            cancelWorkerAbsen(worker.uid, 'Semua');
            feedback('ok');
            showToast(`Semua absen ${worker.nama} hari ini dibatalkan`, 'ok');
            triggerBackgroundFlush();
          },
        },
      })
    );

    openBottomSheet({
      title: `Batalkan Absen · ${worker.nama}`,
      subtitle: `Proyek: ${worker.proyek}`,
      content,
    });
  }

  function renderRekap(snap) {
    clearEl(rekapListEl);
    if (!snap.absen.length) {
      rekapListEl.appendChild(
        createEl('p', { className: 'muted', text: 'Belum ada pekerja yang absen hari ini.' })
      );
      return;
    }

    // Gabungkan catatan per uid
    const byUid = new Map();
    for (const rec of snap.absen) {
      const uid = String(rec.uid);
      if (!byUid.has(uid)) {
        byUid.set(uid, {
          uid,
          nama: rec.nama || uid,
          proyek: rec.proyek || UNKNOWN_PROJECT,
          masukJam: '',
          pulangJam: '',
        });
      }
      const w = byUid.get(uid);
      if (rec.jenis === 'Berangkat') {
        w.masukJam = rec.jam || '-';
        w.proyek = rec.proyek || w.proyek;
      } else if (rec.jenis === 'Pulang') {
        w.pulangJam = rec.jam || '-';
        if (!w.masukJam && rec.proyek) w.proyek = rec.proyek;
      }
    }

    // Kelompokkan per proyek mengikuti urutan sheet Proyek
    const groups = new Map();
    for (const proj of getProjectList()) {
      groups.set(proj, []);
    }
    for (const worker of byUid.values()) {
      const key = worker.proyek || UNKNOWN_PROJECT;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(worker);
    }

    let renderedAny = false;
    for (const [projectName, workers] of groups.entries()) {
      if (workers.length === 0) continue;
      renderedAny = true;

      const onSiteCount = workers.filter((w) => w.masukJam && !w.pulangJam).length;
      const card = createEl('div', { className: 'project-card' }, [
        createEl('div', { className: 'row-between' }, [
          createEl('strong', { text: projectName }),
          createEl('div', { className: 'row' }, [
            createEl('span', { className: 'badge badge-soft', text: `${workers.length} orang` }),
            createEl('span', {
              className: `badge ${onSiteCount > 0 ? 'badge-ok' : 'badge-soft'}`,
              text: `${onSiteCount} di lokasi`,
            }),
          ]),
        ]),
      ]);

      for (const w of workers) {
        const isOnSite = Boolean(w.masukJam && !w.pulangJam);
        const moveBtn = createEl('button', {
          className: 'btn btn-sm',
          text: 'Pindah',
          attrs: { type: 'button' },
          on: {
            click: () => {
              openProjectPicker({
                title: `Pindah Proyek · ${w.nama}`,
                subtitle: `Proyek sekarang: ${w.proyek}`,
                currentProject: w.proyek,
                onPick: (newProj) => {
                  if (newProj === w.proyek) return;
                  moveWorkerProject(w.uid, newProj);
                  feedback('ok');
                  showToast(`${w.nama} dipindah ke ${newProj}`, 'ok');
                  triggerBackgroundFlush();
                },
              });
            },
          },
        });

        const cancelBtn = createEl('button', {
          className: 'btn btn-sm btn-err',
          text: 'Batalkan',
          attrs: { type: 'button' },
          on: { click: () => openCancelSheet(w) },
        });

        card.appendChild(
          createEl('div', { className: 'worker-row' }, [
            createEl('div', { className: 'row-between' }, [
              createEl('span', { text: w.nama, attrs: { style: 'font-weight:600' } }),
              isOnSite
                ? createEl('span', { className: 'badge badge-ok', text: 'Di lokasi' })
                : null,
            ]),
            createEl('span', {
              className: 'muted',
              text: `Masuk: ${w.masukJam || '-'} · Pulang: ${w.pulangJam || '-'}`,
            }),
            createEl('div', { className: 'worker-actions' }, [moveBtn, cancelBtn]),
          ])
        );
      }

      rekapListEl.appendChild(card);
    }

    if (!renderedAny) {
      rekapListEl.appendChild(
        createEl('p', { className: 'muted', text: 'Belum ada pekerja yang absen hari ini.' })
      );
    }
  }

  root.append(modeCard, cameraCard, manualCard, scanLogCard, rekapCard);
  updateModeUI();

  return {
    el: root,
    render(snap) {
      updateModeUI();
      renderManualResults(snap);
      renderScanLog(snap);
      renderRekap(snap);
    },
    deactivate() {
      closeCamera();
    },
  };
}
