// Initialize global namespace
window.TagSaver = window.TagSaver || {};

/**
 * Twitter / X content extractor
 *
 * Tag/handle extraction is CONTAINER-SCOPED AND DECIDES NOTHING.
 *
 * The @handle and every hashtag go out AS THE TWEET SPELLS THEM, and the
 * archive says what they mean — `artist_alias` for the handle,
 * `hashtag_alias` for the keys, both keyed on the site.
 *
 * Until Nov 2026 two maps in this file answered first: a handle not in
 * ARTIST_MAP was dropped and a hashtag not in HASHTAG_MAP was dropped,
 * and the ones that WERE in them left here already categorised. That is
 * the fault worth remembering — `#お酒絵` went out as
 * `character:tenma_maemi`, so the archive was asked about a category X
 * does not have instead of about the hashtag it had a rule for. It
 * borrowed the answer from the shared dictionary and the pill came back
 * hollow for a tag it knew.
 *
 * Extraction is anchored on a specific image — either the one passed
 * via the hint parameter (right-click flow), or the visible "active"
 * image (F2 flow). We walk up from that image to its containing
 * <article data-testid="tweet"> and pull @handle / hashtags from
 * within. That way the metadata always belongs to the same tweet
 * as the saved image, even with multiple tweets visible on screen.
 */
/*  WHICH BUILD IS ACTUALLY RUNNING, and against which of X's clients.
    "The fix did not work" and "the fix is not loaded" look identical from
    the outside; one line in the page console tells them apart. */
console.info('[kyabooru] twitter extractor 2026-12-25b ·',
  document.querySelector('script[src*="/x-web/"]') ? 'x-web' : 'responsive-web');

window.TagSaver.TwitterExtractor = (function() {

  /*  X's own words, which sit at the top level where a handle would and are
      not people. `/i/web/status/…` is the one a share sheet produces; the
      rest are sections. The archive keeps the same list for the same reason
      — guessing here means an alias row keyed on a word nobody owns. */
  const RESERVED_PATHS = new Set(['i', 'home', 'search', 'hashtag', 'intent',
    'share', 'messages', 'settings', 'explore', 'notifications', 'compose',
    'login', 'signup', 'tos', 'privacy', 'jobs', 'topics', 'lists',
    'bookmarks', 'about', 'download']);

  // ─────────────────────────────────────────────────────────────────────
  //  View detection
  // ─────────────────────────────────────────────────────────────────────

  function detectTwitterView() {
    if (document.querySelector('div[role="group"][aria-roledescription="carousel"]') ||
        document.querySelector('div[data-testid="swipe-to-dismiss"]')) {
      return 'image';
    }
    if (window.location.href.includes('/status/') &&
        document.querySelector(SEL.tweet)) {
      return 'post';
    }
    return 'timeline';
  }


  // ─────────────────────────────────────────────────────────────────────
  //  Media-ID-based image lookup
  // ─────────────────────────────────────────────────────────────────────

  /**
   * Pull the media ID (e.g. "GvGlzKLWYAAt0m2") out of a twimg URL.
   * The same image is served at many URLs differing only in quality
   * (?name=small vs orig) or format (?format=jpg vs the path having
   * .jpg directly), so the ID is the only stable identifier.
   */
  function extractMediaId(url) {
    if (!url) return null;
    const m = url.match(/\/media\/([A-Za-z0-9_-]+)/);
    return m ? m[1] : null;
  }

  /**
   * Locate an <img> on the page whose src refers to the same Twitter
   * media as `url`. Used by the right-click flow so the container
   * walk lands on the tweet that actually owns the right-clicked
   * image, regardless of viewport position.
   */
  function findImageByUrl(url) {
    const targetId = extractMediaId(url);
    if (!targetId) return null;

    const imgs = document.querySelectorAll('img[src*="/media/"]');
    for (const img of imgs) {
      if (extractMediaId(img.src) === targetId) return img;
    }
    return null;
  }


  // ─────────────────────────────────────────────────────────────────────
  //  Active image / container resolution
  // ─────────────────────────────────────────────────────────────────────

  function isInViewport(rect) {
    return rect.top    < window.innerHeight && rect.bottom > 0 &&
           rect.left   < window.innerWidth  && rect.right  > 0;
  }

  /**
   * Find the image element representing the user's intended target.
   *
   * `hint.imageUrl` — set by content.js on the right-click flow —
   * wins if a matching element exists on the page. Otherwise we fall
   * back to view-based heuristics (visible carousel image / tweetPhoto
   * inside the visible article / etc).
   */
  function getActiveImageElement(hint) {
    if (hint && hint.imageUrl) {
      const matched = findImageByUrl(hint.imageUrl);
      if (matched) return matched;
    }

    const view = detectTwitterView();

    // Lightbox: pick the visible carousel image.
    if (view === 'image') {
      const imgs = document.querySelectorAll(
        'div[role="group"][aria-roledescription="carousel"] img, ' +
        'div[data-testid="swipe-to-dismiss"] img'
      );
      for (const img of imgs) {
        const rect = img.getBoundingClientRect();
        if (rect.width > 100 && rect.height > 100 && isInViewport(rect)) {
          return img;
        }
      }
    }

    // Post view: first tweetPhoto in the main article.
    if (view === 'post') {
      const img = document.querySelector(
        within(SEL.tweet, 'div[data-testid="tweetPhoto"] img, a[href*="/photo/"] img, '
          + 'img[src*="/media/"]')
      );
      if (img) return img;
    }

    // Timeline (and fallback): first image inside a visible tweet.
    const tweets = Array.from(document.querySelectorAll(SEL.tweet))
      .filter(t => isInViewport(t.getBoundingClientRect()));
    for (const t of tweets) {
      const img = t.querySelector(
        SEL.photo
      );
      if (img) return img;
    }

    return null;
  }

  /**
   * Walk up from an image element to its containing tweet article.
   * Falls back to the viewport-center heuristic when the image has no
   * article ancestor (lightbox view: the side article is a sibling of
   * the lightbox content, not an ancestor).
   */
  function getTweetContainerForImage(imageEl) {
    if (imageEl) {
      const article = imageEl.closest(SEL.tweet) || imageEl.closest('article');
      if (article) return article;
      /*  NO ARTICLE AT ALL. Some builds X serves do not wrap the media in
          one, and this returned null for them — which made `extractTags`
          return an EMPTY LIST, so the artist the archive already knows was
          never sent and the copy button had nothing to copy. The handle
          block is the thing actually being looked for, so look for the
          smallest box that holds both it and the media. */
      for (let n = imageEl; n && n !== document.body; n = n.parentElement) {
        if (n.querySelector && n.querySelector(SEL.name)) return n;
      }
    }

    const articles = document.querySelectorAll(SEL.tweet);
    if (articles.length === 0) {
      /*  ON A STATUS PAGE the whole column IS one tweet, so a container
          this wide cannot attribute the wrong handle. Never on a timeline,
          where it would hand every picture the first poster's name. */
      /*  x-web HAS NO `primaryColumn` EITHER — measured. `main` is what both
          clients put the page in; on a status page that is the one tweet, so
          a container this wide still cannot attribute the wrong handle. */
      return statusPathHandle()
        ? (document.querySelector('[data-testid="primaryColumn"]')
           ?? document.querySelector('main')) : null;
    }
    if (articles.length === 1) return articles[0];

    const viewportCenter = window.innerHeight / 2;
    let closest = null;
    let closestDist = Infinity;
    for (const a of articles) {
      const rect = a.getBoundingClientRect();
      const center = rect.top + rect.height / 2;
      const dist = Math.abs(center - viewportCenter);
      if (dist < closestDist) {
        closestDist = dist;
        closest = a;
      }
    }
    return closest;
  }


  // ─────────────────────────────────────────────────────────────────────
  //  Container-scoped extraction
  // ─────────────────────────────────────────────────────────────────────

  /**
   * Pull the @handle out of the User-Name block. Returns the handle
   * including the leading @, or null.
   */
  /** The handle in `/<handle>/status/<id>`, or null when this is not one. */
  /* ══ TWO CLIENTS, ONE EXTRACTOR ════════════════════════════════════════
   *
   * X is rolling out a second web client — `abs.twimg.com/x-web/…` beside
   * the old `responsive-web/client-web/…` — and which one an account is
   * served is a bucket, not a setting: the same login in the same browser
   * gets the old one on one machine and the new one on another.
   *
   * THE NEW ONE HAS NO `data-testid` AT ALL. Everything this file looked
   * for — the tweet article, the photo box, the player, the name block —
   * is named in the old client and nameless in the new, so on an x-web
   * machine the badge never appeared, no artist was sent and no tags were
   * read: one cause wearing four symptoms.
   *
   * UNIONS RATHER THAN A BRANCH. Each selector below lists both spellings,
   * so one pass matches on either client and nothing has to know which is
   * loaded. What x-web does keep is ARIA — `role="article"` on a tweet,
   * `role="group"` on a player — which is the half of the DOM that exists
   * to be read by something other than a person, and therefore the half
   * worth binding to. Where even that is missing (a status page puts its
   * video OUTSIDE the article), the permalink and the <video> itself are
   * the fallbacks, and they are in `statusPathHandle` and `videoElementFor`.
   */
  const SEL = {
    //  A tweet. `[role="article"]` is x-web's; the testid is the old one's.
    tweet: 'article[data-testid="tweet"], [role="article"]',
    //  A picture in a tweet. x-web serves `/media/<id>?format=jpg&name=…`,
    //  so the path is the only stable part.
    photo: 'div[data-testid="tweetPhoto"] img, a[href*="/photo/"] img, '
         + 'img[src*="/media/"]',
    //  A player box. x-web's is the pressable group around the <video>.
    player: '[data-testid="videoPlayer"], [data-testid="videoComponent"], '
          + 'div[role="group"][data-press-control]',
    //  The name block, which x-web does not have — `statusPathHandle` is
    //  what answers there.
    name: '[data-testid="User-Name"], [data-testid="UserName"]',
  };

  /** Every `sel` under each `scope` spelling — `a b, c b` without writing it. */
  const within = (scope, sel) => scope.split(', ')
    .map((s2) => sel.split(', ').map((x) => `${s2} ${x}`).join(', ')).join(', ');

  function statusPathHandle() {
    const m = location.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/status\/\d+/);
    return m && !RESERVED_PATHS.has(m[1].toLowerCase()) ? m[1] : null;
  }

  function extractHandleFromContainer(container) {
    if (!container) return null;
    const userNameDiv = container.querySelector(SEL.name);
    if (!userNameDiv) return null;

    // The handle is rendered as a span whose text starts with "@".
    // The display name's span never does, so this is unambiguous.
    const spans = userNameDiv.querySelectorAll('span');
    for (const span of spans) {
      const text = span.textContent.trim();
      if (text.startsWith('@') && text.length > 1 && !text.includes(' ')) {
        return text;
      }
    }
    return null;
  }

  /**
   * Pull all hashtags from the tweetText block. Returns hashtags
   * including their leading # (exact text as displayed on the link).
   */
  function extractHashtagsFromContainer(container) {
    if (!container) return [];
    /*  THE TEXT BLOCK IF IT IS NAMED, THE WHOLE CELL IF IT IS NOT. x-web
        ships no `tweetText`, so this returned early and every save from
        that client came up with no hashtags — the same shape as the artist
        and the badge before it. A `/hashtag/` anchor is unambiguous
        wherever it sits, so the cell is a safe scope; `isForeignLink`
        keeps a quoted tweet's words out, which the text block used to do
        by being narrow. */
    const named = container.querySelector('[data-testid="tweetText"]');
    const scope = named ?? container;

    /*  WHOSE WORDS THEY ARE, BY STATUS ID. `isForeignLink` calls any
        `[role="link"]` box foreign, and a listed tweet's whole body sits in
        one of those — so that test would have dropped every hashtag in the
        view this was reported from. A quoted tweet is told apart by the
        permalink inside it naming a DIFFERENT post, which is the fact that
        actually distinguishes the two. */
    const own = extractStatusFromContainer(container)?.id ?? null;
    const quoted = (a) => {
      const box = a.closest('[role="link"], [role="article"], [data-testid="tweetText"]');
      if (!box || box === container || !container.contains(box)) return false;
      const inner = box.querySelector('a[href*="/status/"]');
      const id = inner && parseStatusHref(inner.getAttribute('href'))?.id;
      return !!id && !!own && id !== own;
    };

    const out = [];
    for (const link of scope.querySelectorAll('a[href*="/hashtag/"]')) {
      if (!named && quoted(link)) continue;
      const text = link.textContent.trim();
      if (text) out.push(text);
    }
    return out;
  }


  // ─────────────────────────────────────────────────────────────────────
  //  Permalink resolution
  // ─────────────────────────────────────────────────────────────────────

  /**
   * The tweet's own address, as /<handle>/status/<id>.
   *
   * Why this matters: the page URL is whichever list the tweet was
   * read from — /home, /search, /<me>/bookmarks — and none of those
   * can be followed back to the image later. Every tweet carries its
   * permalink on the timestamp in its header, so the id is one query
   * away from the container we already resolve for tags.
   */
  function parseStatusHref(href) {
    const m = (href || '').match(/^(?:https?:\/\/[^/]+)?\/([^/]+)\/status\/(\d+)/);
    return m ? { handle: m[1], id: m[2], url: `https://x.com/${m[1]}/status/${m[2]}` } : null;
  }

  /**
   * An anchor belonging to something other than this tweet: a quoted
   * tweet (X renders one as role="link") or a link written in the
   * tweet's own text. Both carry a /status/ href that is not ours.
   */
  function isForeignLink(a, container) {
    const owner = a.closest('[role="link"], [data-testid="tweetText"]');
    return !!owner && owner !== container && container.contains(owner);
  }

  function extractStatusFromContainer(container) {
    if (!container) return null;

    const all = Array.from(container.querySelectorAll('a[href*="/status/"]'));
    let links = all.filter(a => !isForeignLink(a, container));
    /*  NOTHING SURVIVED THE FILTER, which is not the same as nothing being
        here. On a listed tweet the whole body sits inside a `[role="link"]`
        of its own, so every permalink in the cell reads as foreign and this
        returned null — taking the artist with it wherever the name block is
        missing too. Depth is what actually separates a cell from a quote
        inside it: the post's own permalink is the least deeply nested one. */
    if (!links.length && all.length) {
      const depth = (a) => {
        let n = 0;
        for (let el = a.parentElement; el && el !== container; el = el.parentElement) {
          if (el.matches('[role="link"], [role="article"], [data-testid="tweetText"]')) n += 1;
        }
        return n;
      };
      const least = Math.min(...all.map(depth));
      links = all.filter((a) => depth(a) === least);
    }

    // The header link is the authority: name, handle and timestamp all
    // live in the User-Name block, and a quoted tweet's own header has
    // already been filtered out above.
    const ranked = [
      links.filter(a => a.closest(SEL.name)),
      links.filter(a => a.querySelector('time')),
      links
    ];

    for (const group of ranked) {
      for (const a of group) {
        const status = parseStatusHref(a.getAttribute('href'));
        if (status) return status;
      }
    }
    return null;
  }

  function statusFromLocation() {
    return parseStatusHref(window.location.pathname);
  }

  /**
   * The permalink nearest a media element, found by climbing.
   *
   * THE SHAPE THIS IS FOR is a tweet whose whole body sits inside a
   * `[role="link"]` of its own — /i/history renders the cell that way, and X
   * uses the attribute for both "this block is clickable" and "this is a
   * QUOTED tweet". `isForeignLink` cannot tell them apart from the article
   * down, so every status link in the cell reads as somebody else's and
   * `extractStatusFromContainer` comes back empty — while the handle and the
   * hashtags, which are not links, read correctly. Off a status URL there is
   * then nothing left to ask.
   *
   * Climbing answers it because the wrapper IS the container at that point:
   * the tweet's own header link stops being foreign, and a real quoted
   * tweet's wrapper is still a different element and still filtered. The
   * photo's own `/photo/1` anchor, where there is one, answers sooner.
   */
  function statusNearElement(el) {
    if (!el || typeof el.closest !== 'function') return null;
    const own = el.closest('a[href*="/status/"]');
    if (own) {
      const status = parseStatusHref(own.getAttribute('href'));
      if (status) return status;
    }
    /*  AND NOT PAST THE CELL. Where there is an article, the first ancestor
        above it holding a status link is the NEXT tweet in the timeline, and
        crediting a save to the post below it is worse than crediting it to
        the page — which is what finding nothing still falls back to. */
    const stop = el.closest('article');
    let node = el.parentElement;
    for (let hops = 0; node && node !== document.body && hops < 12; hops++) {
      const status = extractStatusFromContainer(node);
      if (status) return status;
      if (node === stop) break;
      node = node.parentElement;
    }
    return null;
  }

  /**
   * The container is the specific answer — in a timeline it tells one
   * tweet's media from the next. On a tweet's own page the focused
   * tweet has no timestamp link of its own, because you are already
   * standing on it, so finding nothing in the container is the normal
   * case there and the address bar is the one that knows.
   */
  function resolveStatus(container, el) {
    return extractStatusFromContainer(container) || statusFromLocation()
      || statusNearElement(el);
  }


  // ─────────────────────────────────────────────────────────────────────
  //  Video resolution
  // ─────────────────────────────────────────────────────────────────────

  const VIDEO_THUMB_RE = /\/(ext_tw_video_thumb|amplify_video_thumb|tweet_video_thumb)\//;

  function isVideoThumbUrl(url) {
    return !!url && VIDEO_THUMB_RE.test(url);
  }

  /**
   * Find the element a URL came from: an <img> by src, or a <video> by
   * its poster or by the blob: URL it is playing — which is what a
   * right-click on a video hands us.
   */
  function findMediaElementByUrl(url) {
    if (!url) return null;

    const byMediaId = findImageByUrl(url);
    if (byMediaId) return byMediaId;

    for (const img of document.querySelectorAll('img[src]')) {
      if (img.src === url) return img;
    }
    for (const v of document.querySelectorAll('video')) {
      if (v.poster === url || v.currentSrc === url || v.src === url) return v;
    }
    return null;
  }

  /**
   * The <video> an element belongs to: itself, or the one sharing its
   * player box — a poster <img> and its player are siblings, not
   * ancestor and descendant.
   */
  function videoElementFor(el) {
    if (!el) return null;
    if (el.tagName === 'VIDEO') return el;

    const box = el.closest(SEL.player);
    if (box) {
      const v = box.querySelector('video');
      if (v) return v;
    }
    const article = el.closest(SEL.tweet);
    const inArticle = article && article.querySelector('video');
    if (inArticle) return inArticle;
    /*  NEITHER NAME NOR AN ARTICLE AROUND IT. The immersive player and at
        least one build served to Firefox have no `article[data-testid=
        "tweet"]` over the video at all, so every road above dead-ends and
        the whole video half of this extractor went dark. Nearest ancestor
        holding a <video> is the answer that does not depend on a name. */
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const v = n.querySelector && n.querySelector('video');
      if (v) return v;
    }
    return null;
  }

  /**
   * A <video> whose src is a real http(s) URL can be saved as it
   * stands — that covers GIF posts and short progressive clips.
   * Anything longer is played through MSE, where the src is a blob:
   * handle and only the player knows the real files.
   */
  function directVideoSrc(v) {
    if (!v) return null;
    const src = v.currentSrc || v.src || '';
    return /^https?:\/\//i.test(src) ? src : null;
  }

  /**
   * GIF posts: poster and clip share a name, so the mp4 can be
   * derived without asking anybody.
   *   pbs.twimg.com/tweet_video_thumb/<name>.jpg
   *   video.twimg.com/tweet_video/<name>.mp4
   */
  function gifMp4FromThumb(url) {
    //  `.jpg` or `?format=webp` — X serves both spellings. See
    //  `posterToVideoBase` in background.js, which had the same bug.
    const m = url && url.match(/\/tweet_video_thumb\/([A-Za-z0-9_-]+)(?:[.?#]|$)/);
    return m ? `https://video.twimg.com/tweet_video/${m[1]}.mp4` : null;
  }

  /**
   * The media element inside one tweet: its video, its photo, or the
   * poster standing in for a video whose player has not mounted yet.
   *
   * Video is tried first because X does not let a tweet mix video
   * with photos — a container holding one holds nothing else.
   */
  function mediaInContainer(container) {
    if (!container) return null;

    const v = container.querySelector('video');
    if (v) return v;

    const img = container.querySelector(
      'div[data-testid="tweetPhoto"] img, a[href*="/photo/"] img'
    );
    if (img) return img;

    for (const candidate of container.querySelectorAll('img[src]')) {
      if (isVideoThumbUrl(candidate.src)) return candidate;
    }
    return null;
  }

  /**
   * Does this element belong to the tweet the page is about, rather
   * than to a reply below it?
   *
   * A reply's article carries its own header link with its own id.
   * The focused tweet's header has no link at all — which is why
   * finding no id counts as a yes, not as a no.
   */
  function belongsToFocusedTweet(el) {
    const loc = statusFromLocation();
    if (!loc) return true;

    const article = el.closest(SEL.tweet);
    const own = article ? extractStatusFromContainer(article) : null;
    return !own || own.id === loc.id;
  }

  /**
   * getActiveImageElement, but it will return a video, and on a post
   * page it stays inside the tweet the page is about. That last part
   * matters: on a video post the first photo in the document belongs
   * to a reply, and picking it up credits the save to the reply.
   */
  function getActiveMediaElement(hint) {
    if (hint && hint.videoSrc) {
      const byPlayer = findMediaElementByUrl(hint.videoSrc);
      if (byPlayer) return byPlayer;
    }
    if (hint && hint.imageUrl) {
      const matched = findImageByUrl(hint.imageUrl) || findMediaElementByUrl(hint.imageUrl);
      if (matched) return matched;
    }

    const view = detectTwitterView();

    // Lightbox: whatever is actually on screen.
    if (view === 'image') {
      const lightbox = 'div[role="group"][aria-roledescription="carousel"], ' +
                       'div[data-testid="swipe-to-dismiss"]';
      for (const img of document.querySelectorAll(`${lightbox} img`)) {
        const rect = img.getBoundingClientRect();
        if (rect.width > 100 && rect.height > 100 && isInViewport(rect)) return img;
      }
      for (const v of document.querySelectorAll(`${lightbox} video`)) {
        if (isInViewport(v.getBoundingClientRect())) return v;
      }
    }

    if (view === 'post') {
      for (const t of document.querySelectorAll(SEL.tweet)) {
        if (!belongsToFocusedTweet(t)) continue;
        const el = mediaInContainer(t);
        if (el) return el;
      }
    }

    // Timeline, and fallback: the first visible tweet that has media.
    const tweets = Array.from(document.querySelectorAll(SEL.tweet))
      .filter(t => isInViewport(t.getBoundingClientRect()));
    for (const t of tweets) {
      const el = mediaInContainer(t);
      if (el) return el;
    }

    return null;
  }

  /**
   * The box a player draws itself in, found by geometry rather than by
   * testid: climb while the parent occupies the same rectangle. The
   * play button and the controls live inside that box, so it is the
   * one element that can catch a click meant for the video.
   */
  function playerBoxFor(el) {
    const rect = el.getBoundingClientRect();
    let box = el;
    let parent = el.parentElement;

    for (let hops = 0; parent && hops < 6; hops++) {
      const pr = parent.getBoundingClientRect();
      if (Math.abs(pr.width - rect.width) > 4 || Math.abs(pr.height - rect.height) > 4) break;
      box = parent;
      parent = parent.parentElement;
    }
    return box;
  }

  /**
   * The element a hint points at, falling back to the active one.
   */
  function targetForHint(hint) {
    if (hint && hint.videoSrc) {
      const byPlayer = findMediaElementByUrl(hint.videoSrc);
      if (byPlayer) return byPlayer;
    }
    return getActiveMediaElement(hint);
  }


  // ─────────────────────────────────────────────────────────────────────
  //  Image URL formatting
  // ─────────────────────────────────────────────────────────────────────

  /**
   * Normalize a Twitter image URL into a shape where:
   *  - the *path* carries a real file extension (.jpg / .png / etc),
   *    not the `?format=` query param;
   *  - quality is `name=orig`.
   *
   * Required for downstream filename derivation — fetchMediaBlob in
   * background.js extracts the extension by string-splitting on '.',
   * which only works if the path actually has one. Without this,
   * twimg URLs like
   *   https://pbs.twimg.com/media/<id>?format=jpg&name=small
   * produce broken filenames containing a slash, and the server
   * writes them as a folder + extensionless file.
   */
  function formatTwitterMediaUrl(originalUrl) {
    if (!originalUrl) return null;

    try {
      const url = new URL(originalUrl);

      if (/\/media\/[^/?#]+\.(jpg|jpeg|png|gif|webp)(\?|$)/i.test(originalUrl) &&
          url.searchParams.get('name') === 'orig') {
        return originalUrl;
      }

      let format = 'jpg';
      const formatParam = url.searchParams.get('format');
      if (formatParam) {
        format = formatParam.toLowerCase();
      } else {
        const m = url.pathname.match(/\.([a-z0-9]{3,4})$/i);
        if (m) format = m[1].toLowerCase();
      }

      const cleanPath = url.pathname.replace(/\.[a-z0-9]{3,4}$/i, '');
      return `https://${url.hostname}${cleanPath}.${format}?name=orig`;
    } catch (err) {
      console.error("Twitter URL formatting failed:", err, originalUrl);
      return originalUrl;
    }
  }


  // ─────────────────────────────────────────────────────────────────────
  //  Public API
  // ─────────────────────────────────────────────────────────────────────

  return {
    canHandle(url) {
      return /^https?:\/\/(?:[\w-]+\.)?(?:twitter\.com|x\.com)\//.test(url);
    },

    /**
     * Returns canonical tags for the active tweet. `hint.imageUrl`
     * (set by content.js on right-click) takes priority over the
     * visible-image heuristic when locating the source tweet.
     */
    extractTags(hint) {
      const tags = [];

      const imageEl = targetForHint(hint);
      const container = getTweetContainerForImage(imageEl);
      /*  THE PERMALINK NEEDS NO CONTAINER, and this returned before reading
          it: on x-web there is no tweet box around the media, so every save
          came back with an empty tag list — no artist in the payload, and
          the archive's own answer drawn as a REFERENCE pill, which carries
          no × and never reaches the save. That pair of symptoms is this
          line. */
      if (!container) {
        const only = statusPathHandle();
        if (only) tags.push(`artist:${only}`);
        return tags;
      }

      /*  `artist:` IS A POSITION AND NOT A CLAIM. The prefix says which of
          the archive's two tables the word belongs in — a handle says who
          MADE a picture, a key says what it is OF — and `flatfoxSplitTags`
          is what reads it back off. The @ goes because both roads over
          there strip it anyway. */
      /*  THREE WAYS TO THE SAME NAME, in order of how local they are.
          The name block is the old client's. x-web has none, so the next
          answer is the PERMALINK INSIDE THIS CELL — `/<handle>/status/<id>`
          is on every tweet wherever it is listed, and it is the only one of
          the three that is right on a page listing many. The address bar is
          last and only speaks on a status page: on `/i/history` it says
          nothing, which is how a save from there went up with no artist at
          all while the archive's own answer sat beside it as a reference
          pill nobody could remove. */
      const handle = extractHandleFromContainer(container)
        ?? (extractStatusFromContainer(container)?.handle
            ? `@${extractStatusFromContainer(container).handle}` : null)
        ?? (statusPathHandle() ? `@${statusPathHandle()}` : null);
      if (handle && handle.length > 1) tags.push(`artist:${handle.slice(1)}`);

      /*  AND A HASHTAG GOES BARE. X has no categories — the archive calls it
          a flat site and folds every key from here to `general` — so a
          category chosen at this end is one no twitter rule may name, which
          is exactly how `#お酒絵` used to miss. The `#` goes for the same
          reason the @ does: `readContentKey` strips it.
          DEDUPED ON THE WORD, because a tweet may carry the same hashtag
          twice and two identical pills say nothing the first did not. */
      for (const tag of extractHashtagsFromContainer(container)) {
        const word = tag.replace(/^#+/, '');
        if (word && !tags.includes(word)) tags.push(word);
      }

      return tags;
    },

    /**
     * The raw media URL on the page. For a video this is its poster
     * (or the player's blob: handle if the poster has been dropped) —
     * neither is savable as it stands, which is what resolveMedia is
     * for. Left un-normalized so resolveMedia can still recognize it.
     */
    extractImageUrl(hint) {
      const el = targetForHint(hint);
      if (!el) return null;
      if (el.tagName === 'VIDEO') {
        return el.poster || el.currentSrc || el.src || null;
      }
      return el.src ? formatTwitterMediaUrl(el.src) : null;
    },

    /**
     * Decide what actually gets saved, and under which source.
     *
     * Returns { url, source, mediaType, posterUrl } or
     * { error, source }. The caller aborts on an error instead of
     * falling back to the poster: a poster frame filed as if it were
     * the video is a worse outcome than a failed save.
     *
     * `hint.videoSrc` is the blob: URL from a right-click on a video.
     * It can't be downloaded, but it does say which of the players on
     * the page was clicked, with no guessing.
     */
    async resolveMedia(rawUrl, hint) {
      const target = findMediaElementByUrl((hint && hint.videoSrc) || rawUrl) ||
                     targetForHint(hint);
      const container = getTweetContainerForImage(target);
      const status = resolveStatus(container, target || (hint && hint.element));
      const source = status ? status.url : window.location.href;

      const video = (target && target.tagName === 'VIDEO')
        ? target
        : (isVideoThumbUrl(rawUrl) ? videoElementFor(target) : null);
      const wantsVideo = !!video || isVideoThumbUrl(rawUrl) || !!(hint && hint.videoSrc);

      if (!wantsVideo) {
        const url = formatTwitterMediaUrl(rawUrl);
        return url
          ? { url, source, mediaType: 'image' }
          : { error: 'No image found on this tweet.', source };
      }

      const poster = (video && video.poster) || (isVideoThumbUrl(rawUrl) ? rawUrl : null);

      // Cheapest routes first: both of these need no network at all.
      const direct = directVideoSrc(video) || gifMp4FromThumb(poster);

      console.log('[kaali] video target', {
        rawUrl,
        element: target && target.tagName,
        statusId: status && status.id,
        poster,
        direct
      });

      if (direct) return { url: direct, source, mediaType: 'video', posterUrl: poster };

      if (!status) {
        return {
          error: 'Found a video but not the tweet it belongs to — open the tweet itself and retry.',
          source
        };
      }

      // Last route: the background page asks Twitter's own embed
      // endpoint for the file list. It has to happen there — a
      // content script's fetch is bound by x.com's CORS.
      const res = await browser.runtime.sendMessage({
        action: 'twitter-resolve-video',
        statusId: status.id,
        posterUrl: poster
      });

      if (res && res.success && res.url) {
        return { url: res.url, source, mediaType: 'video', posterUrl: poster };
      }
      return {
        error: `Could not resolve the video file (${(res && res.error) || 'no answer'}) ` +
               `— tweet ${status.id}.`,
        source
      };
    },

    /**
     * Extra click targets for the image picker. A video post has no
     * <img> left to click once its player has mounted, and the player
     * covers its own poster with controls, so the box itself has to
     * be clickable.
     */
    getSelectableMediaTargets() {
      const out = [];
      const add = (el) => { if (el && !out.includes(el)) out.push(el); };

      for (const v of document.querySelectorAll('video')) {
        add(playerBoxFor(v));
        add(v.closest(SEL.player));
      }

      // A video whose player has not mounted is still just a poster
      // under a play button, and the button swallows the click.
      for (const img of document.querySelectorAll('img[src]')) {
        if (isVideoThumbUrl(img.src)) add(playerBoxFor(img));
      }

      return out;
    },

    /** What clicking one of those targets stands for. */
    mediaUrlForElement(el) {
      if (!el) return null;
      if (el.tagName === 'IMG') return el.src || null;
      if (el.tagName === 'VIDEO') return el.poster || el.currentSrc || el.src || null;

      const v = el.querySelector && el.querySelector('video');
      if (v) return v.poster || v.currentSrc || v.src || null;

      const img = el.querySelector && el.querySelector('img');
      return img ? img.src : null;
    },

    /**
     * Called by content.js's right-click handler with `info.srcUrl`.
     * Normalizes the URL so background.js's fetchMediaBlob can derive
     * a sensible filename. No-op for non-twimg URLs.
     */
    normalizeImageUrl(url) {
      if (!url) return url;
      if (!url.includes('twimg.com')) return url;
      return formatTwitterMediaUrl(url);
    },

    /**
     * The media under a pointer, or null. A READ, like everything else in
     * here: it names the thing to save and changes nothing.
     *
     * NOT `getGalleryImagesToHighlight`, which answers the same question
     * for a different caller and REWRITES every `src` it touches on the way
     * — correct for a one-shot highlight pass over the page, ruinous for
     * something asked on every mouseover.
     *
     * THE PLAYER BOX BEFORE THE PICTURE INSIDE IT. A mounted player covers
     * its own poster with controls, so a pointer over a video is over a
     * button more often than over the frame — the same reason
     * `getSelectableMediaTargets` contributes the box rather than the
     * poster.
     *
     * AND AN AVATAR IS NOT MEDIA: `/media/` in the path is what separates a
     * picture in a post from a profile image, a card thumbnail and an emoji.
     */
    /* ── THE PROFILE, WHICH IS NOT A TWEET ──────────────────────────────
     *
     * `ArtistBadge` asks this and knows nothing about X, the same bargain
     * `saveableMediaAt` makes with `SaveBadge`: a second site offering these
     * three answers gets the same button for free, and the knowledge of what
     * a profile header looks like stays in the file that owns it.
     *
     * NULL MEANS "NOT A PROFILE" and is the common case — every tweet, every
     * search, every list. Cheap because it reads the path first.
     */
    profileAt() {
      const parts = location.pathname.split('/').filter(Boolean);
      if (parts.length !== 1) return null;
      const handle = parts[0];
      /*  X's own words are not handles — the same list `handle()` keeps for
          `/i/web/status/…`, plus the sections that live at the top level. */
      if (RESERVED_PATHS.has(handle.toLowerCase())) return null;
      if (!/^[A-Za-z0-9_]{1,15}$/.test(handle)) return null;

      const col = document.querySelector('[data-testid="primaryColumn"]');
      if (!col) return null;
      /*  THE NAME LINE AND NOT THE FOLLOW BUTTON. Anchoring on Follow put the
          badge over the "..." menu beside it — that corner is already three
          controls deep — while the line the name sits on has nothing to its
          right.
          `[data-testid="UserName"]` is the whole block; its FIRST
          `div[dir="ltr"]` is the display-name line (name, verified tick, and
          whatever else has been hung off it) and the second is the handle.
          Follow stays as the fallback, so a renamed testid moves the badge
          rather than deleting it. */
      const nameLine = col.querySelector(
        '[data-testid="UserName"] div[dir="ltr"]')
        ?? col.querySelector('[data-testid="UserName"]');
      const anchor = nameLine ?? col.querySelector(
        '[data-testid$="-follow"], [data-testid$="-unfollow"], '
        + '[data-testid="editProfileButton"]');
      if (!anchor) return null;

      /*  READ OFF THE RENDERED PAGE and not from any API: the img is there
          because the viewer is allowed to see it, and that permission is the
          whole thing this road exists to borrow. X walls adult-flagged
          profiles from anyone signed out, so the archive cannot read them
          itself — a logged-in tab can. */
      const avEl = col.querySelector('a[href$="/photo"] img[src*="profile_images"]')
        ?? col.querySelector('img[src*="profile_images"]');
      const bnEl = col.querySelector('a[href$="/header_photo"] img[src*="profile_banners"]')
        ?? col.querySelector('img[src*="profile_banners"]');

      return {
        site: 'twitter',
        handle,
        anchor,
        /*  WHICH SIDE TO SIT ON, said by the site rather than guessed by the
            badge: there is room after the name and none after Follow. */
        anchorSide: nameLine ? 'after' : 'before',
        /*  `_400x400` BECAUSE THE CARD IS FORTY PIXELS. The header renders
            `_200x200` and the original can be two megabytes the archive
            throws away; 400 is the largest size X names on every account. */
        avatar: avEl?.src
          ? avEl.src.replace(/_(normal|bigger|mini|\d+x\d+)\.(jpg|jpeg|png|webp|gif)$/i,
                             '_400x400.$2')
          : null,
        /*  600x200 IS THE ARCHIVE'S PREFERENCE: it stores the backdrop 48
            wide, so anything larger is bytes spent on pixels it averages
            away. */
        banner: bnEl?.src ? bnEl.src.replace(/\/\d+x\d+(\?.*)?$/, '/600x200') : null,
      };
    },

    saveableMediaAt(node) {
      if (!node || typeof node.closest !== 'function') return null;
      const box = node.closest(SEL.player);
      if (box) return box;
      /*  AND A PICTURE UNDER A PRESS-CATCHER. A history cell lays a
          transparent layer over its thumbnail, so `e.target` is that layer
          and `closest` — which only ever looks UP — sees no picture: the
          badge appeared in single-post view and nowhere else. Look down
          instead, from the smallest box that holds one.
          ONE PICTURE, OR THE ONE UNDER THE POINTER. A four-up grid has four,
          and returning the first would badge the wrong one, so geometry
          decides there and nothing is offered if that is ambiguous too. */
      const near = (() => {
        for (let el = node.nodeType === 1 ? node : node.parentElement, up = 0;
             el && up < 6; el = el.parentElement, up += 1) {
          const imgs = el.querySelectorAll ? [...el.querySelectorAll(SEL.photo)] : [];
          if (!imgs.length) continue;
          /*  OVER IT, NOT MERELY NEAR IT. Walking up six levels finds the
              tweet's picture from its TEXT as readily as from the layer on
              top of it, which would badge a photo while the pointer is on a
              sentence. The press-catcher this exists for covers the
              picture, so overlap is the thing that separates the two.
              NO GEOMETRY MEANS NO OPINION: a zero-sized rect is a headless
              DOM or an element not laid out yet, and there the single
              candidate is still the answer. */
          const r = (node.getBoundingClientRect && node.getBoundingClientRect()) || null;
          const blind = !r || (!r.width && !r.height);
          if (imgs.length === 1) {
            if (blind) return imgs[0];
            const b = imgs[0].getBoundingClientRect();
            const over = r.left < b.right && r.right > b.left
                      && r.top < b.bottom && r.bottom > b.top;
            return over ? imgs[0] : null;
          }
          if (blind) return null;
          const x = r.left + r.width / 2, y = r.top + r.height / 2;
          return imgs.find((i) => {
            const b = i.getBoundingClientRect();
            return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom;
          }) ?? null;
        }
        return null;
      })();
      if (near) return near;

      /*  AND A PLAYER THAT WEARS NEITHER NAME. Those two testids are not on
          every build X ships — measured on a page where both counts were 0
          and the `<video>` was right there — so the badge never appeared for
          any video on that client. The element itself is the one thing that
          is always present: walk up to the smallest box that contains it,
          which is the player whatever it is called this week. */
      const vid = videoElementFor(node)
        ?? (node.tagName === 'VIDEO' ? node : null);
      if (vid) {
        for (let el = vid; el && el !== document.body; el = el.parentElement) {
          if (el !== vid && el.querySelector('video') === vid) return el;
        }
        return vid;
      }
      return node.closest(SEL.photo);
    },

    getGalleryImagesToHighlight() {
      const elements = document.querySelectorAll(SEL.photo);

      elements.forEach(el => {
        if (el.tagName === 'IMG') {
          el._originalSrc = el.src;
          el.src = formatTwitterMediaUrl(el.src);
        }
      });

      return elements;
    },

    // Exposed for testing / console debugging
    detectTwitterView,
    RESERVED_PATHS,
    formatTwitterMediaUrl,
    extractMediaId,
    findImageByUrl,
    getActiveImageElement,
    getTweetContainerForImage,
    extractHandleFromContainer,
    extractHashtagsFromContainer,
    extractStatusFromContainer,
    resolveStatus,
    statusNearElement,
    isVideoThumbUrl,
    findMediaElementByUrl,
    videoElementFor,
    gifMp4FromThumb,
    getActiveMediaElement,
    playerBoxFor
  };
})();
