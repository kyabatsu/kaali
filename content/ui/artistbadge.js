/**
 * Artist Badge
 *
 * A button beside Follow on an X profile that sends that artist's avatar and
 * banner to the archive.
 *
 * WHY IT EXISTS. The archive fetches profile pictures itself by reading
 * `og:image` off x.com, and that works for about two profiles in three: X
 * serves adult-flagged profiles a sign-in shell to anyone not logged in, and
 * no user-agent or address gets past it. A browser looking at the page IS
 * logged in. `pbs.twimg.com` then serves the bytes to anybody — the wall is on
 * the HTML, not on the CDN — so the half that needs a session happens here and
 * only bytes travel.
 *
 * ONE NODE, MOVED. `SaveBadge` next door says why and this is the same answer
 * to a worse version of the problem: X rebuilds the profile header on tab
 * switches, on follow, and on its own schedule, so anything appended INTO that
 * subtree is in a running argument with React about whether it still exists.
 * This is a fixed-position element on `body` that reads the Follow button's
 * rectangle and sits beside it. X can rebuild whatever it likes.
 *
 * IT POLLS, which `SaveBadge` does not have to. That badge is woken by a
 * pointer; this one has to notice a navigation that fires no event — X routes
 * between profiles without a load — so one ask every 400ms is the price, and
 * it doubles as the re-attach check.
 *
 * AND IT KNOWS NOTHING ABOUT X. The caller hands it `profileAt` — whose
 * profile is this, where is the Follow button, which two pictures — so a
 * second site offering those three answers gets the same button for free.
 * Same bargain `SaveBadge` makes with `saveableMediaAt`.
 */
window.TagSaver = window.TagSaver || {};
window.TagSaver.UI = window.TagSaver.UI || {};

window.TagSaver.UI.ArtistBadge = (function() {

  /*  Its own CSS, as `SaveBadge` keeps its own and for the same reason.
      Z-INDEX BELOW THE OVERLAY'S BACKDROP (999990), so opening the panel
      covers this without it needing a hidden state. */
  const CSS = `
  .ts-artist-badge {
    position: fixed;
    z-index: 999800;
    display: none;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 13px;
    border: 1px solid rgba(239, 64, 86, 0.55);
    border-radius: 9999px;
    background: rgba(21, 24, 28, 0.92);
    color: #e7e9ea;
    font: 700 13px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    cursor: pointer;
    white-space: nowrap;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);
    transition: background 0.14s ease, border-color 0.14s ease, opacity 0.14s ease;
  }
  .ts-artist-badge.ts-on { display: inline-flex; }
  .ts-artist-badge:hover { background: rgba(239, 64, 86, 0.16); border-color: #ef4056; }
  .ts-artist-badge.ts-hit { transform: translateY(1px); }
  .ts-artist-badge[disabled] { opacity: 0.6; cursor: progress; }
  .ts-artist-badge svg { width: 15px; height: 15px; display: block; }
  /*  The light room X also ships. Matched to its own surface rather than to
      the archive's, because this sits on X. */
  @media (prefers-color-scheme: light) {
    .ts-artist-badge { background: rgba(255, 255, 255, 0.95); color: #0f1419; }
  }
  `;

  const MARK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
    ><path d="M12 3v10"/><path d="m8 9 4 4 4-4"/>
    <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg>`;

  const POLL_MS = 400;
  let badge = null, started = false, timer = 0, frame = 0;
  let profileAt = null, onPress = null, here = null;

  function build() {
    if (badge) return;
    if (!document.getElementById('ts-artist-badge-css')) {
      const st = document.createElement('style');
      st.id = 'ts-artist-badge-css';
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    badge = document.createElement('button');
    badge.type = 'button';
    badge.className = 'ts-artist-badge';
    badge.innerHTML = `${MARK}<span>Artist</span>`;

    /*  EVERY PRESS EVENT, as `SaveBadge` does: X listens on ancestors and
        navigates on `mousedown` in places, and this sits over its header. */
    for (const type of ['mousedown', 'mouseup', 'click']) {
      badge.addEventListener(type, (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (type === 'mousedown') return void badge.classList.add('ts-hit');
        if (type !== 'click') return;
        badge.classList.remove('ts-hit');
        if (here && onPress) onPress(here);
      }, true);
    }
    badge.addEventListener('mouseleave', () => badge.classList.remove('ts-hit'));
    document.body.appendChild(badge);
  }

  /*  THE CONTENT'S EDGE, NOT THE BOX'S. A name line is a flex child that can
      be far wider than the text in it, so the element's own rect would put
      this halfway across the header with a gap nobody asked for. A Range over
      the contents measures what was actually laid out — the name, the tick,
      and anything else hung off that line — so the badge lands just past the
      last thing on it.
      AND CLAMPED TO THE BOX, because the reverse is also true: a long display
      name is clipped with an ellipsis, and the Range would then measure past
      the visible edge. */
  function edges(el) {
    const box = el.getBoundingClientRect();
    let inner = box;
    try {
      const rg = document.createRange();
      rg.selectNodeContents(el);
      const got = rg.getBoundingClientRect();
      if (got.width) inner = got;
    } catch { /* a node a Range will not take; the box is the answer */ }
    return { box, right: Math.min(inner.right, box.right), left: box.left,
             top: box.top, bottom: box.bottom, height: box.height };
  }

  /*  BESIDE IT AND NEVER ON IT. Whichever side the site named: after the name,
      where the line is empty, or before Follow, which is the fallback — that
      corner already holds the menu button and an overlap there eventually
      takes a press meant for X. Dropped below when there is no room either
      way. */
  function place() {
    if (!badge || !here?.anchor) return;
    const a = here.anchor;
    if (!a.isConnected) return void hide();
    const e = edges(a);
    if (!e.box.width || e.bottom <= 0 || e.top >= window.innerHeight) return void hide();
    const b = badge.getBoundingClientRect();
    const after = here.anchorSide !== 'before';
    let left = after ? e.right + 8 : e.left - b.width - 8;
    let top = e.top + (e.height - b.height) / 2;
    //  No room on that side: under the anchor, aligned to the same edge.
    if (left < 8 || left + b.width > window.innerWidth - 8) {
      left = Math.min(Math.max(8, after ? e.left : e.right - b.width),
                      window.innerWidth - b.width - 8);
      top = e.bottom + 8;
    }
    badge.style.left = `${Math.round(left)}px`;
    badge.style.top = `${Math.round(Math.max(8, top))}px`;
  }

  function show(p) {
    build();
    here = p;
    badge.classList.add('ts-on');
    badge.title = `Send @${p.handle}'s picture and banner to the archive`;
    place();
  }

  function hide() {
    here = null;
    if (badge) badge.classList.remove('ts-on', 'ts-hit');
  }

  /*  ONE ASK, AND THE NAVIGATION CHECK RIDES ON IT. X routes between profiles
      with no event anyone can listen for, so "am I still on the page I drew
      this for" has to be asked rather than told. */
  function tick() {
    let p = null;
    try {
      p = profileAt ? profileAt() : null;
    } catch (err) {
      /*  A selector the site has outgrown is a reason to draw nothing, not a
          reason to throw four times a second forever. */
      console.warn('Kaali: profile lookup failed', err);
      p = null;
    }
    if (!p) return void (here && hide());
    if (p.handle !== here?.handle) return void show(p);
    //  Same profile, possibly a rebuilt header: take the fresh anchor.
    here = p;
    place();
  }

  function onScroll() {
    if (!here || frame) return;
    frame = requestAnimationFrame(() => { frame = 0; place(); });
  }

  /** @param {object} o
   *  @param {() => ({site: string, handle: string, anchor: Element,
   *                  anchorSide?: 'after'|'before',
   *                  avatar: string|null, banner: string|null}|null)} o.profileAt
   *         whose profile this is, asked of the site's own extractor.
   *  @param {(p: object) => void} o.onPress what a press means. */
  function start(o) {
    if (started || typeof o?.profileAt !== 'function') return;
    started = true;
    profileAt = o.profileAt;
    onPress = typeof o.onPress === 'function' ? o.onPress : null;
    timer = setInterval(tick, POLL_MS);
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    tick();
  }

  function stop() {
    if (!started) return;
    started = false;
    clearInterval(timer); timer = 0;
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', onScroll);
    hide();
    if (badge) { badge.remove(); badge = null; }
  }

  /** The button's own state, for the caller to reflect work in flight. */
  function busy(on) {
    if (!badge) return;
    badge.disabled = !!on;
    badge.querySelector('span').textContent = on ? 'Sending…' : 'Artist';
  }

  //  Exposed for the suite: what this stands for right now is the one piece
  //  of its state worth asserting from outside.
  return { start, stop, busy, currentHandle: () => here?.handle ?? null };
})();
