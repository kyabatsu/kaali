// options.js
//
// Settings page logic. ONE STORE NOW: browser.storage.local, holding this
// browser's own preferences — the archive it talks to, the theme, what the
// overlay does on a supported site.
//
// IT USED TO BE TWO. The second was kaali's own config over HTTP — the
// staging and manga directories, which the server owned because they are
// paths on its filesystem, and storing them here would have let the extension
// dictate where server-side bytes land. That whole road is gone: saving,
// resolving, duplicates and sequences all go to the archive now, so there is
// no local server for this page to configure, and no local address to keep a
// default for: the manga download was the last thing naming one, and it is in
// `_etc/manga/` with its address in the note beside it.

// Default values for browser-storage settings.
const DEFAULT_LOCAL_SETTINGS = {
  autoDetect: true,
  notificationsEnabled: true,
  //  See background.js, where the same key is defaulted and read.
  postSheet: true,
  duplicateDetection: true,
  similarityThreshold: 8,
  theme: 'system',
  /* THE ARCHIVE, reached with a token rather than by being on this host.
     Empty by default: an unconfigured bridge answers "not configured" rather
     than guessing at an address. */
  flatfoxUrl: '',
  flatfoxToken: '',
  /* WHERE SAVE PUTS THINGS, in the archive's own words for its two
     collections. Set from the overlay's chip far more often than from here,
     which is why it is in `settings` at all rather than held by the panel. */
  destination: 'gallery',
};

// ============================================================
// STATUS UI
// ============================================================

function setStatus(text, kind /* 'success' | 'error' | 'pending' */) {
  const status = document.getElementById('status');
  const textEl = status.querySelector('.status-text');
  textEl.textContent = text;
  status.className = `status show ${kind}`;
}

function clearStatus(after = 3000) {
  setTimeout(() => {
    const status = document.getElementById('status');
    status.className = 'status';
    status.querySelector('.status-text').textContent = '';
  }, after);
}

// ============================================================
// THEME (preserved from prior options.js)
// ============================================================

function applyTheme(theme) {
  let effectiveTheme = theme;
  if (theme === 'system') {
    effectiveTheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.classList.toggle('dark', effectiveTheme === 'dark');
}

// ============================================================
// LOAD
// ============================================================

async function restoreOptions() {
  // Spread defaults under stored values so a key that was never written —
  // or one since removed — does not produce an undefined read further down.
  try {
    const result = await browser.storage.local.get('settings');
    const settings = { ...DEFAULT_LOCAL_SETTINGS, ...(result.settings || {}) };

    document.getElementById('autoDetect').checked = settings.autoDetect;
    document.getElementById('notificationsEnabled').checked = settings.notificationsEnabled;
    document.getElementById('postSheet').checked = settings.postSheet !== false;
    document.getElementById('duplicateDetection').checked = settings.duplicateDetection;
    document.getElementById('similarityThreshold').value = settings.similarityThreshold;
    document.getElementById('theme').value = settings.theme;
    document.getElementById('thresholdValue').textContent = settings.similarityThreshold;
    document.getElementById('flatfoxUrl').value = settings.flatfoxUrl || '';
    document.getElementById('flatfoxToken').value = settings.flatfoxToken || '';
    document.getElementById('destination').value =
      settings.destination === 'snippet' ? 'snippet' : 'gallery';
  } catch (err) {
    console.error('Error loading local settings:', err);
  }
}

// ============================================================
// SAVE
// ============================================================

async function saveOptions(e) {
  e.preventDefault();

  const form = {
    autoDetect: document.getElementById('autoDetect').checked,
    notificationsEnabled: document.getElementById('notificationsEnabled').checked,
    postSheet: document.getElementById('postSheet').checked,
    duplicateDetection: document.getElementById('duplicateDetection').checked,
    similarityThreshold: parseInt(document.getElementById('similarityThreshold').value, 10),
    theme: document.getElementById('theme').value,
    //  Trailing slash off: every path this is joined to starts with one.
    flatfoxUrl: document.getElementById('flatfoxUrl').value.trim().replace(/\/$/, ''),
    flatfoxToken: document.getElementById('flatfoxToken').value.trim(),
    destination: document.getElementById('destination').value,
  };

  try {
    /* MERGED, NOT REPLACED. A `storage.local.set` of an object built from the
       form DELETES every key the form does not draw — which now includes the
       address the parked manga road will want, and would have included the
       destination the moment the overlay's chip set one. Read, spread, write. */
    const held = (await browser.storage.local.get('settings')).settings || {};
    await browser.storage.local.set({ settings: { ...held, ...form } });
  } catch (err) {
    setStatus(`Error saving options: ${err.message || err}`, 'error');
    return;
  }

  setStatus('Settings saved', 'success');
  clearStatus();
}

// ============================================================
// EVENT WIRING
// ============================================================

document.addEventListener('DOMContentLoaded', () => {
  restoreOptions();

  // Diffuse effect for buttons (preserved)
  document.querySelectorAll('.btn').forEach((btn) => {
    btn.addEventListener('click', function () {
      this.classList.remove('diffuse-active');
      void this.offsetWidth;
      this.classList.add('diffuse-active');
    });
    btn.addEventListener('animationend', function () {
      this.classList.remove('diffuse-active');
    });
  });

  // Slider value display
  const slider = document.getElementById('similarityThreshold');
  const thresholdValue = document.getElementById('thresholdValue');
  slider.addEventListener('input', () => {
    thresholdValue.textContent = slider.value;
  });

  // Live theme preview when changed
  document.getElementById('theme').addEventListener('change', function () {
    applyTheme(this.value);
  });

  document.getElementById('save').addEventListener('click', saveOptions);
});
