/**
 * Gelbooru content extractor
 *
 * THE SAME ENGINE AS rule34.xxx AND THE SAME FAULT. Gelbooru prints
 * `hikanari hina` and the tag is `hikanari_hina`; the archive's
 * `readContentKey` refuses a key with a space, so every multi-word tag went
 * unreadable and was dropped without a word — which on a normal post is every
 * copyright, character and meta tag. This read the printed form off the
 * second `<a>`.
 *
 * The canonical form is in the link each tag points at, and the markup is
 * rule34's markup down to the class names — `tag-type-artist`,
 * `tag-type-metadata` — so this reads it the way `rule34.js` does, with its
 * own copy rather than a shared one: these are two sites that happen to agree
 * today, and a shared reader would make the next divergence somebody else's
 * surprise.
 */
window.TagSaver = window.TagSaver || {};

window.TagSaver.GelbooruExtractor = (function() {

  /**
   * Collapse any duplicate slashes inside a URL's path. Gelbooru
   * sometimes serves <img src> like
   *   https://img2.gelbooru.com//images/a0/0c/<md5>.jpg
   * — browsers tolerate it when rendering, but the extension's own
   * fetch path (and various proxies / WAF rules) treats the
   * malformed path as either 404 or zero-byte, which surfaces as a
   * broken save. Routing through URL.pathname re-runs the WHATWG
   * parser on assignment, which gives us a clean output.
   */
  /** The tag itself, out of the href rather than off the screen.
   *
   *    <a href="index.php?page=post&s=list&tags=hikanari_hina">hikanari hina</a>
   *
   *  `URLSearchParams` decodes the percent-escapes a booru wraps round
   *  brackets, so `nishikigi_chisato_%28lycoris_recoil%29` comes back whole.
   */
  function tagNameFromLi(li) {
    const link = li.querySelector('a[href*="tags="]');
    if (!link) return null;
    const href = link.getAttribute('href') || '';
    let name = null;
    if (href.includes('?')) {
      try {
        name = new URLSearchParams(href.slice(href.indexOf('?') + 1)).get('tags');
      } catch { name = null; }
    }
    //  A guess the archive can read beats a faithful copy it throws away.
    if (!name) name = (link.textContent || '').trim().replace(/\s+/g, '_');
    return name && name.trim() ? name.trim() : null;
  }

  function normalizeGelbooruUrl(url) {
    if (!url) return url;
    try {
      const u = new URL(url);
      u.pathname = u.pathname.replace(/\/{2,}/g, '/');
      return u.toString();
    } catch {
      return url;
    }
  }

  return {
    /**
     * Check if this extractor can handle the given URL
     */
    canHandle(url) {
      return url.includes('gelbooru.com');
    },

    /**
     * Get the tag category based on Gelbooru class
     */
    getTagCategory(element) {
      if (element.classList.contains('tag-type-artist'))    return 'artist';
      if (element.classList.contains('tag-type-copyright')) return 'copyright';
      if (element.classList.contains('tag-type-character')) return 'character';
      if (element.classList.contains('tag-type-general'))   return 'general';
      if (element.classList.contains('tag-type-metadata'))  return 'meta';
      return 'general';
    },

    /**
     * Extract tags from the current Gelbooru page
     */
    extractTags() {
      const tags = [];

      /*  ON THE CATEGORY CLASS, not on five spellings of it under an id. The
          `?` wiki link beside each tag lives in a `<span class="sm-hidden">`
          and is skipped by looking for the link that carries `tags=` rather
          than by counting anchors — a site that adds a sixth link would have
          moved the one this used to take by position. */
      const tagElements = document.querySelectorAll('li[class*="tag-type-"]');

      tagElements.forEach(el => {
        const category = this.getTagCategory(el);
        const tagName = tagNameFromLi(el);
        if (tagName) tags.push(`${category}:${tagName}`);
      });

      return tags;
    },

    /**
     * Extract the main image URL from the current Gelbooru page.
     *
     * Priority:
     *   1. The post section's data-file-url. This is Gelbooru's
     *      authoritative URL — populated for logged-in users.
     *   2. The visible <img id="image"> src. For anonymous users the
     *      displayed image already IS the full-resolution one.
     *   3. As a last resort, reconstruct from data-md5 + data-file-ext.
     *
     * In every case the URL is run through normalizeGelbooruUrl to
     * collapse duplicate path slashes, which is the actual reason the
     * previous extractor produced "broken" saves: #image.src returns
     * URLs like https://img2.gelbooru.com//images/... and our fetch
     * code can't handle them.
     */
    extractImageUrl() {
      // 1. The "Original image" link in the sidebar — the canonical full-res URL,
      //    server-rendered with no double-slash quirks. Works for everyone.
      const originalLink = document.querySelector('a[style*="font-weight: bold"][href*="/images/"]');
      if (originalLink && originalLink.href) {
        return normalizeGelbooruUrl(originalLink.href);
      }

      // 2. data-file-url on the post container (logged-in users)
      const section = document.querySelector(
        'section.image-container[data-id], section[data-id]'
      );
      if (section) {
        const dataUrl = (section.getAttribute('data-file-url') || '').trim();
        if (dataUrl) return normalizeGelbooruUrl(dataUrl);
      }

      // 3. Displayed <img> — last resort, may be the sample
      const mainImage = document.querySelector('#image');
      if (mainImage && mainImage.src) {
        return normalizeGelbooruUrl(mainImage.src);
      }

      return null;
    },

    /**
     * Get gallery images that should be checked for highlighting
     */
    getGalleryImages() {
      // Search results page
      const thumbnails = document.querySelectorAll('article.thumbnail-preview img');
      if (thumbnails && thumbnails.length > 0) {
        return thumbnails;
      }

      // Post view — return the displayed image so it can also be
      // checked against the saved-images database.
      const postView = document.querySelector('#image');
      if (postView) return [postView];

      return [];
    },
  normalizeImageUrl: normalizeGelbooruUrl,
  };
})();
