/**
 * Save Badge
 *
 * A button that follows the pointer onto whatever media it is over, so the
 * picture under the cursor is the one that gets saved.
 *
 * WHY IT EXISTS. X stopped offering the browser's own menu over a tweet's
 * pictures, and the right-click road goes through `contextMenus` in the
 * background — so on a bookmarks scroll there was nothing left but F2, whose
 * answer to "which picture did you mean" is `getActiveMediaElement`: the
 * article nearest the viewport centre. Between tall posts, quote tweets and
 * four-up photo grids that is close to a coin flip. A badge on the picture
 * deletes the guess, because the pointer IS the answer.
 *
 * ONE NODE, MOVED — not one badge per picture. X's timeline is virtualised:
 * it recycles the same elements as you scroll, so per-picture decoration is a
 * running argument with the page about which nodes still exist, and it is
 * paid on every frame of a fast scroll. A single fixed-position element that
 * is repositioned when the pointer arrives somewhere new costs one node and
 * nothing while the pointer is still.
 *
 * IT KNOWS NOTHING ABOUT X. The caller hands it `mediaAt` — ask the node,
 * get the element to save or null — so the knowledge of what a tweet's
 * markup looks like stays in the extractor, where every other piece of it
 * lives. A site whose extractor offers no such hook simply never starts one.
 *
 * AND IT IS A BUTTON, NOT A STATE. The orange outline `highlightmanager`
 * draws still says "the archive already has this"; this says "save this".
 * Two facts, two marks, and this one needs no hash and no round trip, so it
 * is on screen the instant the pointer arrives.
 */
window.TagSaver = window.TagSaver || {};
window.TagSaver.UI = window.TagSaver.UI || {};

window.TagSaver.UI.SaveBadge = (function() {

  /*  ITS OWN CSS, as `highlightmanager` keeps its own. `styles.js` is the
      overlay's stylesheet — it is injected whole on every page the panel can
      open on, and it is already 1.5k lines. A component that is a single
      button does not need to be in there to be consistent; it needs to be
      findable, and it is, next to the thing it draws.
      THE Z-INDEX SITS BELOW THE OVERLAY'S BACKDROP (999990) on purpose: when
      the panel opens, the backdrop covers this, which is both the right look
      and the reason no "hide it while the panel is open" state is needed. */
  const CSS = `
  .ts-save-badge {
    position: fixed;
    z-index: 999800;
    display: none;
    width: 30px;
    height: 30px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: transparent;
    line-height: 0;
    cursor: pointer;
    /*  A SHADOW AND NOT A RING, because this sits on a picture rather than
        on a surface: a ring needs a colour that works against all of them
        and a drop shadow needs none. */
    filter: drop-shadow(0 1px 4px rgba(0, 0, 0, 0.55));
    transform: scale(1);
    transition: transform 0.12s ease, filter 0.12s ease;
  }
  .ts-save-badge.ts-on { display: block; }
  .ts-save-badge svg { width: 100%; height: 100%; display: block; }
  .ts-save-badge:hover {
    transform: scale(1.12);
    filter: drop-shadow(0 2px 8px rgba(0, 0, 0, 0.6)) brightness(1.08);
  }
  /*  THE PRESS. Held for a moment by a class rather than left to the
      :active pseudo, which never got a frame: the badge used to go on the
      same tick it fired. */
  .ts-save-badge.ts-hit {
    transform: scale(0.86);
    filter: drop-shadow(0 0 2px rgba(0, 0, 0, 0.5)) brightness(1.4);
  }
  @media (prefers-reduced-motion: reduce) {
    /*  THE COLOUR STAYS AND THE MOVEMENT GOES. The feedback is the point;
        the scaling is only how it is delivered. */
    .ts-save-badge, .ts-save-badge:hover, .ts-save-badge.ts-hit {
      transition: filter 0.12s ease;
      transform: none;
    }
  }
  `;

  /*  THE EXTENSION'S OWN MARK, from `icons/kaali-companion.svg`, paths
      unchanged.
      PAINTED BY ATTRIBUTE AND NOT BY THAT FILE'S `<style>` BLOCK. It colours
      itself through `.st0`, `.st1` and `.st2`, and an inline `<style>` in an
      HTML document is NOT scoped to its own `<svg>` — three class names that
      generic, injected into somebody else's page, would restyle whatever
      else is wearing them. */
  const G_PALE = '#a4e869', G_MID = '#88c057', G_DARK = '#659c35';
  const MARK = '<svg viewBox="0 0 800 800" aria-hidden="true">'
    + `<circle cx="399.99" cy="400" r="400.01" fill="${G_PALE}"/>`
    + `<path fill="${G_PALE}" d="M640.21,629.3l12.27-49.08c34.51-116.19-12.27-159.52-12.27-159.52-93.05-123.73,0-196.33,0-196.33,7.77-8.56,14.82-14.54,21.33-18.91-56.21-63.62-138.35-103.8-229.93-103.8-18.26,0-36.13,1.69-53.5,4.75-15.96-35.52-44.67-29.29-44.67-29.29-24.64,0-29.08,37.68-29.89,52.56,2.97,45.91-39.45,46.03-65.25,72.09-13.68,12.49-51.1,17.03-62.39,31.78,1.13.16,2.27.32,3.37.45-98.67-14.58-113.41,25.79-115.54,37.14-.32,1.67-.34,3.37-.13,5.07,3.28,27.27,22.04,41.94,34.22,48.7,6.21,3.45,9.12,10.63,7.67,17.6-59.1,284.09,285.07,493.91,508.52,313.91,1.42-1.15,2.5-2.52,3.42-3.96,7.3-5.57,23.88-24.23,22.76-23.15Z"/>`
    + `<path fill="${G_DARK}" d="M640.21,629.3c97.06-94.15,125.51-243.12,63.46-362.69-5.51-10.61-7.74-22.85-4.39-34.32,2.36-8.06,6.66-16.26,14.55-20.2,0,0-23.52-42.95-73.62,12.27,0,0-93.05,72.61,0,196.33,0,0,46.78,43.33,12.27,159.52l-12.27,49.08h0Z"/>`
    + `<path fill="${G_MID}" d="M184.65,234.75c.45.07.85.15,1.29.26,8.41,1.96,92.71,24.53,121.28,143.44,0,0,5.91,51.82,62.03,63.49,2.43.5,4.91-.1,7.39-.25,36.08-2.22,115.58-24.9,114.83,67,0,0-27.55,123.98,111.8,118.85,3.08-.11,6.22.61,8.87,2.2.21.12.34.29.54.42,68.91-189.15-82.9-209.46-82.9-209.46,0,0-174.86-7.67-147.25-184.06,27.61-176.39-49.08-159.52-49.08-159.52-30.68,0-30.06,58.52-30.06,58.52-50.43,20.48-94.45,54.79-127.46,97.91,2.91.42,5.66.7,8.72,1.2Z"/>`
    + `<path fill="${G_DARK}" d="M614.03,656.42c-223.45,180-567.62-29.82-508.51-313.9,1.45-6.97-1.45-14.15-7.67-17.6-12.18-6.76-30.95-21.44-34.22-48.7-.21-1.69-.17-3.39.13-5.07,2.17-11.56,17.22-53.37,120.89-36.42.45.07.85.15,1.29.25,8.41,1.96,92.71,24.53,121.28,143.44,0,0,5.91,51.82,62.03,63.49,2.43.5,4.91-.1,7.39-.25,36.08-2.22,115.58-24.9,114.83,67,0,0-27.55,123.98,111.8,118.85,3.08-.11,6.22.61,8.87,2.2h0c9.73,5.79,10.7,19.6,1.89,26.7Z"/>`
    + '</svg>';

  //  Anything smaller is an inline thumbnail or a card strip, where a badge
  //  would cover most of what it is offering to save.
  const MIN = 48;

  let styleEl = null;
  let badge = null;
  let target = null;          // the element the badge currently stands for
  let mediaAt = null;         // (node) => element | null, the caller's
  let onPress = null;
  let started = false;
  let frame = 0;

  function build() {
    if (badge) return;
    if (!styleEl && window.TagSaver.UI.Styles) {
      styleEl = window.TagSaver.UI.Styles.injectStyles(CSS);
    }
    badge = document.createElement('button');
    badge.type = 'button';
    badge.className = 'ts-save-badge';
    badge.setAttribute('aria-label', 'Save this to the archive');
    badge.title = 'Save this to the archive';
    badge.innerHTML = MARK;

    /*  EVERY PRESS EVENT, NOT ONLY THE CLICK. X navigates on `mousedown` in
        places and opens its lightbox on `click`, and both of those listeners
        are on ancestors of the picture rather than on the picture itself —
        so a badge that stopped only the click would still have been a press
        that opened the photo viewer underneath it. */
    for (const type of ['mousedown', 'mouseup', 'click']) {
      badge.addEventListener(type, (e) => {
        e.preventDefault();
        e.stopPropagation();
        //  Felt on the way down, which is where a press is felt.
        if (type === 'mousedown') return void badge.classList.add('ts-hit');
        if (type !== 'click') return;
        const el = target;
        /*  THE SAVE STARTS NOW AND THE BADGE LEAVES AFTER. It used to hide on
            this same tick, so the pressed state never had a frame to render
            in. 150ms is well inside the time the panel takes to resolve its
            media, so nothing is waiting on the animation — the feedback is
            simply allowed to happen while the work is already going. */
        if (el && onPress) onPress(el);
        setTimeout(() => {
          if (badge) badge.classList.remove('ts-hit');
          hide();
        }, 150);
      }, true);
    }
    //  Pressed and then dragged off is not a press, and a `ts-hit` left on
    //  the badge would be a button stuck looking held.
    badge.addEventListener('mouseleave', () => badge.classList.remove('ts-hit'));
    document.body.appendChild(badge);
  }

  /*  TOP-RIGHT, INSIDE. Top-left is where X puts its own affordances on a
      photo grid, and outside the frame it would sit over the next picture in
      a four-up. Clamped to the viewport so a picture whose top is scrolled
      off still shows its badge rather than putting it above the window. */
  function place() {
    if (!badge || !target) return;
    const r = target.getBoundingClientRect();
    //  Gone, recycled, or scrolled out: there is nothing to offer.
    if (!target.isConnected || r.width < MIN || r.height < MIN
        || r.bottom <= 0 || r.top >= window.innerHeight
        || r.right <= 0 || r.left >= window.innerWidth) return void hide();
    const b = badge.getBoundingClientRect();
    const top = Math.min(Math.max(r.top + 8, 8), window.innerHeight - b.height - 8);
    const left = Math.min(Math.max(r.right - b.width - 8, 8),
                          window.innerWidth - b.width - 8);
    badge.style.top = `${Math.round(top)}px`;
    badge.style.left = `${Math.round(left)}px`;
  }

  function show(el) {
    build();
    target = el;
    //  Shown before it is placed, because an element with `display: none`
    //  measures zero and `place` needs its width to sit against the edge.
    badge.classList.add('ts-on');
    place();
  }

  function hide() {
    target = null;
    if (badge) badge.classList.remove('ts-on', 'ts-hit');
  }

  function onOver(e) {
    /*  THE BADGE IS NOT INSIDE THE PICTURE — it is a fixed element on
        `body` — so moving the pointer onto it fires `mouseover` with the
        badge as the target and would otherwise dismiss the thing being
        reached for. */
    if (badge && (e.target === badge || badge.contains(e.target))) return;
    let found = null;
    try {
      found = mediaAt ? mediaAt(e.target) : null;
    } catch (err) {
      //  A selector the site has outgrown is a reason to draw nothing, not a
      //  reason to throw on every mouseover of every page.
      console.warn('Kaali: media lookup failed', err);
      found = null;
    }
    if (found) {
      if (found !== target) show(found);
      return;
    }
    if (target) hide();
  }

  /*  FOLLOWED RATHER THAN DISMISSED. Hiding on scroll is cheaper and it is
      the wrong behaviour: the pointer stays where it is while the page moves
      under it, so the badge would vanish from under a cursor that never
      left. One rAF per frame of scroll, and only while something is shown. */
  function onScroll() {
    if (!target || frame) return;
    frame = requestAnimationFrame(() => { frame = 0; place(); });
  }

  /** @param {object} o
   *  @param {(node: EventTarget) => (Element|null)} o.mediaAt what the
   *         pointer is over, asked of the site's own extractor.
   *  @param {(el: Element) => void} o.onPress what a press means. */
  function start(o) {
    if (started || !o || typeof o.mediaAt !== 'function') return;
    mediaAt = o.mediaAt;
    onPress = typeof o.onPress === 'function' ? o.onPress : null;
    started = true;
    document.addEventListener('mouseover', onOver, true);
    //  `capture` so a page that stops scroll events on a container still
    //  lets this see them, and `passive` so it can never delay one.
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
  }

  function stop() {
    if (!started) return;
    started = false;
    document.removeEventListener('mouseover', onOver, true);
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', onScroll);
    hide();
    if (badge) { badge.remove(); badge = null; }
  }

  //  `currentTarget` is exposed for the suite: what the badge stands for at
  //  this moment is the one piece of its state worth asserting from outside.
  return { start, stop, currentTarget: () => target };
})();
