import jsQR from 'jsqr';
import {
  BACKUP_PHOTO_MAX_DIM,
  SCAN_INTERVAL_MS,
  SCAN_MAX_WIDTH,
} from './config.js';

let stream = null;
let scanTimer = null;
let activeVideo = null;
let activeOverlay = null;
const captureCanvas = document.createElement('canvas');
const captureCtx = captureCanvas.getContext('2d', { willReadFrequently: true });

export function isCameraActive() {
  return Boolean(stream);
}

function drawBoundingBox(overlay, location, srcWidth, srcHeight) {
  if (!overlay || !location) return;
  const rect = overlay.getBoundingClientRect();
  const displayW = Math.max(1, Math.round(rect.width));
  const displayH = Math.max(1, Math.round(rect.height));

  if (overlay.width !== displayW || overlay.height !== displayH) {
    overlay.width = displayW;
    overlay.height = displayH;
  }

  const ctx = overlay.getContext('2d');
  ctx.clearRect(0, 0, displayW, displayH);

  // Karena video memakai object-fit: cover di area persegi, sesuaikan skala & offset crop
  const scale = Math.max(displayW / srcWidth, displayH / srcHeight);
  const offsetX = (displayW - srcWidth * scale) / 2;
  const offsetY = (displayH - srcHeight * scale) / 2;

  const mapPt = (pt) => ({
    x: pt.x * scale + offsetX,
    y: pt.y * scale + offsetY,
  });

  const tl = mapPt(location.topLeftCorner);
  const tr = mapPt(location.topRightCorner);
  const br = mapPt(location.bottomRightCorner);
  const bl = mapPt(location.bottomLeftCorner);

  ctx.strokeStyle = '#35d0a3';
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(tl.x, tl.y);
  ctx.lineTo(tr.x, tr.y);
  ctx.lineTo(br.x, br.y);
  ctx.lineTo(bl.x, bl.y);
  ctx.closePath();
  ctx.stroke();
}

function clearOverlay(overlay) {
  if (!overlay) return;
  const ctx = overlay.getContext('2d');
  ctx?.clearRect(0, 0, overlay.width, overlay.height);
}

export async function startScanner({ videoEl, overlayEl, onDetect, onError }) {
  if (stream) return;

  if (!navigator.mediaDevices?.getUserMedia) {
    const err = new Error('Kamera tidak didukung atau halaman belum memakai HTTPS');
    onError?.(err);
    throw err;
  }

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 1280 },
      },
      audio: false,
    });
  } catch (err) {
    stream = null;
    onError?.(err);
    throw err;
  }

  activeVideo = videoEl;
  activeOverlay = overlayEl;

  videoEl.setAttribute('playsinline', '');
  videoEl.muted = true;
  videoEl.srcObject = stream;
  await videoEl.play();

  scanTimer = setInterval(() => {
    if (!activeVideo || activeVideo.readyState < 2 || !activeVideo.videoWidth) {
      return;
    }

    const vw = activeVideo.videoWidth;
    const vh = activeVideo.videoHeight;
    const targetW = Math.min(vw, SCAN_MAX_WIDTH);
    const targetH = Math.max(1, Math.round((vh * targetW) / vw));

    if (captureCanvas.width !== targetW || captureCanvas.height !== targetH) {
      captureCanvas.width = targetW;
      captureCanvas.height = targetH;
    }

    captureCtx.drawImage(activeVideo, 0, 0, targetW, targetH);
    const imageData = captureCtx.getImageData(0, 0, targetW, targetH);
    const code = jsQR(imageData.data, targetW, targetH, {
      inversionAttempts: 'attemptBoth',
    });

    if (code && code.data) {
      drawBoundingBox(activeOverlay, code.location, targetW, targetH);
      onDetect?.(code.data);
    } else {
      clearOverlay(activeOverlay);
    }
  }, SCAN_INTERVAL_MS);
}

export function stopScanner() {
  if (scanTimer) {
    clearInterval(scanTimer);
    scanTimer = null;
  }
  if (stream) {
    for (const track of stream.getTracks()) {
      track.stop();
    }
    stream = null;
  }
  if (activeVideo) {
    activeVideo.pause();
    activeVideo.srcObject = null;
    activeVideo = null;
  }
  if (activeOverlay) {
    clearOverlay(activeOverlay);
    activeOverlay = null;
  }
}

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Gagal membaca file foto'));
    };
    img.src = url;
  });
}

/**
 * Decode QR dari foto cadangan (diperkecil ke maksimal 1000 px).
 */
export async function scanBackupPhoto(file) {
  const img = await loadImageFromFile(file);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) return null;

  const scale = Math.min(1, BACKUP_PHOTO_MAX_DIM / Math.max(srcW, srcH));
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const imageData = ctx.getImageData(0, 0, targetW, targetH);
  const code = jsQR(imageData.data, targetW, targetH, {
    inversionAttempts: 'attemptBoth',
  });

  return code?.data || null;
}
