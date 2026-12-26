// Popup menu functionality

document.getElementById('save-current').addEventListener('click', function() {
  browser.tabs.query({active: true, currentWindow: true}).then(tabs => {
    browser.tabs.sendMessage(tabs[0].id, {
      action: "show-overlay"
    });
    window.close();
  });
});

document.getElementById('select-image').addEventListener('click', function() {
  browser.tabs.query({active: true, currentWindow: true}).then(tabs => {
    browser.tabs.sendMessage(tabs[0].id, {
      action: "start-selection-mode"
    });
    window.close();
  });
});

/*  THE ACTIVE TAB DRAWS IT, like the two above: the panel is a content
    overlay and this popup is gone the moment the button is clicked. Which tab
    draws it does not matter — it is about the others. */
document.getElementById('save-tabs').addEventListener('click', function() {
  browser.tabs.query({active: true, currentWindow: true}).then(tabs => {
    browser.tabs.sendMessage(tabs[0].id, {
      action: "show-tab-sweep"
    });
    window.close();
  });
});

/* ── SAVES THAT DID NOT GO THROUGH ────────────────────────────────────────
 *
 * THE ROW APPEARS ONLY WHEN THERE IS SOMETHING IN IT, so the ordinary popup
 * is the three buttons it has always been.
 *
 * PRESSING IT REOPENS THE OLDEST ONE'S PAGE rather than re-pushing it. A
 * queued save is a save nobody watched fail; sending it again at a picture
 * its owner cannot see is how a bad guess gets committed quietly. The tags
 * come back with it, so what was typed is not typed twice.
 */
browser.runtime.sendMessage({ action: 'outbox-count' }).then((r) => {
  if (!r || !r.n) return;
  const row = document.getElementById('outbox');
  document.getElementById('outbox-say').textContent =
    r.n === 1 ? '1 save waiting' : `${r.n} saves waiting`;
  row.hidden = false;
  /*  IT OPENS THE QUEUE RATHER THAN DRAINING IT. Pressing a button that
      reopens the oldest page and hopes is a drain with one speed; the panel
      says what is waiting and why, and most of them want pushing again
      rather than looking at. */
  /*  AND IT WAITS TO SEE IF THERE IS ANYWHERE TO DRAW IT. The panel is the
      CONTENT SCRIPT's, so it can only open on a page that has one -- a blank
      tab, a PDF, the add-ons page have none, and the message goes nowhere.
      `window.close()` used to run without waiting to find out, so the popup
      shut on a press that had done nothing and read as a dead button.
      Reported as exactly that. */
  row.addEventListener('click', async function() {
    const tabs = await browser.tabs.query({ active: true, currentWindow: true });
    try {
      await browser.tabs.sendMessage(tabs[0].id, { action: 'show-outbox' });
      window.close();
    } catch {
      document.getElementById('outbox-say').textContent =
        'open a normal page first';
    }
  });
}).catch(() => { /* no queue is the ordinary case */ });

document.getElementById('options').addEventListener('click', function() {
  browser.runtime.openOptionsPage();
  window.close();
});
