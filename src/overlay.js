import { createEl } from './dom.js';

let toastContainer = null;
let activeSheet = null;
let sheetAutoTimer = null;

function ensureToastContainer() {
  if (!toastContainer) {
    toastContainer = createEl('div', { className: 'toast-container' });
    document.body.appendChild(toastContainer);
  }
  return toastContainer;
}

export function showToast(message, tone = 'ok', durationMs = 3500) {
  const container = ensureToastContainer();
  const toast = createEl('div', {
    className: `toast ${tone}`,
    text: message,
  });
  container.appendChild(toast);

  const timer = setTimeout(() => {
    toast.remove();
  }, durationMs);

  toast.addEventListener('click', () => {
    clearTimeout(timer);
    toast.remove();
  });
}

export function isBottomSheetOpen() {
  return Boolean(activeSheet);
}

export function closeBottomSheet() {
  if (sheetAutoTimer) {
    clearTimeout(sheetAutoTimer);
    sheetAutoTimer = null;
  }
  if (activeSheet) {
    const { backdrop, onClose } = activeSheet;
    activeSheet = null;
    backdrop.remove();
    onClose?.();
  }
}

export function openBottomSheet({
  title,
  subtitle = '',
  content,
  autoCloseMs = 0,
  onClose,
}) {
  closeBottomSheet();

  const closeBtn = createEl('button', {
    className: 'btn btn-sm',
    text: 'Tutup',
    attrs: { type: 'button' },
    on: { click: () => closeBottomSheet() },
  });

  const header = createEl('div', { className: 'row-between' }, [
    createEl('div', { className: 'stack', attrs: { style: 'gap:2px' } }, [
      createEl('h3', { className: 'section-title', text: title }),
      subtitle ? createEl('p', { className: 'muted', text: subtitle }) : null,
    ]),
    closeBtn,
  ]);

  const panel = createEl('div', { className: 'sheet-panel' }, [
    createEl('div', { className: 'sheet-handle' }),
    header,
    content,
  ]);

  panel.addEventListener('click', (e) => e.stopPropagation());

  const backdrop = createEl(
    'div',
    {
      className: 'sheet-backdrop',
      on: { click: () => closeBottomSheet() },
    },
    [panel]
  );

  document.body.appendChild(backdrop);
  activeSheet = { backdrop, onClose };

  if (autoCloseMs > 0) {
    sheetAutoTimer = setTimeout(() => {
      closeBottomSheet();
    }, autoCloseMs);
  }
}
