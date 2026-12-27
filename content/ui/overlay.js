/**
 * Overlay Component
 * Manages the tag input overlay UI.
 *
 * Rewrite of createOverlay() against the redesigned spec:
 *
 *   - The image preview is now part of the overlay (left flex item),
 *     not a separate floating <div>.
 *     positionImagePreview() and the imagePreviewElement global are gone.
 *     hideImagePreview() is kept as a no-op since content.js calls it
 *     externally and removing it would break that contract.
 *
 *   - HTML structure:
 *
 *       .tag-saver-extension-overlay     (backdrop, scrim)
 *         .overlay-layout                (flex: image-card + overlay-content)
 *           .image-card                  (image preview)
 *           .overlay-content             (right panel, position: relative)
 *             .duplicate-warning.hidden  (absolute, floats above panel)
 *             .overlay-inner             (scrollable column)
 *               .pool-block
 *               .tag-input-block
 *                 .autocomplete-dropdown (sibling, absolute, in same block)
 *               .tag-display-wrapper
 *                 .tag-display
 *
 *   - New tags PREPEND (top of the list) — uses tagPills addTag's
 *     new options.prepend flag.
 *
 *   - URL display, shortcuts hint, "Save Anyway" / "Cancel" buttons in the
 *     duplicate warning, and the inline style.cssText on the backdrop are
 *     all gone — styles.js now owns positioning.
 *
 *   - The duplicate warning is raised when the overlay OPENS, not after
 *     the save: probeForDuplicates() hashes the picture and asks the
 *     server, dupVerdict() decides what that means given the pool field,
 *     and paintDuplicateBanner() draws it. It re-reads the pool on every
 *     keystroke, so a twin in the pool you are joining states itself as
 *     information rather than as an alarm.
 */
const autocompleteCache = new Map();
const AUTOCOMPLETE_CACHE_TTL = 60000; // 1 minute
/*  WHAT THE SEARCH ASKS FOR, and the number that decides whether an answer
    may be reused for a longer prefix. It has to match `searchTags`: if the
    server starts returning more, a 30-row answer stops meaning "truncated"
    and this would re-ask for nothing; if it returns fewer, this would extend
    from a cut list. Written down in one place with the reason attached. */
const AUTOCOMPLETE_LIMIT = 30;
window.TagSaver = window.TagSaver || {};
window.TagSaver.UI = window.TagSaver.UI || {};

window.TagSaver.UI.Overlay = (function() {
  // Create references to other UI components we need
  const Styles = window.TagSaver.UI.Styles;
  const TagPills = window.TagSaver.UI.TagPills;
  const Toast = window.TagSaver.UI.Toast;

  let styleElement = null;
  let overlayElement = null;
  let keydownListener = null; // Track the event listener globally

  /* ── WHAT WE KNOW ABOUT TWINS OF THE PICTURE ON SCREEN ────────────────
     `dupState` is the server's answer for the current overlay, `dupShown`
     whether we got as far as putting it on screen — `content.js` reads
     that to decide whether the save still owes you a toast — and `dupGen`
     counts overlays, so an answer that arrives after you have moved on to
     the next picture is dropped instead of painted over it. */
  let dupState = null;
  let dupShown = false;
  let dupGen = 0;

  /* WHAT THE ARCHIVE SAID ABOUT A WORD, keyed on the tag string.
     `archive.marks` is handed to `createOverlay` and used once while the row
     is drawn; a paste from memory happens later and had nothing to hand
     `renderTagPills`, so every remembered pill came back unmarked — filled,
     with none of the border that says what the archive knows.
     SEEDED PER OVERLAY FROM THE PAGE'S READ and added to by the two other
     places a word arrives with an opinion attached: the autocomplete, and a
     restore. A mark is a fact about the WORD — the archive's name for it, its
     kind, whether it is known — which is what makes it worth carrying into
     the memory, and the memory is the only thing that carries it between
     overlays. Mutated rather than replaced once seeded, so a restore's
     contribution is visible to whatever asked for it. */
  let markOf = {};

  /* The archive's answers for the row about to be sent, for the memory to
     keep beside the words.
     KEYED ON THE WORD AS SENT, which is read off each pill rather than
     guessed from the two lists: a mark is filed under the pill's `data-tag`
     and an own pill is sent as what it displays, so for an autocompleted
     word those are two different strings and a lookup by either one alone
     misses half the row. `TagPills.sentWord` is the one place that rule
     lives.
     `offer` IS DROPPED. That one is the archive asking who a handle is, and
     the save may be the thing that answered it — a restore re-offering a
     settled question is worse than saying nothing. */
  function marksForRow(container) {
    const out = {};
    for (const pill of container.querySelectorAll('.tag-pill:not(.ref)')) {
      const sent = TagPills.sentWord(pill);
      const { offer, ...rest } = markOf[pill.getAttribute('data-tag')] || {};
      if (sent && Object.keys(rest).length) out[sent] = rest;
    }
    return out;
  }

  /* ---------------------------------------------------------------
   *  Inline SVG icons used in the overlay HTML
   * ------------------------------------------------------------- */

  const ICON_LOAD_TAGS_ID =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/>' +
      '<path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>' +
    '</svg>';

  const ICON_LOAD_TAGS =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z"/>' +
      '<path d="M7 7h.01"/>' +
    '</svg>';

  /* THE CLIPBOARD, AND IT IS USED ONCE. It goes on the TAGS paste, where the
     row it sits in is what says which paste it is. Deliberately not on the id
     paste as well: the two are never on screen side by side to be compared,
     so one picture in two places reads as "which of these is this" rather
     than as a pair. The id paste keeps the glyph it has always had — see
     ICON_LOAD_ID below, which moves WITH its button. */
  const ICON_PASTE =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/>' +
      '<path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>' +
      '<path d="M16 4h2a2 2 0 0 1 2 2v4"/>' +
      '<path d="M21 14H11"/>' +
      '<path d="m15 10-4 4 4 4"/>' +
    '</svg>';

  const ICON_LOAD_ID =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<rect width="18" height="14" x="3" y="5" rx="2" ry="2"/>' +
      '<path d="M7 15h4M15 15h2M7 11h2M13 11h4"/>' +
    '</svg>';

  const ICON_WARNING_TRIANGLE =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/>' +
      '<line x1="12" x2="12" y1="9" y2="13"/>' +
      '<line x1="12" x2="12.01" y1="17" y2="17"/>' +
    '</svg>';

  //  Stacked sheets: the pool, for a twin that belongs where this one
  //  is going. The warning triangle is for twins that do not.
  const ICON_LAYERS =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/>' +
      '<path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/>' +
      '<path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>' +
    '</svg>';

  const ICON_SWEEP_TICK =
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.4" '
    + 'stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5 6.4 12 13 4.5"/></svg>';

  const ICON_SPARKLES =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>' + 
    '<path d="M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z"/>' +
  '</svg>';

  /* ── THREE REVERSE SEARCHES ───────────────────────────────────────────
     Each service's own mark, because the mark IS the label at 14px — three
     words would not have fitted in the field's spare end and three generic
     magnifiers would not have told them apart. Lens and Yandex are the
     services' published paths (filled, not stroked, so they carry
     fill="currentColor" instead of the stroke set the icons above use);
     SauceNAO has no published mark, so its X-in-brackets is drawn here to
     the same 24-box and stroke weight as its neighbours. */
  const ICON_LENS =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
      '<path d="M12 17.333q-1.667 0-2.833-1.166Q8 15 8 13.333q0-1.666 1.167-2.833Q10.333 9.333 12 9.333q1.667 0 2.833 1.167Q16 11.667 16 13.333q0 1.667-1.167 2.834-1.166 1.166-2.833 1.166Zm8 5.334q-1.1 0-1.883-.784-.784-.783-.784-1.883t.784-1.883q.783-.784 1.883-.784t1.883.784q.784.783.784 1.883t-.784 1.883q-.783.784-1.883.784ZM5.333 24q-2.2 0-3.766-1.567Q0 20.867 0 18.667V16h2.667v2.667q0 1.1.783 1.883.783.783 1.883.783H12V24Zm16-10.667V8q0-1.1-.783-1.883-.783-.784-1.883-.784H5.333q-1.1 0-1.883.784Q2.667 6.9 2.667 8v4H0V8q0-2.2 1.567-3.767 1.566-1.566 3.766-1.566H8L9.333 0h5.334L16 2.667h2.667q2.2 0 3.766 1.566Q24 5.8 24 8v5.333z"/>' +
    '</svg>';

  const ICON_YANDEX =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
      '<path d="M12 0C5.38 0 0 5.38 0 12s5.38 12 12 12 12-5.38 12-12S18.62 0 12 0zM7.163 20.618C4.152 18.927 2.12 15.702 2.12 12c0-5.46 4.42-9.88 9.88-9.88 1.429 0 2.496.536 3.029 1.187.534.65.684 1.715.5 3.253l-3.207.631c-2.905.532-4.506 2.148-5.06 5.065-.07.406-.15.812-.226 1.196-.031.157-.062.312-.09.46-.073.396-.143.773-.208 1.124-.093.505-.177.957-.247 1.34-.324 1.884-.06 3.276.672 4.242zm7.986-11.851c-.087.434-.167.867-.247 1.302-.081.434-.16.868-.247 1.301-.396 2.05-1.364 2.996-3.42 3.391l-2.391.474c.059-.296.119-.611.178-.927.022-.12.044-.241.067-.362.078-.421.157-.855.25-1.313.395-2.05 1.344-2.996 3.399-3.391l2.411-.475zM12 21.88c-1.429 0-2.496-.536-3.029-1.187s-.684-1.715-.5-3.253l3.18-.631c2.905-.532 4.507-2.148 5.08-5.046.069-.406.149-.812.226-1.196.031-.157.062-.311.09-.46.087-.471.171-.917.247-1.327.081-.432.154-.822.215-1.156.325-1.884.061-3.275-.671-4.242C19.848 5.073 21.88 8.298 21.88 12c0 5.46-4.42 9.88-9.88 9.88z"/>' +
    '</svg>';

  const ICON_SAUCENAO =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M4 8V4h16v4"/>' +
      '<path d="M4 16v4h16v-4"/>' +
      '<path d="m9 10 6 4"/>' +
      '<path d="m15 10-6 4"/>' +
    '</svg>';

  /*  All three take the picture as a url in the query, so these are plain
      links: no permission, no fetch, no background message, nothing to go
      wrong at save time. */
  const REV_ENGINES = [
    ['Google Lens', 'https://lens.google.com/uploadbyurl?url=',               ICON_LENS],
    ['Yandex',      'https://yandex.com/images/search?rpt=imageview&url=',    ICON_YANDEX],
    ['SauceNAO',    'https://saucenao.com/search.php?url=',                   ICON_SAUCENAO]
  ];

  /**
   * The three links, or '' when there is nothing to point them at.
   * Only an http(s) address qualifies: a data: or blob: frame is not
   * something a service can go and fetch, and a video hands in its poster
   * rather than the video — see the `searchUrl` option.
   */
  function buildRevSearchMarkup(url) {
    const src = String(url || '');
    if (!/^https?:\/\//i.test(src)) return '';
    const q = encodeURIComponent(src);
    return '<div class="rev-search">'
      + REV_ENGINES.map(([name, base, icon]) =>
          `<a class="rev-btn" href="${base}${q}" target="_blank" rel="noopener noreferrer"`
          + ` title="Reverse search on ${name}" aria-label="Reverse search on ${name}">${icon}</a>`
        ).join('')
      + '</div>';
  }

  /* ---------------------------------------------------------------
   *  Pool index lookup
   * ------------------------------------------------------------- */

  /**
   * Look up the highest index for a pool and write `highest + 1` into the
   * overlay's index input. Used by both the manual change handler and the
   * "load last pool ID" buttons. Returns the resolved next-index for callers
   * that want it.
   */
  async function populateNextPoolIndex(poolId) {
    if (!overlayElement) return null;
    const poolIndexInput = overlayElement.querySelector('#pool-index');
    if (!poolIndexInput) return null;

    const trimmed = (poolId || '').trim();
    if (!trimmed) return null;

    poolIndexInput.placeholder = 'Loading...';
    poolIndexInput.disabled = true;

    try {
      const result = await browser.runtime.sendMessage({
        action: 'get-pool-highest-index',
        poolId: trimmed,
      });

      let nextIndex;
      if (result && result.success && result.highestIndex !== null && result.highestIndex !== undefined) {
        nextIndex = result.highestIndex + 1;
      } else {
        nextIndex = 0; // pool not seen before -> start at 0
      }

      poolIndexInput.value = String(nextIndex);
      return nextIndex;
    } catch (error) {
      console.error('Error getting pool index:', error);
      poolIndexInput.value = '0';
      return null;
    } finally {
      poolIndexInput.placeholder = 'Position in pool';
      poolIndexInput.disabled = false;
      /*  Every path that fills the pool field by itself — the three
          load-last buttons and the manual change listener — comes through
          here, so this is where the banner is told the pool moved. */
      paintDuplicateBanner();
    }
  }

  /* ---------------------------------------------------------------
   *  Init / styles
   * ------------------------------------------------------------- */

  /**
   * Initialize the overlay component
   */
  function initOverlay() {
    if (!styleElement) {
      // styles.js's getAllStyles() now bundles everything the overlay needs
      // (variables, reset, overlay, duplicate warning, pool, autocomplete,
      // tags, media placeholder).
      styleElement = Styles.injectStyles(Styles.getAllStyles());
      console.log('All overlay styles injected');
    }
  }

  function splitCategoryTag(tag) {
    const idx = tag.indexOf(':');
    if (idx === -1) return ['general', tag];
    return [tag.slice(0, idx), tag.slice(idx + 1)];
  }

  /* ---------------------------------------------------------------
   *  Last-saved data (extension storage; see storeLastSavedData)
   * ------------------------------------------------------------- */

  /**
   * Load last saved data from the extension's own storage.
   *
   *  ASYNC NOW, AND THAT IS THE WHOLE OF THE CHANGE AT THE CALL SITES: every
   *  one of the three is a click handler, so a promise coming back costs
   *  nothing and nothing had to be restructured to await it.
   *  NO `JSON.parse` EITHER. `storage.local` stores structured values, so
   *  what comes out is the object that went in — which also means a page can
   *  no longer hand this a string of its own choosing to be parsed.
   */
  async function loadLastSavedData() {
    try {
      const got = await browser.storage.local.get('tagSaverLastSaved');
      return got?.tagSaverLastSaved ?? null;
    } catch (error) {
      console.error('Kaali: could not read the last save', error);
      return null;
    }
  }

  /**
   * Load last saved tags and ID into the overlay
   */
  /** Put a remembered save's words back on the row. Returns how many.
   *
   *  ONE FUNCTION BECAUSE THERE ARE TWO BUTTONS. `loadLastTagsAndId` and
   *  `loadLastTagsOnly` differ by a pool id and nothing else, and they were
   *  two copies of this: the first learned to restore the typed half and the
   *  second did not, so the tags-only button went on dropping every word
   *  somebody had typed. A rule kept in two places is a rule kept in one of
   *  them.
   *
   *  BOTH HALVES, AND IN THE ORDER THEY WERE SAVED IN. `renderTagPills` draws
   *  the page's own words; everything typed or picked in the panel has to
   *  come back through `addTag`, because that is the one door that stamps
   *  `data-own` -- and without the stamp `splitDisplayTags` would send a word
   *  somebody typed as one of the site's, which is a different claim and
   *  lands in a different column of the archive.
   *
   *  OLDER MEMORIES HAVE NO `taglets` KEY. They were written before this half
   *  was stored at all, so they come back as what they are: the page's words
   *  and nothing else.
   *
   *  AND THE MARKS COME WITH THE MEMORY. This page's read answers only for
   *  words this page also carries, so the rest came back unmarked — and an
   *  unmarked pill looks like one the archive is happy with rather than one
   *  nobody has asked about. The save writes down what the archive said at
   *  the time, which is the last moment anybody knew, and a restore puts the
   *  words and those answers back together. The page's read wins where both
   *  have one, being the fresher of the two; no round trip either way.
   */
  function restoreLastTags(lastData) {
    const own = Array.isArray(lastData.taglets) ? lastData.taglets : [];
    const src = lastData.tags ?? [];
    const n = src.length + own.length;
    if (!n) return 0;
    const tagDisplay = overlayElement?.querySelector('#tag-display');
    if (!tagDisplay) return 0;
    //  Folded in rather than used locally, so re-saving the row keeps them.
    for (const [w, m] of Object.entries(lastData.marks || {})) {
      if (!(w in markOf)) markOf[w] = m;
    }
    const onDelete = () => updateTagCount();
    const onCategory = () => {};
    TagPills.renderTagPills(src, tagDisplay, onDelete, onCategory, markOf);
    for (const t of own) {
      TagPills.addTag(t, tagDisplay, onDelete, onCategory,
                      { mark: markOf[t] ?? null });
    }
    updateTagCount();
    return n;
  }

  async function loadLastTagsAndId() {
    const lastData = await loadLastSavedData();
    if (!lastData) {
      Toast.showError('No previously saved data found');
      return;
    }

    const n = restoreLastTags(lastData);
    if (n > 0) Toast.showSuccess(`Loaded ${n} tag${n === 1 ? '' : 's'} from memory`);

    // Load pool ID if available
    if (lastData.poolId) {
      const poolIdInput = overlayElement.querySelector('#pool-id');
      if (poolIdInput) {
        poolIdInput.value = lastData.poolId;
        const nextIndex = await populateNextPoolIndex(lastData.poolId);
        if (nextIndex !== null) {
          Toast.showSuccess(`Loaded pool ${lastData.poolId} (next index: ${nextIndex})`);
        } else {
          Toast.showSuccess(`Loaded pool ID: ${lastData.poolId}`);
        }
      }
    }

    if (!n && !lastData.poolId) {
      Toast.showError('No tags or pool ID found in memory');
    }
  }

  /**
   * Load only the last saved pool ID into the overlay
   */
  async function loadLastIdOnly() {
    const lastData = await loadLastSavedData();
    if (!lastData || !lastData.poolId) {
      Toast.showError('No pool ID found in memory');
      return;
    }

    const poolIdInput = overlayElement.querySelector('#pool-id');
    if (!poolIdInput) return;

    poolIdInput.value = lastData.poolId;
    const nextIndex = await populateNextPoolIndex(lastData.poolId);

    if (nextIndex !== null) {
      Toast.showSuccess(`Loaded pool ${lastData.poolId} (next index: ${nextIndex})`);
    } else {
      Toast.showSuccess(`Loaded pool ID: ${lastData.poolId}`);
    }
  }

  /**
   * Load only the last saved tags into the overlay
   */
  async function loadLastTagsOnly() {
    const lastData = await loadLastSavedData();
    /*  `tags` ALONE IS NOT THE TEST. This refused on an empty `tags` and
        returned — so a save that was nothing but typed words, which is every
        save off a page the extractors find nothing on, reported "no tags
        found in memory" while holding all of them. */
    const n = lastData ? restoreLastTags(lastData) : 0;
    if (!n) return void Toast.showError('No tags found in memory');
    Toast.showSuccess(`Loaded ${n} tag${n === 1 ? '' : 's'} from memory`);
  }

  /* ---------------------------------------------------------------
   *  Tag count badge
   * ------------------------------------------------------------- */

  /**
   * Sync the count badge in the tag-display label with however many pills
   * are actually in the display right now. Cheap to call; safe to spam after
   * any tag-list mutation.
   */
  /*  THE SHELVES THIS ARCHIVE SORTS BY. Letters stand in for icons until
      there are icons; the word is the tooltip and the tag that goes. */
  const SHELVES = [
    ['F', 'fanart'], ['A', 'asset'], ['M', 'meme'], ['R', 'react'],
    ['K', 'koikatsu'], ['O', 'official art'], ['S', 'screenshot'],
    ['C', 'cosplay (category)'],
  ];

  function updateTagCount() {
    if (!overlayElement) return;
    const tagDisplay = overlayElement.querySelector('#tag-display');
    const countEl = overlayElement.querySelector('#tag-count');
    if (!tagDisplay || !countEl) return;
    countEl.textContent = String(tagDisplay.querySelectorAll('.tag-pill').length);
  }

  /* ---------------------------------------------------------------
   *  Image card content (image / video / gif placeholder)
   * ------------------------------------------------------------- */

  /**
   * Build the initial markup for the image card based on media type.
   * For video/gif this returns a placeholder; the first-frame extraction
   * happens asynchronously after the overlay is mounted (see
   * mountAsyncMediaPreview below).
   */
  function buildImageCardMarkup(imageUrl, mediaType) {
    if (!imageUrl) return '';

    if (mediaType === 'video' || mediaType === 'gif') {
      const label = mediaType === 'video' ? 'Loading video preview…' : 'Loading GIF preview…';
      const icon = mediaType === 'video' ? '🎬' : 'GIF';
      return `
        <div class="media-placeholder ${mediaType}-placeholder">
          <div class="media-icon">${icon}</div>
          <div class="label">${label}</div>
        </div>
      `;
    }

    return `<img src="${imageUrl}" alt="Image to be saved" />`;
  }

  /**
   * For video/gif media, kick off the async first-frame extraction. When
   * it resolves, swap the placeholder for an actual <img>. If the overlay
   * has been closed in the meantime, do nothing.
   */
  function mountAsyncMediaPreview(imageCardEl, imageUrl, mediaType) {
    if (mediaType !== 'video' && mediaType !== 'gif') return;
    if (!window.TagSaver.Hash || !window.TagSaver.Hash.extractVideoFirstFrame) {
      console.warn('Hash.extractVideoFirstFrame unavailable; placeholder will remain');
      return;
    }

    window.TagSaver.Hash.extractVideoFirstFrame(imageUrl)
      .then((result) => {
        if (imageCardEl && document.body.contains(imageCardEl) && result && result.dataUrl) {
          imageCardEl.innerHTML = `<img src="${result.dataUrl}" alt="${mediaType} preview" />`;
        }
      })
      .catch((error) => {
        console.error(`Failed to extract ${mediaType} frame:`, error);
      });
  }

  /* ---------------------------------------------------------------
   *  createOverlay — main entrypoint
   * ------------------------------------------------------------- */

  /**
   * Create and show the tag input overlay
   * @param {Object} options - Overlay options
   * @param {string} options.imageUrl - URL of image to display
   * @param {string} options.mediaType - 'image' (default) | 'video' | 'gif'
   * @param {string} options.searchUrl - the still the reverse-search links
   *        point at, when it is not the picture being previewed: a video
   *        hands in its poster. Omit for a still or a gif and `imageUrl` is
   *        used; a video with neither gets no links, and so does anything
   *        that is not an http(s) address.
   * @param {Array<string>} options.tags - Initial tags to display
   * @param {string} options.pageUrl - Current page URL (kept for save callback)
   * @param {Function} options.onSave - Callback when Save is clicked:
   *        (tags, poolData, destination, taglets, marks, title). `title` is
   *        the Snippets-only field and is '' for the Gallery. The fifth is for
   *        the memory alone — see `marksForRow`.
   * @param {string} options.poolId - pre-fill the pool field. Used when a
   *        save is reopened out of the outbox, where the sequence it was
   *        going to join is part of what was put by.
   * @param {number} options.poolIndex - and its place in that sequence.
   * @param {string} options.destination - which collection Save puts this
   *        in, in the archive's own words: 'gallery' or 'snippet'. Comes from
   *        the background so it survives between overlays, and goes back
   *        there when the chip is clicked.
   * @param {Object} options.archive - what the archive said, already turned
   *        into three plain things by content.js: `{ note: [tone, text] |
   *        null, marks: { tag: {label, kind, state, title} }, refs:
   *        [{label, kind, state, title}] }`. Absent means nobody asked, which
   *        is the state every caller but the overlay road is in.
   * @param {Function} options.onCancel - Callback when overlay is closed
   * @returns {HTMLElement} - The created overlay element
   */

  /** Every open supported tab, in one panel.
   *
   *  A COUNT AND NOT A LIST. Fourteen rows with thumbnails in a 310px column
   *  is a scrolling page, and a scrolling page is the upload surface this
   *  round removed. The question somebody actually has is "am I about to save
   *  what I think I am", and a count plus the sites it spans answers it — the
   *  rest is a decision they already made by having those tabs open.
   *
   *  @param {Array}  options.ready  - tabs that answered, each a save bundle
   *  @param {Array}  options.deaf   - tabs with no content script in them
   *  @param {string} options.destination - gallery | snippet
   *  @param {Function} options.onReload - (ids) => fresh { ready, deaf }
   *  @param {Function} options.onSave - ({tabs, pool, destination}, onProgress)
   *  @param {Function} options.onCancel
   */

  /** The saves that did not go through, and what to do about each.
   *
   *  TWO VERBS AND A THIRD FOR GIVING UP. RETRY pushes it again from what was
   *  put by, with no tab and no looking — which is the ordinary case, because
   *  the usual reason a save failed is that the archive was not reachable and
   *  now is. OPEN reopens the page with the words restored, for a URL that
   *  has gone stale or a picture somebody wants to see before committing it.
   *  FORGET is there because a queue you cannot empty is a queue you learn to
   *  ignore.
   *
   *  @param {Array} options.items - the queue, oldest first
   *  @param {Function} options.onRetry  - (id) => {ok, reason?, left?}
   *  @param {Function} options.onOpen   - (id) => {ok, reason?}
   *  @param {Function} options.onForget - (id) => {n}
   *  @param {Function} options.onCancel
   */
  function createOutbox(options = {}) {
    initOverlay();
    if (overlayElement) closeOverlay();

    let {
      items = [],
      onRetry = async () => ({ ok: false }),
      onOpen = async () => ({ ok: false }),
      onForget = async () => ({}),
      onCancel = () => {},
    } = options;

    const overlay = document.createElement('div');
    overlay.className = 'tag-saver-extension-overlay';
    overlay.innerHTML = [
      '<div class="overlay-layout">',
      '  <div class="overlay-content">',
      '    <div class="obx">',
      '      <div class="head">',
      '        <b id="obx-count"></b>',
      '        <button type="button" id="obx-all">Retry all</button>',
      '      </div>',
      '      <div class="rows" id="obx-rows"></div>',
      '    </div>',
      '  </div>',
      '</div>',
    ].join('\n');

    document.body.appendChild(overlay);
    overlayElement = overlay;
    requestAnimationFrame(() => {
      overlay.style.opacity = 1;
      overlay.style.transform = 'translateY(0)';
    });

    const el = (id) => overlay.querySelector('#' + id);

    /** Where a save was going, in as few words as carry it. */
    function placeOf(item) {
      try { return new URL(item.pageUrl || item.sourceUrl).hostname.replace(/^www\./, ''); }
      catch { return 'somewhere'; }
    }

    function paint() {
      el('obx-count').textContent = items.length === 1
        ? '1 save waiting' : `${items.length} saves waiting`;
      el('obx-all').disabled = !items.length;

      const rows = el('obx-rows');
      rows.innerHTML = '';
      if (!items.length) {
        const done = document.createElement('div');
        done.className = 'empty';
        done.textContent = 'Nothing waiting. Everything went through.';
        rows.appendChild(done);
        return;
      }

      for (const item of items) {
        const row = document.createElement('div');
        row.className = 'row';
        row.dataset.id = item.id;

        const what = document.createElement('div');
        what.className = 'what';
        //  Somebody else's page title, so it is set as text.
        what.textContent = item.title || placeOf(item);
        row.appendChild(what);

        const meta = document.createElement('div');
        meta.className = 'meta';
        const n = (item.tags || []).length;
        meta.textContent = `${placeOf(item)} · ${n} ${n === 1 ? 'tag' : 'tags'}`
          + (item.poolId ? ` · sequence ${item.poolId}` : '');
        row.appendChild(meta);

        /*  WHY, IN THE ARCHIVE'S OWN WORDS. The row exists because something
            went wrong, and hiding what behind a tooltip would make the queue
            a list of identical failures. */
        if (item.error) {
          const why = document.createElement('div');
          why.className = 'why';
          why.textContent = item.error;
          row.appendChild(why);
        }

        const acts = document.createElement('div');
        acts.className = 'acts';
        acts.appendChild(button('go', 'Retry', () => retry(item.id, row)));
        acts.appendChild(button('', 'Open', () => reopen(item.id, row)));
        acts.appendChild(button('drop', 'Forget', () => forget(item.id)));
        row.appendChild(acts);

        rows.appendChild(row);
      }
    }

    function button(cls, label, onClick) {
      const b = document.createElement('button');
      b.type = 'button';
      if (cls) b.className = cls;
      b.textContent = label;
      b.addEventListener('click', onClick);
      return b;
    }

    async function retry(id, row) {
      row.classList.add('busy');
      const r = await onRetry(id);
      if (r && r.ok) {
        /*  SAID ON THE ROW BEFORE IT GOES. A row that simply vanishes under
            the cursor is a row you are not sure you pressed. */
        row.classList.remove('busy');
        row.classList.add('went');
        row.querySelector('.what').textContent = 'Saved';
        const why = row.querySelector('.why');
        if (why) why.remove();
        row.querySelector('.acts').remove();
        items = items.filter((e) => e.id !== id);
        setTimeout(() => { if (overlayElement === overlay) paint(); }, 900);
        return;
      }
      row.classList.remove('busy');
      const why = row.querySelector('.why') || row.insertBefore(
        Object.assign(document.createElement('div'), { className: 'why' }),
        row.querySelector('.acts'));
      why.textContent = (r && r.reason) || 'it did not go through this time either';
      const held = items.find((e) => e.id === id);
      if (held) held.error = why.textContent;
    }

    async function reopen(id, row) {
      row.classList.add('busy');
      const r = await onOpen(id);
      //  The tab it opened is where the work happens now, so this panel's
      //  job is over whether or not it worked.
      if (r && r.ok) { closeOverlay(); onCancel(); return; }
      row.classList.remove('busy');
      const why = row.querySelector('.why');
      if (why) why.textContent = (r && r.reason) || 'could not reopen that page';
    }

    async function forget(id) {
      await onForget(id);
      items = items.filter((e) => e.id !== id);
      paint();
    }

    el('obx-all').addEventListener('click', async () => {
      el('obx-all').disabled = true;
      /*  OLDEST FIRST AND ONE AT A TIME, which is the order a sequence wants
          and the rate the archive's pending cap is happiest with. Over a copy,
          because `retry` edits the live list as it goes. */
      for (const item of [...items]) {
        const row = overlay.querySelector(`.row[data-id="${item.id}"]`);
        if (row) await retry(item.id, row);
      }
      paint();
    });

    paint();

    keydownListener = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeOverlay();
        onCancel();
      }
    };
    document.addEventListener('keydown', keydownListener);

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay || e.target.classList.contains('overlay-layout')) {
        closeOverlay();
        onCancel();
      }
    });

    return overlay;
  }

  function createTabSweep(options = {}) {
    initOverlay();
    if (overlayElement) closeOverlay();

    let {
      ready = [],
      deaf = [],
      destination = 'gallery',
      onReload = async () => ({ ready, deaf }),
      onSave = async () => ({ results: [] }),
      onCancel = () => {},
    } = options;

    const overlay = document.createElement('div');
    overlay.className = 'tag-saver-extension-overlay';
    overlay.innerHTML = [
      '<div class="overlay-layout">',
      '  <div class="overlay-content">',
      '    <div class="sweep">',
      '      <div class="pool-header">',
      '        <button id="dest-chip" class="dest" type="button" data-dest="gallery"',
      '          title="Where Save puts these - click to change"',
      '          aria-label="Destination collection">Gallery</button>',
      '      </div>',
      '      <div class="count" id="sweep-count"></div>',
      '      <div class="sites" id="sweep-sites"></div>',
      '      <div class="deaf hidden" id="sweep-deaf">',
      '        <div class="body" id="sweep-deaf-say"></div>',
      '        <button type="button" id="sweep-reload">Reload</button>',
      '      </div>',
      '      <div class="switches">',
      '        <div class="pool-switch" id="sweep-pool" role="checkbox" aria-checked="false"',
      '          tabindex="0">',
      '          <span class="box">' + ICON_SWEEP_TICK + '</span>',
      '          <span>Save as one sequence</span>',
      '        </div>',
      '      </div>',
      '      <div class="bar hidden" id="sweep-bar"><i></i></div>',
      '      <div class="say" id="sweep-say"></div>',
      '      <div class="fails" id="sweep-fails"></div>',
      '      <button class="go" type="button" id="sweep-go"></button>',
      '    </div>',
      '  </div>',
      '</div>',
    ].join('\n');

    document.body.appendChild(overlay);
    overlayElement = overlay;
    requestAnimationFrame(() => {
      overlay.style.opacity = 1;
      overlay.style.transform = 'translateY(0)';
    });

    const el = (id) => overlay.querySelector('#' + id);
    let pooled = false, running = false;

    /*  THE SAME CHIP AS THE SAVE OVERLAY, and the same list behind it: a
        sweep goes to one collection, and which one is the same question it
        is for one picture. */
    const DESTINATIONS = [
      { id: 'gallery', label: 'Gallery' },
      { id: 'snippet', label: 'Snippets' },
    ];
    let destAt = Math.max(0, DESTINATIONS.findIndex((d) => d.id === destination));
    const paintDest = () => {
      const d = DESTINATIONS[destAt];
      el('dest-chip').dataset.dest = d.id;
      el('dest-chip').textContent = d.label;
    };
    paintDest();
    el('dest-chip').addEventListener('click', () => {
      if (running) return;
      destAt = (destAt + 1) % DESTINATIONS.length;
      paintDest();
      browser.runtime.sendMessage({ action: 'flatfox-destination-set',
                                    destination: DESTINATIONS[destAt].id }).catch(() => {});
    });

    /** Which sites the tabs span, counted. */
    function siteCounts(tabs) {
      const n = new Map();
      for (const t of tabs) {
        let host = '';
        try { host = new URL(t.pageUrl || t.sourceUrl || '').hostname.replace(/^www\./, ''); }
        catch { host = 'elsewhere'; }
        n.set(host, (n.get(host) || 0) + 1);
      }
      return [...n.entries()].sort((a, b) => b[1] - a[1]);
    }

    function paint() {
      const n = ready.length;
      el('sweep-count').innerHTML = '';
      el('sweep-count').appendChild(document.createTextNode(
        n === 1 ? '1 tab' : n + ' tabs'));
      const sub = document.createElement('span');
      sub.textContent = n ? 'ready to save' : 'with anything to save';
      el('sweep-count').appendChild(sub);

      const sites = el('sweep-sites');
      sites.innerHTML = '';
      for (const [host, count] of siteCounts(ready)) {
        const chip = document.createElement('span');
        chip.className = 'site';
        const b = document.createElement('b');
        b.textContent = String(count);
        chip.appendChild(b);
        chip.appendChild(document.createTextNode(' ' + host));
        sites.appendChild(chip);
      }

      /*  SAID RATHER THAN SKIPPED. These are pictures that will be missed,
          and missing them quietly is exactly what the old sweep did. */
      const d = el('sweep-deaf');
      if (deaf.length && !running) {
        el('sweep-deaf-say').textContent = deaf.length === 1
          ? '1 tab was open before the extension loaded, so it cannot be read.'
          : deaf.length + ' tabs were open before the extension loaded, so they cannot be read.';
        d.classList.remove('hidden');
      } else {
        d.classList.add('hidden');
      }

      const go = el('sweep-go');
      go.disabled = running || !ready.length;
      go.textContent = running ? 'Saving…'
        : (ready.length ? 'Save ' + ready.length + (ready.length === 1 ? ' tab' : ' tabs')
                        : 'Nothing to save');
    }

    el('sweep-pool').addEventListener('click', () => {
      if (running) return;
      pooled = !pooled;
      el('sweep-pool').classList.toggle('on', pooled);
      el('sweep-pool').setAttribute('aria-checked', pooled ? 'true' : 'false');
    });

    el('sweep-reload').addEventListener('click', async () => {
      if (running) return;
      el('sweep-reload').disabled = true;
      el('sweep-say').textContent = 'Reloading…';
      try {
        const fresh = await onReload(deaf.map((t) => t.tabId));
        if (fresh && fresh.ok !== false) {
          ready = fresh.ready || ready;
          deaf = fresh.deaf || [];
        }
      } catch { /* the panel still shows what it had */ }
      el('sweep-reload').disabled = false;
      el('sweep-say').textContent = '';
      paint();
    });

    el('sweep-go').addEventListener('click', async () => {
      if (running || !ready.length) return;
      running = true;
      paint();
      el('sweep-bar').classList.remove('hidden');

      /*  THE KEY IS MINTED HERE AND NOT PER PICTURE, which is what makes the
          fourteen one sequence rather than fourteen of them. The archive maps
          a key it has not seen to a pool of its own. */
      let pool = null;
      if (pooled) {
        try {
          const r = await browser.runtime.sendMessage({ action: 'generate-pool-id' });
          pool = r && r.success ? r.poolId : null;
        } catch { pool = null; }
      }

      const out = await onSave(
        { tabs: ready, pool, destination: DESTINATIONS[destAt].id },
        (p) => {
          const pct = p.of ? Math.round((p.at / p.of) * 100) : 0;
          overlay.querySelector('.bar i').style.width = pct + '%';
          el('sweep-say').innerHTML = '';
          el('sweep-say').appendChild(document.createTextNode(
            (p.at + 1) + ' of ' + p.of + ' — '));
          const b = document.createElement('b');
          //  Somebody else's page title, so it is set as text.
          b.textContent = p.title || '';
          el('sweep-say').appendChild(b);
        });

      overlay.querySelector('.bar i').style.width = '100%';
      const results = (out && out.results) || [];
      const ok = results.filter((r) => r.ok);
      const bad = results.filter((r) => !r.ok);
      const already = ok.filter((r) => r.already).length;
      const parked = ok.reduce((n, r) => n + (r.parked || 0), 0);

      const say = [ok.length + ' saved'];
      if (already) say.push(already + ' the archive already had');
      if (parked) say.push(parked + (parked === 1 ? ' word' : ' words') + ' parked for review');
      if (bad.length) say.push(bad.length + ' failed');
      if (pool && ok.length) say.push('as sequence ' + pool);
      /*  THE TABS THAT COULD NOT ANSWER GO IN THE SUMMARY once the sweep is
          over. Their banner offered a reload and a second press, which is no
          longer what this panel is for — but they are still pictures that
          were not saved, and dropping them from the report would be the
          silence the banner existed to break. */
      if (deaf.length) say.push(deaf.length + (deaf.length === 1 ? ' tab' : ' tabs') + ' not read');
      el('sweep-say').textContent = say.join(' · ');
      deaf = [];
      el('sweep-deaf').classList.add('hidden');

      /*  A FAILURE NAMES ITS TAB. "3 failed" with nothing else is a message
          that makes somebody open fourteen tabs to find out which three. */
      const fails = el('sweep-fails');
      fails.innerHTML = '';
      for (const r of bad) {
        const line = document.createElement('div');
        line.textContent = (r.title || 'a tab') + ' — ' + (r.error || 'refused');
        fails.appendChild(line);
      }

      running = false;
      const go = el('sweep-go');
      go.disabled = false;
      go.textContent = 'Close';
      go.onclick = () => { closeOverlay(); onCancel(); };
    });

    paint();

    keydownListener = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeOverlay();
        onCancel();
      }
    };
    document.addEventListener('keydown', keydownListener);

    return overlay;
  }

  function createOverlay(options = {}) {
    // Ensure styles are injected
    initOverlay();

    // First, clean up any existing overlay
    if (overlayElement) {
      closeOverlay();
    }

    const {
      imageUrl = null,
      mediaType = 'image',
      searchUrl = null,
      tags = [],
      pageUrl = window.location.href,
      archive = null,
      destination = 'gallery',
      poolId = '',
      poolIndex = null,
      onSave = () => {},
      onCancel = () => {}
    } = options;

    markOf = { ...archive?.marks };

    /*  A reverse search needs a still a service can fetch. content.js hands
        the poster for a playlist or a video; a plain image IS its own still,
        so that case falls back rather than having to be told. */
    const revSearch = buildRevSearchMarkup(
      searchUrl || (mediaType === 'video' ? null : imageUrl));

    // Backdrop / overlay root. styles.js owns the positioning — no inline
    // style.cssText anymore.
    const overlay = document.createElement('div');
    overlay.className = 'tag-saver-extension-overlay';

    overlay.innerHTML = `
      <div class="overlay-layout">

        <div class="image-card" id="ts-image-card">
          ${buildImageCardMarkup(imageUrl, mediaType)}
        </div>

        <div class="overlay-content">

          <div class="duplicate-warning hidden" id="duplicate-warning"></div>

          <!-- WHAT THE ARCHIVE SAID, and only when it could not answer. On
               the ordinary road it stays hidden and costs a div: the thing
               worth saying when everything works is already said by the
               pills. It sits in overlay-content beside the duplicate banner
               rather than in overlay-inner, because both are the panel
               talking about the whole picture rather than about a field. -->
          <div class="archive-note hidden" id="archive-note">
            <span class="dot"></span><span class="say"></span>
          </div>

          <div class="overlay-inner">

            <div class="pool-block">
              <!-- ── EACH PASTE SITS WITH WHAT IT FILLS ──────────────────
                   Three icons in the header meant three pictures to tell
                   apart with nothing but their drawings, in a 310px panel.
                   Two of them move to the field they write into, so the row
                   is what says which is which and the drawing only has to
                   say "paste".
                   WHAT STAYS HERE is the one that fills BOTH fields, and it
                   keeps the two-overlapping-squares glyph it already had —
                   which is the right picture for "two things" and is also
                   the one the fingers know. Alone beside Save it reads by
                   elimination: the two do-everything buttons, together. -->
              <div class="pool-header">
                <!-- WHERE THIS IS GOING, in the label's slot. See the note in
                     bridgeStyles for why a cycle and not a segmented control;
                     data-dest carries the archive's own word for the
                     collection, so the save sends it untranslated. The word
                     in the button is filled in below, because the label and
                     the value are not the same string. -->
                <button id="dest-chip" class="dest" type="button"
                  data-dest="gallery"
                  title="Where Save puts this — click to change"
                  aria-label="Destination collection">Gallery</button>
                <div class="pool-buttons">
                  <button id="load-last-tags-id" class="pool-action-btn" type="button"
                    title="Paste the last tags AND pool id"
                    aria-label="Paste the last tags and pool id">${ICON_LOAD_TAGS_ID}</button>
                  <button id="save-overlay"      class="pool-action-btn pool-action-btn-text" type="button">Save</button>
                </div>
              </div>
              <!-- THE ROW THIS POST IS ALREADY WAITING ON. Under Save and
                   across the panel, because it is a sentence rather than a
                   word: in the header beside Save it had 35px of padding on
                   each side of three words and wrapped to three lines.
                   Quieter than Save on purpose — Save is what this panel is
                   for, this is the exception that turns up now and then. -->
              <div class="handoff-row" id="send-to-post-row" hidden>
                <button id="send-to-post" class="pool-action-btn handoff-btn"
                  type="button"
                  title="This post is waiting in the archive — give it its media">Send to post</button>
              </div>
              <div class="pool-fields">
                <!-- A CLIP IS A ROW IN A LIST AND ITS TITLE IS THE ONLY
                     HANDLE ANYBODY HAS ON IT, which is why this appears for
                     Snippets and not for the Gallery: a picture is a tile you
                     can see, and over there the field is a description that
                     is noise when there is nothing to say. Left empty the
                     archive still names the clip from its filename, exactly
                     as it did before this existed. -->
                <div class="pool-field pool-field-wide" id="snip-title-field">
                  <input id="snip-title" type="text" placeholder="Brief description..." />
                </div>
                <div class="pool-field">
                  <label for="pool-id">Pool ID</label>
                  <!-- "no pool" rather than "Enter or generate pool ID": the
                       field is a third of its old width now, so a sentence
                       would be clipped — and empty genuinely MEANS no pool,
                       which is worth the two words saying so. -->
                  <input id="pool-id" type="text" size="1" placeholder="no pool" />
                </div>
                <div class="pool-field">
                  <label for="pool-index">Index</label>
                  <!-- No placeholder: it is already value 0, and
                       populateNextPoolIndex fills it the moment a pool id
                       lands, so the placeholder was never read. -->
                  <input id="pool-index" type="number" min="0" value="0" />
                </div>
                <!-- SAME GLYPH, NEW PLACE. It meant "the id" in the header and
                     it means "the id" here; moving it keeps the association
                     and the position now reinforces it instead of competing
                     with two neighbours. -->
                <button id="load-last-id" class="pool-action-btn pool-btn-sq" type="button"
                  title="Paste the last pool id"
                  aria-label="Paste the last pool id">${ICON_LOAD_ID}</button>
                <button id="generate-pool-id" class="pool-action-btn pool-btn-mint" type="button"
                  title="Mint a new pool id"
                  aria-label="Mint a new pool id">${ICON_SPARKLES}<span>Mint</span></button>
              </div>
            </div>

            <div class="tag-input-block${revSearch ? ' has-rev' : ''}">
              <input type="text" id="tag-input" placeholder="Type a tag and press Enter…" value=" " />
              ${revSearch}
              <div class="autocomplete-dropdown"></div>
            </div>

            <!-- WHO DREW IT, when the archive does not know. Empty and hidden
                 on every ordinary overlay; filled in by the pill that offers
                 it. UNDER THE INPUT AND NOT IN THE TAG LIST, which is a
                 correction and not a preference: the list is a scroll box
                 inside another scroll box, so a dropdown opened in there is
                 clipped by two ancestors and simply cannot be read. See the
                 note in bridgeStyles. -->
            <div class="origin-wrap hidden" id="origin-wrap"></div>

            <div class="tag-display-wrapper">
              <!-- THE COUNT AND THE PASTE AS ONE RIGHT-HAND GROUP, because
                   the label is space-between and a third child would have
                   spread the three evenly across the row. -->
              <div class="tag-display-label">
                <span>Tags</span>
                <!-- THE SHELVES, AS LETTERS. The eight words most saves
                     carry, in the only space there is: a letter each, with
                     the word itself as the tooltip. Placeholders for icons
                     — swap the text node, nothing else moves. -->
                <span class="shelf-row" id="shelf-row">${SHELVES.map(
                  ([ch, word]) => `<button type="button" class="shelf-btn"
                    data-shelf="${word}" title="${word}" aria-label="${word}"
                    aria-pressed="false">${ch}</button>`).join('')}</span>
                <span class="tag-label-acts">
                  <button id="load-last-tags" class="pool-action-btn pool-btn-sq" type="button"
                    title="Paste the last tags"
                    aria-label="Paste the last tags">${ICON_PASTE}</button>
                  <span class="count" id="tag-count">${tags.length}</span>
                </span>
              </div>
              <div id="tag-display" class="tag-display"></div>
            </div>

          </div>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);
    overlayElement = overlay;

    //  A new overlay is a new question; nothing is known yet.
    dupGen += 1;
    dupState = null;
    dupShown = false;

    // Kick off async frame extraction for video/gif (no-op for images)
    const imageCardEl = overlay.querySelector('#ts-image-card');
    if (imageUrl && imageCardEl) {
      mountAsyncMediaPreview(imageCardEl, imageUrl, mediaType);
    }

    /* AND ASK WHETHER WE ALREADY HAVE THIS PICTURE — now, while there is
       still something to be done about the answer. The check always ran
       before the download; it was the TELLING that waited for the save to
       finish, which is a warning about a decision you have already made.
       It costs nothing extra: the hash is cached by URL, so the save-time
       check finds it computed, and the server answers in 0.05 ms. */
    if (imageUrl) probeForDuplicates(imageUrl, dupGen);

    // Reveal the image card with a slide-in from the left once content is ready.
    if (imageCardEl) {
      if (!imageUrl) {
        imageCardEl.classList.add('hidden');
      } else if (mediaType === 'video' || mediaType === 'gif') {
        requestAnimationFrame(() => imageCardEl.classList.add('ready'));
      } else {
        const img = imageCardEl.querySelector('img');
        if (img) {
          const reveal = () => imageCardEl.classList.add('ready');
          if (img.complete && img.naturalWidth > 0) {
            requestAnimationFrame(reveal);
          } else {
            img.addEventListener('load', reveal, { once: true });
            img.addEventListener('error', reveal, { once: true });
            setTimeout(reveal, 3000);
          }
        } else {
          imageCardEl.classList.add('ready');
        }
      }
    }

    // Wire up references
    const overlayLayout       = overlay.querySelector('.overlay-layout');
    const generatePoolIdButton = overlay.querySelector('#generate-pool-id');
    const poolIdInput         = overlay.querySelector('#pool-id');
    const poolIndexInput      = overlay.querySelector('#pool-index');
    const loadLastTagsIdButton = overlay.querySelector('#load-last-tags-id');
    const loadLastTagsButton  = overlay.querySelector('#load-last-tags');
    const loadLastIdButton    = overlay.querySelector('#load-last-id');
    const input               = overlay.querySelector('#tag-input');
    const tagDisplay          = overlay.querySelector('#tag-display');
    const autocompleteDropdown = overlay.querySelector('.autocomplete-dropdown');
    const saveButton = overlay.querySelector('#save-overlay');
    const destChip   = overlay.querySelector('#dest-chip');

    /* ── IS THIS POST ALREADY WAITING? ────────────────────────────────────
       Asked once as the panel opens. A `no` is the ordinary case and says
       nothing; a `yes` puts one more button in the row, which fills the row
       that is already there instead of starting another. */
    const sendToPost = overlay.querySelector('#send-to-post');
    if (sendToPost) {
      (async () => {
        let waiting = null;
        try {
          waiting = await browser.runtime.sendMessage({
            action: 'handoff-for', url: pageUrl || location.href });
        } catch { /* the background is the only one who knows; no answer, no button */ }
        if (!waiting?.waiting || !waiting.id) return;
        const row = overlay.querySelector('#send-to-post-row');
        if (row) row.hidden = false;
        sendToPost.hidden = false;
        sendToPost.addEventListener('click', async () => {
          sendToPost.disabled = true;
          const was = sendToPost.textContent;
          sendToPost.textContent = 'sending…';
          /*  THE WORDS GO WITH THE BYTES. Read at the press and not when
              the panel opened: the point of the panel is that somebody edits
              it, and a list gathered at open time would send the extractor's
              first guess over the top of their edit. Same split as Save —
              the page's words resolve against the site's aliases over there,
              the panel's own words are matched by slug. The archive ADDS
              these to the row, so a word it already has costs nothing. */
          const split = TagPills.splitDisplayTags(tagDisplay);
          const words = {
            tags: split.source,
            taglets: split.own,
            title: titleInput ? titleInput.value.trim().slice(0, 300) : '',
          };
          let r = null;
          try {
            r = await browser.runtime.sendMessage({
              action: 'handoff-send', id: waiting.id, words });
          } catch (err) { r = { ok: false, reason: err.message }; }
          if (r?.ok) {
            sendToPost.textContent = 'sent';
            if (Toast) Toast.showToast('Sent to the waiting post');
          } else {
            sendToPost.disabled = false;
            sendToPost.textContent = was;
            if (Toast) Toast.showToast(r?.reason || 'that did not go through', true);
          }
        });
      })();
    }

    /* ── WHERE THIS IS GOING ───────────────────────────────────────────────
       THE LIST IS THE CONTROL. Cycling means the next destination is the next
       entry, so a third collection is a line in this array and no layout at
       all — which is the trade the chip was chosen for.
       IT CYCLES FREELY, even though the archive will refuse a still sent to
       Snippets. The extension does not know what a file IS: `mediaType` is
       read off a URL's extension and a playlist, while the archive classifies
       from the CODECS — which is why a .webm holding H.264 is a real file no
       browser will play. Locking the chip to a guess would lock it to the
       wrong answer some of the time, and a refusal names the right collection
       and moves the chip there. */
    const DESTINATIONS = [
      { id: 'gallery', label: 'Gallery' },
      { id: 'snippet', label: 'Snippets' },
    ];
    let destAt = Math.max(0, DESTINATIONS.findIndex((d) => d.id === destination));

    const titleInput = overlay.querySelector('#snip-title');

    /*  ONE PRESS, ONE SHELF. Toggling on the WORD and not the whole tag:
        the same shelf can already be on the row as `general:fanart` from the
        defaults or bare off a hashtag, and a second pill reading `fanart`
        is not what pressing F means. */
    const shelfRow = overlay.querySelector('#shelf-row');
    const shelfWord = (t) => String(t ?? '').split(':').pop().trim().toLowerCase();
    function shelfPills() {
      return [...tagDisplay.querySelectorAll('.tag-pill[data-tag]')];
    }
    function paintShelf() {
      if (!shelfRow) return;
      const on = new Set(shelfPills().map((p) => shelfWord(p.dataset.tag)));
      for (const b of shelfRow.querySelectorAll('.shelf-btn')) {
        const lit = on.has(shelfWord(b.dataset.shelf));
        b.classList.toggle('is-on', lit);
        b.setAttribute('aria-pressed', String(lit));
      }
    }
    if (shelfRow) {
      shelfRow.addEventListener('click', (e) => {
        const b = e.target.closest('.shelf-btn');
        if (!b) return;
        const word = shelfWord(b.dataset.shelf);
        const had = shelfPills().find((p) => shelfWord(p.dataset.tag) === word);
        if (had) had.remove();
        else {
          TagPills.addTag(`meta:${b.dataset.shelf}`, tagDisplay,
                          () => { updateTagCount(); }, () => {}, { prepend: true });
        }
        updateTagCount();
        paintShelf();
      });
      /*  EVERY OTHER ROAD TOO — the × on a pill, Paste last tags, the
          autocomplete. One observer rather than a call at each of them. */
      new MutationObserver(paintShelf).observe(tagDisplay, { childList: true });
      paintShelf();
    }

    function paintDestination() {
      if (!destChip) return;
      const d = DESTINATIONS[destAt];
      destChip.dataset.dest = d.id;
      //  Text, not markup: the two glyphs around it are the stylesheet's.
      destChip.textContent = d.label;
      /*  AND THE TITLE COMES AND GOES WITH IT. Hidden rather than disabled:
          the Gallery has no use for it, and a greyed field is a question the
          panel is still asking. What was typed is KEPT while it is hidden —
          cycling Gallery and back must not lose a sentence — and `saveData`
          only reads it when Snippets is the destination, so a title typed
          and then switched away from is not sent. */
      /*  EVERY DESTINATION TAKES ONE NOW. A picture can want a sentence as
          much as a clip can, and a field that appears and disappears with a
          chip is a field nobody trusts to still hold what they typed. */
    }
    paintDestination();

    if (destChip) {
      destChip.addEventListener('click', () => {
        destAt = (destAt + 1) % DESTINATIONS.length;
        paintDestination();
        /*  TOLD, NOT ASKED. The chip is already showing the new value and a
            failed write should not snap it back under the cursor — the save
            carries the value this panel holds, and the memory of it is a
            convenience for the NEXT overlay. */
        browser.runtime.sendMessage({ action: 'flatfox-destination-set',
                                      destination: DESTINATIONS[destAt].id })
          .catch(() => {});
      });
    }

    /*  A REOPENED SAVE BRINGS ITS SEQUENCE BACK. Without this the tags
        return and the pool does not, which is the half of a batch that is
        tedious to redo and easy not to notice is missing. */
    if (poolId && poolIdInput) {
      poolIdInput.value = poolId;
      if (poolIndexInput && Number.isInteger(poolIndex)) {
        poolIndexInput.value = String(poolIndex);
      }
    }

    // Memory button event listeners
    loadLastTagsIdButton.addEventListener('click', loadLastTagsAndId);
    loadLastTagsButton.addEventListener('click', loadLastTagsOnly);
    loadLastIdButton.addEventListener('click', loadLastIdOnly);
    saveButton.addEventListener('click', () => { saveData();});

    // Generate pool ID
    generatePoolIdButton.addEventListener('click', async () => {
      generatePoolIdButton.disabled = true;
      const originalLabel = generatePoolIdButton.innerHTML;
      generatePoolIdButton.innerHTML = '...';

      try {
        const response = await browser.runtime.sendMessage({ action: 'generate-pool-id' });
        if (response && response.success) {
          poolIdInput.value = response.poolId;
          poolIndexInput.value = '0';
          //  A freshly generated pool is empty, so no twin is in it.
          paintDuplicateBanner();

          if (response.source === 'client-fallback') {
            console.warn('Pool ID generated client-side; server was unavailable.');
          }
        } else {
          console.error('Pool generation failed:', response && response.error);
        }
      } catch (err) {
        console.error('Pool generation error:', err);
        poolIdInput.value = Math.random().toString(36).substring(2, 10);
        poolIndexInput.value = '0';
      } finally {
        generatePoolIdButton.disabled = false;
        generatePoolIdButton.innerHTML = originalLabel;
      }
    });

    // Manual pool-ID change -> populate next index
    poolIdInput.addEventListener('change', () => {
      populateNextPoolIndex(poolIdInput.value);
    });

    /* AND THE BANNER RE-READS THE POOL AS YOU TYPE IT. This is the half
       that turns an alarm into a confirmation: the second picture of a
       sequence IS similar to the first, and the moment the field says so
       is the moment that stops being news. `change` only fires on blur,
       which is too late to be reassuring. */
    poolIdInput.addEventListener('input', paintDuplicateBanner);

    // Focus tag input
    if (input) {
      setTimeout(() => input.focus(), 50);
    } else {
      console.error('Input field not found!');
    }

    /* ── WHAT THE ARCHIVE SAID, drawn ─────────────────────────────────────
       Text, not markup: a note carries the archive's own sentence and a
       reference pill carries somebody else's row name, and neither is this
       panel's to parse. */
    if (archive && archive.note) {
      const noteEl = overlay.querySelector('#archive-note');
      if (noteEl) {
        noteEl.querySelector('.say').textContent = archive.note[1];
        noteEl.classList.toggle('is-warn', archive.note[0] === 'is-warn');
        noteEl.classList.remove('hidden');
      }
    }

    // Render initial tags
    if (tagDisplay) {
      TagPills.renderTagPills(
        tags,
        tagDisplay,
        (deletedTag) => {
          updateTagCount();
        },
        (oldTag, newTag, newCategory) => {
        },
        archive ? archive.marks : null
      );
      /* AND THE ANSWERS WITH NO TAG BEHIND THEM, after the real pills so the
         things you can edit come first. On X the artist is read off the post
         rather than typed, so there is nothing to annotate — see
         `buildRefPill`, which is also why these do not reach the save. */
      for (const ref of (archive && archive.refs) || []) {
        tagDisplay.appendChild(
          TagPills.buildRefPill(ref.label, ref.kind, ref.state, ref.title, ref.offer));
      }
      updateTagCount();
    } else {
      console.error('Tag display not found!');
    }

    // Track selected item in dropdown
    let selectedIndex = -1;

    /* ----------- save ----------- */

    /* ── WHO DREW IT ───────────────────────────────────────────────────────
       The pill in the list is the trigger; this is the row it opens. One at a
       time, because two open rows under one input would be two dropdowns in
       the same place — and because the question is about one handle.
       IT DOES NOT TAKE THE FOCUS. An offer nobody wants should cost nothing,
       and stealing the caret from the tag field would make it cost a keypress
       on every post by somebody new. */
    let originFor = null, originFlight = 0;

    function closeOriginRow() {
      const wrap = overlay.querySelector('#origin-wrap');
      if (wrap) { wrap.innerHTML = ''; wrap.classList.add('hidden'); }
      if (originFor) originFor.classList.remove('asking');
      originFor = null;
    }

    function openOriginRow(pill) {
      const wrap = overlay.querySelector('#origin-wrap');
      if (!wrap) return;
      const handle = pill.dataset.offerHandle || '';
      const site = pill.dataset.offerSite || '';
      if (!handle) return;
      closeOriginRow();
      originFor = pill;
      pill.classList.add('asking');

      wrap.classList.remove('hidden');
      wrap.innerHTML = `
        <div class="origin-row" id="origin-row">
          <span class="who"></span>
          <input type="text" id="origin-name" autocomplete="off"
            placeholder="Who is this? Type a name…" />
          <button class="ok" id="origin-ok" type="button"
            title="Map this handle" aria-label="Map this handle">${ICON_SPARKLES}</button>
        </div>
        <div class="autocomplete-dropdown" id="origin-drop"></div>
      `;
      //  Text, not markup: a handle comes off somebody else's page.
      wrap.querySelector('.who').textContent = `@${handle}`;

      const field = wrap.querySelector('#origin-name');
      const drop = wrap.querySelector('#origin-drop');
      let picked = null;          // the tag id, when a real row was chosen
      let rows = [], at = -1;

      const paint = () => {
        drop.innerHTML = '';
        rows.forEach((r, i) => {
          const item = document.createElement('div');
          item.className = 'autocomplete-item' + (r.mint ? ' mint-row' : '')
            + (i === at ? ' selected' : '');
          /*  LIT IN ITS OWN KIND, like every other row this stylesheet draws.
              Without it `--kc` stayed at the base grey while `.mint-row` set
              the artist colour on itself, so the archive's answer looked
              generic and the offer to invent a new artist looked like the
              real one. A handle picker only ever answers artists; the
              fallback is for a reply from before `searchArtists` carried the
              field. */
          if (!r.mint) item.dataset.kind = r.kind || 'artist';
          const name = document.createElement('span');
          name.className = 'name';
          name.textContent = r.mint ? `Suggest “${r.name}” as a new artist` : r.name;
          item.appendChild(name);
          if (!r.mint) {
            const n = document.createElement('span');
            n.className = 'ac-uses';
            //  What a name is ALREADY on, which is how two similar rows are
            //  told apart: the one with nine hundred pictures is the one.
            n.textContent = r.uses ? `${r.uses}` : 'unused';
            item.appendChild(n);
          }
          item.addEventListener('click', () => choose(r));
          drop.appendChild(item);
        });
        drop.classList.toggle('show', rows.length > 0);
      };

      const choose = (r) => {
        picked = r.mint ? null : r.id;
        field.value = r.name;
        rows = []; at = -1; paint();
      };

      const look = debounce(async () => {
        const q = field.value.trim();
        picked = null;
        if (q.length < 2) { rows = []; at = -1; paint(); return; }
        const mine = ++originFlight;
        let found = [];
        try {
          const r = await browser.runtime.sendMessage(
            { action: 'flatfox-artists', query: q });
          if (r && r.ok) found = r.tags || [];
        } catch { /* the list is a help, not a gate */ }
        //  A slower earlier keystroke must not overwrite a faster later one.
        if (mine !== originFlight) return;
        /*  THE MINT ROW IS ALWAYS LAST AND NEVER FIRST, so Enter on a typo
            lands on a real artist rather than on a new one — which is the
            whole failure this picker exists to prevent. And it is offered
            even when the vocabulary answered, because a name that merely
            RESEMBLES somebody is not that somebody. */
        rows = [...found, { mint: true, name: q }];
        at = -1;
        paint();
      }, 180);

      field.addEventListener('input', look);
      field.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          if (!rows.length) return;
          e.preventDefault();
          at = e.key === 'ArrowDown'
            ? Math.min(at + 1, rows.length - 1) : Math.max(at - 1, 0);
          paint();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          if (at >= 0 && rows[at]) { choose(rows[at]); return; }
          sendOrigin();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          closeOriginRow();
        }
      });
      wrap.querySelector('#origin-ok').addEventListener('click', sendOrigin);

      async function sendOrigin() {
        const name = field.value.trim();
        if (!name) return;
        const row = wrap.querySelector('#origin-row');
        //  One press, one mapping: `.busy` takes the pointer events away.
        row.classList.add('busy');
        let r = null;
        try {
          r = await browser.runtime.sendMessage({
            action: 'flatfox-map', site, handle,
            ...(picked ? { tagId: picked } : { name }),
          });
        } catch (err) {
          r = { ok: false, reason: err.message };
        }
        if (!r || !r.ok) {
          row.classList.remove('busy');
          /*  THE ARCHIVE'S OWN SENTENCE. A token that may upload but may not
              write standing rules is told exactly that, which is a thing
              somebody can act on; "could not save" is not. */
          Toast.showError(r?.reason || 'the archive would not take that', 6000);
          return;
        }
        /*  THE PILL BECOMES WHAT IT WAS ALWAYS GOING TO BE. Not a re-resolve:
            the answer is already in hand — the archive just said which tag the
            handle now points at — and asking again would be a round trip to
            learn what the reply contained. */
        const named = r.alias?.tag_name || name;
        if (originFor) {
          originFor.classList.remove('offer-origin', 'asking', 'unknown');
          originFor.title = `@${handle} is ${named} in the archive`;
          const text = originFor.querySelector('.tag-content');
          if (text) text.textContent = named;
        }
        originFor = null;
        closeOriginRow();
        Toast.showSuccess(r.minted
          ? `@${handle} → ${named} (new artist suggested)`
          : `@${handle} → ${named}`);
      }
    }

    /*  BY DELEGATION, because the pills are rebuilt by `renderTagPills` every
        time the list changes and a handler bound to one would go with it. */
    if (tagDisplay) {
      tagDisplay.addEventListener('click', (e) => {
        const pill = e.target.closest ? e.target.closest('.tag-pill.offer-origin') : null;
        if (!pill || !tagDisplay.contains(pill)) return;
        e.stopPropagation();
        openOriginRow(pill);
      });
    }

    function saveData() {
      if (!tagDisplay) {
        console.error('Tag display not found when saving!');
        return;
      }

      /*  TWO LISTS, BY WHERE THE WORDS CAME FROM. The page's own words go on
          as handles and keys for the archive to resolve against that site's
          alias tables; words typed or picked in this panel are not the
          site's words at all and go as `taglets`, matched against the
          vocabulary by slug. Sending the second lot as keys is what parked
          `amanogawa-shiina-artist` as a twitter mapping question. */
      const split = TagPills.splitDisplayTags(tagDisplay);
      const displayTags = split.source;
      /*  AND WHAT THE ARCHIVE SAID ABOUT THEM, for the memory and not for
          the save: the archive does not need telling what it told us. It is
          what lets a restore draw a remembered word with the state it had
          instead of asking again. Read HERE, beside the split and before the
          panel comes down, not after. */
      const rowMarks = marksForRow(tagDisplay);
      const poolData = poolIdInput.value.trim()
        ? {
            poolId: poolIdInput.value.trim(),
            poolIndex: parseInt(poolIndexInput.value, 10) || 0
          }
        : null;

      /* IT CLOSES, AND THE SAVE CARRIES ON WITHOUT IT. A panel that waits
         for a round trip makes a fast thing feel slow and keeps a column
         over the page while you are trying to scroll it — and what it was
         waiting for, a failure, is answered by the outbox instead. Nothing
         is lost by closing: `handleSave` puts a failed save by, with the
         words, and the retry is a thing you go to.
         THE ANSWER IS STILL AWAITED, by content.js rather than by this: the
         panel is gone by the time it arrives and the result decides whether
         anything is queued. */
      /*  READ BEFORE THE PANEL COMES DOWN, like the marks above: `closeOverlay`
          is next and the field goes with it. Only for Snippets — see
          `paintDestination`. */
      const dest = DESTINATIONS[destAt].id;
      const title = titleInput ? titleInput.value.trim().slice(0, 300) : '';

      hideImagePreview();
      closeOverlay();
      onSave(displayTags, poolData, dest, split.own, rowMarks, title);
    }

    /* ----------- autocomplete ----------- */

    async function updateAutocompleteSuggestions() {
      const query = input.value.trim();

      if (query.length < 2) {
        autocompleteDropdown.classList.remove('show');
        selectedIndex = -1;
        return;
      }

      const cacheKey = query.toLowerCase();
      const cached = autocompleteCache.get(cacheKey);

      if (cached && (Date.now() - cached.timestamp) < AUTOCOMPLETE_CACHE_TTL) {
        renderSuggestions(cached.data);
        return;
      }

      /*  ANSWERED OUT OF A SHORTER PREFIX'S ANSWER. The route matches
          `%q%` on the slug or the lowercased name, so every row that matches
          a longer query also matched the shorter one — the answer is already
          here, it just needs narrowing. Typing a word is one call now instead
          of one per letter after the second. */
      const widened = extendFrom(cacheKey);
      if (widened) {
        autocompleteCache.set(cacheKey, { data: widened, timestamp: Date.now() });
        renderSuggestions(widened);
        return;
      }

      try {
        const suggestions = await browser.runtime.sendMessage({
          action: 'search-tags',
          query: query
        });

        if (suggestions && suggestions.length > 0) {
          autocompleteCache.set(cacheKey, {
            data: suggestions,
            timestamp: Date.now()
          });
          renderSuggestions(suggestions);
        } else {
          /*  NOTHING IS AN ANSWER TOO, and it is the one most worth keeping:
              a prefix with no matches cannot gain any by being typed further,
              so an empty answer saves every call after it. Cached as empty
              rather than not cached, which is what made a misspelling ask the
              archive once per remaining letter. */
          autocompleteCache.set(cacheKey, { data: [], timestamp: Date.now() });
          autocompleteDropdown.classList.remove('show');
          selectedIndex = -1;
        }
      } catch (error) {
        console.error('Autocomplete error:', error);
        autocompleteDropdown.classList.remove('show');
      }
    }

    /** A cached answer for a shorter prefix, narrowed to this one — or null
     *  if there is nothing safe to narrow.
     *
     *  ONLY FROM AN ANSWER THAT WAS NOT CUT. The server returns at most
     *  `AUTOCOMPLETE_LIMIT` rows, so a full one is a truncated one and the
     *  rows past the cut are precisely the ones this query might want. A
     *  result of exactly that length is never extended from, which is the
     *  whole correctness argument and is invisible if it is wrong — the
     *  dropdown would simply be missing rows nobody knew to look for.
     *
     *  LONGEST FIRST, because the shortest prefix has the widest answer and
     *  filtering a narrower one is less work for the same result.
     */
    function extendFrom(key) {
      const now = Date.now();
      let best = null;
      for (const [k, v] of autocompleteCache) {
        if (k.length >= key.length || !key.startsWith(k)) continue;
        if (now - v.timestamp >= AUTOCOMPLETE_CACHE_TTL) continue;
        if (v.data.length >= AUTOCOMPLETE_LIMIT) continue;
        if (!best || k.length > best.k.length) best = { k, v };
      }
      if (!best) return null;
      /*  BOTH HALVES, as the route does: it tests the slug and the name, so
          matching only the one on screen would drop a row whose slug carries
          the letters and whose display name does not. A plain string row —
          the shape before rows had names — is its own both halves. */
      return best.v.data.filter((r) => (typeof r === 'string'
        ? r : `${r.word} ${r.name}`).toLowerCase().includes(key));
    }

    function renderSuggestions(suggestions) {
      autocompleteDropdown.innerHTML = '';

      suggestions.forEach((row) => {
        /*  A ROW NOW — { word, name, kind } — because the word to save and
            the name to read are not the same string. A plain string is still
            accepted: the cache a few lines up can be holding one minted
            before a reload, and a dropdown that threw on it would be a blank
            dropdown with nothing to say why. */
        const old = typeof row === 'string';
        const word = old ? row : row.word;
        const parts = old && word.includes(':') ? splitCategoryTag(word) : null;
        const kind = old ? (parts ? parts[0] : 'general') : (row.kind || 'general');
        const shown = old ? (parts ? parts[1] : word) : (row.name || word);

        const item = document.createElement('div');
        item.className = 'autocomplete-item';
        /*  THE WORD RIDES ON THE ELEMENT. The keyboard path below used to
            read the drawn name back out of the DOM and glue the category onto
            it, which rebuilt the tag correctly only while the drawn text and
            the saved word were the same string. They are not any more:
            Tab on "Castlevania: Belmont's Curse" would have saved
            `copyright:Castlevania: Belmont's Curse`, colon and all. */
        item.dataset.word = word;
        item.dataset.name = shown;
        item.dataset.kind = kind;

        /*  AS TEXT, NOT MARKUP. These two strings come off the archive, and
            `displayText` used to be interpolated straight into `innerHTML` —
            so a tag name carrying angle brackets stopped being a name and
            became elements, on whatever page the overlay is open over.
            `tagPills.js` makes exactly this point about the pill itself. */
        item.innerHTML = '<span class="name"></span>'
          + '<span class="autocomplete-category"></span>';
        item.querySelector('.name').textContent = shown;
        item.querySelector('.autocomplete-category').textContent = kind;

        item.addEventListener('click', () => {
          selectTag(word, { label: shown, kind });
        });

        autocompleteDropdown.appendChild(item);
      });

      autocompleteDropdown.classList.add('show');
      selectedIndex = -1;
    }

    function debounce(func, wait) {
      let timeout;
      return function() {
        const context = this;
        const args = arguments;
        clearTimeout(timeout);
        timeout = setTimeout(() => func.apply(context, args), wait);
      };
    }

    const debouncedUpdateSuggestions = debounce(updateAutocompleteSuggestions, 200);

    /* ----------- tag selection ----------- */

    /*  `mark` IS WHAT THE ARCHIVE CALLS THIS WORD, when it came from the
        autocomplete and the archive therefore has an opinion. A tag typed by
        hand arrives without one and draws what was typed, which is the only
        honest thing to draw: the archive has never heard of it. */
    function selectTag(tag, mark = null) {
      const existingTags = TagPills.getCurrentTagsFromDisplay(tagDisplay);

      if (!existingTags.includes(tag)) {
        TagPills.addTag(
          tag,
          tagDisplay,
          (deletedTag) => {
            updateTagCount();
          },
          (oldTag, newTag, newCategory) => {
          },
          { prepend: true, mark }
        );
        //  Kept, so the save can write it down beside the word.
        if (mark) markOf[tag] = mark;
        updateTagCount();
      }

      input.value = '';
      autocompleteDropdown.classList.remove('show');
      selectedIndex = -1;
      input.focus();
    }

    input.addEventListener('input', debouncedUpdateSuggestions);

    /* ----------- keyboard ----------- */

    function handleKeydown(e) {
      // Autocomplete dropdown navigation
      if (autocompleteDropdown.classList.contains('show')) {
        const items = autocompleteDropdown.querySelectorAll('.autocomplete-item');

        if (e.key === 'ArrowDown') {
          e.preventDefault();
          selectedIndex = (selectedIndex + 1) % items.length;
          highlightSelectedItem(items, selectedIndex);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          selectedIndex = selectedIndex <= 0 ? items.length - 1 : selectedIndex - 1;
          highlightSelectedItem(items, selectedIndex);
        } else if ((e.key === 'Tab' || e.key === 'Enter') && selectedIndex >= 0) {
          e.preventDefault();

          /*  READ BACK, NOT REBUILT. See the note in `renderSuggestions`:
              the drawn name and the saved word are different strings now, so
              gluing the category onto what is on screen would save a display
              name as though it were a key. */
          const selectedItem = items[selectedIndex];
          selectTag(selectedItem.dataset.word,
                    { label: selectedItem.dataset.name,
                      kind: selectedItem.dataset.kind });
          return;
        }
      }

      // Regular overlay keyboard shortcuts
      if (e.key === 'Escape') {
        hideImagePreview();
        closeOverlay();
        onCancel();
      } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();

        if (autocompleteDropdown.classList.contains('show') && selectedIndex === -1) {
          autocompleteDropdown.classList.remove('show');
        } else if (input.value.trim()) {
          // Add new tags from input — split by commas
          const newTags = input.value.trim().split(',').map((t) => t.trim()).filter(Boolean);
          const existingTags = TagPills.getCurrentTagsFromDisplay(tagDisplay);

          newTags.forEach((tag) => {
            if (!existingTags.includes(tag)) {
              TagPills.addTag(
                tag,
                tagDisplay,
                (deletedTag) => {
                  updateTagCount();
                },
                (oldTag, newTag, newCategory) => {
                },
                { prepend: true }
              );
            }
          });
          updateTagCount();

          input.value = '';
          autocompleteDropdown.classList.remove('show');
        } else {
          // Empty input -> save
          saveData();
        }
      }
    }

    function highlightSelectedItem(items, index) {
      items.forEach((item, i) => {
        item.classList.toggle('selected', i === index);
      });

      if (index >= 0) {
        items[index].scrollIntoView({ block: 'nearest' });
      }
    }

    keydownListener = handleKeydown;
    document.addEventListener('keydown', keydownListener);

    // Close dropdown when clicking outside of it
    document.addEventListener('click', (e) => {
      if (!autocompleteDropdown.contains(e.target) && e.target !== input) {
        autocompleteDropdown.classList.remove('show');
        selectedIndex = -1;
      }
    });

    // Close overlay when clicking the dimmed area. The .overlay-layout now
    // fills the backdrop horizontally (width: 100% in styles.js), so clicks
    // on its empty padding land on overlay-layout, not overlay. Accept both.
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay || e.target === overlayLayout) {
        hideImagePreview();
        closeOverlay();
        onCancel();
      }
    });

    return overlay;
  }

  /* ---------------------------------------------------------------
   *  Lifecycle
   * ------------------------------------------------------------- */

  /**
   * Close the overlay if it's open
   */
  function closeOverlay() {
    console.log('closeOverlay called, overlayElement exists:', !!overlayElement);

    if (overlayElement) {
      if (keydownListener) {
        console.log('Removing keyboard event listener');
        document.removeEventListener('keydown', keydownListener);
        keydownListener = null;
      }

      // Animate out
      overlayElement.style.opacity = 0;
      overlayElement.style.transform = 'translateY(-10px)';

      // Capture in a local so the closure doesn't NPE if a new overlay opens
      // before the timeout fires.
      const el = overlayElement;
      overlayElement = null;
      setTimeout(() => {
        console.log('Removing overlay from DOM');
        if (el && el.parentNode) el.parentNode.removeChild(el);
      }, 200);
    }
  }

  /**
   * Hide and remove image preview if it exists.
   *
   * Kept as a no-op for backwards compatibility — the image preview is now
   * part of the overlay (inside .image-card), so it gets cleaned up when
   * closeOverlay() removes the overlay root. But content.js calls this
   * independently in a few places, so we keep the function exported.
   */
  function hideImagePreview() {
    // intentional no-op
  }

  /**
   * Check if overlay is currently open
   * @returns {boolean} - Whether overlay is open
   */
  function isOverlayOpen() {
    return overlayElement !== null;
  }

  /* ---------------------------------------------------------------
   *  Duplicate warning
   * ------------------------------------------------------------- */

  /** Which sequence a twin sits in, by the name this panel can compare.
   *
   *  TWO NAMES FOR ONE POOL. The archive mints an id of its own and remembers
   *  the name it was pushed under; the field somebody is typing into holds the
   *  NAME, because that is the only one this extension has ever had. So the
   *  key is what a comparison has to be made on, and the id is the fallback
   *  for a row that came from somewhere that named nothing.
   */
  function poolOf(m) {
    return m.pool_key || m.pool_id || null;
  }

  /** Where a twin lives, in as few words as carry the point. */
  function dupWhere(m, target) {
    const idx = Number.isInteger(m.pool_index) ? ` #${m.pool_index}` : '';
    const pool = poolOf(m);
    if (pool) {
      return pool === target ? `this pool${idx}` : `pool ${pool}${idx}`;
    }
    if (m.booru_post_id) return `booru #${m.booru_post_id}`;
    /*  WHERE IT CAME FROM AND NOT WHERE IT IS KEPT. The archive's answer
        carries both: `source_url` is the booru or the post it was saved from,
        which is the useful half of "you already have this", and `url` is a
        link into the archive, whose host is the same for every row and says
        nothing. */
    try {
      return new URL(m.source_url || m.url).hostname.replace(/^www\./, '');
    } catch { return ''; }
  }

  /** WHAT THE TWINS MEAN, given the pool this picture is about to join.
   *
   *  Kept apart from the drawing on purpose: this is the part with an
   *  argument in it, and `testkit/dupbanner.mjs` holds it down. The rule
   *  it encodes, in one line: a near twin inside the pool you are saving
   *  to is a sibling, and a sibling is news only until you can see that
   *  is what it is.
   *
   *  @param {{exactMatch: boolean, matches: Array}} state - the server's answer
   *  @param {string} pool - what the pool field says right now
   *  @returns {{tone: 'warn'|'info', headline: string, bits: ?number,
   *             where: string, also: ?string}|null}
   */
  function dupVerdict(state, pool) {
    if (!state || !Array.isArray(state.matches) || !state.matches.length) return null;

    const target = (pool || '').trim();
    const nearest = state.matches[0];

    /* AN EXACT HASH IS A DUPLICATE WHEREVER IT SITS. Saving the identical
       picture into the pool it is already in is not a sequence, it is the
       same page twice, so this one is never softened. */
    if (state.exactMatch) {
      return { tone: 'warn', headline: 'Exact duplicate already saved',
               bits: null, where: dupWhere(nearest, target), also: null };
    }

    const sibling = !!target && poolOf(nearest) === target;
    if (!sibling) {
      return { tone: 'warn', headline: 'Similar image already saved',
               bits: nearest.distance, where: dupWhere(nearest, target), also: null };
    }

    /* THE SIBLING DOES NOT HIDE A STRANGER. Six pages of one sequence
       look alike, and if a seventh picture from somewhere else also
       matches, that is still worth saying — so the nearest twin OUTSIDE
       the pool is what gets the warning, with the sibling named after it
       rather than instead of it. */
    const stranger = state.matches.find((m) => poolOf(m) !== target);
    if (stranger) {
      return { tone: 'warn', headline: 'Similar image already saved',
               bits: stranger.distance, where: dupWhere(stranger, target),
               also: `plus ${dupWhere(nearest, target)}` };
    }

    return { tone: 'info', headline: 'Already in this pool',
             bits: nearest.distance,
             where: Number.isInteger(nearest.pool_index) ? `#${nearest.pool_index}` : '',
             also: null };
  }

  /** Draw whatever `dupState` currently amounts to. Safe to call as often
      as the pool field changes, which is every keystroke. */
  function paintDuplicateBanner() {
    if (!overlayElement) return;
    const slot = overlayElement.querySelector('#duplicate-warning');
    if (!slot) return;

    const poolField = overlayElement.querySelector('#pool-id');
    const v = dupVerdict(dupState, poolField ? poolField.value : '');
    if (!v) { slot.classList.add('hidden'); return; }

    slot.innerHTML = `
      <div class="icon">${v.tone === 'info' ? ICON_LAYERS : ICON_WARNING_TRIANGLE}</div>
      <div class="body"><strong></strong><span class="meta"></span></div>
    `;
    /* THE HEADLINE AND THE PLACE GO IN AS TEXT. A pool id and a hostname
       come off somebody else's page; assigned as text they are never
       parsed, which is a smaller thing to get right than escaping. */
    slot.querySelector('strong').textContent = v.headline;

    const meta = slot.querySelector('.meta');
    if (typeof v.bits === 'number' && Number.isFinite(v.bits)) {
      const code = document.createElement('code');
      code.textContent = `${v.bits} bit${v.bits === 1 ? '' : 's'}`;
      meta.append(code, document.createTextNode(' off'));
    }
    for (const part of [v.where, v.also]) {
      if (!part) continue;
      meta.append(document.createTextNode(
        `${meta.childNodes.length ? ' · ' : ''}${part}`));
    }

    slot.classList.toggle('is-info', v.tone === 'info');
    slot.classList.remove('hidden');
    dupShown = true;
  }

  /** Take an answer from the background and show what it means. */
  function noteDuplicates(result) {
    if (!result || !result.exists) return;
    dupState = {
      exactMatch: !!result.exactMatch,
      /*  A server too old to send the list still gets a banner, just one
          that cannot tell a sibling from a stranger. */
      matches: Array.isArray(result.matches) && result.matches.length
        ? result.matches
        : [{ distance: result.distance, pool_id: null, pool_index: null,
             booru_post_id: null, url: result.duplicate?.url || '' }],
    };
    paintDuplicateBanner();
  }

  /** Did the overlay get as far as telling you? `content.js` asks before
      deciding whether the save still owes you a toast. */
  function duplicateShown() {
    return dupShown;
  }

  /** Hash the picture and ask. Quiet on failure: the save-time check is
      the fallback, and a picture that will not load into a canvas — a
      cross-origin refusal, a slow video — is not worth a noise. */
  async function probeForDuplicates(imageUrl, gen) {
    try {
      const hash = await window.TagSaver.Hash.computeAverageHash(imageUrl);
      const result = await browser.runtime.sendMessage({
        action: 'check-image-hash',
        hash,
      });
      //  The overlay may have been closed or replaced while we waited.
      if (gen !== dupGen || !overlayElement) return;
      noteDuplicates(result);
    } catch (error) {
      console.warn('Duplicate probe skipped:', error && error.message);
    }
  }


  /** A post's files, as a contact sheet.
   *
   *  THE FIRST SURFACE IN THIS PANEL WHOSE UNIT IS MANY PICTURES AT ONCE.
   *  `createOverlay` is one picture with a tag box; `createTabSweep` is many
   *  pictures with no tag box, one per tab. A pawchive post is many pictures
   *  in ONE tab that want ONE set of words — so this is the sweep's spine
   *  (progress over a port, per-item failures) with the overlay's tag row
   *  above it and a grid of tiles in between.
   *
   *  SHARED TAGS AND NO PER-TILE OVERRIDES, which is the decision and not a
   *  stage: six files in one post are one artist's drop, and sorting them
   *  apart is work the archive's own review tools are better at than a
   *  floating panel over somebody else's page.
   *
   *  THE AUTOCOMPLETE HERE IS A SECOND, SMALLER ONE and that is a debt, said
   *  out loud. The one in `createOverlay` is closed over six locals and is
   *  the single most-used control in the extension; lifting it into a shared
   *  factory is the right change and not one to make in the same round as a
   *  new surface, with no way to exercise the old path. This one does the
   *  three things the sheet needs — search, pick, Enter — against the same
   *  `search-tags` message and the same `TagPills`.
   *
   *  @param {object}   o
   *  @param {Array}    o.files    [{ full, thumb, name }] from the extractor
   *  @param {object}   o.meta     { service, userId, postId, title, creator }
   *  @param {Array}    o.tags     words the extractor read off the page
   *  @param {string}   o.destination  gallery | snippet
   *  @param {Function} o.onSave   ({ items, tags, taglets, pool, destination },
   *                                onProgress) => Promise<{ results }>
   *  @param {Function} o.onCancel
   */
  function createPostSheet(options = {}) {
    initOverlay();
    if (overlayElement) closeOverlay();

    const {
      files = [],
      meta = null,
      tags = [],
      marks = null,
      destination = 'gallery',
      onSave = async () => ({ results: [] }),
      onCancel = () => {},
    } = options;

    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    const who = meta?.creator || meta?.userId || 'this post';
    const what = meta?.title || '';

    const overlay = document.createElement('div');
    overlay.className = 'tag-saver-extension-overlay';
    overlay.innerHTML = [
      '<div class="overlay-layout">',
      /*  WIDER THAN THE OTHER TWO, because it is the only one with no
          picture beside it: the panel's 310px is sized to sit next to a
          preview, and a grid of thumbnails in that width is a column. */
      '  <div class="overlay-content is-sheet">',
      /*  `.overlay-inner` IS THE INSET, and the single panel has had it
          all along: it holds the 10px padding, the scroll container and
          the column gap. The sweep goes straight from the panel to its
          content and so sits flush against every edge — which nobody
          minded in a narrow strip of counts and looks broken around a
          grid. Borrowed rather than restated as a padding rule here, so
          the two windows cannot come to disagree about what an edge is. */
      '  <div class="overlay-inner">',
      /*  `sweep sheet` AND NOT `sheet` ALONE: every chrome rule this needs —
          the switch, the progress bar, the Go button, the failure list — is
          already written against `.sweep`, and a second copy of them keyed
          on a new class is the drift this file keeps warning about. `.sheet`
          adds the grid and nothing else. */
      '    <div class="sweep sheet">',
      /*  THE SINGLE PANEL'S OWN HEADER, and the same two controls in the
          same places: where it is going on the left, what to press on the
          right. The chip alone in this row read as stranded in a corner,
          because in the other window it is one half of a pair. */
      '      <div class="pool-header">',
      '        <button id="dest-chip" class="dest" type="button" data-dest="gallery"',
      '          title="Where Save puts these - click to change"',
      '          aria-label="Destination collection">Gallery</button>',
      '        <div class="pool-buttons">',
      '          <button id="sheet-go" class="pool-action-btn pool-action-btn-text"',
      '            type="button">Save</button>',
      '        </div>',
      '      </div>',
      `      <div class="sheet-who"><b>${esc(who)}</b>${
        what ? `<span>${esc(what)}</span>` : ''}</div>`,
      '      <div class="sheet-bar">',
      '        <span class="sheet-count" id="sheet-count"></span>',
      '        <button type="button" class="pool-action-btn pool-action-btn-text"',
      '          id="sheet-all">All</button>',
      '        <button type="button" class="pool-action-btn pool-action-btn-text"',
      '          id="sheet-none">None</button>',
      '      </div>',
      '      <div class="sheet-grid" id="sheet-grid"></div>',
      '      <div class="tag-display-wrapper">',
      '        <div class="tag-display" id="tag-display"></div>',
      '      </div>',
      '      <div class="tag-input-block">',
      '        <input type="text" id="tag-input" autocomplete="off"',
      '          placeholder="A tag for all of them, then Enter…" />',
      '        <div class="autocomplete-dropdown"></div>',
      '      </div>',
      '      <div class="switches">',
      '        <div class="pool-switch" id="sheet-pool" role="checkbox"',
      '          aria-checked="false" tabindex="0">',
      '          <span class="box">' + ICON_SWEEP_TICK + '</span>',
      '          <span>Save as one sequence</span>',
      '        </div>',
      '      </div>',
      '      <div class="bar hidden" id="sheet-progress"><i></i></div>',
      '      <div class="say" id="sheet-say"></div>',
      '      <div class="fails" id="sheet-fails"></div>',
      '    </div>',
      '  </div>',
      '  </div>',
      '</div>',
    ].join('\n');

    document.body.appendChild(overlay);
    overlayElement = overlay;
    requestAnimationFrame(() => {
      overlay.style.opacity = 1;
      overlay.style.transform = 'translateY(0)';
    });

    const el = (id) => overlay.querySelector('#' + id);
    const tagDisplay = el('tag-display');
    const input = el('tag-input');
    const dropdown = overlay.querySelector('.autocomplete-dropdown');

    /*  THE ROW IS THE TRUTH, NOT AN INDEX INTO IT. This was a Set of
        positions, which is fine until the positions MOVE — and they move
        the moment a tile is dragged, which would have silently reassigned
        every selection to whatever file slid into that slot. The flag
        travels on the file.
        EVERY FILE STARTS PICKED: the ordinary case is "save this post", and
        a sheet that opens with nothing chosen makes that N clicks. */
    const sheet = files.map((f) => ({ ...f, on: true }));
    let pooled = false, running = false;
    /*  WHETHER THIS PANEL HAS EVER SENT ANYTHING, which is the only
        difference between an empty selection and a finished job. */
    let ranOnce = false, stopping = false;
    /*  THE SEQUENCE'S NAME, FIXED FOR THE LIFE OF THIS PANEL. The archive
        maps a key to a pool and joins the existing one, so every pass of
        every press lands in the same sequence — a key minted per run is
        what split one post across two. The post's own id when it has one,
        and otherwise a name of our own rather than nothing, because the
        passes after the first must agree with the first. */
    const poolKey = meta?.postId ? `paw-${meta.postId}`
      : `paw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

    /* ---- the destination chip, the same list as everywhere else ---------- */
    const DESTINATIONS = [
      { id: 'gallery', label: 'Gallery' },
      { id: 'snippet', label: 'Snippets' },
    ];
    let destAt = Math.max(0, DESTINATIONS.findIndex((d) => d.id === destination));
    const paintDest = () => {
      const d = DESTINATIONS[destAt];
      el('dest-chip').dataset.dest = d.id;
      el('dest-chip').textContent = d.label;
    };
    paintDest();
    el('dest-chip').addEventListener('click', () => {
      if (running) return;
      destAt = (destAt + 1) % DESTINATIONS.length;
      paintDest();
      browser.runtime.sendMessage({ action: 'flatfox-destination-set',
                                    destination: DESTINATIONS[destAt].id })
        .catch(() => {});
    });

    /* ---- the tiles ------------------------------------------------------- */
    function paintGrid() {
      const grid = el('sheet-grid');
      /*  THE COLUMN COUNT FOLLOWS THE COUNT. Three files side by side read as
          three files; thirty in rows of three is a column you cannot see the
          end of. The width is the panel's, so this is the only knob. */
      grid.dataset.many = sheet.length > 12 ? 'lots'
        : sheet.length > 4 ? 'some' : 'few';
      /*  `draggable` ON THE TILE, because the ORDER IS THE SEQUENCE. Putting
          a post's files in the right order is a drag here and a chore in the
          archive's review panel, and this is the one moment somebody is
          already looking at all of them at once.
          THE NUMBER IS DRAWN, and only while a sequence is being made: a
          grid you can reorder with nothing showing the order is a grid you
          have to count along. */
      /*  AND A FILE THAT HAS LANDED SAYS SO. It is not draggable and not
          pickable: its place in the sequence is already on the server, and
          the archive would refuse the bytes a second time anyway. */
      grid.innerHTML = sheet.map((f, i) => `
        <button type="button" class="sheet-tile${f.on ? ' is-on' : ''}${
            f.done ? ' is-done' : ''}"
          draggable="${!f.done}" data-at="${i}" aria-pressed="${f.on}"
          ${f.done ? 'aria-disabled="true"' : ''}
          title="${esc(f.name || f.full)}${f.done ? ' — saved' : ''}">
          <img src="${esc(f.thumb)}" alt="" draggable="false">
          <span class="sheet-tick">${ICON_SWEEP_TICK}</span>
          <span class="sheet-no">${i + 1}</span>
        </button>`).join('');
      grid.classList.toggle('is-ordered', pooled);
      paintCount();
    }
    /*  THE BUTTON IS WRITTEN HERE AND NOWHERE ELSE, label and meaning
        together — see the click handler for why. */
    function paintCount() {
      const n = sheet.filter((f) => f.on).length;
      const done = sheet.filter((f) => f.done).length;
      el('sheet-count').textContent = done
        ? `${n} picked, ${done} saved`
        : `${n} of ${sheet.length} file${sheet.length === 1 ? '' : 's'}`;
      const go = el('sheet-go');
      /*  NOTHING LEFT AFTER A RUN IS A FINISHED PANEL, so the button becomes
          the way out. Nothing picked BEFORE one is just an empty selection
          and stays dead — closing early is what the X is for.
          AND WHILE IT RUNS IT IS THE BRAKE, because a chain that retries by
          itself must be stoppable by hand. */
      go.disabled = stopping || (!running && n === 0 && !ranOnce);
      go.textContent = stopping ? 'Stopping…'
        : running ? 'Stop'
        : n > 0 ? `Save ${n}`
        : ranOnce ? 'Close' : 'Nothing picked';
    }
    el('sheet-grid').addEventListener('click', (e) => {
      if (running) return;
      const t = e.target.closest('.sheet-tile');
      if (!t) return;
      /*  A DRAG ENDS IN A CLICK, and without this every reorder also
          toggled the tile it landed on. */
      if (dragDid) { dragDid = false; return; }
      const f = sheet[Number(t.dataset.at)];
      if (!f || f.done) return;
      f.on = !f.on;
      t.classList.toggle('is-on', f.on);
      t.setAttribute('aria-pressed', String(f.on));
      paintCount();
    });
    const pickAll = (on) => () => {
      if (running) return;
      sheet.forEach((f) => { if (!f.done) f.on = on; });
      paintGrid();
    };
    el('sheet-all').addEventListener('click', pickAll(true));
    el('sheet-none').addEventListener('click', pickAll(false));

    /* ---- dragging one into place ----------------------------------------
       HTML5 DRAG, AND EVERY HANDLER STOPS PROPAGATION. This panel is a
       floating thing over somebody else's page, and plenty of them — X
       above all — have their own drag handlers waiting at the top of the
       document. The reorder is ours and must not also be theirs. */
    let dragFrom = -1, dragDid = false;
    const grid = el('sheet-grid');
    grid.addEventListener('dragstart', (e) => {
      const t = e.target.closest('.sheet-tile');
      if (!t || running) return void e.preventDefault();
      e.stopPropagation();
      dragFrom = Number(t.dataset.at);
      dragDid = false;
      t.classList.add('is-drag');
      peekOff();
      try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); }
      catch { /* some pages lock the transfer down; the move still works */ }
    });
    grid.addEventListener('dragover', (e) => {
      if (dragFrom < 0) return;
      e.preventDefault(); e.stopPropagation();
      const t = e.target.closest('.sheet-tile');
      for (const x of grid.querySelectorAll('.is-over')) x.classList.remove('is-over');
      if (t && Number(t.dataset.at) !== dragFrom) t.classList.add('is-over');
    });
    grid.addEventListener('drop', (e) => {
      if (dragFrom < 0) return;
      e.preventDefault(); e.stopPropagation();
      const t = e.target.closest('.sheet-tile');
      const to = t ? Number(t.dataset.at) : -1;
      if (to >= 0 && to !== dragFrom) {
        //  Lift it out and put it back in: splice twice, which is the whole
        //  of a reorder and keeps every other file's relative place.
        const [moved] = sheet.splice(dragFrom, 1);
        sheet.splice(to, 0, moved);
        dragDid = true;
        paintGrid();
      }
      dragFrom = -1;
    });
    grid.addEventListener('dragend', (e) => {
      e.stopPropagation();
      dragFrom = -1;
      for (const x of grid.querySelectorAll('.is-drag, .is-over')) {
        x.classList.remove('is-drag', 'is-over');
      }
    });

    /* ---- the picture, whole, on hover ------------------------------------
       THE TILE IS A SQUARE CROP and a tall picture loses its top and its
       feet in it, which is exactly what you need to see to know whether you
       want it. This draws the SAME image the tile is already holding — no
       request, nothing fetched — at its own ratio, beside the panel.
       LEFT OF THE PANEL, because the panel is at the right edge of the
       window and a preview beside the TILE would open off the screen. */
    let peekEl = null;
    function peekOff() { if (peekEl) { peekEl.remove(); peekEl = null; } }
    grid.addEventListener('mouseover', (e) => {
      const t = e.target.closest('.sheet-tile');
      if (!t || dragFrom >= 0) return;
      const f = sheet[Number(t.dataset.at)];
      if (!f) return;
      peekOff();
      /*  AND NOT AT ALL WHEN THERE IS NOWHERE TO PUT IT. The preview exists
          to show a tall picture the square tile crops; drawn over the grid
          it is describing it hides six of them to show one. Below about a
          hundred and twenty pixels of room beside the panel there is no
          placement worth having, so hovering does nothing. */
      const panel0 = overlay.querySelector('.overlay-content').getBoundingClientRect();
      const room = panel0.left - 20;
      if (room < 120) return;
      const box = Object.assign(document.createElement('div'),
                                { className: 'tag-saver-sheet-peek' });
      /*  THE PANEL'S OWN COLOURS, CARRIED OVER. This box lives on <body> —
          see the note in the stylesheet — so the variables scoped to the
          panel do not reach it. Read off the panel rather than hard-coded,
          so it follows the theme the way everything else does. */
      const look = getComputedStyle(overlay.querySelector('.overlay-content'));
      for (const [to, from] of [['--peek-bg', '--bg-section'],
                                ['--peek-line', '--border'],
                                ['--peek-ink', '--text-muted']]) {
        const v = look.getPropertyValue(from).trim();
        if (v) box.style.setProperty(to, v);
      }
      const img = Object.assign(document.createElement('img'),
                                { alt: '', src: f.thumb, draggable: false });
      box.append(img);
      if (f.name) {
        const cap = document.createElement('span');
        cap.textContent = f.name;
        box.append(cap);
      }
      document.body.appendChild(box);
      /*  IT IS ONLY AS WIDE AS THE ROOM BESIDE THE PANEL. Hard-capped at
          360 it ran over the panel in a narrow window, which is the one
          thing a preview must not do. */
      box.style.maxWidth = `${Math.min(360, room)}px`;

      /*  PLACED ONCE THE PICTURE HAS A SIZE. Measuring the box the moment it
          is appended measures an <img> that has not decoded yet — so the box
          is its padding, a dozen pixels wide, and the left edge is computed
          from that. The picture then arrives and the box grows RIGHTWARD,
          over the panel. Cached thumbnails hid this; a cold one does not. */
      const place = () => {
        if (!box.isConnected) return;
        const panel = overlay.querySelector('.overlay-content').getBoundingClientRect();
        const r = t.getBoundingClientRect();
        const b = box.getBoundingClientRect();
        box.style.left = `${Math.max(8, panel.left - b.width - 12)}px`;
        //  Vertically near the tile, and never off either end of the window.
        box.style.top = `${Math.max(8, Math.min(r.top - 20,
          window.innerHeight - b.height - 8))}px`;
      };
      place();
      if (!img.complete) {
        img.addEventListener('load', place, { once: true });
        img.addEventListener('error', place, { once: true });
      }
      peekEl = box;
    });
    grid.addEventListener('mouseout', (e) => {
      if (!e.relatedTarget || !grid.contains(e.relatedTarget)) peekOff();
    });
    grid.addEventListener('scroll', peekOff);
    paintGrid();

    /* ---- the words, shared by all of them --------------------------------
       `renderTagPills` AND NOT `addTag`, which was a real bug and not a
       style. `addTag` is the HAND-ADDED door: it stamps `data-own`, so
       `splitDisplayTags` sent the creator's id as a TAGLET — and a taglet
       the archive does not have is MINTED. The page's own words have to go
       as source words, which is what makes `artist:105537620` a handle the
       archive resolves against pawchive's alias table and offers to map,
       exactly as it does for an X handle. Minting the id as vocabulary is
       the one thing it must not do.
       `marks` IS WHAT THE ARCHIVE SAID about them, when the caller asked
       before opening. Null is fine: the pills draw what the page said. */
    const onPillGone = () => {};
    TagPills.renderTagPills(tags, tagDisplay, onPillGone, () => {}, marks);

    let at = -1, rows = [];
    const shut = () => { dropdown.classList.remove('show'); at = -1; rows = []; };
    const take = (word, mark = null) => {
      //  `mark` for the reason `selectTag` gives: a word the autocomplete
      //  offered knows the archive's spelling of itself, and without it the
      //  pill draws the slug while an identical tag read off a page draws
      //  the name.
      TagPills.addTag(word, tagDisplay, onPillGone, () => {},
                      { prepend: true, ...(mark ? { mark } : {}) });
      input.value = '';
      shut();
    };
    const takeRow = (i) => {
      const r = rows[i];
      if (!r) return;
      const word = typeof r === 'string' ? r : r.word;
      const kind = (typeof r === 'string' ? 'general' : r.kind) || 'general';
      const label = (typeof r === 'string' ? r : (r.name || r.word)) ?? '';
      take(word, { label, kind });
    };
    /*  THE SINGLE PANEL'S ROW, ELEMENT FOR ELEMENT. This drew the word
        inside a `tag-<kind>` span, which is the PILL's class — so every
        suggestion came out as a filled coloured chip instead of a name with
        a kind beside it and a colour down its edge. The stylesheet keys the
        edge off `data-kind`, which is why that has to be on the row rather
        than expressed as a class on the text.
        AS TEXT AND NOT MARKUP, for the reason `renderSuggestions` gives at
        length: these strings come off the archive, and a tag name with an
        angle bracket in it would stop being a name. */
    function draw(list) {
      rows = list || [];
      if (!rows.length) return shut();
      dropdown.innerHTML = '';
      rows.forEach((r, i) => {
        const word = typeof r === 'string' ? r : r.word;
        const kind = (typeof r === 'string' ? 'general' : r.kind) || 'general';
        const shown = (typeof r === 'string' ? r : (r.name || r.word)) ?? '';
        const item = document.createElement('div');
        item.className = 'autocomplete-item' + (i === at ? ' selected' : '');
        item.dataset.word = word;
        item.dataset.kind = kind;
        item.dataset.at = String(i);
        item.innerHTML = '<span class="name"></span>'
          + '<span class="autocomplete-category"></span>';
        item.querySelector('.name').textContent = shown;
        item.querySelector('.autocomplete-category').textContent = kind;
        dropdown.appendChild(item);
      });
      dropdown.classList.add('show');
    }
    dropdown.addEventListener('click', (e) => {
      const row = e.target.closest('.autocomplete-item');
      if (row) takeRow(Number(row.dataset.at));
    });
    let timer = null;
    input.addEventListener('input', () => {
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length < 2) return shut();
      timer = setTimeout(async () => {
        try {
          draw(await browser.runtime.sendMessage({ action: 'search-tags', query: q }));
        } catch { shut(); }
      }, 160);
    });
    /*  KEYED ON THE INPUT AND NOT THE DOCUMENT, unlike the single panel's:
        this surface has a grid and two buttons in front of it, and a
        document-level Enter would fight them. */
    input.addEventListener('keydown', (e) => {
      /*  TAB COMPLETES, and takes the top one when nothing is arrowed to —
          which is the common case: you type three letters, the word you
          meant is first, and reaching for the arrow keys to confirm it is
          the thing Tab exists to save. The single panel wants `selectedIndex
          >= 0` and so needs an arrow press first; this does not.
          AND IT MUST PREVENT THE DEFAULT, or the browser takes the focus out
          of the box on the same keystroke. */
      if (e.key === 'Tab' && rows.length && dropdown.classList.contains('show')) {
        e.preventDefault();
        return takeRow(at >= 0 ? at : 0);
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!rows.length) return;
        e.preventDefault();
        at = (at + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length;
        draw(rows);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (at >= 0 && rows[at]) return takeRow(at);
        const typed = input.value.trim();
        //  Commas, because a row of words is how anybody types five of them.
        if (typed) typed.split(',').map((x) => x.trim()).filter(Boolean).forEach(take);
      } else if (e.key === 'Escape' && dropdown.classList.contains('show')) {
        e.stopPropagation();
        shut();
      }
    });

    /* ---- the sequence switch, the sweep's own ---------------------------- */
    const paintPool = () => {
      el('sheet-pool').classList.toggle('on', pooled);
      el('sheet-pool').setAttribute('aria-checked', pooled ? 'true' : 'false');
    };
    const flipPool = () => {
      if (running) return;
      pooled = !pooled;
      paintPool();
      //  The places appear with the switch that gives them meaning.
      paintGrid();
    };
    el('sheet-pool').addEventListener('click', flipPool);
    el('sheet-pool').addEventListener('keydown', (e) => {
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flipPool(); }
    });

    /* ---- and away ------------------------------------------------------- */
    /* ---- a run, and then the next one ------------------------------------
       THE PANEL SURVIVES A RUN. It used to rebind this button to Close when
       a batch ended, which made a partial save — three of nine, the rest
       timed out — into: close the panel, reopen it, retype the tags,
       reselect, press again. Four of those in a row to land one post.
       NOTHING HERE IS SPENT BY PRESSING IT. The words, the order, the
       sequence switch and the destination are all still on screen and still
       true, so a second press is the same batch minus what has already
       landed. The files that went are marked done and drop out of the
       selection; the ones that did not stay picked, which is precisely the
       retry set.
       `already` COUNTS AS DONE, because it is: the archive matched the file
       by hash and refused a second copy, so there is nothing left to do
       with it either. */
    /*  ONE RESULT ONTO ITS ROW. MATCHED BY URL, which is the one field
        that is the file's own and survives the round trip. A file the
        archive already holds counts as landed: it was refused on its hash,
        so there is nothing left to do with it either. */
    function land(r) {
      const f = sheet.find((x) => x.full === r?.url);
      if (!f) return;
      if (r.ok || r.already) { f.done = true; f.on = false; } else { f.on = true; }
    }
    /** ONE PASS over everything currently picked. Returns how many landed,
     *  which is what the chain below decides on. */
    async function onePass() {
      el('sheet-fails').textContent = '';
      paintCount();

      const before = sheet.filter((f) => f.done).length;
      const split = TagPills.splitDisplayTags(tagDisplay);
      /*  `at` IS THE FILE'S PLACE IN THIS GRID, which is the page's order
          until somebody drags one — and then it is theirs. Carried so a
          partial save seats its files where they belong in the sequence
          rather than at the top of whatever this run happened to pick. */
      const items = sheet
        .map((f, i) => ({ ...f, at: i }))
        .filter((f) => f.on);
      const bar = el('sheet-progress').querySelector('i');
      bar.style.width = '0%';          /* a second run starts at nothing */

      let out;
      try {
        out = await onSave({
          items,
          tags: split.source,
          taglets: split.own,
          pool: pooled,
          key: poolKey,
          destination: DESTINATIONS[destAt].id,
        }, (m) => {
          /*  A FILE SETTLING, which is reconciled onto the grid at once. */
          if (m?.type === 'item') { land(m.result); return void paintGrid(); }
          const { at: n, of } = m;
          bar.style.width = `${Math.round((n / Math.max(1, of)) * 100)}%`;
          /*  THE NAME, so a run that sits still for two minutes says WHICH
              file it is sitting on. */
          el('sheet-say').textContent =
            `${n + 1} of ${of}${m.title ? ` — ${m.title}` : ''}…`;
        });
      } catch (err) {
        out = { results: [], error: err?.message || 'the save did not run' };
      }

      bar.style.width = '100%';
      const res = out?.results || [];
      /*  THE LAST WORD, over rows already settled by their own message. */
      res.forEach(land);
      const bad = res.filter((r) => !r.ok && !r.already);
      const left = sheet.filter((f) => f.on).length;
      /*  THE PASS SPEAKS FOR ITSELF, and the chain adds a sentence after it
          when it knows how this ended. */
      el('sheet-say').textContent = out?.error
        ? `${out.error}${left ? ` — ${left} still to go. ` : ''}`
        : `${res.length - bad.length} saved${bad.length ? `, ${bad.length} not` : ''}`
          + (left ? ` — ${left} left. ` : '.');
      /*  NAMED, NOT COUNTED. A sheet that says "three failed" is a sheet you
          have to redo whole; the queue has them, and knowing WHICH is what
          makes that a choice. */
      if (bad.length) {
        el('sheet-fails').innerHTML = bad.map((r) => {
          /*  THE NAME OFF THE GRID FIRST. The background reports one, but a
              failure thrown before it had a name reports only the url, and a
              pawchive url is sixty characters of hash. */
          const f = sheet.find((x) => x.full === r.url);
          return `
          <div>${esc(f?.name || r.name || r.url || 'a file')} — ${
            esc(r.error || 'refused')}${r.queued ? ' (queued)' : ''}</div>`;
        }).join('');
      }
      paintGrid();
      return sheet.filter((f) => f.done).length - before;
    }

    /* ---- pressing Save once, and meaning it -----------------------------
       KEEP GOING WHILE IT IS GETTING SOMEWHERE. A pass that lands nothing
       buys exactly one more; a pass that lands something refills that, so
       a batch crawling in threes finishes on its own and a server that is
       simply refusing stops after two tries rather than hammering.
       THIS TERMINATES: every pass either shrinks the picked set or spends
       the budget. */
    const RETRY_WAIT = 5000;
    async function runChain() {
      if (running || !sheet.some((f) => f.on)) return;
      running = true; stopping = false; ranOnce = true;
      peekOff();
      el('sheet-progress').classList.remove('hidden');
      let budget = 1;
      for (;;) {
        const landed = await onePass();
        if (stopping || !sheet.some((f) => f.on)) break;
        if (landed > 0) budget = 1;
        else if (budget > 0) budget -= 1;
        else break;
        /*  A BEAT BETWEEN PASSES. Going straight back at a host that just
            timed out fails the same way; and the wait is checked in slices
            so Stop does not have to wait it out. */
        const left = sheet.filter((f) => f.on).length;
        for (let t = RETRY_WAIT; t > 0 && !stopping; t -= 500) {
          el('sheet-say').textContent =
            `${left} left — trying again in ${Math.ceil(t / 1000)}s…`;
          await new Promise((r) => setTimeout(r, 500));
        }
        if (stopping) break;
      }
      running = false;
      const left = sheet.filter((f) => f.on).length;
      if (left) {
        el('sheet-say').textContent += stopping
          ? 'Stopped.' : 'Gave up; press Save to try again.';
      }
      stopping = false;
      paintCount();
    }

    /*  ONE HANDLER, AND IT READS THE STATE. The button used to be rebound to
        Close at the end of a run while `paintCount` went on rewriting its
        LABEL from the selection — so after deselecting the three that had
        landed it read "Save 6" and still closed the panel. A button whose
        words and whose action come from two different places is a button
        that will eventually disagree with itself. */
    el('sheet-go').addEventListener('click', () => {
      /*  THE BRAKE. It cannot cancel the file in flight — nothing here can
          reach into that fetch — so it promises only what it can keep: no
          further passes. */
      if (running) { stopping = true; paintCount(); return; }
      if (sheet.some((f) => f.on)) return void runChain();
      peekOff(); closeOverlay(); onCancel();
    });

    /*  ESCAPE CLOSES IT, and only when the autocomplete is not holding it. */
    keydownListener = (e) => {
      if (e.key !== 'Escape' || running) return;
      if (dropdown.classList.contains('show')) return;
      peekOff();
      closeOverlay();
      onCancel();
    };
    document.addEventListener('keydown', keydownListener);
    input.focus();
  }

  return {
    initOverlay,
    createOverlay,
    createTabSweep,
    createPostSheet,
    createOutbox,
    closeOverlay,
    hideImagePreview,
    isOverlayOpen,
    noteDuplicates,
    paintDuplicateBanner,
    duplicateShown,
    dupVerdict,
    loadLastSavedData,
    loadLastTagsAndId,
    loadLastIdOnly
  };
})();
