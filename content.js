// Global variables
let currentTags = [];
let currentImageUrl = null;
let currentPageUrl = null;

// What the save is credited to, and what kind of media it is. The
// source is not always the page: on Twitter the address bar says
// /home or /bookmarks while the media belongs to a permalink, and a
// video's own URL is nothing like the poster the page showed us.
let currentSourceUrl = null;
let currentMediaType = 'image';

// The still the page showed for a video. Kept as a hashing fallback:
// a streamed video arrives as a playlist, which no <video> element
// here can decode, and a video with no hash is a video the duplicate
// check cannot see.
let currentPosterUrl = null;

// Set while the media is being worked out — a video lookup is a
// round trip, and a second F2 in that window would open the picker
// on top of the overlay that is about to appear.
let isResolving = false;

// State tracking variables for smart overlay functionality
let overlayActivatedOnce = false;
let isOverlayOpen = false;

// Initialize the extension
function init() {
  // Ensure all namespaces exist
  window.TagSaver = window.TagSaver || {};
  window.TagSaver.UI = window.TagSaver.UI || {};
  window.TagSaver.Extractors = window.TagSaver.Extractors || {};
  window.TagSaver.Hash = window.TagSaver.Hash || {};
  
  /* ── NOTHING IS BUILT HERE ANY MORE ───────────────────────────────────
     This block used to initialise six components on every page you opened,
     and five of those six exist only to inject a stylesheet. Between them
     they put FIVE <style> elements into every document — the full bundle
     twice, because `initOverlay` re-injects all of it under a guard of its
     own, plus three slices the bundle already contained. Fifty kilobytes of
     CSS parsed by every tab, for an overlay most pages never open.
     AND NOT ONE OF THEM NEEDED CALLING. Every module already initialises
     itself at its first real use — `showToast` calls `initToast`,
     `createOverlay` calls `initOverlay`, `renderTagPills` calls
     `initTagPills`, `activateImageSelection` calls `initImageSelector` —
     each behind its own `if (!styleElement)`. So this was a duplicate of
     work that happens anyway, a moment earlier, whether or not it is ever
     wanted. F2 now costs what opening a page used to. */

  /* THE SITE IS ASKED FIRST, AND IT IS A SYNCHRONOUS QUESTION. The settings
     read is a round trip to the extension process and it was made on every
     page load, to decide something that only matters on the handful of sites
     the duplicate watcher runs on. Asking the cheap question first means the
     expensive one is not asked at all on an ordinary page. */
  const currentUrl = window.location.href;
  const supported = !!(window.TagSaver.Extractors
    && window.TagSaver.Extractors.isSupportedSite
    && window.TagSaver.Extractors.isSupportedSite(currentUrl));

  if (supported) {
    browser.storage.local.get('settings').then((result) => {
      const settings = result.settings || {};
      //  Read by startMonitoring for the server warm-up and by nothing else,
      //  which is what makes it safe for this to stay unset elsewhere.
      window.TagSaver.settings = settings;
      if (settings.duplicateDetection !== false && window.TagSaver.UI.HighlightManager) {
        window.TagSaver.UI.HighlightManager.startMonitoring();
      }
    }).catch(error => {
      console.error("Kaali: settings did not load", error);
    });
  }

  /* ── AND A BUTTON ON THE PICTURE ITSELF ─────────────────────────────
     X stopped offering the browser's own menu over a tweet's pictures, and
     right-click goes through `contextMenus` in the background — so on a
     bookmarks scroll there was nothing left but F2, which answers "which
     picture did you mean" with `getActiveMediaElement`: the article nearest
     the viewport centre. Between tall posts, quote tweets and four-up grids
     that is close to a coin flip. The badge deletes the guess, because the
     pointer is the answer.
     STARTED BY CAPABILITY AND NOT BY HOSTNAME, like every other optional
     hook here — a second site is a method on its extractor and nothing
     else. */
  if (supported) {
    const forBadge = window.TagSaver.Extractors.getExtractorForUrl(currentUrl);
    if (window.TagSaver.UI.SaveBadge
        && forBadge && typeof forBadge.saveableMediaAt === 'function') {
      window.TagSaver.UI.SaveBadge.start({
        mediaAt: (node) => forBadge.saveableMediaAt(node),
        onPress: (el) => openSaveForMedia(forBadge, el),
      });
    }
    /* ── AND A BUTTON ON A PROFILE ────────────────────────────────────
       Same bargain as the badge above: a site that can say whose profile
       this is gets the control, and one that cannot never starts one. The
       archive reads profile pictures itself, but X hides adult-flagged
       accounts from anyone signed out — this tab is not. */
    if (window.TagSaver.UI.ArtistBadge
        && forBadge && typeof forBadge.profileAt === 'function') {
      window.TagSaver.UI.ArtistBadge.start({
        profileAt: () => forBadge.profileAt(),
        onPress: (p) => sendArtistPictures(p),
      });
    }
  }

  /* ONE LISTENER, AND IT ASKS ONE THING. The Ctrl+Alt branch here was a
     debugging line that ran on every chord anybody typed on any page — and
     it printed the key, which is the one thing a listener on every page
     should be most careful about printing. */
  document.addEventListener('keydown', (e) => {
    if (e.key === 'F2') handleSmartOverlay();
  });
}

// Namespace shortcuts for better readability
function getNamespaces() {
  return {
    Extractors: window.TagSaver.Extractors,
    UI: window.TagSaver.UI
  };
}

/* ══ WHAT THE ARCHIVE KNOWS ════════════════════════════════════════════
 *
 * ASKED FROM HERE AND ANSWERED BY THE BACKGROUND, because a content script's
 * fetch is bound by this page's CORS — the same reason
 * `twitter-resolve-video` goes the same way.
 *
 * IT NEVER BLOCKS THE OVERLAY. The panel is drawn with whatever came back,
 * and what comes back when the archive is off, unreachable or slow is a
 * `reason` — so the worst case is a panel exactly like yesterday's with one
 * line of explanation at the top. The alternative, waiting, would make F2
 * hang on a machine that may simply not be on.
 */
/** Send a profile's avatar and banner to the archive.
 *
 *  THE BACKGROUND DOES THE WORK for the reason stated above: a content
 *  script's fetch is bound by this page's CORS, and both the CDN and the
 *  archive are other origins.
 *
 *  AN UNMAPPED HANDLE IS AN OFFER, NOT AN ERROR. The archive refuses to mint
 *  an artist from a handle and so does this — but the thing to do next is one
 *  press away in the overlay, so the toast says that rather than just no.
 */
async function sendArtistPictures(p) {
  const Badge = window.TagSaver.UI.ArtistBadge;
  const UI = window.TagSaver.UI;
  Badge.busy(true);
  let r;
  try {
    r = await browser.runtime.sendMessage({
      action: 'flatfox-artist', site: p.site, handle: p.handle,
      avatar: p.avatar, banner: p.banner });
  } catch (err) {
    Badge.busy(false);
    return void UI.Toast.showError(`Could not send it: ${err.message}`, 5000);
  }
  Badge.busy(false);
  if (!r?.ok) {
    if (r?.kind === 'unmapped') {
      return void UI.Toast.showWarning(
        `${r.reason} — press F2 on one of their posts to map it`, 7000);
    }
    return void UI.Toast.showError(r?.reason || 'The archive refused it', 6000);
  }
  /*  WHAT ACTUALLY HAPPENED, not "done": a suggester's change is queued and
      invisible until somebody reviews it, and the archive's own write
      primitive says so every time for the same reason. */
  const what = r.banner ? 'Picture and backdrop' : 'Picture';
  const tail = r.queued ? ' — queued for review' : '';
  UI.Toast.showSuccess(`${what} sent to ${r.tag.name}${tail}`, 4500);
}

async function askArchive(url, tags) {
  try {
    return await browser.runtime.sendMessage({ action: 'flatfox-resolve', url, tags });
  } catch (err) {
    //  The background itself did not answer, which is not the archive's
    //  fault and must not be reported as though it were.
    return { ok: false, kind: 'unreachable', reason: err.message };
  }
}

/*  THE SAVE THIS PAGE WAS REOPENED FOR, if it was. Read once by the overlay
    that follows and then forgotten, so a second F2 on the same page is an
    ordinary save rather than the queued one again. */
let queuedSave = null;

/** Which collection Save puts this in, as the background remembers it.
 *
 *  A FAILURE IS A DEFAULT AND NOT AN ERROR. If the background does not answer,
 *  the chip opens on the Gallery — which is where most of what this extension
 *  is pointed at belongs — rather than the panel refusing to draw over a
 *  preference.
 */
/** Is the contact sheet switched on? Defaults to yes, and to yes again when
 *  the background cannot be reached — the gate that matters is the
 *  extractor's, and a dead message port should not silently change which
 *  panel a keypress opens. */
async function postSheetOn() {
  try {
    const r = await browser.runtime.sendMessage({ action: 'post-sheet-enabled' });
    return r?.on !== false;
  } catch {
    return true;
  }
}

async function askDestination() {
  try {
    const r = await browser.runtime.sendMessage({ action: 'flatfox-destination' });
    return r?.destination === 'snippet' ? 'snippet' : 'gallery';
  } catch {
    return 'gallery';
  }
}

/** Turn the archive's answer into the three things the overlay draws.
 *
 *  THE OVERLAY KNOWS NONE OF THIS VOCABULARY. `via`, `ignored`, `refused`
 *  and `kind` are the archive's words, and a renderer that understood them
 *  would have to change every time they did. What crosses over is a note, a
 *  mark per tag and a list of reference pills.
 *
 *  THE NOTE'S TONE COMES FROM `kind` AND NOT FROM THE SENTENCE. Nothing is
 *  configured and this page is not a site are facts about a setup — quiet.
 *  It did not answer, or it refused, is something going wrong — loud.
 */
function archiveView(answer, shared, tags = []) {
  const marks = {}, refs = [];
  if (!answer) return { note: null, marks, refs };
  if (!answer.ok) {
    const quiet = answer.kind === 'unconfigured' || answer.kind === 'unmapped';
    //  Nothing at all for a page nobody maps: most of the web is not a site
    //  this archive has heard of, and a banner on every one of them would be
    //  a banner nobody reads.
    if (answer.kind === 'unmapped') return { note: null, marks, refs };
    return { note: [quiet ? 'is-info' : 'is-warn', answer.reason], marks, refs };
  }

  /*  `asked` IS THE STRING THAT WAS SENT, which for a key is the tag itself —
      `flatfoxSplitTags` passes keys through untouched — so it is the right
      thing to key the mark on. */
  for (const k of answer.keys || []) {
    if (k.tag) {
      marks[k.asked] = {
        label: k.tag.name,
        kind: k.tag.kind,
        state: k.via && k.via === (shared || 'kaali') ? 'via-shared' : '',
        title: k.via === (shared || 'kaali')
          ? `${k.tag.name} — known to the shared dictionary, not to this site`
          : k.tag.name,
      };
    } else {
      /*  THREE REFUSALS AND ONE SHAPE. Unmapped, ignored and refused all draw
          the same dashed pill, because what a person can do about them here
          is the same: nothing, yet. The archive's own word for it goes in the
          title rather than into a vocabulary this panel would have to keep. */
      marks[k.asked] = {
        state: 'unknown',
        title: k.ignored ? 'the archive has ruled this word means nothing here'
          : k.refused ? `the archive has a mapping for this and will not use it: ${k.refused}`
          : 'the archive does not know this word',
      };
    }
  }

  /*  THE SAME HANDLE, WEARING A TAG. Since the extractor stopped
      canonicalising, the @handle read off a tweet arrives BOTH as the
      `artist:` tag the save routes into the handles list and as the handle
      the archive answered about — so this drew one fact twice: a solid tag
      pill that reads like a tag about to be minted, and the offer beside it.
      THE REFERENCE IS THE ONE THAT GOES, never the tag pill:
      `getCurrentTagsFromDisplay` reads the pills and that list IS the save,
      so dropping the pill would drop the artist from the push. The answer
      moves onto it instead.
      ON THE ARCHIVE'S OWN KEY, lowercased, because that is what it answered
      with and the page may have spelled it any way. A booru sends no handles
      at all, so nothing matches there and an artist stays an ordinary tag —
      which on a booru is what it is. */
  const wearing = (key) => (tags || []).find((t) => {
    const s = String(t ?? '');
    return /^artist:/i.test(s)
      && s.slice(s.indexOf(':') + 1).trim().toLowerCase() === key;
  }) || null;

  /*  A HANDLE HAS NO TAG BEHIND IT on a site where it is read off the post,
      so it becomes a reference pill instead of a mark — unless the page is
      already holding it as a word, in which case that word is marked and no
      reference is drawn. An unmapped one is drawn either way, and is where
      the "save origin" offer attaches. */
  for (const h of answer.handles || []) {
    const onTag = h.key ? wearing(h.key) : null;
    if (h.tag) {
      const said = {
        label: h.tag.name,
        kind: h.tag.kind,
        state: h.via === (shared || 'kaali') ? 'via-shared' : '',
        title: `@${h.key} is ${h.tag.name} in the archive`,
      };
      if (onTag) marks[onTag] = said; else refs.push(said);
    } else if (h.key) {
      /*  AND THIS ONE IS A BUTTON. Every other dead word in this panel is
          something to notice; a handle nobody has mapped is something to FIX,
          in one press, and the fixing is the only reason to draw it at all.
          `offer` CARRIES THE HANDLE AND THE SITE because the row has to say
          who it is about and the write has to be keyed on both — and `label`
          is display text with an @ on the front, which is not either. */
      const ask = {
        kind: 'artist',
        state: 'unknown',
        title: 'the archive does not know this handle — click to tell it',
        offer: { handle: h.key, site: answer.site || null },
      };
      /*  THE PAGE'S OWN SPELLING when the word is on a pill, because that is
          what is in `data-tag` and a pill whose text disagrees with what it
          will save is the thing marks exist to avoid. The `@` stays: it is
          what says this is a handle and not a tag. */
      ask.label = onTag
        ? `@${onTag.slice(onTag.indexOf(':') + 1).trim()}`
        : `@${h.key}`;
      if (onTag) marks[onTag] = ask; else refs.push(ask);
    }
  }
  return { note: null, marks, refs };
}

// Extract tags and images based on the current website
function extractPageContent(hint) {
  const { Extractors } = getNamespaces();
  currentPageUrl = window.location.href;
  const extractedContent = Extractors.extractPageContent(currentPageUrl, {
    imageUrl: currentImageUrl,
    ...(hint || {})
  });
  
  /*  THE TAGS ARE NOT WRITTEN HERE ANY MORE. This set `currentTags` while the
      bundle was still being built — before the defaults were joined on — so
      the panel's own "do we already have some?" was true on every page with
      one hashtag and the bundle's list was never adopted. It also overwrote a
      re-opened save's typed words with the page's.
      The image URL stays: nothing else can fill it, and it is only ever
      written into an empty one. */
  if (!currentImageUrl) {
    currentImageUrl = extractedContent.imageUrl;
  }
  
  console.log("Extracted tags:", extractedContent.tags);
  console.log("Extracted image URL:", currentImageUrl);
  return extractedContent;
}

// Check if the current site is supported for auto-extraction
function checkIfSupportedSite(url) {
  const { Extractors } = getNamespaces();
  return Extractors.isSupportedSite(url);
}

// Handle smart overlay logic
async function handleSmartOverlay() {
  const { UI, Extractors } = getNamespaces();

  const url = window.location.href;
  const extractor = Extractors.getExtractorForUrl(url);
  console.log('[F2]', { url, extractor, kind: extractor?.kind });

  /* ── THE CONTACT SHEET, AND ONLY WHERE IT WAS POINTED ──────────────────
     An extractor opts in by answering `getPostFiles`; today exactly one
     does, and its own `canHandle` says yes only for a post WITH files. The
     setting is the second gate and the reason there is one: this is a new
     surface on one site, and off, F2 here does what F2 does everywhere else
     rather than needing the extension rolled back. */
  if (!isOverlayOpen && typeof extractor?.getPostFiles === 'function') {
    const files = extractor.getPostFiles();
    if (files.length && await postSheetOn()) {
      overlayActivatedOnce = true;
      void showPostSheet(extractor, files);
      return;
    }
  }

  // ---- Image branch (existing logic, unchanged) ----
  const isSupportedSite = checkIfSupportedSite(url);
  let wasOverlayOpen = false;

  if (isOverlayOpen) {
    UI.Overlay.closeOverlay();
    isOverlayOpen = false;
    wasOverlayOpen = true;
    UI.Overlay.hideImagePreview();
  }

  if (isSupportedSite && !overlayActivatedOnce && !wasOverlayOpen) {
    overlayActivatedOnce = true;
    showContentOverlay();
    return;
  }

  overlayActivatedOnce = true;
  startImageSelection();
}

/**
 * Turn whatever was scraped off the page into the thing to save.
 *
 * An extractor that knows how (Twitter) rewrites the media URL — a
 * video poster becomes the actual file — and hands back the permalink
 * the media should be credited to. Extractors without the hook keep
 * the old behaviour: what you see is what gets saved, under the page
 * you saw it on.
 */
async function resolveMediaTarget(rawUrl, hint) {
  const { Extractors } = getNamespaces();
  const extractor = Extractors.getExtractorForUrl(window.location.href);

  if (!extractor || typeof extractor.resolveMedia !== 'function') {
    return { url: rawUrl, source: currentPageUrl };
  }

  try {
    const resolved = await extractor.resolveMedia(rawUrl, hint || {});
    return resolved || { url: rawUrl, source: currentPageUrl };
  } catch (error) {
    console.error('Media resolution failed:', error);
    return { url: rawUrl, source: currentPageUrl };
  }
}

async function showContentOverlay(hint) {
  if (isResolving) return;
  isResolving = true;
  try {
    await buildContentOverlay(hint);
  } finally {
    isResolving = false;
  }
}

/** What this page holds, without drawing anything about it.
 *
 *  EVERYTHING F2 DOES BEFORE THE PANEL EXISTS: the site's extractor, the
 *  video resolution that has to happen while the overlay is still closed so
 *  the preview and the save agree on one URL, and the media type.
 *
 *  LIFTED OUT BECAUSE THE SWEEP ASKS THE SAME QUESTION. A second copy of this
 *  for the batch road would drift the first time a site changed, and the one
 *  that drifted would be the one nobody has open in front of them.
 *
 *  @returns {{supported, tags, imageUrl, sourceUrl, posterUrl, pageUrl,
 *             mediaType, error}} — `error` is a sentence or null.
 */
/* WHAT IS TRUE OF ALMOST EVERYTHING THIS SAVES. On the list the overlay opens
   with rather than added at the far end, so it is visible and one click from
   gone on the saves it does not fit.
   `general:` AND NOT `meta:`, AND IT IS NOT THE TAG'S KIND. The prefix is the
   SOURCE namespace — part of the key the archive looks up, with the kind
   coming from whatever tag the lookup lands on. Two things turn on it. An
   unmapped key parks for review UNLESS the sender marked it `general:`, in
   which case the archive resolves it against the vocabulary instead (its B61);
   and on X and pixiv any prefix is folded to `general` anyway, so `meta:`
   buys nothing there and parks `fanart` on every booru save. */
const DEFAULT_TAGS = ['general:fanart'];

/** The extractor's words plus the defaults, minus any the page already said. */
function withDefaultTags(tags) {
  const out = Array.isArray(tags) ? [...tags] : [];
  //  On the word and not the prefix: a bare `fanart` off a hashtag is the
  //  same word, and two pills reading the same thing is not reassurance.
  const word = (t) => String(t ?? '').split(':').pop().trim().toLowerCase();
  const said = new Set(out.map(word));
  for (const t of DEFAULT_TAGS) if (!said.has(word(t))) out.push(t);
  return out;
}

async function resolvePageBundle(hint, pickedImage = null) {
  const pageUrl = window.location.href;
  const supported = checkIfSupportedSite(pageUrl);

  let extracted = { tags: [], imageUrl: null, mediaType: 'image' };
  if (supported) extracted = extractPageContent(hint);

  //  A picked image wins over the extractor's guess: somebody chose it.
  const want = pickedImage || extracted.imageUrl;
  const resolved = await resolveMediaTarget(want, hint);
  if (resolved.error) {
    return { supported, pageUrl, tags: extracted.tags || [], imageUrl: null,
             sourceUrl: pageUrl, posterUrl: null, mediaType: 'image',
             error: resolved.error };
  }

  const imageUrl = resolved.url || want;
  let mediaType = resolved.mediaType || 'image';
  if (!resolved.mediaType && imageUrl) {
    if (imageUrl.endsWith('.gif') || imageUrl.includes('.gif?')) {
      mediaType = 'gif';
    } else if (/\.(mp4|webm|mov)/i.test(imageUrl)) {
      mediaType = 'video';
    }
  }

  return {
    supported, pageUrl, imageUrl, mediaType, error: null,
    tags: withDefaultTags(extracted.tags),
    sourceUrl: resolved.source || pageUrl,
    posterUrl: resolved.posterUrl || null,
  };
}

async function buildContentOverlay(hint) {
  const { UI } = getNamespaces();

  // Get current page URL
  currentPageUrl = window.location.href;

  const bundle = await resolvePageBundle(hint, currentImageUrl);
  if (bundle.error) {
    UI.Toast.showError(bundle.error, 5000);
    // overlayActivatedOnce is deliberately left set, so the next F2
    // goes to the picker rather than retrying the same guess.
    currentImageUrl = null;
    isOverlayOpen = false;
    return;
  }

  currentImageUrl = bundle.imageUrl;
  currentSourceUrl = bundle.sourceUrl;
  currentPosterUrl = bundle.posterUrl;
  const mediaType = bundle.mediaType;
  currentMediaType = mediaType;

  /*  WHAT THE ROW OPENS WITH, decided once and here. `bundle.tags` is the
      page's words plus the defaults; a QUEUED save is the one list that must
      survive, because those words were chosen already and re-adding a default
      somebody took off would undo that. */
  if (!queuedSave) currentTags = bundle.tags;

  // The overlay previews whatever it is handed, by loading it. A
  // playlist can't be loaded, so it gets the poster and draws that as
  // an image; the save still carries the playlist.
  const streamed = /\.m3u8(\?|#|$)/i.test(currentImageUrl || '') && !!currentPosterUrl;

  /* ASKED HERE, which is after the media is resolved and before anything is
     drawn: the overlay is built once and a second render to add pills would
     be a flash of the wrong answer. The source url rather than the page url,
     because on X the two differ and the handle is in the first. */
  const answer = await askArchive(currentSourceUrl || currentPageUrl, currentTags);
  const archive = archiveView(answer, answer && answer.shared, currentTags);
  /*  ASKED IN THE SAME BREATH as the archive, because both have to be in hand
      before the panel is built and neither is worth a second render. */
  /*  THE QUEUED SAVE'S COLLECTION WINS, because it is what was chosen when
      the picture was in front of somebody — the chip may have been cycled
      since, for something else entirely. */
  const destination = queuedSave?.destination || await askDestination();

  // Create and show the overlay with media type
  isOverlayOpen = true;
  UI.Overlay.createOverlay({
    imageUrl: streamed ? currentPosterUrl : currentImageUrl,
    mediaType: streamed ? 'image' : mediaType,
    /*  WHAT THE REVERSE SEARCHES GET. A video's url is not a picture, so
        those three links want the poster or nothing; a still is its own
        poster and the overlay works that out for itself. */
    ...(mediaType === 'video' && { searchUrl: currentPosterUrl || null }),
    tags: currentTags,
    pageUrl: currentSourceUrl,
    archive,
    destination,
    /*  A REOPENED SAVE BRINGS ITS SEQUENCE BACK TOO. Half a restored batch —
        the tags without the pool — is the half that is tedious to redo and
        easy not to notice is missing. */
    ...(queuedSave?.poolId && { poolId: queuedSave.poolId,
                                poolIndex: Number.isInteger(queuedSave.poolIndex)
                                  ? queuedSave.poolIndex : null }),
    onSave: handleSave,
    onCancel: () => {
      isOverlayOpen = false;
      overlayActivatedOnce = false;
    }
  });
  //  Read once. A second F2 on this page is an ordinary save.
  queuedSave = null;
}

/** Open the save panel for one piece of media, named rather than guessed.
 *
 *  THE PICKER'S CALLBACK, LINE FOR LINE, and deliberately not the context
 *  menu's. That one runs `normalizeImageUrl` first, which is right for a
 *  picture and wrong for a video: `formatTwitterMediaUrl` on a poster
 *  rewrites the very shape `isVideoThumbUrl` recognises, and `resolveMedia`
 *  would go on to file the poster frame as though it were the video. The
 *  picker hands over whatever `mediaUrlForElement` said and lets
 *  `resolveMedia` decide — which is how a player box already works there,
 *  and the badge points at player boxes too.
 */
function openSaveForMedia(extractor, el) {
  const url = (extractor && typeof extractor.mediaUrlForElement === 'function')
    ? extractor.mediaUrlForElement(el)
    : (el && el.src) || null;
  if (!url) {
    window.TagSaver.UI.Toast?.showWarning?.('Could not work out what that media is.', 4000);
    return;
  }
  currentImageUrl = url;
  isOverlayOpen = true;
  showContentOverlay();
}

// Start image selection
function startImageSelection() {
  const { UI, Extractors } = getNamespaces();

  // Some extractors have click targets that aren't <img> at all —
  // Twitter's video players — and know what clicking one means.
  const extractor = Extractors.getExtractorForUrl(window.location.href);
  const opts = {};
  if (extractor && typeof extractor.getSelectableMediaTargets === 'function') {
    try {
      opts.targets = extractor.getSelectableMediaTargets();
    } catch (error) {
      console.warn('Could not collect extra media targets:', error);
    }
  }
  if (extractor && typeof extractor.mediaUrlForElement === 'function') {
    opts.urlFor = (el) => extractor.mediaUrlForElement(el);
  }

  UI.ImageSelector.startImageSelectionMode((selectedImageUrl) => {
    currentImageUrl = selectedImageUrl;
    // Explicitly avoid extracting content for unsupported sites
    if (!checkIfSupportedSite(window.location.href)) {
      currentTags = []; // Reset tags for manual input
    }
    isOverlayOpen = true;
    showContentOverlay();
  }, opts);
}

/**
 * Store the last saved data, in the EXTENSION's storage.
 *
 * IT WAS `localStorage`, AND A CONTENT SCRIPT'S `localStorage` IS THE PAGE'S.
 * Not the extension's — the website's own, the same box the site itself
 * reads and writes. Two things followed from that and both were wrong.
 *
 *   IT WAS PER-SITE. The note here said "persists across tab closes" and it
 *   did, under x.com's origin. Save on x.com, open pixiv, press load-last-
 *   saved: nothing, because pixiv's box has no such key. The feature worked
 *   the way it was described only as long as you stayed on one website.
 *
 *   AND IT LEAKED. The tags you last saved — the character names, the artist
 *   handles, whatever the picture was of — were written into every site you
 *   saved from, under a fixed key, readable by any script on that page. A
 *   page could also WRITE it, and the overlay would load whatever it found.
 *
 * `browser.storage.local` is the extension's own, shared across every site
 * and invisible to all of them. Async, which is why the reader below is too.
 *
 * BOTH HALVES OF THE PILL ROW, which is the whole of the bug this fixes.
 * `splitDisplayTags` cuts the row in two -- `source` is what the page said
 * and `own` is what was typed or picked in the panel -- and only the first
 * was remembered. So a post with one tag on it, saved with four typed
 * alongside, came back as one: the four were in `taglets` and nothing wrote
 * them down. They are stored under the name the save sends them by, and the
 * loader puts them back through `addTag`, which is what re-stamps them as
 * the panel's own.
 *
 * AND WHAT THE ARCHIVE SAID ABOUT THEM. A restore used to redraw the words
 * with only the current page's answers, so a remembered word this page does
 * not carry came back unmarked — which reads as "the archive is happy with
 * this" and not as "nobody has asked". Save time is the last moment anybody
 * knew, so the answers are kept here beside the words they are about. Only
 * ever read back by the restore buttons; nothing is sent anywhere.
 *
 * @param {Array<string>} tags - the page's own words, as saved
 * @param {Object} poolData - The pool data that was saved (if any)
 * @param {Array<string>} taglets - the words added in the panel, as saved
 * @param {Object} marks - tag string -> the archive's answer, as it stood
 */
async function storeLastSavedData(tags, poolData, taglets, marks) {
  try {
    await browser.storage.local.set({
      tagSaverLastSaved: {
        tags: tags,
        taglets: Array.isArray(taglets) ? taglets : [],
        //  Absent rather than empty when there was nothing to say, which is
        //  the shape every memory written before this has.
        ...(marks && Object.keys(marks).length && { marks }),
        poolId: poolData ? poolData.poolId : null,
        timestamp: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('Kaali: could not remember that save', error);
  }
}

/** The saves that did not go through.
 *
 *  A PANEL AND NOT A DRAIN. The popup used to reopen the oldest one and hope;
 *  this says what is waiting and why, and lets each one be pushed again
 *  without a tab — which is what most of them need, because the usual reason
 *  a save failed is that the archive was not reachable and now is.
 */
async function showOutbox() {
  const { UI } = getNamespaces();
  /*  SAID, NOT SWALLOWED. This returned in silence, and the moment it
      matters most is the one where it cannot help: a batch still running
      holds a panel open, so asking for the outbox mid-save did nothing at
      all and looked like the outbox itself being broken. */
  if (isOverlayOpen) {
    UI.Toast.showError('Close the panel that is open first — '
                       + 'the outbox cannot open over it.', 4000);
    return;
  }

  let held;
  try {
    held = await browser.runtime.sendMessage({ action: 'outbox-list' });
  } catch (err) {
    UI.Toast.showError(`Could not read the outbox: ${err.message}`, 5000);
    return;
  }
  if (!held || !held.ok) {
    UI.Toast.showError(held?.reason || 'Could not read the outbox', 5000);
    return;
  }

  isOverlayOpen = true;
  UI.Overlay.createOutbox({
    items: held.items || [],
    onRetry: (id) => browser.runtime.sendMessage({ action: 'outbox-retry', id })
      .catch((err) => ({ ok: false, reason: err.message })),
    onOpen: (id) => browser.runtime.sendMessage({ action: 'outbox-reopen', id })
      .catch((err) => ({ ok: false, reason: err.message })),
    onForget: (id) => browser.runtime.sendMessage({ action: 'outbox-drop', id })
      .catch(() => ({})),
    onCancel: () => { isOverlayOpen = false; },
  });
}

/** A post's files, in one panel.
 *
 *  THE PAGE IS ALREADY HERE, which is the whole difference from the sweep:
 *  there are no tabs to collect and nothing to ask anybody for. The
 *  extractor has read the anchors, so the panel opens on what it found and
 *  the only round trip is the save.
 */
async function showPostSheet(extractor, files) {
  const { UI } = getNamespaces();
  if (isOverlayOpen) return;
  isOverlayOpen = true;
  const meta = typeof extractor.getPostMeta === 'function'
    ? extractor.getPostMeta() : null;

  //  Whatever the extractor read off the page — for pawchive, the creator
  //  as an `artist:` handle. They are ordinary pills and come off with a
  //  click like any other.
  let seed = [];
  try { seed = extractor.extractTags() || []; } catch { seed = []; }

  /*  AND WHAT THE ARCHIVE MAKES OF THEM, asked the same way the single
      panel asks: a handle it has mapped draws as the artist's real name,
      and one it has not draws as an offer to map it. Without this the
      creator's id was just a word on a pill — and the save would have put
      it to the archive as vocabulary to MINT rather than as a handle to
      resolve, which is the whole difference between this and X. */
  const view = archiveView(await askArchive(window.location.href, seed),
                           null, seed);

  UI.Overlay.createPostSheet({
    files,
    meta,
    tags: seed,
    marks: view.marks,
    destination: 'gallery',
    onSave: runPostSheet,
    onCancel: () => { isOverlayOpen = false; },
  });
  /*  THE DESTINATION IS ASKED FOR AFTER THE PANEL IS UP, so the grid is on
      screen while a round trip to the background settles. The chip paints
      itself from the answer; `createPostSheet` opens on Gallery, which is
      what every one of these is. */
  askDestination().then((d) => {
    const chip = document.querySelector('.tag-saver-extension-overlay #dest-chip');
    if (chip && d === 'snippet') chip.click();
  }).catch(() => {});
}

/** Push the picked files, one at a time, reporting as it goes.
 *
 *  A PORT, for the reason the sweep holds one: thirty files is minutes of
 *  work and the event page is reaped after about thirty seconds of quiet.
 *  The loop lives in the background; this is the panel listening to it.
 */
function runPostSheet({ items, tags, taglets, pool, destination, key }, onProgress) {
  return new Promise((resolve) => {
    let port, settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    try {
      port = browser.runtime.connect({ name: 'post-sheet' });
    } catch (err) {
      return done({ results: [], error: err?.message || 'the background is not answering' });
    }
    port.onMessage.addListener((msg) => {
      /*  `item` IS A RESULT ARRIVING EARLY, and it travels the same road as
          progress so a run that never reaches 'done' has still told the
          panel what landed. */
      if (msg?.type === 'progress' || msg?.type === 'item') onProgress?.(msg);
      else if (msg?.type === 'done') { done({ results: msg.results || [] }); port.disconnect(); }
      else if (msg?.type === 'error') { done({ results: [], error: msg.error }); port.disconnect(); }
    });
    /*  A worker that dies mid-run must not leave the panel saying "Saving…"
        for ever. `done` is guarded by `settled`, so this only speaks when no
        result ever arrived — which is the case it is for. The other end no
        longer hangs up after posting its result, because a disconnect races
        the message before it and this listener would then report a finished
        run as a broken one, with an empty outbox to prove it had not
        failed. */
    port.onDisconnect.addListener(() => done({
      results: [],
      error: 'the save stopped before it finished — anything that did not land is in the outbox' }));
    port.postMessage({
      action: 'post-sheet-save',
      items, tags, taglets, pool: !!pool, destination, key: key || null,
      pageUrl: window.location.href,
    });
  });
}

/** Every open supported tab, in one panel.
 *
 *  DRAWN IN THE TAB YOU PRESSED IT FROM, rather than in a page of its own.
 *  There is no scenario where opening an extension page beats the panel being
 *  where your hands already are — and a page would be a second upload surface
 *  to keep working, which is what this whole round removed.
 */
async function showTabSweep() {
  const { UI } = getNamespaces();
  if (isOverlayOpen) return;

  let found;
  try {
    found = await browser.runtime.sendMessage({ action: 'tabs-collect' });
  } catch (err) {
    UI.Toast.showError(`Could not read the tabs: ${err.message}`, 5000);
    return;
  }
  if (!found || !found.ok) {
    UI.Toast.showError(found?.reason || 'Could not read the tabs', 5000);
    return;
  }
  if (!found.ready.length && !found.deaf.length) {
    UI.Toast.showError('No open tab has anything to save', 4000);
    return;
  }

  isOverlayOpen = true;
  UI.Overlay.createTabSweep({
    ready: found.ready,
    deaf: found.deaf,
    destination: await askDestination(),
    /*  RELOADING IS THE PANEL'S, not the sweep's: a reload throws away
        whatever was typed into a page, so it happens because somebody pressed
        a button saying so. The answer is a fresh collection. */
    onReload: (ids) => browser.runtime.sendMessage({ action: 'tabs-reload', ids }),
    onSave: runTabSweep,
    onCancel: () => { isOverlayOpen = false; },
  });
}

/** Push the chosen tabs, one at a time, reporting as it goes.
 *
 *  A PORT AND NOT A MESSAGE, for the reason the manga download holds one:
 *  fourteen uploads is a minute of work and Firefox idle-terminates the event
 *  page after about thirty seconds of quiet. The heartbeat lives over there.
 */
function runTabSweep({ tabs, pool, destination }, onProgress) {
  const { UI } = getNamespaces();
  return new Promise((resolve) => {
    const port = browser.runtime.connect({ name: 'tab-sweep' });
    let settled = false;
    port.onMessage.addListener((msg) => {
      if (msg.type === 'progress') { onProgress(msg); return; }
      if (msg.type !== 'result') return;
      settled = true;
      resolve(msg);
      try { port.disconnect(); } catch {}
    });
    port.onDisconnect.addListener(() => {
      if (!settled) resolve({ error: 'the background stopped answering', results: [] });
    });
    port.postMessage({ action: 'start', tabs, pool, destination });
  }).then((out) => {
    /*  THE ARCHIVE JUST CHANGED, several times over, so a cached "not a
        duplicate" is stale — the same reason a single save clears it. */
    UI.HighlightManager?.clearVerdicts?.();
    return out;
  });
}

/** Save, and SAY WHAT HAPPENED rather than only announcing it.
 *
 *  It used to return nothing and toast on both roads, which was fine while
 *  the panel was already gone by the time it ran. The panel waits for this
 *  now, so a failure has to come back as a value: `{ok:false, error, belongs}`
 *  is what keeps the tags on screen.
 *
 *  @returns {Promise<{ok, error?, belongs?}>}
 */
/*  `taglets` ARE THIS ARCHIVE'S WORDS and `tags` are the page's. They travel
    in two fields because they are answered by two different things over
    there: a key or a handle is looked up in that site's alias table and
    parks when nobody has mapped it, while a taglet is matched on its slug
    against the vocabulary and attaches. */
/** Is anybody credited on this save?
 *
 *  BOTH HALVES OF THE ROW, because an artist can arrive either way: read off
 *  the page as one of its own words, or typed into the panel. `flatfoxSplitTags`
 *  on the other side makes the same cut on the same prefix.
 */
function hasArtist(tags, taglets) {
  return [...(tags || []), ...(taglets || [])]
    .some((t) => /^artist:/i.test(String(t ?? '').trim()));
}

function handleSave(tags, poolData = null, destination = null, taglets = null,
                    marks = null, title = '') {
  const { UI } = getNamespaces();
  
  // Send data to background script for saving
  return browser.runtime.sendMessage({
    action: "save-data",
    data: {
      url: currentSourceUrl || currentPageUrl,
      tags: tags,
      ...(Array.isArray(taglets) && taglets.length && { taglets }),
      /*  NOBODY IS CREDITED, AND THAT IS A CHOICE. On X the handle is only in
          the address, so the background reads it from there when no artist
          was named — which is right for a post nobody touched and wrong for
          one where the artist pill was taken off. The row is the whole of
          what the panel knows, so an artist that is not on it is one that was
          removed from it. Sent only when it is true: absent means "no
          opinion", which is what every other caller of that road has. */
      ...(!hasArtist(tags, taglets) && { noArtist: true }),
      imageUrl: currentImageUrl,
      mediaType: currentMediaType || 'image',
      //  Which collection, in the archive's own word for it. Absent when the
      //  caller named none, so the background falls back to its guess.
      ...(destination && { destination }),
      /*  WHAT TO CALL IT, for a clip. The archive names an upload from its
          filename — `mandelbrot-240` — which is a name for a file and not
          for a thing in a list. Sent only when the panel has one, because
          absent means "keep naming it the way you do" and an empty string
          would mean "call it nothing". */
      ...(title && { title }),
      timestamp: new Date().toISOString(),
      ...(currentPosterUrl && { hashUrl: currentPosterUrl }),
      // Add pool data if provided
      ...(poolData && { 
        poolId: poolData.poolId,
        poolIndex: poolData.poolIndex
      })
    }
  }).then(response => {
    if (response && response.success) {
      // 🔥 NEW: Store the saved data for future use
      storeLastSavedData(tags, poolData, taglets, marks);

      /* The archive just changed, so a cached "not a duplicate" is stale.
         See the note on the verdict cache in `highlightmanager.js`. */
      UI.HighlightManager?.clearVerdicts?.();
      
      /* THE TOAST IS THE FALLBACK NOW, NOT THE WARNING.
         A warning that arrives with the receipt is no use: the download
         has happened, the row is written, and there was never a moment
         when knowing would have changed anything. The overlay raises it
         on open instead — see `probeForDuplicates` — so by the time a
         save completes you have already been told, and being told twice
         about a picture you deliberately saved is the "toast of shame"
         and nothing else.
         So this fires only when the overlay could NOT tell you: the
         picture would not hash in the page, the server was not answering
         then, or the save hashed a different URL than the overlay did
         (Twitter video posters do exactly that). Those are the cases
         where silence would leave you genuinely unwarned. */
      /* ── WHAT THE ARCHIVE ACTUALLY DID ───────────────────────────────
         The receipt has been coming back on every save since the bridge was
         written and nothing has ever read it. `already` is the one that made
         a re-push of identical bytes announce itself as a save and then show
         an empty Review, and `unreadable` is the one that let rule34 lose
         every multi-word tag it had without a word on screen about it. */
      const receipt = response.archive || null;
      const already = !!(receipt && receipt.already);
      const src = receipt && receipt.source;
      const n = (v) => (Array.isArray(v) ? v.length : 0);
      const parked = n(src && src.unresolved);
      const unread = n(src && src.unreadable);
      /*  WORDS THE ARCHIVE DID NOT HAVE. In the reply since the bridge was
          written — `applyTaglets` returns them and the upload route spreads
          them — and read by nothing until now. Named rather than counted
          while there are few, because the usual reason a save mints anything
          is a typo, and a count does not show you the typo. */
      const minted = Array.isArray(receipt && receipt.minted) ? receipt.minted : [];
      const plural = (k, one, many) => `${k} ${k === 1 ? one : many}`;
      /*  THE ARCHIVE'S OWN PHRASE, which is "still to answer". This said
          "waiting in Review" and that was wrong twice: a parked word does not
          put a picture IN the review queue — it blocks a publish out of one —
          and the archive flags these only in review mode, so on a row that is
          already confirmed they sit on the card unflagged. Reported as a
          queue entry that was not there.
          AND "STILL" IS LOAD-BEARING on a re-push: `applySourceTags` parks
          with INSERT OR IGNORE, so the same words come back on every push of
          the same picture. They are the standing state, not news. */
      const aside = [
        //  First, because it is the one somebody may want to undo.
        minted.length ? (minted.length <= 3
          ? `minted ${minted.join(', ')}`
          : `${plural(minted.length, 'new word', 'new words')}`) : null,
        parked ? `${plural(parked, 'word', 'words')} still to answer` : null,
        unread ? `${plural(unread, 'word', 'words')} it could not read` : null,
      ].filter(Boolean).join(' · ');
      const tail = aside ? ` · ${aside}` : '';

      const told = UI.Overlay.duplicateShown && UI.Overlay.duplicateShown();
      /*  THE BYTES WERE ALREADY HERE, which outranks the near-duplicate
          notice below it: that one is a guess from a perceptual hash and
          this is sha256 saying the same file. Said even when the overlay
          already warned, because "looks like one you have" and "IS one you
          have, and no new row was made" are different news. */
      if (already) {
        UI.Toast.showWarning(
          `Already in the archive — same bytes, no new row. Tags re-applied${tail}`,
          5000);
      } else if (!told && response.duplicateWarning && response.duplicateWarning.isDuplicate) {
        const d = response.duplicateWarning.distance;
        const off = typeof d === 'number' && d > 0
          ? ` (${d} ${d === 1 ? 'bit' : 'bits'} off)` : '';
        const message = response.duplicateWarning.exactMatch
          ? "⚠️ Saved anyway - exact duplicate detected!"
          : `⚠️ Saved anyway - similar image detected${off}!`;
        UI.Toast.showWarning(message + tail, 5000); // Longer duration for warnings
      } else {
        /*  "Content saved successfully!" was true of the REQUEST and said
            nothing about the outcome. What the archive did with it is the
            part worth a line. */
        UI.Toast.showSuccess(`Saved${tail}`);
      }
      isOverlayOpen = false;
      overlayActivatedOnce = false;
      return { ok: true };
    } else {
      /* THE RIGHT FILE IN THE WRONG PANEL is the one failure worth a second
         press rather than a shrug, and the archive is the only thing that can
         say which panel is right — it reads the codecs; this read a URL. So
         the correction is REMEMBERED rather than just reported, and the next
         overlay opens on the collection that will take it.
         NOT RESENT AUTOMATICALLY. A save is bytes going somewhere, and a
         second one nobody pressed is not a thing this should do on its own. */
      isOverlayOpen = false;
      overlayActivatedOnce = false;
      const why = (response && response.error) || 'the save did not go through';

      /* THE RIGHT FILE IN THE WRONG PANEL IS NOT A FAILURE TO PUT BY. The
         archive named the collection it belongs in, the chip has moved
         there, and the answer is one more press — queueing it would file the
         same wrong destination away for later. */
      if (response && response.belongs) {
        browser.runtime.sendMessage({ action: 'flatfox-destination-set',
                                      destination: response.belongs }).catch(() => {});
        UI.Toast.showWarning(`${why} — switched, press F2 and save again`, 6000);
        return { ok: false, error: why, belongs: response.belongs };
      }

      /* AND EVERYTHING ELSE GOES BY, HERE. The panel closed when Save was
         pressed — which is the point of pressing it — so there is nobody
         watching this fail and nothing on screen to protect. The words are
         what cost somebody time, and this is the last moment anything holds
         them. */
      return queueFailedSave(tags, poolData, destination, why).then((q) => {
        const n = q && q.n ? q.n : 0;
        UI.Toast.showError(n > 1
          ? `Couldn't save — put by, ${n} waiting`
          : "Couldn't save — put by, open the popup to retry", 6000);
        return { ok: false, error: why, queued: true };
      });
    }
  }).catch(error => {
    console.error("Error saving:", error);
    isOverlayOpen = false;
    overlayActivatedOnce = false;
    return queueFailedSave(tags, poolData, destination, error.message).then(() => {
      UI.Toast.showError("Couldn't save — put by, open the popup to retry", 6000);
      return { ok: false, error: error.message, queued: true };
    });
  });
}

/** Put a save by for later, with the words that cost somebody time.
 *
 *  AT THE FAILURE, because the panel is already gone: Save closes it, which
 *  is the whole reason to press Save. There is no moment after this where
 *  anything still holds the tags.
 */
function queueFailedSave(tags, poolData, destination, error) {
  return browser.runtime.sendMessage({
    action: 'outbox-add',
    entry: {
      pageUrl: currentPageUrl,
      sourceUrl: currentSourceUrl || currentPageUrl,
      imageUrl: currentImageUrl,
      mediaType: currentMediaType || 'image',
      posterUrl: currentPosterUrl || null,
      title: document.title || currentPageUrl,
      tags: tags || [],
      //  The decision rides with the words. See `noArtist` on the save.
      ...(!hasArtist(tags, null) && { noArtist: true }),
      ...(poolData && { poolId: poolData.poolId, poolIndex: poolData.poolIndex }),
      ...(destination && { destination }),
      error: error || null,
    },
  }).catch((err) => {
    console.error('Kaali: could not put that save by', err);
    return { ok: false };
  });
}

// Listen for messages from background script
browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "show-duplicate-warning") {
    const { UI } = getNamespaces();
    
    if (message.duplicateFound && isOverlayOpen) {
      /*  Nothing sends this message today — the overlay asks for itself
          when it opens. Kept pointing at the live painter so that if
          anything ever does send it, it draws the same banner. */
      UI.Overlay.noteDuplicates({
        exists: true,
        exactMatch: message.exactMatch,
        distance: message.distance,
        matches: message.matches,
        duplicate: message.originalRecord,
      });
    }
    return Promise.resolve({success: true});
  }

  /*  THE SWEEP ASKING WHAT THIS TAB HAS. Answered even when there is nothing
      — `supported: false` is an answer and silence is not, and the difference
      between "nothing here" and "nobody home" is the whole reason the old
      sweep found nothing. A tab that cannot answer at all is a tab with no
      content script in it, and the background judges that by its URL. */
  if (message.action === "describe-page") {
    resolvePageBundle(null)
      .then((b) => sendResponse(b))
      .catch((err) => sendResponse({ supported: false, error: err.message }));
    return true;
  }

  /*  WHAT THIS TAB HAS ALREADY WORKED OUT, which is not the same question as
      `describe-page` and was the whole of the Send-to-post bug. Opening the
      overlay resolves the media once, with the hint of whatever was clicked,
      and stores the answer; Send-to-post then threw that away and asked
      `describe-page` to resolve it AGAIN with no hint. A still is found by the
      hintless fallback just as well, so images were fine — a video is not, and
      the second attempt answered "No image found on this tweet."
      SO THE TWO ROADS SHARE ONE FETCH NOW and differ only in where the bytes
      go. Null when no overlay has opened in this tab, which is what the
      background sweep gets, and it falls back to `describe-page` for that. */
  if (message.action === "current-media") {
    return Promise.resolve(currentImageUrl ? {
      supported: true,
      imageUrl: currentImageUrl,
      posterUrl: currentPosterUrl || null,
      mediaType: currentMediaType || 'image',
      pageUrl: currentSourceUrl || currentPageUrl || location.href,
      tags: currentTags || [],
    } : { supported: false, error: 'nothing resolved in this tab yet' });
  }

  /*  HANDED BACK BY THE OUTBOX. The tab was opened for this, so the overlay
      opens with the words that were put by rather than with what the
      extractor finds — which is the same list plus whatever was typed. */
  if (message.action === "show-overlay-queued") {
    queuedSave = message.queued || null;
    if (queuedSave) {
      currentTags = Array.isArray(queuedSave.tags) ? [...queuedSave.tags] : [];
    }
    overlayActivatedOnce = false;
    handleSmartOverlay();
    sendResponse({ ok: true });
    return false;
  }

  if (message.action === "show-outbox") {
    showOutbox();
    sendResponse({ ok: true });
    return false;
  }

  if (message.action === "show-tab-sweep") {
    showTabSweep();
    sendResponse({ ok: true });
    return false;
  }

  if (message.action === "compute-image-hash") {
    // A video can't be loaded into an <img>, so it gets hashed from
    // its first frame instead — same hash function, different way in.
    const isVideo = message.mediaType === 'video' ||
                    /\.(mp4|webm|mov|m3u8)(\?|#|$)/i.test(message.imageUrl || '');

    const job = isVideo
      ? window.TagSaver.Hash.extractVideoFirstFrame(message.imageUrl).then(r => r.hash)
      : window.TagSaver.Hash.computeAverageHash(message.imageUrl);

    // Handle hash computation - this needs to return a Promise
    job
      .catch(error => {
        // A playlist can't be decoded here, and a cross-origin video
        // can taint the canvas. The poster is a still of the same
        // thing, so it hashes to much the same place.
        if (!message.hashUrl) throw error;
        console.log('[kaali] hashing the poster instead:', error.message);
        return window.TagSaver.Hash.computeAverageHash(message.hashUrl);
      })
      .then(hash => sendResponse({ success: true, hash: hash }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true; // Required for async sendResponse
  }

  if (message.action === "show-overlay") {
    // Use our smart function instead of direct overlay creation
    handleSmartOverlay();
    return Promise.resolve({success: true});
  }
  else if (message.action === "show-overlay-with-image") {
    // Direct image selection from context menu
    let imageUrl = message.imageUrl;

    const extractor = window.TagSaver.Extractors.getExtractorForUrl(window.location.href);
    if (extractor && typeof extractor.normalizeImageUrl === 'function') {
      imageUrl = extractor.normalizeImageUrl(imageUrl) || imageUrl;
    }

    currentImageUrl = imageUrl;
    isOverlayOpen = true;
    showContentOverlay();
    return Promise.resolve({success: true});
  }
  else if (message.action === "show-overlay-with-video") {
    // Right-click on a video. `videoSrc` is the blob: handle the
    // player is playing — useless as a download, but it does say
    // which player on the page was clicked, with no guessing.
    currentImageUrl = null;
    currentTags = [];
    isOverlayOpen = true;
    showContentOverlay({ videoSrc: message.videoSrc });
    return Promise.resolve({success: true});
  }
  else if (message.action === "start-selection-mode") {
    startImageSelection();
    return Promise.resolve({success: true});
  }
  
  // Handle other messages...
  return false; // No async response needed for other messages
});



if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}