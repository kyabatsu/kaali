/**
 * yande.re content extractor (Moebooru)
 *
 * yande.re also runs Moebooru, sharing the download-link pattern with
 * konachan (a#png > a#highres > #image fallback). The tag sidebar is
 * structured a bit differently though:
 *
 *   - <li> has only `class="tag-type-{category}"` — no data-name /
 *     data-type attributes like konachan or e621. We extract the
 *     category from the class, and the canonical tag name from the
 *     second <a>'s href ("/post?tags=NAME"). The visible text content
 *     uses spaces ("arino hiroshi") so the href is the only place the
 *     canonical underscored form lives.
 *
 *   - There are normally two <a>s per <li>: the wiki/info link ("?")
 *     and the tag search link. We match the search link via
 *     [href*="/post?tags="] which is unambiguous.
 *
 * Image extraction is identical to konachan since both sites are
 * Moebooru: a#png is the original PNG (only present when the site
 * stored a PNG and rendered a JPG sample), a#highres is the larger
 * JPG version, and #image is the displayed (often sampled) image as
 * a last resort.
 */
window.TagSaver = window.TagSaver || {};

window.TagSaver.YandereExtractor = (function() {

  // Same Moebooru -> internal taxonomy mapping as the konachan
  // extractor. Kept as its own object so the two extractors can
  // diverge later if needed without affecting each other.
  const CATEGORY_MAP = {
    general:   'general',
    artist:    'artist',
    character: 'character',
    copyright: 'copyright',
    style:     'meta',
    circle:    'meta',
    faults:    'meta',
  };

  /**
   * Pull the canonical category out of the <li>'s class list.
   * Returns the raw Moebooru category name (still needs CATEGORY_MAP
   * to translate to our taxonomy), or null if no tag-type-* class is
   * present.
   */
  function categoryFromClassList(li) {
    for (const cls of li.classList) {
      if (cls.startsWith('tag-type-')) {
        return cls.slice('tag-type-'.length);
      }
    }
    return null;
  }

  /**
   * Pull the canonical tag name out of the <li>'s tag-search <a>.
   * Returns the underscored form (e.g. "arino_hiroshi"), or null if
   * we can't find it.
   *
   * The tag-search anchor's href looks like "/post?tags=NAME". For
   * names that contain special characters (rare on yande.re — most
   * common is parens via "(series)"), we decode the percent-escapes.
   */
  function tagNameFromLi(li) {
    const link = li.querySelector('a[href*="/post?tags="]');
    if (!link) return null;

    const href = link.getAttribute('href') || '';
    const m = href.match(/[?&]tags=([^&#]+)/);
    if (!m) return null;

    let name;
    try {
      name = decodeURIComponent(m[1]);
    } catch {
      name = m[1];
    }
    return name.trim() || null;
  }

  return {
    canHandle(url) {
      return url.includes('yande.re');
    },

    extractTags() {
      const tags = [];
      const items = document.querySelectorAll('#tag-sidebar li[class*="tag-type-"]');

      items.forEach(li => {
        const rawCategory = categoryFromClassList(li);
        if (!rawCategory) return;

        const category = CATEGORY_MAP[rawCategory] || 'general';

        const tagName = tagNameFromLi(li);
        if (!tagName) return;

        tags.push(`${category}:${tagName}`);
      });

      return tags;
    },

    /**
     * Download priority (same as konachan):
     *   1. a#png — original PNG download (when site offers one)
     *   2. a#highres — larger JPG version (when image was sampled down)
     *   3. #image[src] — displayed image is the original
     */
    extractImageUrl() {
      const pngLink = document.querySelector('a#png[href]');
      if (pngLink && pngLink.href) return pngLink.href;

      const highresLink = document.querySelector('a#highres[href]');
      if (highresLink && highresLink.href) return highresLink.href;

      const mainImage = document.querySelector('#image');
      return mainImage ? mainImage.src : null;
    },

    /**
     * Moebooru index pages wrap thumbnails in span.thumb / li.thumb.
     * On post-view pages, #image is the sole interesting image.
     */
    getGalleryImages() {
      const thumbnails = document.querySelectorAll('.thumb img, span.thumb img, li.thumb img');
      if (thumbnails && thumbnails.length > 0) {
        return thumbnails;
      }

      const postImage = document.querySelector('#image');
      if (postImage) return [postImage];

      return [];
    },
  };
})();
