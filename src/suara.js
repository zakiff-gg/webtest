const SAMPLE_RATE = 22050;
const TONE_MAP = {
  scan: [{ freq: 1320, ms: 90 }],
  ok: [
    { freq: 880, ms: 110 },
    { freq: 1175, ms: 190 },
  ],
  warn: [
    { freq: 740, ms: 120 },
    { freq: 0, ms: 45 },
    { freq: 740, ms: 120 },
  ],
  err: [
    { freq: 392, ms: 200 },
    { freq: 330, ms: 300 },
  ],
};

const wavUrlCache = new Map();
let audioCtx = null;
let unlocked = false;

function buildWavObjectUrl(segments) {
  const totalSamples = segments.reduce(
    (sum, seg) => sum + Math.round((seg.ms / 1000) * SAMPLE_RATE),
    0
  );
  const dataSize = totalSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let sampleOffset = 0;
  const fadeSamples = Math.round(0.005 * SAMPLE_RATE);

  for (const seg of segments) {
    const count = Math.round((seg.ms / 1000) * SAMPLE_RATE);
    for (let i = 0; i < count; i++) {
      let amplitude = 0;
      if (seg.freq > 0) {
        let env = 0.35;
        if (i < fadeSamples) {
          env *= i / fadeSamples;
        } else if (i > count - fadeSamples) {
          env *= (count - i) / fadeSamples;
        }
        amplitude = Math.sin((2 * Math.PI * seg.freq * i) / SAMPLE_RATE) * env;
      }
      const pcm = Math.max(-32768, Math.min(32767, Math.round(amplitude * 32767)));
      view.setInt16(44 + sampleOffset * 2, pcm, true);
      sampleOffset++;
    }
  }

  const blob = new Blob([buffer], { type: 'audio/wav' });
  return URL.createObjectURL(blob);
}

function getWavUrl(type) {
  if (!wavUrlCache.has(type)) {
    const segments = TONE_MAP[type] || TONE_MAP.ok;
    wavUrlCache.set(type, buildWavObjectUrl(segments));
  }
  return wavUrlCache.get(type);
}

function playViaWebAudio(segments) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }

  let cursor = audioCtx.currentTime;
  for (const seg of segments) {
    const dur = seg.ms / 1000;
    if (seg.freq > 0) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(seg.freq, cursor);
      gain.gain.setValueAtTime(0.001, cursor);
      gain.gain.linearRampToValueAtTime(0.25, cursor + 0.005);
      gain.gain.linearRampToValueAtTime(0.001, cursor + dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(cursor);
      osc.stop(cursor + dur);
    }
    cursor += dur;
  }
}

export function initAudioUnlock() {
  const unlock = () => {
    if (unlocked) return;
    unlocked = true;

    try {
      if ('audioSession' in navigator) {
        navigator.audioSession.type = 'playback';
      }
    } catch {
      // Abaikan jika browser tidak mendukung audioSession
    }

    try {
      const silentUrl = buildWavObjectUrl([{ freq: 0, ms: 20 }]);
      const audio = new Audio(silentUrl);
      audio.play().catch(() => {});
      setTimeout(() => URL.revokeObjectURL(silentUrl), 1000);
    } catch {
      // Abaikan
    }

    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx && !audioCtx) {
        audioCtx = new Ctx();
      }
      if (audioCtx?.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
    } catch {
      // Abaikan
    }

    window.removeEventListener('touchstart', unlock);
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };

  window.addEventListener('touchstart', unlock, { passive: true });
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

export function playTone(type) {
  const segments = TONE_MAP[type];
  if (!segments) return;

  try {
    if ('audioSession' in navigator) {
      navigator.audioSession.type = 'playback';
    }
  } catch {
    // Abaikan
  }

  try {
    const audio = new Audio(getWavUrl(type));
    const p = audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => playViaWebAudio(segments));
    }
  } catch {
    playViaWebAudio(segments);
  }
}

export function vibrate(type) {
  if (!navigator.vibrate) return;
  try {
    if (type === 'ok') {
      navigator.vibrate(120);
    } else if (type === 'warn' || type === 'err') {
      navigator.vibrate([100, 60, 100]);
    }
  } catch {
    // Abaikan jika perangkat memblokir vibrasi
  }
}

export function feedback(type) {
  playTone(type);
  if (type !== 'scan') {
    vibrate(type);
  }
}
