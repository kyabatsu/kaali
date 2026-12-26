/**
 * TagSaver injected styles
 *
 * Rewrite of the overlay design system. Highlights:
 *
 * - All CSS variables (--primary, --bg-card-rgb, --glass-bg, etc.) are scoped
 *   to .tag-saver-extension-overlay so they do not leak into host page CSS.
 *   The :root scope used previously could collide with vars on heavily-styled
 *   pages.
 * - rgba(var(--name-rgb), alpha) is used in place of color-mix(in srgb, ...).
 *   Firefox falls back to opaque on color-mix in some versions; the rgba form
 *   is universally supported.
 * - Each backdrop-filter has a -webkit-backdrop-filter sibling for Safari.
 * - Selectors are qualified with .tag-saver-extension-overlay (compound,
 *   specificity 0,2,0) to win the cascade against host page rules.
 *
 * Module exports both a getAllStyles() (used at overlay init) and the
 * individual style strings (so other modules like TagPills can inject just
 * the slice they need).
 *
 *  ============================================================
 *  IMAGE-SELECTOR + TOAST: keep your existing strings.
 *  Search for the "PRESERVED FROM YOUR EXISTING styles.js" markers below
 *  and paste your old imageSelectorStyles / toastStyles content into the
 *  template literals. Those subsystems weren't redesigned in this pass.
 *  ============================================================
 */

window.TagSaver = window.TagSaver || {};
window.TagSaver.UI = window.TagSaver.UI || {};

window.TagSaver.UI.Styles = (function() {

  /* ---------------------------------------------------------------
   *  Helpers
   * ------------------------------------------------------------- */

  function injectStyles(css) {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    return style;
  }



  /* ---------------------------------------------------------------
   *  CSS variables — scoped to the overlay root so they don't leak.
   *  Light defaults, dark overrides via html.dark (theme.js).
   * ------------------------------------------------------------- */

  const variableStyles = `
    .tag-saver-extension-overlay {
      --primary: #64748b;
      --primary-rgb: 100, 116, 139;
      --primary-hover: #475569;
      --primary-light: #e2e8f0;
      --primary-glow: rgba(100, 116, 139, 0.3);

      --text-primary: #334155;
      --text-secondary: #64748b;
      --text-muted: #94a3b8;

      --border: #e2e8f0;
      --border-rgb: 226, 232, 240;
      --border-strong: #cbd5e1;

      --bg-card: #ffffff;
      --bg-card-rgb: 255, 255, 255;
      --bg-section: #f8fafc;
      --bg-section-rgb: 248, 250, 252;
      --glass-bg: rgba(255, 255, 255, 0.2);

      --color-success: #22c55e;
      --color-warning: #f59e0b;
      --color-danger: #ef4444;

      --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.04);
      --shadow-md: 0 2px 4px rgba(0, 0, 0, 0.06);
      --shadow-lg: 0 4px 8px rgba(0, 0, 0, 0.08);

      --radius-sm: 6px;
      --radius-md: 8px;
      --radius-lg: 12px;
      --transition: 0.2s ease;

      --heat-color: rgba(255, 255, 255, 0.6);
      --heat-color-soft: rgba(255, 255, 255, 0.15);

      --tag-artist:    rgba(255, 117, 117, 0.9);
      --tag-character: rgba(121, 187, 255, 0.9);
      --tag-copyright: rgba(179, 136, 255, 0.9);
      --tag-general:   rgba(153, 153, 153, 0.9);
      --tag-meta:      rgba(251, 192, 45, 0.9);
    }

    html.dark .tag-saver-extension-overlay {
      --primary: #94a3b8;
      --primary-rgb: 148, 163, 184;
      --primary-hover: #cbd5e1;
      --primary-light: #334155;
      --primary-glow: rgba(148, 163, 184, 0.25);

      --text-primary: #e2e8f0;
      --text-secondary: #94a3b8;
      --text-muted: #64748b;

      --border: #334155;
      --border-rgb: 51, 65, 85;
      --border-strong: #475569;

      --bg-card: #1e293b;
      --bg-card-rgb: 30, 41, 59;
      --bg-section: #1e293b;
      --bg-section-rgb: 30, 41, 59;
      --glass-bg: rgba(30, 30, 30, 0.2);

      --color-success: #4ade80;
      --color-warning: #fbbf24;
      --color-danger: #f87171;

      --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.2);
      --shadow-md: 0 2px 4px rgba(0, 0, 0, 0.25);
      --shadow-lg: 0 4px 8px rgba(0, 0, 0, 0.3);

      --heat-color: rgba(0, 0, 0, 0.35);
      --heat-color-soft: rgba(0, 0, 0, 0.1);
    }
  `;

  /* ---------------------------------------------------------------
   *  Form element reset (Firefox UA stylesheet differs from Chromium
   *  on inputs/buttons — line-height, focus ring, appearance).
   * ------------------------------------------------------------- */

  const resetStyles = `
    .tag-saver-extension-overlay button,
    .tag-saver-extension-overlay input,
    .tag-saver-extension-overlay select,
    .tag-saver-extension-overlay textarea {
      font: inherit;
      line-height: 1.2;
      -webkit-appearance: none;
      -moz-appearance: none;
      appearance: none;
      border: 0;
      background: none;
      color: inherit;
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    .tag-saver-extension-overlay button { cursor: pointer; }
    .tag-saver-extension-overlay input::-moz-focus-inner { border: 0; padding: 0; }
    .tag-saver-extension-overlay * { box-sizing: border-box; }
  `;

  /* ---------------------------------------------------------------
   *  Overlay backdrop, layout, image card, content panel, inner
   * ------------------------------------------------------------- */

  const overlayStyles = `
    @keyframes ts-overlay-fade-in {
      from { opacity: 0; }
      to   { opacity: 1; }
    }

    .tag-saver-extension-overlay {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.35);
      z-index: 999990;
      display: flex;
      align-items: center;
      font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      color: var(--text-primary);
      animation: ts-overlay-fade-in 0.1s ease-out;
    }

    .tag-saver-extension-overlay .overlay-layout {
      display: flex;
      align-items: center;
      gap: 16px;
      justify-content: flex-end;
      width: 100%;
      padding-right: 120px;
    }

    .tag-saver-extension-overlay .image-card {
      position: relative;
      flex: 0 0 auto;
      min-width: 200px;
      max-width: 480px;
      max-height: 600px;
      background: var(--glass-bg);
      backdrop-filter: blur(40px) saturate(220%);
      -webkit-backdrop-filter: blur(40px) saturate(220%);
      border: 1px solid rgba(var(--border-rgb), 0.35);
      border-radius: var(--radius-lg);
      padding: 6px;
      box-shadow:
        0 14px 44px rgba(0, 0, 0, 0.28),
        0 4px 12px rgba(0, 0, 0, 0.14),
        inset 0 1px 0 rgba(255, 255, 255, 0.16);
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      transform: translateX(-20px);
      transition: opacity 0.3s ease-out, transform 0.3s ease-out;
    }
    .tag-saver-extension-overlay .image-card.ready {
      opacity: 1;
      transform: translateX(0);
    }
    /* ONE RULE FOR THE WORD, rather than one per element that remembered to
       ask. This was three specific rules -- the image card, the duplicate
       banner, the archive note -- so .hidden worked wherever somebody had
       written it and silently did nothing anywhere else. The sweep's progress
       bar is how that turned up: it wore the class and drew a grey line
       across the panel at rest. The three specific rules are left alone;
       they now agree with this one instead of being the only ones. */
    .tag-saver-extension-overlay .hidden {
      /* !important BECAUSE IT IS A UTILITY AND THEY ALL ARE. Every layout
         rule in this file is .overlay .block .thing, which is one class more
         specific than .overlay .hidden -- so the plain version loses to the
         rule it is trying to override, element by element, and the three
         places it was written out by hand are the three places somebody hit
         that and worked around it. The sweep's banner is how it turned up:
         it wore the class and drew anyway, because .sweep .deaf says flex.
         A utility that loses to layout is not a utility. */
      display: none !important;
    }
    .tag-saver-extension-overlay .image-card.hidden {
      display: none;
    }
    .tag-saver-extension-overlay .image-card img {
      display: block;
      width: auto;
      height: auto;
      max-width: 100%;
      max-height: 360px;
      object-fit: contain;
      border-radius: var(--radius-md);
      position: relative;
      z-index: 1;
    }

    .tag-saver-extension-overlay .overlay-content {
      position: relative;
      flex: 0 0 310px;
      max-height: 90vh;
      background: var(--glass-bg);
      backdrop-filter: blur(40px) saturate(220%);
      -webkit-backdrop-filter: blur(40px) saturate(220%);
      border: none;
      border-radius: var(--radius-lg);
      box-shadow:
        0 14px 44px rgba(0, 0, 0, 0.28),
        0 4px 12px rgba(0, 0, 0, 0.14),
        inset 0 1px 0 rgba(255, 255, 255, 0.16);
      overflow: visible;
      display: flex;
      flex-direction: column;
    }
    .tag-saver-extension-overlay .overlay-inner {
      position: relative;
      z-index: 1;
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      overflow-y: auto;
      min-height: 0;
    }
  `;

  /* ---------------------------------------------------------------
   *  Duplicate warning — floating glass card above the panel.
   *  Inset 5px from each side of the panel; bottom: calc(100% + 10px)
   *  positions it above the panel's top edge.
   * ------------------------------------------------------------- */

  const duplicateWarningStyles = `
    .tag-saver-extension-overlay .duplicate-warning {
      position: absolute;
      left: 5px;
      right: 5px;
      bottom: calc(100% + 10px);
      margin-bottom: 0;
      z-index: 2;
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 8px 14px;
      background: rgba(var(--bg-card-rgb), 0.7);
      backdrop-filter: blur(12px) saturate(150%);
      -webkit-backdrop-filter: blur(12px) saturate(150%);
      border: none;
      border-radius: 18px;
      box-shadow:
        0 4px 16px rgba(0, 0, 0, 0.10),
        inset 0 1px 0 rgba(255, 255, 255, 0.12);
      font-size: 12px;
    }
    html.dark .tag-saver-extension-overlay .duplicate-warning {
      background: rgba(var(--bg-card-rgb), 0.2);
    }
    .tag-saver-extension-overlay .duplicate-warning.hidden {
      display: none;
    }
    .tag-saver-extension-overlay .duplicate-warning .icon {
      flex-shrink: 0;
      width: 20px;
      height: 20px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--color-warning);
    }
    /*  THE SAME CARD WITHOUT THE ALARM. A twin inside the pool you are
        saving to is a fact about where you are, not a problem, so it
        keeps the glass and the position and loses the amber. */
    .tag-saver-extension-overlay .duplicate-warning.is-info .icon {
      color: var(--text-muted);
    }
    .tag-saver-extension-overlay .duplicate-warning.is-info .body strong {
      color: var(--text-secondary);
      font-weight: 500;
    }
    .tag-saver-extension-overlay .duplicate-warning .icon svg {
      width: 18px;
      height: 18px;
    }
    .tag-saver-extension-overlay .duplicate-warning .body {
      flex: 1;
      line-height: 1.3;
      min-width: 0;
    }
    .tag-saver-extension-overlay .duplicate-warning .body strong {
      color: var(--text-primary);
      display: block;
      font-weight: 600;
      font-size: 12px;
    }
    .tag-saver-extension-overlay .duplicate-warning .body .meta {
      color: var(--text-secondary);
      font-size: 11px;
    }
    .tag-saver-extension-overlay .duplicate-warning .meta code {
      font-family: 'JetBrains Mono', ui-monospace, monospace;
      font-size: 11px;
      color: var(--text-primary);
      background: rgba(var(--bg-section-rgb), 0.6);
      padding: 1px 5px;
      border-radius: 4px;
    }
  `;

  /* ---------------------------------------------------------------
   *  Pool block — header (title + memory buttons + Generate),
   *  fields (Pool ID + Index inputs).
   * ------------------------------------------------------------- */

  const poolStyles = `
    .tag-saver-extension-overlay .pool-block {
      background: rgba(var(--bg-section-rgb), 0.6);
      border: none;
      border-radius: var(--radius-md);
      padding: 10px 12px;
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
    }
    .tag-saver-extension-overlay .pool-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 10px;
    }
    .tag-saver-extension-overlay .pool-buttons {
      display: flex;
      gap: 4px;
      align-items: center;
    }
    .tag-saver-extension-overlay .pool-action-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: rgba(var(--primary-rgb), 0.12);
      border: none;
      color: var(--text-secondary);
      padding: 5px;
      border-radius: var(--radius-sm);
      cursor: pointer;
      transition: all var(--transition);
    }
    .tag-saver-extension-overlay .pool-action-btn:hover {
      background: rgba(var(--primary-rgb), 0.25);
      color: var(--text-primary);
      transform: translateY(-1px);
    }
    .tag-saver-extension-overlay .pool-action-btn:active {
      transform: translateY(0);
    }
    .tag-saver-extension-overlay .pool-action-btn svg {
      width: 14px;
      height: 14px;
    }
    /* UNDER SAVE, ACROSS THE PANEL. The text button is 35px of padding
       either side of a word, which is right for Save in a row and wraps
       three words onto three lines. This is a sentence, so it gets a line.
       The ROW is what hides, not the button: a hidden button in a flex row
       still leaves the gap it was sitting in. */
    .tag-saver-extension-overlay .handoff-row { display: block; margin: -2px 0 10px; }
    .tag-saver-extension-overlay .handoff-row[hidden] { display: none; }
    .tag-saver-extension-overlay .handoff-btn {
      width: 100%;
      white-space: nowrap;
      padding: 7px 10px;
      font-size: 11px;
      font-weight: 600;
      font-family: inherit;
    }
    .tag-saver-extension-overlay .pool-action-btn-text {
      padding: 4px 35px;
      font-size: 11px;
      font-weight: 600;
      font-family: inherit;
      color: white;
      background: var(--primary);
      border: 1px solid var(--primary);
      position: relative;
      overflow: hidden;
    }
    html.dark .tag-saver-extension-overlay .pool-action-btn-text {
      color: var(--bg-card);
    }
    .tag-saver-extension-overlay .pool-action-btn-text:hover {
      background: var(--primary);
      color: white;
      transform: scale(1.04);
      box-shadow:
        inset 0 0 0 1px var(--heat-color),
        inset 0 0 6px 2px var(--heat-color-soft);
      border-color: var(--heat-color);
    }
    html.dark .tag-saver-extension-overlay .pool-action-btn-text:hover {
      color: var(--bg-card);
    }
    /* FOUR CELLS IN A 310px PANEL, and the widths are the argument.
       Pool ID held 1fr — about 150px — to show an eight-character id,
       while minting was a 38px square. So the id field keeps 1fr and simply
       stops being the only thing in the row: the slack it gives up goes to a
       paste button and to a mint button wide enough to say what it does.
       THE ROOM COMES FROM Index, 70px to 44px. It holds three digits at
       most, and populateNextPoolIndex usually fills it for you.
       1fr AND auto RATHER THAN FOUR FIXED WIDTHS: at this width four
       fixed cells overflow the moment a font or a zoom level disagrees, where
       this way the id field absorbs whatever is left and nothing can. */
    .tag-saver-extension-overlay .pool-fields {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 44px 30px auto;
      gap: 6px;
      align-items: end;
    }
    /*  The square one: a glyph and nothing else. */
    .tag-saver-extension-overlay .pool-btn-sq {
      width: 30px;
      height: 30px;
      padding: 0;
      flex-shrink: 0;
      box-sizing: border-box;
    }
    /*  And the one that now has a word in it, with a min-width so that the
        generate handler swapping its label for an ellipsis mid-flight does not
        make the whole row jump — see the finally block in createOverlay. */
    .tag-saver-extension-overlay .pool-btn-mint {
      height: 30px;
      min-width: 74px;
      padding: 0 9px;
      gap: 5px;
      font-family: inherit;
      font-size: 11px;
      font-weight: 600;
      box-sizing: border-box;
    }
    /*  THE TITLE, ABOVE THE ROW RATHER THAN IN IT. NO BACKTICKS IN THIS
        FILE: every rule here lives inside one template literal, so a
        backtick in a comment ENDS it — and what follows still parses as
        valid JavaScript, which is why a syntax check says nothing and the
        stylesheet simply stops existing. Class names go in quotes.
        '.pool-fields' is a
        four-column grid and a field dropped between Pool ID and Index would
        land in the 44px one; spanning the whole track and sitting FIRST
        means that when it is hidden — which is every Gallery save — the row
        below is laid out exactly as it was before this existed. */
    .tag-saver-extension-overlay .pool-field-wide {
      grid-column: 1 / -1;
    }
    .tag-saver-extension-overlay .pool-field[hidden] {
      display: none;
    }
    .tag-saver-extension-overlay .pool-field {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }
    .tag-saver-extension-overlay .pool-field label {
      font-size: 10px;
      font-weight: 500;
      color: var(--text-muted);
      text-transform: uppercase;
      letter-spacing: 0.4px;
    }
    /*  30px, WHICH IS WHAT THE BUTTONS ARE. The inputs came out 28.4px from
        padding and line-height, and the row aligns bottoms, so the buttons
        stood 1.6px taller than the fields. That was already true of the mint
        square and nobody minded it at the far end of the row; with a paste
        button now directly beside Index it is two edges that do not line up
        in the middle of the panel. A rendered measurement caught it, which no
        reading of the numbers was going to. */
    .tag-saver-extension-overlay .pool-field input {
      width: 100%;
      height: 30px;
      box-sizing: border-box;
      padding: 7px 10px;
      background: var(--bg-card);
      border: none;
      border-radius: var(--radius-sm);
      font-family: inherit;
      font-size: 12px;
      color: var(--text-primary);
      outline: none;
      min-width: 0;
      transition: border-color var(--transition);
    }
    .tag-saver-extension-overlay .pool-field input:focus {
      border-color: var(--primary);
    }
    .tag-saver-extension-overlay .pool-field input::placeholder {
      color: var(--text-muted);
    }
    .tag-saver-extension-overlay input[type="number"] {
      -moz-appearance: textfield;
      appearance: textfield;
    }
    .tag-saver-extension-overlay input[type="number"]::-webkit-inner-spin-button,
    .tag-saver-extension-overlay input[type="number"]::-webkit-outer-spin-button {
      -webkit-appearance: none;
      margin: 0;
    }
  `;

  /* ---------------------------------------------------------------
   *  Tag input + autocomplete dropdown
   * ------------------------------------------------------------- */

  const autocompleteStyles = `
    .tag-saver-extension-overlay .tag-input-block {
      position: relative;
    }
    .tag-saver-extension-overlay .tag-input-block > input {
      width: 100%;
      padding: 10px 14px;
      background: var(--bg-card);
      border: none;
      border-radius: var(--radius-md);
      font-family: inherit;
      font-size: 13px;
      color: var(--text-primary);
      outline: none;
      transition: border-color var(--transition);
    }
    .tag-saver-extension-overlay .tag-input-block > input:focus {
      border-color: var(--primary);
    }
    .tag-saver-extension-overlay .tag-input-block > input::placeholder {
      color: var(--text-muted);
    }

    /* ── REVERSE SEARCH, IN THE FIELD'S RIGHT END ─────────────────────────
       Absolute and not a flex sibling: the block is 290px, and a row would
       have taken 76 of them off a field whose placeholder is a sentence.
       The space these sit in is space the field was already not using.
       The has-rev class is what pays for them: the padding is applied only
       there are icons to keep the text off, since a video with no poster
       gets no strip and would otherwise carry a dead right margin. */
    .tag-saver-extension-overlay .tag-input-block.has-rev > input {
      padding-right: 82px;
    }
    .tag-saver-extension-overlay .rev-search {
      position: absolute;
      top: 50%;
      right: 6px;
      transform: translateY(-50%);
      display: flex;
      align-items: center;
      gap: 2px;
      z-index: 2;
    }
    .tag-saver-extension-overlay .rev-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      border-radius: var(--radius-sm);
      color: var(--text-muted);
      cursor: pointer;
      text-decoration: none;
      transition: color var(--transition), background-color var(--transition);
    }
    .tag-saver-extension-overlay .rev-btn:hover {
      color: var(--text-primary);
      background: rgba(var(--primary-rgb), 0.14);
    }
    .tag-saver-extension-overlay .rev-btn svg {
      width: 14px;
      height: 14px;
      display: block;
    }

    .tag-saver-extension-overlay .autocomplete-dropdown {
      position: absolute;
      top: calc(100% + 4px);
      left: 0;
      right: 0;
      max-height: 200px;
      overflow-y: auto;
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      box-shadow: var(--shadow-lg);
      z-index: 10;
      display: none;
    }
    .tag-saver-extension-overlay .autocomplete-dropdown.show {
      display: block;
    }
    .tag-saver-extension-overlay .autocomplete-item {
      /* The extra two on the left are the bar's three, less the one the row
         had spare: the name starts clear of it rather than on it. */
      padding: 8px 12px 8px 14px;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 8px;
      font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo,
                   Consolas, monospace;
      font-size: 12px;
      color: var(--text-primary);
      /* THE KIND IS A LIT LEFT EDGE, which is the archive's own device for
         exactly this row: .up-ac-row in index.html carries
         inset 3px 0 0 var(--tl), and the review queue's current row carries
         the same three pixels. One design language across the two surfaces is
         what S8 asks for, and a wash of my own would have been a second
         answer to a question this project had already answered.
         A TRIPLE AND NOT A COLOUR, because the bar and the fill are one hue
         at two strengths, and rgba(var(--x-rgb), a) is how this file composes
         that — see its header for why color-mix is not available here. */
      --kc: 153, 153, 153;
      box-shadow: inset 3px 0 0 rgb(var(--kc));
      transition: background-color 0.1s ease;
    }
    .tag-saver-extension-overlay .autocomplete-item[data-kind="artist"]    { --kc: 255, 117, 117; }
    .tag-saver-extension-overlay .autocomplete-item[data-kind="character"] { --kc: 121, 187, 255; }
    .tag-saver-extension-overlay .autocomplete-item[data-kind="copyright"] { --kc: 179, 136, 255; }
    .tag-saver-extension-overlay .autocomplete-item[data-kind="meta"]      { --kc: 251, 192, 45; }
    /* GENERAL IS GREY RATHER THAN ABSENT, which is the opposite of what the
       wash wanted. A bar is a column the eye runs down, so a row without one
       is a gap in that column — where a row without a wash was simply a row. */
    .tag-saver-extension-overlay .autocomplete-item[data-kind="general"]   { --kc: 153, 153, 153; }

    /* AND THE ROW FILLS WITH ITS OWN COLOUR rather than with one highlight
       for all of them. The moment somebody is choosing is the moment the kind
       matters most, and a single grey wash over a blue row would be two
       answers to "what is this". flatfox fills at 26% here; so does this. */
    .tag-saver-extension-overlay .autocomplete-item:hover {
      background-color: rgba(var(--kc), 0.16);
    }

    .tag-saver-extension-overlay .autocomplete-item.selected {
      background-color: rgba(var(--kc), 0.26);
      color: var(--text-primary);
    }
    .tag-saver-extension-overlay .autocomplete-item.selected .name {
      color: var(--text-primary);
    }
    /* A NAME WIDER THAN THE PANEL. "Awawanon (Phase Community)" is, at this
       size, and a dropdown that scrolls sideways is one nobody reads. */
    .tag-saver-extension-overlay .autocomplete-item .name {
      font-weight: 500;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    /* THE WORD IS STILL THERE, just not drawn. A colour carries no text, so a
       reader that cannot see it would be told nothing at all — and the
       keyboard path reads the kind off the data-kind attribute rather than
       out of this, so hiding it costs nothing. */
    .tag-saver-extension-overlay .autocomplete-category {
      position: absolute;
      width: 1px;
      height: 1px;
      margin: -1px;
      padding: 0;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
      border: 0;
    }
  `;

  /* ---------------------------------------------------------------
   *  Tag pills + scrollable display.
   *  TagPills module also imports tagStyles separately for the
   *  category dropdown, which is rendered as a body-attached element
   *  outside the overlay. The dropdown selectors below are therefore
   *  NOT scoped to .tag-saver-extension-overlay.
   * ------------------------------------------------------------- */

  const tagStyles = `
    .tag-saver-extension-overlay .tag-display-wrapper {
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-height: 0;
    }
    .tag-saver-extension-overlay .tag-display-label {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11px;
      font-weight: 600;
      color: var(--text-secondary);
      text-transform: uppercase;
      letter-spacing: 0.6px;
    }
    .tag-saver-extension-overlay .tag-display-label > span:first-child {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .tag-saver-extension-overlay .tag-display-label > span:first-child::before {
      content: '';
      width: 2px;
      height: 12px;
      background: var(--primary);
      border-radius: 1px;
    }
    /*  THE SHELF ROW, between the label and the right-hand group. It takes
        the slack so space-between keeps the count where it was; the letters
        are placeholders and the box is sized for an icon, not for text. */
    .tag-saver-extension-overlay .shelf-row {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      margin-left: 8px;
      margin-right: auto;
    }
    .tag-saver-extension-overlay .shelf-btn {
      width: 18px;
      height: 18px;
      padding: 0;
      display: grid;
      place-items: center;
      font: 600 10px/1 inherit;
      letter-spacing: 0;
      border-radius: 5px;
      cursor: pointer;
      color: var(--text-secondary);
      background: transparent;
      border: 1px solid var(--border, rgba(255,255,255,0.14));
      transition: color .12s ease, background .12s ease, border-color .12s ease;
    }
    .tag-saver-extension-overlay .shelf-btn:hover {
      color: var(--text-primary);
      border-color: var(--primary);
    }
    .tag-saver-extension-overlay .shelf-btn.is-on {
      color: #fff;
      background: var(--primary);
      border-color: var(--primary);
    }
    /*  The paste button and the count, held together so space-between keeps
        them as one block on the right rather than spreading three children
        across the row. */
    .tag-saver-extension-overlay .tag-display-label .tag-label-acts {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    /*  Shorter than the pool row's square: this one sits against a 10px pill
        in a label row, and a 30px box beside it reads as a button that has
        wandered in from somewhere else. */
    .tag-saver-extension-overlay .tag-display-label .pool-btn-sq {
      width: 22px;
      height: 22px;
    }
    .tag-saver-extension-overlay .tag-display-label .count {
      background: var(--primary-light);
      color: var(--primary);
      padding: 2px 7px;
      border-radius: 8px;
      font-size: 10px;
      font-weight: 600;
    }
    .tag-saver-extension-overlay .tag-display {
      /* 108 AND NOT 80. Two rows of pills rather than one and a half, which
         is what this area usually holds — and the archive's answer arrives
         into it, so the box that was already the tightest thing in the panel
         is the one that gained content. */
      min-height: 108px;
      max-height: 220px;
      overflow-y: auto;
      padding: 5px;
      margin-bottom: 0;
      background: rgba(var(--bg-section-rgb), 0.5);
      border: none;
      border-radius: var(--radius-md);
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-content: flex-start;
    }
    .tag-saver-extension-overlay .tag-display::-webkit-scrollbar {
      width: 6px;
    }
    .tag-saver-extension-overlay .tag-display::-webkit-scrollbar-track {
      background: transparent;
    }
    .tag-saver-extension-overlay .tag-display::-webkit-scrollbar-thumb {
      background: var(--border-strong);
      border-radius: 3px;
    }

    /* Tag pills — must work inside the overlay AND elsewhere
       (batch upload page, etc.) so these are NOT scoped. */
    .tag-pill {
      display: inline-flex;
      align-items: center;
      /* MONOSPACE, which is flatfox's convention for a tag and now this
         panel's too: the same word has to be recognisable on both surfaces,
         and they are about to be used in one gesture. The archive's own face
         is first and will not be there on somebody else's page, so the stack
         below it is the one that actually renders. */
      font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo,
                   Consolas, monospace;
      padding: 4px 8px;
      border-radius: 4px;
      font-size: 12px;
      /* 500, because mono at 400 reads thin on a saturated fill: the letter
         edges have nothing to thicken against where a tint let the colour
         bleed into them. The archive's own pill carries the same weight. */
      font-weight: 500;
      white-space: nowrap;
      color: white;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.15);
      cursor: default;
      /* The veil below is positioned against this, and clipped by it so the
         ✕ cannot ride out past the rounded corner it sits in. */
      position: relative;
      overflow: hidden;
      transition: transform 0.1s ease;
    }
    .tag-pill:hover { transform: translateY(-1px); }
    .tag-artist    { background: rgba(255, 117, 117, 0.9); }
    .tag-character { background: rgba(121, 187, 255, 0.9); }
    .tag-copyright { background: rgba(179, 136, 255, 0.9); }
    .tag-general   { background: rgba(153, 153, 153, 0.9); }
    .tag-meta      { background: rgba(251, 192, 45, 0.9); }
    .tag-content { cursor: pointer; user-select: none; }
    .tag-content:hover { opacity: 0.85; }
    /* ── THE ✕ IS PAINTED ON THE PILL, NOT QUEUED BESIDE IT ──────────────
       It was a 6px left margin and a glyph, in flow — so every pill in the
       list was six pixels and a button wider for a control nobody was
       pointing at, which is a wall of delete buttons on a row of forty.
       Absolutely positioned, it costs nothing at rest and the pill's box is
       its name and its padding in every state.
       RED THE MOMENT IT ARRIVES rather than only under the pointer: the veil
       does one thing, and saying so on sight means nobody has to hunt for
       which part of it is the button. #ff6b6b is the archive's own colour of
       removal, which makes this the same sentence on both surfaces.
       NO POINTER AT REST, so the pill's own click — the category dropdown —
       still works across its full width. The veil takes the pointer only once
       it is visible, and that is the same moment.
       NEVER MORE THAN HALF THE PILL, which is a guarantee rather than a
       taste: the pill's centre sits at half its width, so a veil wider than
       that covers the spot anybody aims at to open the dropdown and turns it
       into remove. A flat 24px veil on a 40px pill starts at 16 and swallows
       the centre; 40% cannot. */
    .tag-delete {
      position: absolute;
      top: 0;
      right: 0;
      bottom: 0;
      width: min(24px, 40%);
      display: grid;
      place-items: center;
      line-height: 0;
      cursor: pointer;
      color: rgba(255, 255, 255, 0.82);
      background: linear-gradient(90deg, transparent,
                                  rgba(255, 107, 107, 0.86) 38%);
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.12s ease, background 0.12s ease, color 0.12s ease;
    }
    .tag-pill:hover .tag-delete { opacity: 1; pointer-events: auto; }
    /* A DRAWN ✕ AND NOT THE CHARACTER: a glyph's weight and size are the
       font's business and move when the font does, and this panel renders
       over whatever fonts somebody else's page brought. Two lines are two
       lines. It follows the veil down on a narrow pill, or a 15px ✕ in a 14px
       veil bleeds out over the name it is meant to sit beside. */
    .tag-delete svg {
      width: min(15px, 62%);
      height: auto;
      aspect-ratio: 1;
      display: block;
      transition: transform 0.12s ease;
    }
    /* AND IT ANSWERS THE POINTER ITSELF. The veil already says "remove"; this
       says "this press, now" — the red flat and solid, the glyph white and a
       touch larger. */
    .tag-delete:hover {
      color: #fff;
      background: linear-gradient(90deg, rgba(255, 107, 107, 0.55),
                                  rgba(255, 107, 107, 1) 23%);
    }
    .tag-delete:hover svg { transform: scale(1.18); }
    /* WHICH TAG AM I ABOUT TO LOSE — the question a row of forty raises, and
       the one a remove button on its own does not answer. :has() rather
       than a sibling combinator, because the ✕ is written after the name and
       ~ only looks forward. */
    .tag-pill:has(.tag-delete:hover) .tag-content { text-decoration: line-through; }

    /* Category dropdown is body-attached (outside overlay), so unscoped. */
    .tag-category-dropdown {
      background: white;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15);
      padding: 4px;
      min-width: 160px;
      z-index: 999999999;
    }
    html.dark .tag-category-dropdown {
      background: #1e293b;
      border-color: #334155;
    }
    /* A FONT OF ITS OWN, AND THIS IS A FIX RATHER THAN A FINISH. This
       dropdown is body-attached and unscoped on purpose — the comment above
       says so — but it never named a face, so it inherited the HOST PAGE'S.
       On X that is X's, which is why a picker opened from a monospace panel
       came up in something else entirely. */
    .tag-category-option {
      padding: 7px 10px;
      border-radius: 4px;
      font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo,
                   Consolas, monospace;
      font-size: 12px;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 8px;
      color: #334155;
      /* THE ROW IS THE SWATCH. A 10px square beside a word was the kind said
         twice — and here, unlike the autocomplete, the kind IS what is being
         read, so the tint carries it at full strength rather than faintly. */
      background-color: var(--kt, transparent);
      transition: background-color 0.1s ease;
    }
    .tag-category-option[data-kind="general"]   { --kt: rgba(153, 153, 153, 0.26); }
    .tag-category-option[data-kind="artist"]    { --kt: rgba(255, 117, 117, 0.30); }
    .tag-category-option[data-kind="character"] { --kt: rgba(121, 187, 255, 0.30); }
    .tag-category-option[data-kind="copyright"] { --kt: rgba(179, 136, 255, 0.30); }
    .tag-category-option[data-kind="meta"]      { --kt: rgba(251, 192, 45, 0.30); }
    html.dark .tag-category-option { color: #e2e8f0; }
    /* Layered, for the reason the autocomplete's is: a hover that replaced
       the background would hide the one thing the row is for. */
    .tag-category-option:hover {
      background-image: linear-gradient(rgba(0, 0, 0, 0.07), rgba(0, 0, 0, 0.07));
    }
    html.dark .tag-category-option:hover {
      background-image: linear-gradient(rgba(255, 255, 255, 0.11),
                                        rgba(255, 255, 255, 0.11));
    }
    /* THE ONE IT ALREADY IS. The selected class was being set on the element
       and there was no rule for it anywhere — the tick was the whole of it,
       at the far end of the row from where the eye starts. */
    .tag-category-option.selected {
      box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.35);
      font-weight: 600;
    }
    .tag-category-option .selected-mark {
      margin-left: auto;
      font-size: 11px;
      opacity: 0.8;
    }
  `;

  /* ---------------------------------------------------------------
   *  Media placeholder — shown briefly inside .image-card while
   *  Hash.extractVideoFirstFrame is computing for video/gif.
   * ------------------------------------------------------------- */

  const mediaPlaceholderStyles = `
    .tag-saver-extension-overlay .media-placeholder {
      width: 100%;
      min-height: 240px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding: 24px;
      background: rgba(var(--bg-section-rgb), 0.4);
      border-radius: var(--radius-md);
      color: var(--text-secondary);
      font-size: 12px;
    }
    .tag-saver-extension-overlay .media-placeholder svg {
      width: 36px;
      height: 36px;
      opacity: 0.7;
    }
    .tag-saver-extension-overlay .media-placeholder .label {
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.6px;
      font-size: 10px;
    }
  `;

  /* ===============================================================
   *  PRESERVED FROM YOUR EXISTING styles.js
   *  These two strings drive UI that wasn't redesigned in this pass.
   *  Open your old styles.js, copy the contents of imageSelectorStyles
   *  and toastStyles into the template literals below. The variable
   *  names below are the same as before so callers keep working.
   * ============================================================= */

  const imageSelectorStyles = `
    .ts-selectable-image {
      position: relative;
      cursor: pointer;
    }
    
    .ts-selectable-image:hover::after {
      content: "";
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      bottom: 0;
      border: 3px solid #4285f4;
      background-color: rgba(66, 133, 244, 0.2);
      z-index: 9999;
      pointer-events: none;
    }
    
    .ts-selectable-image:hover::before {
      content: "Click to select";
      position: absolute;
      top: 10px;
      left: 10px;
      background-color: rgba(0, 0, 0, 0.7);
      color: white;
      padding: 5px 10px;
      border-radius: 4px;
      font-size: 12px;
      z-index: 10000;
      pointer-events: none;
    }
    
    .ts-selected-image {
      border: 3px solid #0f9d58 !important;
    }
    
    .ts-selected-image::after {
      border-color: #0f9d58 !important;
      background-color: rgba(15, 157, 88, 0.2) !important;
    }
    
    .ts-selected-image::before {
      content: "✓ Selected" !important;
      background-color: rgba(15, 157, 88, 0.8) !important;
    }
    
    .ts-selection-toolbar {
      position: fixed;
      bottom: 70px;
      right: 20px;
      background-color: rgba(33, 33, 33, 0.9);
      color: white;
      border-radius: 8px;
      padding: 10px 15px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
      z-index: 999999;
      display: flex;
      align-items: center;
      gap: 10px;
      transition: opacity 0.3s ease;
      opacity: 0;
    }
    
    .ts-selection-toolbar.active {
      opacity: 1;
    }
    
    .ts-toolbar-button {
      background-color: #4285f4;
      color: white;
      border: none;
      border-radius: 4px;
      padding: 5px 10px;
      font-size: 12px;
      cursor: pointer;
      transition: background-color 0.2s ease;
    }
    
    .ts-toolbar-button:hover {
      background-color: #5c9aff;
    }
    
    .ts-toolbar-button.cancel {
      background-color: transparent;
      border: 1px solid rgba(255, 255, 255, 0.3);
    }
    
    .ts-toolbar-button.cancel:hover {
      background-color: rgba(255, 255, 255, 0.1);
    }
    
    .ts-thumbnail {
      width: 40px;
      height: 40px;
      border-radius: 4px;
      object-fit: cover;
      border: 1px solid rgba(255, 255, 255, 0.2);
    }
  `;

  const toastStyles = `
    .ts-toast {
      position: fixed;
      bottom: 20px;
      right: 20px;
      background: rgba(40, 167, 69, 0.9);
      color: white;
      padding: 12px 20px;
      border-radius: 8px;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
      z-index: 9999999999;
      font-size: 14px;
      animation: ts-slideIn 0.3s ease-out;
      opacity: 1;
      transition: opacity 0.2s ease-out;
    }
    
    .ts-toast.error {
      background: rgba(220, 53, 69, 0.9);
    }

    .ts-toast.warning {
      background: rgba(255, 152, 0, 0.9); /* Orange for warnings */
      border-left: 4px solid #ff9800;
    }
    
    @keyframes ts-slideIn {
      from { transform: translateX(100%); opacity: 0; }
      to { transform: translateX(0); opacity: 1; }
    }
  `;

  /* ---------------------------------------------------------------
   *  Combined output for content.js's one-shot inject at startup.
   * ------------------------------------------------------------- */

  /* ══ WHAT THE ARCHIVE KNOWS ════════════════════════════════════════════
   *
   * Three marks and one note. Everything here is about PROVENANCE — which
   * dictionary answered for a word — and none of it colours anything new:
   * the category colours already carry the kind, and these change only the
   * certainty.
   */
  /* == THE CONTROLS THE BRIDGE ADDED ====================================
     Two of them, in one slice because they arrived together and are the same
     kind of thing: a panel control that exists because the archive on the
     other end can answer a question kaali could not. */
  const bridgeStyles = `
  /* -- WHERE THIS IS GOING, IN THE LABEL'S SLOT -------------------------
     The pool header said IMAGE POOL, which the two fields under it already
     say: POOL ID and INDEX are not ambiguous. So the slot carries the
     destination instead and cycles on click.
     CYCLING RATHER THAN A SEGMENTED CONTROL: a segment costs a whole row at
     310px and gets worse with every destination added, while a cycle costs
     nothing and a third one is an entry in a list. The trade is that the
     alternatives are not visible until pressed, which is the right way round
     for a control that is set once and then left alone.
     IT KEEPS THE LABEL'S TYPOGRAPHY -- uppercase, letterspaced, the 2px bar
     -- so the header gains no new shape. The bar takes the destination's own
     colour, which is the only thing that moves when it changes.
     IT READS AS PRESSABLE AT REST. The first draft only admitted to being a
     button on hover, which is fine for a control somebody already knows about
     and useless for one nobody has met. A faint fill, a hairline, and the
     cycle glyph drawn all the time at low opacity rather than appearing --
     still quiet, because it sits in a label's slot and must not out-shout
     Save beside it. */
  .tag-saver-extension-overlay .dest {
    padding: 3px 8px 3px 7px; cursor: pointer;
    background: rgba(var(--bg-card-rgb), 0.5);
    border: 1px solid rgba(var(--border-rgb), 0.55);
    border-radius: 999px;
    font: inherit; font-size: 11px; font-weight: 600; letter-spacing: 0.6px;
    text-transform: uppercase; color: var(--text-secondary);
    display: flex; align-items: center; gap: 6px;
    transition: color 0.12s ease, background 0.12s ease, border-color 0.12s ease;
  }
  .tag-saver-extension-overlay .dest::before {
    content: ''; width: 2px; height: 12px; border-radius: 1px;
    background: var(--dest-tone, var(--primary));
    transition: background 0.12s ease;
  }
  .tag-saver-extension-overlay .dest:hover {
    color: var(--text-primary);
    background: rgba(var(--bg-card-rgb), 0.85);
    border-color: rgba(var(--border-rgb), 0.9);
  }
  .tag-saver-extension-overlay .dest:active { transform: scale(0.97); }
  .tag-saver-extension-overlay .dest::after {
    content: '\\21BB'; font-size: 11px; opacity: 0.45;
    transition: opacity 0.12s ease, transform 0.2s ease;
  }
  .tag-saver-extension-overlay .dest:hover::after { opacity: 0.9; transform: rotate(90deg); }
  .tag-saver-extension-overlay .dest[data-dest="gallery"] { --dest-tone: rgba(121, 187, 255, 0.9); }
  .tag-saver-extension-overlay .dest[data-dest="snippet"] { --dest-tone: rgba(251, 192, 45, 0.9); }

  /* -- AND WHO MADE IT, offered where the handle would have been --------
     THE PILL IS THE TRIGGER AND THE ROW DOCKS UNDER THE TAG INPUT, which is a
     correction rather than a preference. The row was inside the tag list, and
     that list is a scroll box -- max-height 220px with overflow-y auto,
     inside an overlay-inner that scrolls too -- so a picker opening in there
     is clipped by two ancestors and the suggestions could not be seen at all.
     Under the input it is full width, its dropdown lands where this panel's
     other dropdown already lands, and it sits beside the field you would have
     typed in anyway. The pill stays in the list wearing .asking, so what the
     row is about is still visible.
     NO CLOSE BUTTON. There is no default and no commitment -- type nothing
     and clicking away is declining, which needs no button and no
     explanation. It does not take the focus either, so an ignored offer
     costs nothing. */
  .tag-saver-extension-overlay .origin-row {
    display: flex; align-items: center; gap: 6px;
    width: 100%; margin: 4px 0; padding: 4px 6px 4px 9px;
    border-radius: 999px;
    background: rgba(var(--bg-card-rgb), 0.55);
    border: 1px dashed rgba(255, 117, 117, 0.75);
  }
  .tag-saver-extension-overlay .origin-row .who {
    flex: none; max-width: 40%; overflow: hidden; text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.74rem; font-weight: 600; color: rgba(255, 117, 117, 1);
  }
  .tag-saver-extension-overlay .origin-row input {
    flex: 1 1 auto; min-width: 0; padding: 3px 7px; border-radius: 999px;
    background: rgba(var(--bg-card-rgb), 0.9);
    border: 1px solid rgba(var(--border-rgb), 0.45);
    color: var(--text-primary); font: inherit; font-size: 0.74rem;
  }
  .tag-saver-extension-overlay .origin-row input::placeholder { color: var(--text-secondary); }
  .tag-saver-extension-overlay .origin-row input:focus {
    outline: none; border-color: rgba(255, 117, 117, 0.8);
  }
  .tag-saver-extension-overlay .origin-row .ok {
    flex: none; width: 22px; height: 22px; display: grid; place-items: center;
    border: 0; border-radius: 50%; cursor: pointer;
    background: rgba(255, 117, 117, 0.2); color: rgba(255, 117, 117, 1);
  }
  .tag-saver-extension-overlay .origin-row .ok:hover { background: rgba(255, 117, 117, 0.34); }
  .tag-saver-extension-overlay .origin-row .ok svg { width: 13px; height: 13px; }
  /* While the archive is being written to: the row stays readable, and the
     tick cannot be pressed twice into two mappings. */
  .tag-saver-extension-overlay .origin-row.busy { opacity: 0.6; pointer-events: none; }

  /* -- AND IT AUTOCOMPLETES, because a typo here is a second artist ------
     An alias points at a tag, so a name typed one character off does not
     fail -- it MINTS a near-duplicate and points the handle at it, and the
     archive then holds two artists for one person with no way to tell from
     either row which is which. The picker is what stops that: the vocabulary
     answers first and minting is the last option rather than the only one.
     THE EXISTING DROPDOWN, to the class name, because .autocomplete-item
     already sits under the tag input two rows up and a second list of the
     same kind with its own look would read as a second system.
     THE MINT ROW IS ALWAYS LAST AND NEVER FIRST, so Enter on a typo lands on
     a real artist rather than on a new one. */
  .tag-saver-extension-overlay .origin-wrap { position: relative; width: 100%; }
  .tag-saver-extension-overlay .origin-wrap .autocomplete-dropdown { top: calc(100% + 2px); }
  /*  ITS BAR IS ITS OWN COLOUR TOO. The row offers to mint an ARTIST and
      already says so in artist red, so leaving the edge at the default grey
      would have been the one row whose two halves disagreed. The border-top
      stays: with the rules between rows gone it is now the only thing
      separating "pick one of these" from "or make a new one", which is a
      line worth drawing. */
  .tag-saver-extension-overlay .autocomplete-item.mint-row {
    --kc: 255, 117, 117;
    color: rgba(255, 117, 117, 1); font-weight: 600;
    border-top: 1px solid var(--border);
  }
  /*  WHAT A NAME IS ALREADY ON, which is how two similar rows are told apart:
      the one with nine hundred pictures is the one.
      A CLASS OF ITS OWN, AND THAT IS A REPAIR. It wore the class
      autocomplete-category, which the tag dropdown uses for its KIND, so when
      the kind was taken off the screen this went with it, silently. Two
      different facts should never have been one class. */
  .tag-saver-extension-overlay .ac-uses {
    margin-left: auto; flex: none;
    font-size: 10px; color: var(--text-secondary); opacity: 0.85;
  }
  .tag-saver-extension-overlay .autocomplete-item.mint-row .what {
    font-weight: 400; opacity: 0.75; font-size: 11px;
  }

  /* The resting state of the offer: a dashed artist pill that says what
     pressing it does.
     FULL OPACITY, UNLIKE THE .unknown IT IS BUILT ON. That one is dimmed
     because it is a word nobody has answered and there is nothing to be done
     about it here; this one IS the thing to do, and at 75% it read fainter
     than the dead keys beside it. */
  .tag-saver-extension-overlay .tag-pill.offer-origin {
    cursor: pointer; opacity: 1; font-weight: 600;
    color: rgba(255, 117, 117, 1);
    border-color: rgba(255, 117, 117, 0.75);
    box-shadow: none;
  }
  .tag-saver-extension-overlay .tag-pill.offer-origin:hover {
    background: rgba(255, 117, 117, 0.12);
  }
  .tag-saver-extension-overlay .tag-pill.offer-origin .tag-content::after {
    content: ' + origin'; opacity: 0.7; font-size: 0.9em;
  }
  /* The trigger while its row is open: still there, so the row has a visible
     subject, and plainly spent so it is not pressed twice. */
  .tag-saver-extension-overlay .tag-pill.asking {
    background: rgba(255, 117, 117, 0.16); border-style: solid;
    border-color: rgba(255, 117, 117, 0.55); color: rgba(255, 117, 117, 1);
    opacity: 1; font-weight: 600; cursor: default;
  }
`;

  /* == EVERY OPEN TAB, IN ONE PANEL ======================================
     Narrower than the save overlay on purpose: it holds a sentence, two
     switches and a button, and giving it the panel's full width would make
     it look like it was about to show pictures. */
  const sweepStyles = `
  .tag-saver-extension-overlay .sweep {
    width: 300px; display: flex; flex-direction: column; gap: 12px;
  }
  /* ── the contact sheet ────────────────────────────────────
     '.sheet' rides '.sweep', so everything below is only what a grid of
     files needs that a count of tabs did not. */
  /*  THE ONLY PANEL WITH NO PICTURE BESIDE IT. 310px is the width of the
      column that sits next to a preview; a grid of files has the whole
      window, and at the old width three thumbnails were postage stamps.
      On the element rather than behind ':has', which is newer than some of
      the browsers this runs in. */
  .tag-saver-extension-overlay .overlay-content.is-sheet { flex: 0 0 430px; }
  /*  AND THE CONTENT FILLS IT. '.sweep' is 300px wide — a number chosen for
      the 310px panel it was written in — so riding it put every row of this
      one in a 300px column against a 430px panel, with the rest of the
      width standing empty down the right. Everything else about '.sweep' is
      worth inheriting; its width is the one thing that was never general. */
  .tag-saver-extension-overlay .sheet { width: auto; }
  .tag-saver-extension-overlay .sheet-who {
    display: flex; flex-direction: column; gap: 2px; margin-bottom: 8px;
    min-width: 0;
  }
  .tag-saver-extension-overlay .sheet-who b {
    font-size: 13px; color: var(--text-primary);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .tag-saver-extension-overlay .sheet-who span {
    font-size: 11px; color: var(--text-muted);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .tag-saver-extension-overlay .sheet-bar {
    display: flex; align-items: center; gap: 8px; margin-bottom: 7px;
  }
  .tag-saver-extension-overlay .sheet-count {
    flex: 1; font-size: 11px; color: var(--text-muted);
  }
  /*  All / None wear 'pool-action-btn pool-action-btn-text', the same
      buttons the single panel's header uses, so the two windows do not have
      two ideas of what a small button looks like. The rule that sized them
      here is gone with the class. */
  /*  THE COLUMNS FOLLOW THE COUNT. Three files side by side read as three
      files; thirty of them at that size is a column with no end in sight. */
  .tag-saver-extension-overlay .sheet-grid {
    display: grid; gap: 6px; margin-bottom: 10px;
    max-height: 46vh; overflow-y: auto;
  }
  .tag-saver-extension-overlay .sheet-grid[data-many="few"]  { grid-template-columns: repeat(2, 1fr); }
  .tag-saver-extension-overlay .sheet-grid[data-many="some"] { grid-template-columns: repeat(3, 1fr); }
  .tag-saver-extension-overlay .sheet-grid[data-many="lots"] { grid-template-columns: repeat(5, 1fr); }
  .tag-saver-extension-overlay .sheet-tile {
    position: relative; display: block; padding: 0; border: none;
    border-radius: var(--radius-sm); overflow: hidden; cursor: pointer;
    aspect-ratio: 1 / 1; background: var(--bg-card);
    /*  THE RING IS INSET, so picking one does not move the row by two
        pixels — a grid that shifts under the pointer is a grid you
        mis-click. */
    box-shadow: inset 0 0 0 2px transparent;
    transition: box-shadow 120ms ease, opacity 120ms ease;
    opacity: 0.45;
  }
  /*  THE RING IS A LAYER OVER THE PICTURE, not the tile's own shadow. An
      inset shadow paints under the children, and the thumbnail is an <img>
      at 100% x 100% of the tile — so the ring was there in the rules and
      has never once been on screen. Measured: the pixel at a picked tile's
      edge was the thumbnail's own colour. */
  .tag-saver-extension-overlay .sheet-tile::after {
    content: ''; position: absolute; inset: 0; pointer-events: none;
    border-radius: inherit; box-shadow: inset 0 0 0 2px transparent;
    transition: box-shadow 120ms ease;
  }
  .tag-saver-extension-overlay .sheet-tile.is-on { opacity: 1; }
  .tag-saver-extension-overlay .sheet-tile.is-on::after {
    box-shadow: inset 0 0 0 2px var(--accent, #ff6fae);
  }
  .tag-saver-extension-overlay .sheet-tile img {
    width: 100%; height: 100%; object-fit: cover; display: block;
  }
  .tag-saver-extension-overlay .sheet-tick {
    position: absolute; top: 4px; right: 4px;
    width: 16px; height: 16px; border-radius: 50%;
    display: grid; place-items: center;
    background: rgba(0, 0, 0, 0.55); color: #fff; opacity: 0;
  }
  .tag-saver-extension-overlay .sheet-tile.is-on .sheet-tick { opacity: 1; }
  /*  ALREADY ON THE SERVER. Greyed and ticked in the affirmative colour, so a
      partial save reads at a glance as "these went, these did not" instead of
      as a panel you have to close and redo. */
  .tag-saver-extension-overlay .sheet-tile.is-done { opacity: 1; cursor: default; }
  .tag-saver-extension-overlay .sheet-tile.is-done::after { box-shadow: none; }
  .tag-saver-extension-overlay .sheet-tile.is-done:active { cursor: default; }
  /*  THE PICTURE FADES, NOT THE TILE. Dimming the whole button took the
      tick down with it, and a grey tick on a grey square is just another
      unpicked tile — the one thing this state must not look like. */
  .tag-saver-extension-overlay .sheet-tile.is-done img {
    opacity: 0.22; filter: grayscale(1);
  }
  .tag-saver-extension-overlay .sheet-tile.is-done .sheet-tick {
    opacity: 1; background: var(--color-success, #22c55e);
  }
  .tag-saver-extension-overlay .sheet-tick svg { width: 11px; height: 11px; }
  /*  THE PLACE IN THE SEQUENCE, drawn only while there is a sequence — the
      grid wears 'is-ordered' with the switch. A number on every tile when
      the order means nothing is a number people try to change. */
  .tag-saver-extension-overlay .sheet-no {
    position: absolute; left: 4px; bottom: 4px; min-width: 16px; height: 16px;
    padding: 0 4px; border-radius: 8px; display: none; place-items: center;
    background: rgba(0, 0, 0, 0.6); color: #fff;
    font-family: var(--font-mono, monospace); font-size: 10px; line-height: 16px;
  }
  .tag-saver-extension-overlay .sheet-grid.is-ordered .sheet-no { display: grid; }
  /*  BEING DRAGGED, and where it would land. The lift is opacity rather
      than a transform: a tile that grows under the pointer changes what is
      beneath it mid-drag. */
  .tag-saver-extension-overlay .sheet-tile.is-drag { opacity: 0.3; }
  .tag-saver-extension-overlay .sheet-tile.is-over::after {
    box-shadow: inset 0 0 0 2px var(--text-primary);
  }
  .tag-saver-extension-overlay .sheet-tile { cursor: grab; }
  .tag-saver-extension-overlay .sheet-tile:active { cursor: grabbing; }
  /*  THE PICTURE AT ITS OWN SHAPE. The tile is a square crop, which is the
      right thing for a grid and the wrong thing for deciding whether you
      want a tall picture — the top and the feet are exactly what the crop
      takes. Same image the tile already holds, so there is nothing to
      fetch; only the box around it is new. */
  /*  NO '.tag-saver-extension-overlay' IN FRONT OF THESE, and that is not
      an oversight. The preview hangs off <body> rather than off the panel,
      because the panel carries a transform for its open animation and a
      transformed ancestor makes 'position: fixed' resolve against THAT box
      instead of the window — the archive's own popover has the same note.
      So it is outside the panel, the panel's scoped variables do not reach
      it, and the three it needs are copied onto it as inline custom
      properties when it is built. Its own class is namespaced instead. */
  .tag-saver-sheet-peek {
    position: fixed; z-index: 2147483646; padding: 6px; border-radius: 10px;
    background: var(--peek-bg, #1b1720);
    border: 1px solid var(--peek-line, rgba(255,255,255,0.12));
    box-shadow: 0 14px 40px rgba(0, 0, 0, 0.5); pointer-events: none;
    display: flex; flex-direction: column; gap: 5px; max-width: 360px;
  }
  .tag-saver-sheet-peek img {
    /*  THE BOX RULES THE WIDTH, because it is set from the room beside the
        panel; a second cap here would fight it in a narrow window. */
    display: block; max-width: 100%; max-height: 70vh;
    width: auto; height: auto; border-radius: 6px;
  }
  .tag-saver-sheet-peek span {
    font-family: inherit; font-size: 10px; color: var(--peek-ink, #9b93a6);
    text-align: center; overflow: hidden; text-overflow: ellipsis;
    white-space: nowrap;
  }
  /*  The tag row sits between the grid and the switch; the single panel's
      own rules draw it, and this is only the air around it. */
  /*  SHORTER HERE. 108px is two rows of pills, sized for the panel where
      the archive's answer lands in this box beside one picture. The sheet
      carries the post's shared words — usually one or two — above a grid
      that wants the room, so a third of the panel standing empty is the
      grid's height given away. It still grows. */
  .tag-saver-extension-overlay .sheet .tag-display { min-height: 52px; }
  .tag-saver-extension-overlay .sheet .tag-display-wrapper { margin-bottom: 7px; }
  .tag-saver-extension-overlay .sheet .tag-input-block { margin-bottom: 9px; }

  .tag-saver-extension-overlay .sweep .count {
    font-size: 1.45rem; font-weight: 700; color: var(--text-primary);
    line-height: 1.1;
  }
  .tag-saver-extension-overlay .sweep .count span {
    font-size: 0.78rem; font-weight: 500; color: var(--text-secondary);
    display: block; margin-top: 4px;
  }
  /* WHERE THEY CAME FROM, as the sites rather than the tabs. Fourteen titles
     is a list; four site names is a sentence you can check at a glance. */
  .tag-saver-extension-overlay .sweep .sites {
    display: flex; flex-wrap: wrap; gap: 5px;
  }
  .tag-saver-extension-overlay .sweep .site {
    font-size: 0.7rem; padding: 2px 7px; border-radius: 999px;
    background: rgba(var(--bg-card-rgb), 0.75);
    border: 1px solid rgba(var(--border-rgb), 0.5);
    color: var(--text-secondary);
  }
  .tag-saver-extension-overlay .sweep .site b {
    color: var(--text-primary); font-weight: 600;
  }
  /* THE TABS THAT COULD NOT ANSWER. A warning rather than a note: these are
     pictures that will be missed, and missing them silently is what the old
     sweep did. It borrows the duplicate banner's shape, like the archive note
     does, because it is the same kind of message. */
  .tag-saver-extension-overlay .sweep .deaf {
    display: flex; gap: 8px; align-items: flex-start;
    padding: 8px 10px; border-radius: var(--radius-md);
    background: rgba(255, 117, 117, 0.1);
    border: 1px solid rgba(255, 117, 117, 0.3);
    font-size: 0.74rem; color: var(--text-secondary); line-height: 1.35;
  }
  .tag-saver-extension-overlay .sweep .deaf button {
    flex: none; align-self: center; cursor: pointer;
    font: inherit; font-size: 0.72rem; font-weight: 600;
    padding: 4px 9px; border-radius: 999px;
    background: rgba(255, 117, 117, 0.2); color: rgba(255, 117, 117, 1);
    border: 1px solid rgba(255, 117, 117, 0.4);
  }
  .tag-saver-extension-overlay .sweep .deaf button:hover {
    background: rgba(255, 117, 117, 0.32);
  }
  .tag-saver-extension-overlay .sweep .switches {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
  }
  /* The pool switch. Off by default, because a row of open tabs is as often
     four artists as it is four pages of one thing. */
  .tag-saver-extension-overlay .sweep .pool-switch {
    display: flex; align-items: center; gap: 7px; cursor: pointer;
    font-size: 0.76rem; color: var(--text-secondary); user-select: none;
  }
  .tag-saver-extension-overlay .sweep .pool-switch .box {
    width: 16px; height: 16px; border-radius: 4px; flex: none;
    border: 1px solid rgba(var(--border-rgb), 0.8);
    background: rgba(var(--bg-card-rgb), 0.8);
    display: grid; place-items: center;
    transition: background 0.12s ease, border-color 0.12s ease;
  }
  .tag-saver-extension-overlay .sweep .pool-switch.on .box {
    background: var(--primary); border-color: var(--primary);
  }
  .tag-saver-extension-overlay .sweep .pool-switch.on { color: var(--text-primary); }
  .tag-saver-extension-overlay .sweep .pool-switch .box svg {
    width: 11px; height: 11px; opacity: 0; color: #fff;
  }
  .tag-saver-extension-overlay .sweep .pool-switch.on .box svg { opacity: 1; }
  .tag-saver-extension-overlay .sweep .go {
    width: 100%; height: 38px; cursor: pointer;
    border: 0; border-radius: var(--radius-sm);
    background: var(--primary); color: #fff;
    font: inherit; font-size: 0.86rem; font-weight: 600;
  }
  .tag-saver-extension-overlay .sweep .go:disabled { opacity: 0.55; cursor: default; }
  /* WHILE IT RUNS, and afterwards. One line that changes rather than a log:
     what matters mid-sweep is which one it is on, and at the end how many
     landed. The detail of a failure goes on its own line under it. */
  .tag-saver-extension-overlay .sweep .say {
    font-size: 0.74rem; color: var(--text-secondary); line-height: 1.4;
    min-height: 1.4em;
  }
  .tag-saver-extension-overlay .sweep .say b { color: var(--text-primary); }
  .tag-saver-extension-overlay .sweep .bar {
    height: 3px; border-radius: 2px; overflow: hidden;
    background: rgba(var(--border-rgb), 0.5);
  }
  .tag-saver-extension-overlay .sweep .bar i {
    display: block; height: 100%; width: 0%;
    background: var(--primary); transition: width 0.2s ease;
  }
  .tag-saver-extension-overlay .sweep .fails {
    font-size: 0.72rem; color: rgba(255, 117, 117, 1);
    line-height: 1.4; max-height: 90px; overflow-y: auto;
  }
`;

  /* == SAVES THAT DID NOT GO THROUGH ====================================
     A LIST, unlike the sweep, and for the opposite reason: a sweep is tabs
     you chose by having them open, so a count answers it. A queue is things
     that went wrong while you were not looking, and the questions it raises
     are which one and what happened — both per row. */
  const outboxStyles = `
  .tag-saver-extension-overlay .obx {
    width: 330px; display: flex; flex-direction: column; gap: 10px;
  }
  .tag-saver-extension-overlay .obx .head {
    display: flex; align-items: baseline; justify-content: space-between; gap: 8px;
  }
  .tag-saver-extension-overlay .obx .head b {
    font-size: 1.1rem; color: var(--text-primary);
  }
  .tag-saver-extension-overlay .obx .head button {
    font: inherit; font-size: 0.72rem; font-weight: 600; cursor: pointer;
    padding: 3px 9px; border-radius: 999px;
    background: rgba(var(--bg-card-rgb), 0.8); color: var(--text-secondary);
    border: 1px solid rgba(var(--border-rgb), 0.6);
  }
  .tag-saver-extension-overlay .obx .head button:hover { color: var(--text-primary); }
  .tag-saver-extension-overlay .obx .head button:disabled { opacity: 0.5; cursor: default; }
  .tag-saver-extension-overlay .obx .rows {
    display: flex; flex-direction: column; gap: 7px;
    max-height: 320px; overflow-y: auto;
  }
  .tag-saver-extension-overlay .obx .row {
    padding: 8px 10px; border-radius: var(--radius-md);
    background: rgba(var(--bg-card-rgb), 0.6);
    border: 1px solid rgba(var(--border-rgb), 0.5);
    display: flex; flex-direction: column; gap: 5px;
  }
  .tag-saver-extension-overlay .obx .row.busy { opacity: 0.55; pointer-events: none; }
  .tag-saver-extension-overlay .obx .row.went {
    border-color: rgba(129, 199, 132, 0.6);
    background: rgba(129, 199, 132, 0.1);
  }
  .tag-saver-extension-overlay .obx .what {
    font-size: 0.78rem; font-weight: 600; color: var(--text-primary);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  /* WHY IT DID NOT GO, in the archive's own words. The row exists because
     something went wrong and hiding what behind a tooltip would make the
     queue a list of identical failures. */
  .tag-saver-extension-overlay .obx .why {
    font-size: 0.7rem; color: rgba(255, 117, 117, 1); line-height: 1.35;
  }
  .tag-saver-extension-overlay .obx .meta {
    font-size: 0.68rem; color: var(--text-secondary);
  }
  .tag-saver-extension-overlay .obx .acts { display: flex; gap: 5px; margin-top: 2px; }
  .tag-saver-extension-overlay .obx .acts button {
    font: inherit; font-size: 0.7rem; font-weight: 600; cursor: pointer;
    padding: 3px 9px; border-radius: 999px;
    background: rgba(var(--bg-card-rgb), 0.9); color: var(--text-secondary);
    border: 1px solid rgba(var(--border-rgb), 0.55);
  }
  .tag-saver-extension-overlay .obx .acts button:hover { color: var(--text-primary); }
  .tag-saver-extension-overlay .obx .acts .go {
    background: var(--primary); border-color: var(--primary); color: #fff;
  }
  .tag-saver-extension-overlay .obx .acts .drop { margin-left: auto; }
  .tag-saver-extension-overlay .obx .acts .drop:hover {
    color: rgba(255, 117, 117, 1); border-color: rgba(255, 117, 117, 0.5);
  }
  .tag-saver-extension-overlay .obx .empty {
    font-size: 0.78rem; color: var(--text-secondary); padding: 6px 0;
  }
`;

  const archiveStyles = `
    /* ── THE NOTE, when the archive could not answer at all ──────────────
       Borrows the duplicate banner's shape on purpose: same kind of message,
       one line, appears and disappears, and a second banner style in a 310px
       column would read as a second system. */
    .tag-saver-extension-overlay .archive-note {
      display: flex;
      gap: 8px;
      align-items: flex-start;
      padding: 8px 10px;
      border-radius: var(--radius-md);
      background: rgba(var(--bg-card-rgb), 0.55);
      border: 1px solid rgba(var(--border-rgb), 0.35);
      font-size: 0.74rem;
      line-height: 1.35;
      color: var(--text-secondary);
    }
    .tag-saver-extension-overlay .archive-note.hidden { display: none; }
    .tag-saver-extension-overlay .archive-note .dot {
      flex: none;
      width: 6px;
      height: 6px;
      margin-top: 5px;
      border-radius: 50%;
      background: var(--text-secondary);
    }
    .tag-saver-extension-overlay .archive-note.is-warn { color: #ffb4a8; }
    .tag-saver-extension-overlay .archive-note.is-warn .dot { background: #ff8d8d; }

    /* ── A PILL'S OWN SHAPE CARRIES WHERE IT CAME FROM ───────────────────
         filled            a fact: you typed it, or the page carried it, or
                           this site's own dictionary mapped it
         hollow, bordered  the SHARED dictionary mapped it. The word is known
                           but not under this site, which is the one state
                           somebody might want to act on
         dashed, grey      asked and unmapped. On a content key that means it
                           will park and hold the row out of the gallery
                           until a person answers it, which is worth looking
                           dubious about
       A dot inside the pill was the first draft and cost 10px of a 310px row
       apiece for the same information. */
    .tag-saver-extension-overlay .tag-pill.via-shared {
      background: transparent;
      box-shadow: inset 0 0 0 1.5px currentColor;
    }
    .tag-saver-extension-overlay .tag-pill.via-shared.tag-artist    { color: rgba(255, 117, 117, 1); }
    .tag-saver-extension-overlay .tag-pill.via-shared.tag-character { color: rgba(121, 187, 255, 1); }
    .tag-saver-extension-overlay .tag-pill.via-shared.tag-copyright { color: rgba(179, 136, 255, 1); }
    .tag-saver-extension-overlay .tag-pill.via-shared.tag-general   { color: rgba(185, 185, 185, 1); }
    .tag-saver-extension-overlay .tag-pill.via-shared.tag-meta      { color: rgba(251, 192, 45, 1); }
    .tag-saver-extension-overlay .tag-pill.unknown {
      background: transparent;
      border: 1px dashed rgba(var(--border-rgb), 0.9);
      color: var(--text-secondary);
      opacity: 0.75;
    }

    /* ── A PILL THAT IS NOT YOURS TO SEND ────────────────────────────────
       The archive's answer about a HANDLE, which on X is read off the post
       rather than typed: it is worth seeing and it is not a tag this panel
       has any business saving, so it carries no \`data-tag\` and
       \`getCurrentTagsFromDisplay\` skips it. No × for the same reason —
       there is nothing to remove it from. */
    .tag-saver-extension-overlay .tag-pill.ref { cursor: default; }
    .tag-saver-extension-overlay .tag-pill.ref .tag-content { cursor: default; }
    .tag-saver-extension-overlay .tag-pill.ref .tag-delete { display: none; }
  `;

  function getAllStyles() {
    return [
      variableStyles,
      resetStyles,
      overlayStyles,
      duplicateWarningStyles,
      poolStyles,
      autocompleteStyles,
      tagStyles,
      archiveStyles,
      bridgeStyles,
      sweepStyles,
      outboxStyles,
      mediaPlaceholderStyles,
      imageSelectorStyles,
      toastStyles
    ].join('\n');
  }

  return {
    injectStyles,
    getAllStyles,

    // Individual slices (TagPills inject tagStyles directly when the
    // category dropdown is opened outside the overlay).
    variableStyles,
    resetStyles,
    overlayStyles,
    duplicateWarningStyles,
    poolStyles,
    autocompleteStyles,
    tagStyles,
    archiveStyles,
    bridgeStyles,
    sweepStyles,
    outboxStyles,
    mediaPlaceholderStyles,
    imageSelectorStyles,
    toastStyles
  };
})();
