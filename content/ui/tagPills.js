/**
 * Tag Pills Component
 * Renders and manages tag pills in the tag display.
 *
 * Updated: addTag() accepts an options.prepend flag so the overlay can
 * insert newly-added tags at the top of the display rather than the
 * bottom (matches the redesigned overlay UX).
 */
window.TagSaver = window.TagSaver || {};
window.TagSaver.UI = window.TagSaver.UI || {};

window.TagSaver.UI.TagPills = (function() {
  let styleElement = null;

  /**
   * Initialize the tag pills component
   */
  function initTagPills() {
    if (!styleElement) {
      styleElement = window.TagSaver.UI.Styles.injectStyles(
        window.TagSaver.UI.Styles.tagStyles
      );
    }
  }
  function splitCategoryTag(tag) {
    const idx = tag.indexOf(':');
    if (idx === -1) return ['general', tag];
    return [tag.slice(0, idx), tag.slice(idx + 1)];
  }
  /**
   * Get current category from pill element
   */
  function getCurrentCategory(pillElement) {
    const tag = pillElement.getAttribute('data-tag');
    const [category] = splitCategoryTag(tag);
    return category;
  }

  /**
   * Get tag name from pill element
   */
  function getTagName(pillElement) {
    const tag = pillElement.getAttribute('data-tag');
    const [, name] = splitCategoryTag(tag);
    return name || tag;
  }

  /**
   * Show category dropdown for a tag
   */
  function showCategoryDropdown(pillElement, onCategoryChange) {
    const existing = document.querySelector('.tag-category-dropdown');
    if (existing) existing.remove();

    const currentCategory = getCurrentCategory(pillElement);
    const tagName = getTagName(pillElement);

    /*  NO COLOUR HERE ANY MORE. It used to be carried inline onto a swatch,
        which made this the SECOND place the five kind colours were written
        down — and the kind of second place that drifts quietly, because a
        swatch that disagrees with the pill it is about still looks like a
        swatch. The stylesheet has them now, keyed on `data-kind`, which is
        where the pills read theirs from too. */
    const categories = [
      { value: 'general',   label: 'General' },
      { value: 'artist',    label: 'Artist' },
      { value: 'character', label: 'Character' },
      { value: 'copyright', label: 'Copyright' },
      { value: 'meta',      label: 'Meta' },
    ];

    const dropdown = document.createElement('div');
    dropdown.className = 'tag-category-dropdown';

    const rect = pillElement.getBoundingClientRect();
    dropdown.style.cssText =
      `position: fixed; top: ${rect.bottom + 5}px; left: ${rect.left}px; z-index: 999999999;`;

    categories.forEach(cat => {
      const option = document.createElement('div');
      option.className = 'tag-category-option';
      option.dataset.kind = cat.value;
      option.innerHTML = `
        <span>${cat.label}</span>
        ${cat.value === currentCategory ? '<span class="selected-mark">✓</span>' : ''}
      `;
      if (cat.value === currentCategory) option.classList.add('selected');

      option.addEventListener('click', (e) => {
        e.stopPropagation();
        if (cat.value !== currentCategory) {
          const oldTag = pillElement.getAttribute('data-tag');
          const newTag = cat.value === 'general' ? tagName : `${cat.value}:${tagName}`;
          pillElement.setAttribute('data-tag', newTag);
          pillElement.className = `tag-pill tag-${cat.value}`;
          if (onCategoryChange) onCategoryChange(oldTag, newTag, cat.value);
        }
        dropdown.remove();
      });

      dropdown.appendChild(option);
    });

    document.body.appendChild(dropdown);

    setTimeout(() => {
      const close = (e) => {
        if (!dropdown.contains(e.target) && !pillElement.contains(e.target)) {
          dropdown.remove();
          document.removeEventListener('click', close);
        }
      };
      document.addEventListener('click', close);
    }, 10);
  }

  /**
   * Build a single pill DOM element. Internal helper used by both
   * renderTagPills (initial render) and addTag (incremental insert).
   */
  /* `mark` IS WHAT THE ARCHIVE SAID ABOUT THIS WORD, and it is optional
     everywhere: every existing caller passes nothing and gets exactly the
     pill it got before.
       { label }  what to DISPLAY instead of the word. A key reads better as
                  what it means — `artcoholic` is "Tenma Maemi" — and the word
                  itself stays in `data-tag`, so the save is unchanged.
       { kind }   the archive's kind, which decides the colour. A key's own
                  prefix is the SOURCE's category and is not always the same
                  thing: `copyright:kaneko_lumi` over there can be a character
                  here.
       { state }  'via-shared' | 'unknown', drawn by `archiveStyles`.
       { offer }  { handle, site } — this pill IS the save-origin button, the
                  job `buildRefPill` used to have alone. It happens when the
                  word is a HANDLE the archive could not name: the same fact
                  was being drawn twice, once here and once as a reference,
                  and the reference is the one that can go because this pill
                  is what `getCurrentTagsFromDisplay` reads into the save.
     The archive's name arrives over the wire, so it goes through the same
     `textContent` the note below is about — the reason written there covers
     a remote row exactly as it covers a hand-typed one. */
  function buildPill(tag, onDeleteTag, onCategoryChange, mark = null) {
    const [category, name] = splitCategoryTag(tag);
    const kind = (mark && mark.kind) || category;
    const shown = (mark && mark.label) || name;
    const pill = document.createElement('span');
    pill.className = `tag-pill tag-${kind}${mark && mark.state ? ' ' + mark.state : ''}`
      + (mark && mark.offer ? ' offer-origin' : '');
    pill.setAttribute('data-tag', tag);
    /*  THE SUBJECT TRAVELS ON THE ELEMENT, for the reason `buildRefPill`
        gives where it does the same: the thing that opens the row is a
        delegated handler holding the pill and nothing else. */
    if (mark && mark.offer) {
      pill.dataset.offerHandle = mark.offer.handle || '';
      if (mark.offer.site) pill.dataset.offerSite = mark.offer.site;
    }
    /* THE NAME IS SET AS TEXT, NOT BUILT INTO MARKUP, which is a smaller
       change than escaping and a stronger one.
       A tag name is somebody else's string — it comes off a booru, a tweet's
       hashtags, a form somebody typed into. Interpolated into `innerHTML` it
       is PARSED, so a name carrying angle brackets stops being a name and
       becomes elements: at best the pill renders wrong, at worst the markup
       runs, on whatever page the overlay is open over.
       `manga-overlay.js` escapes in exactly this spot and `escapeHtml` is
       written twice in this codebase — but assigning `textContent` needs
       neither, because text assigned as text is never parsed at all. The
       structure is still markup; only the untrusted part is not. */
    /*  AND THE ✕ IS DRAWN, which takes the only text out of that span — so
        the label it used to be goes on as `aria-label`, and the glyph is
        hidden from the reader that would otherwise announce a path. */
    pill.innerHTML = '<span class="tag-content"></span>'
      + '<span class="tag-delete" role="button" tabindex="-1" aria-label="Remove">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"'
      + ' stroke-width="2.4" stroke-linecap="round" aria-hidden="true">'
      + '<path d="M6 6 18 18M18 6 6 18"/></svg></span>';
    pill.querySelector('.tag-content').textContent = shown;
    if (mark && mark.title) pill.title = mark.title;

    pill.querySelector('.tag-delete').addEventListener('click', (e) => {
      e.stopPropagation();
      pill.remove();
      if (onDeleteTag) onDeleteTag(tag);
    });

    /*  NO CATEGORY PICKER ON A HANDLE, and not only because the press is
        spoken for: a handle has no category to change — `artist_alias` IS
        the artist namespace, which is the same thing the archive's own alias
        panel says where it offers `['artist']` and nothing else. The click
        belongs to the delegated `offer-origin` handler, and binding this one
        would eat it with its `stopPropagation`. */
    if (!(mark && mark.offer)) {
      pill.querySelector('.tag-content').addEventListener('click', (e) => {
        e.stopPropagation();
        showCategoryDropdown(pill, onCategoryChange);
      });
    }

    return pill;
  }

  /**
   * Render all tag pills into the specified container (replaces existing children).
   * Order is preserved as given.
   */
  /* `marks` is keyed on the tag STRING, so a caller that has not asked the
     archive anything passes nothing and nothing changes. */
  function renderTagPills(tags, container, onDeleteTag, onCategoryChange, marks = null) {
    initTagPills();
    container.innerHTML = '';
    tags.forEach(tag => {
      container.appendChild(
        buildPill(tag, onDeleteTag, onCategoryChange, marks ? marks[tag] : null));
    });
  }

  /** A pill that shows what the archive knows and is not a tag to send.
   *
   *  THE HANDLE CASE. On X the artist is read off the post rather than typed,
   *  so there is no tag to annotate — and inventing one would put a word into
   *  the save that nobody chose and that kaali spells differently anyway. It
   *  carries no `data-tag`, which is what keeps it out of
   *  `getCurrentTagsFromDisplay`, and `.ref` takes its × away because there
   *  is nothing for it to be removed from.
   */
  function buildRefPill(label, kind, state, title, offer = null) {
    initTagPills();
    const pill = document.createElement('span');
    pill.className = `tag-pill ref tag-${kind || 'general'}${state ? ' ' + state : ''}`
      + (offer ? ' offer-origin' : '');
    pill.innerHTML = '<span class="tag-content"></span>';
    pill.querySelector('.tag-content').textContent = label;
    if (title) pill.title = title;
    /*  THE SUBJECT TRAVELS ON THE ELEMENT, because the thing that opens the
        row is a click handler the overlay binds by delegation — it has the
        pill and nothing else. Data attributes rather than a closure: this
        function is also called from a loop in `content.js` that has no
        business knowing what pressing one does. */
    if (offer) {
      pill.dataset.offerHandle = offer.handle || '';
      if (offer.site) pill.dataset.offerSite = offer.site;
    }
    return pill;
  }

  /**
   * Get all current tags from the display.
   */
  /** The row split by WHERE EACH WORD CAME FROM, which is what decides the
   *  channel it travels on.
   *
   *  `source` is what the page said — hashtags, a handle, a booru's own tag
   *  list — and goes on as handles and keys for the archive to resolve
   *  against the alias tables for that site, parking what it cannot answer.
   *
   *  `own` is what somebody typed or picked HERE, and those are not the
   *  site's words at all: asking what `amanogawa-shiina-artist` means on
   *  twitter is the wrong question about the right word. They go as
   *  `taglets`, which the archive matches on `slugify(name)` against the
   *  vocabulary itself.
   *
   *  THE NAME AND NOT THE `data-tag`, because the archive slugifies a taglet
   *  and `artist:amanogawa-shiina-artist` slugifies to
   *  `artist-amanogawa-shiina-artist`, which is nothing. The pill's text is
   *  the archive's name when the autocomplete gave it one and the typed word
   *  when it did not; both slugify to the row the archive has.
   */
  /*  THE WORD A PILL IS SENT AS, which is not always its `data-tag`. A pill
      the panel added goes as what it DISPLAYS, resolved against the
      vocabulary at the far end; one of the page's own words goes as the key
      it arrived as, for that site's alias tables to answer.
      Read in two places — the split below, and the overlay's `marksForRow`,
      which has to file the archive's answer under the same word the save
      carries — so the rule is written here once. */
  /*  AND THE KIND RIDES WITH IT, WHEN THERE IS ONE. The prefix used to be
      stripped here because `artist:amanogawa-shiina-artist` slugifies to
      nothing the archive has — which was true while a taglet could only be a
      name. It can be `{ name, kind }` now, so the prefix is kept and SPLIT AT
      THE BOUNDARY in background.js, where the name goes on as the name and
      the kind goes on as the kind. Nothing with a colon in it ever reaches
      the archive.
      WHY IT MATTERS: a word the archive does not have yet is MINTED by the
      upload, and it was minted `general` whatever category was picked on the
      pill — the kind had nowhere to travel. The dropdown was decoration.
      `general` STAYS BARE, which is what every other reader of this string
      assumes: `splitCategoryTag` returns it for an unprefixed word and
      `hasArtist` tests the prefix. */
  function sentWord(pill) {
    if (!pill.dataset.own) return pill.getAttribute('data-tag') || '';
    const name = (pill.querySelector('.tag-content')?.textContent ?? '').trim();
    if (!name) return '';
    /*  OFF `data-tag` AND NOT THE CLASS. The category dropdown writes both,
        and `tag-pill` itself would match a class-name read for `tag-<kind>`.
        A pill from the autocomplete carries its kind in a mark rather than
        here — and does not need to, because a word the autocomplete offered
        is a word the archive already has and will never be minted. */
    const [kind] = splitCategoryTag(pill.getAttribute('data-tag') || '');
    return kind && kind !== 'general' ? `${kind}:${name}` : name;
  }

  function splitDisplayTags(container) {
    const out = { source: [], own: [] };
    container.querySelectorAll('.tag-pill:not(.ref)').forEach((pill) => {
      const t = sentWord(pill);
      if (t) (pill.dataset.own ? out.own : out.source).push(t);
    });
    return out;
  }

  function getCurrentTagsFromDisplay(container) {
    /* `:not(.ref)` — a reference pill is the archive talking, not a tag this
       panel is holding, and it has no `data-tag` to give. Without this the
       save would carry a `null` for each one. */
    const tagPills = container.querySelectorAll('.tag-pill:not(.ref)');
    return Array.from(tagPills).map(pill => pill.getAttribute('data-tag'));
  }

  /**
   * Add a new tag pill to the display.
   *
   * @param {string} tag - tag string (with optional category prefix)
   * @param {HTMLElement} container - the .tag-display element
   * @param {Function} onDeleteTag - callback when pill is deleted
   * @param {Function} onCategoryChange - callback when category is changed
   * @param {Object} [options]
   * @param {boolean} [options.prepend=false] - insert at top of container
   *        instead of bottom. Used by the redesigned overlay so new
   *        tags appear at the top of the scrollable tag list.
   * @param {Object} [options.mark] - the same shape `renderTagPills` takes
   *        per tag, and for the same reason: a tag chosen from the
   *        autocomplete knows the archive's name for itself, and with
   *        nowhere to put it the pill drew its slug instead.
   */
  /*  AND IT IS THE HAND-ADDED DOOR. `renderTagPills` draws what the page
      said; everything that arrives here was typed or picked in the panel, so
      the pill is stamped and `splitDisplayTags` sends it as a taglet rather
      than as one of the site's own words. */
  function addTag(tag, container, onDeleteTag, onCategoryChange, options = {}) {
    const currentTags = getCurrentTagsFromDisplay(container);
    if (currentTags.includes(tag)) return;

    const pill = buildPill(tag, onDeleteTag, onCategoryChange, options.mark ?? null);
    //  The stamp `splitDisplayTags` reads. Set here and nowhere else, which
    //  is what makes it mean "this came in through the panel".
    pill.dataset.own = '1';

    if (options.prepend) {
      container.insertBefore(pill, container.firstChild);
    } else {
      container.appendChild(pill);
    }
  }

  /**
   * Remove a tag from the display.
   */


  return {
    initTagPills,
    renderTagPills,
    buildRefPill,
    getCurrentTagsFromDisplay,
    splitDisplayTags,
    sentWord,
    addTag,
    showCategoryDropdown,
    getCurrentCategory,
    getTagName
  };
})();
