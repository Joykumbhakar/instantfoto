const STUDIO_HOST = {
  mounted: false,
  loaded: false,
  pendingMode: 'convert'
};

function isParentDarkMode() {
  return (
    document.body.classList.contains('dark') ||
    document.documentElement.classList.contains('dark')
  );
}

function postToStudioFrame(message) {
  const frame = document.getElementById('anyfile-studio-frame');
  if (!frame || !frame.contentWindow) return;
  try {
    frame.contentWindow.postMessage(message, '*');
  } catch (_) {}
}

function mountStudioOverlay(initialMode = 'convert') {
  if (STUDIO_HOST.mounted) return;

  const root = document.createElement('div');
  root.id = 'anyfile-studio';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Any File to Image — JPEG, JPG, PNG & PDF Unlock');

  const params = new URLSearchParams();
  if (initialMode === 'unlock') params.set('mode', 'unlock');
  if (isParentDarkMode()) params.set('theme', 'dark');

  const frame = document.createElement('iframe');
  frame.id = 'anyfile-studio-frame';
  frame.src = `anyfile-studio.html${params.toString() ? `?${params.toString()}` : ''}`;
  frame.title = 'Any File to Image Studio';
  frame.allow = 'clipboard-write';

  frame.addEventListener('load', () => {
    STUDIO_HOST.loaded = true;
    postToStudioFrame({ type: 'syncTheme', dark: isParentDarkMode() });
    if (STUDIO_HOST.pendingMode) {
      postToStudioFrame({ type: 'setMode', mode: STUDIO_HOST.pendingMode });
    }
  });

  root.appendChild(frame);
  document.body.appendChild(root);
  STUDIO_HOST.mounted = true;
}

export function openAnyFileStudio(options = {}) {
  const mode = options && options.mode === 'unlock' ? 'unlock' : 'convert';
  STUDIO_HOST.pendingMode = mode;

  mountStudioOverlay(mode);

  const root = document.getElementById('anyfile-studio');
  if (root) {
    root.classList.add('open');
  }

  if (STUDIO_HOST.loaded) {
    postToStudioFrame({ type: 'syncTheme', dark: isParentDarkMode() });
    postToStudioFrame({ type: 'setMode', mode });
  }
}

export function closeAnyFileStudio() {
  const root = document.getElementById('anyfile-studio');
  if (root) {
    root.classList.remove('open');
  }
}

window.addEventListener('message', (event) => {
  if (event?.data?.type === 'closeAnyFileStudio') {
    closeAnyFileStudio();
  }
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const root = document.getElementById('anyfile-studio');
    if (root && root.classList.contains('open')) {
      closeAnyFileStudio();
    }
  }
});

window.openAnyFileStudio = openAnyFileStudio;
window.closeAnyFileStudio = closeAnyFileStudio;
