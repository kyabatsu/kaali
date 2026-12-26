/**
 * pawchive.pw — a post, and every file on it.
 *
 * THE FIRST SITE WHOSE UNIT OF SAVE IS NOT ONE PICTURE. Every other
 * extractor here answers "what is the image on this page"; a pawchive post
 * is a creator's drop and holds anywhere from one file to thirty. So this
 * one also answers `getPostFiles()`, and `content.js` opens the contact
 * sheet instead of the single panel when it does.
 *
 * IT READS THE ANCHOR, NEVER THE THUMBNAIL. The page gives both:
 *
 *   thumb  https://img.pawchive.pw/thumbnail/data/b1/d9/<hash>.png
 *   full   https://n4.pawchive.pw/data/1b1/d9/<hash>.png?f=Baesquat.png
 *
 * The two paths do not agree — `b1/d9` against `1b1/d9` — so a full URL
 * derived from a thumbnail by rule would be wrong, and wrong in a way that
 * only shows up as a 404 at save time. The `<a>` already holds the real one
 * AND the original filename in `?f=`, which is what names the upload.
 *
 * `canHandle` IS NARROW ON PURPOSE: a post with files, and nothing else.
 * A pawchive listing or profile falls through to the generic extractor,
 * answers no, and F2 does exactly what it does on any unknown page. The new
 * surface cannot reach anything it was not pointed at.
 */
window.TagSaver = window.TagSaver || {};

window.TagSaver.PawchiveExtractor = (function () {
  const HOST = /(^|\.)pawchive\.pw$/i;

  function onPawchive(url) {
    try { return HOST.test(new URL(url).hostname); } catch { return false; }
  }

  /** The post section, or null when this page is not one. */
  function postEl() {
    const sec = document.querySelector('#page.site-section--post')
      || document.querySelector('section.site-section--post[data-id]');
    return sec && sec.dataset && sec.dataset.id ? sec : null;
  }

  /** Every image file on the post, read off its anchor.
   *
   *  SCOPED TO THE FILE BLOCKS. `.image-link` is also the creator's avatar in
   *  the header, and an anchor with no picture inside it is an attachment —
   *  a zip, a psd — which this sheet has nothing to show for.
   *  DEDUPED BY URL, because kemono-shaped pages list a file twice when it is
   *  both the preview and an attachment.
   */
  function getPostFiles() {
    const sec = postEl();
    if (!sec) return [];
    const out = [], seen = new Set();
    const blocks = sec.querySelectorAll('.post__files a[href], .post__attachments a[href]');
    for (const a of blocks) {
      const img = a.querySelector('img');
      if (!img) continue;
      const full = a.href;
      if (!full || seen.has(full)) continue;
      seen.add(full);
      /*  `data-src` FIRST. The images are lazy and a thumbnail that has not
          been scrolled to may still be carrying a placeholder in `src`. This
          is only the picture the sheet DRAWS — what gets saved is `full`. */
      const thumb = img.getAttribute('data-src') || img.getAttribute('src') || full;
      let name = a.getAttribute('download') || '';
      if (!name) {
        try { name = new URL(full, location.href).searchParams.get('f') || ''; } catch { /* no name */ }
      }
      out.push({ full, thumb, name: name || null });
    }
    return out;
  }

  /** Who posted it and what they called it. */
  function getPostMeta() {
    const sec = postEl();
    if (!sec) return null;
    const txt = (sel) => (sec.querySelector(sel)?.textContent || '')
      .replace(/\s+/g, ' ').trim();
    return {
      service: sec.dataset.service || '',
      userId: sec.dataset.user || '',
      postId: sec.dataset.id || '',
      title: txt('.post__title'),
      creator: txt('.post__user-name'),
    };
  }

  function canHandle(url) {
    return onPawchive(url) && getPostFiles().length > 0;
  }

  /** The creator, as a handle for the archive to resolve.
   *
   *  THE NUMERIC ID AND NOT THE DISPLAY NAME, because the name is what a
   *  creator changes and the id is what the mirror hands out. It is mapped
   *  once in the archive and then every post by them resolves; the name is
   *  drawn in the sheet instead, so there is something human on screen while
   *  the mapping is being made.
   *  `artist:` IS THE PREFIX THAT MAKES IT A HANDLE rather than a content
   *  key — see `flatfoxSplitTags` in background.js.
   */
  function extractTags() {
    const m = getPostMeta();
    return m && m.userId ? [`artist:${m.userId}`] : [];
  }

  /** The first file, for anything that still asks the single-image question. */
  function extractImageUrl() {
    return getPostFiles()[0]?.full ?? null;
  }

  /*  The highlighter's hook: which thumbnails on this page the archive may
      already have. Same list the sheet draws, so the two cannot disagree. */
  function getGalleryImages() {
    const sec = postEl();
    if (!sec) return [];
    return Array.from(sec.querySelectorAll('.post__files a[href] img, .post__attachments a[href] img'));
  }

  return {
    canHandle,
    extractTags,
    extractImageUrl,
    getGalleryImages,
    //  The two this surface is for. Nothing else in the extension calls
    //  these, which is what keeps the sheet off every other site.
    getPostFiles,
    getPostMeta,
  };
})();
