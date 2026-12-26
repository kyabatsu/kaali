/**
 * Danbooru content extractor
 *
 * THE PRINTED WORD IS NOT THE TAG. Danbooru shows `phase connect` and the tag
 * is `phase_connect`; the archive's `readContentKey` refuses a key with a
 * space, returns null, and the push reports it unreadable to nowhere anybody
 * looks. So every multi-word tag was dropped in silence — on a normal post
 * that is every copyright, every character and most of the meta. It reads as
 * a site whose categories collapsed into general; it is a site whose
 * categorised words were being deleted one at a time. The identical fault
 * `rule34.js` carried for a year and a half.
 *
 * `data-tag-name` FIRST, AND THE HREF BEHIND IT. This site is the only one
 * here that states the name outright, so it is read outright — no query to
 * split and no escapes to undo. The honest limit of that: on an ordinary tag
 * the href says the same thing, because `URLSearchParams` turns
 * `clio_aite_%28clio_2.0%29` back into `clio_aite_(clio_2.0)` anyway. Where
 * the attribute earns its place is a tag drawn without a search link, which
 * is the only state where one of the two is empty. `konachan.js` reads its
 * own `data-name`; `rule34.js` and `yandere.js` read hrefs because their
 * sites offer nothing else.
 *
 * AND THE CONTAINER IS A CLASS, NOT AN ID. The list is
 * `div.tag-list.categorized-tag-list` holding a `<ul>` per category. This
 * selected `#tag-list`, and if that id has gone the selector matched NOTHING
 * — not "the multi-word ones were lost" but "no tags at all". Both spellings
 * are accepted now, and neither is required: what identifies a tag is the
 * `tag-type-N` on its own `<li>`.
 */
window.TagSaver = window.TagSaver || {};
window.TagSaver.DanbooruExtractor = (function() {

  //  Danbooru's own category numbers. 2 is unused; anything it grows that is
  //  not in here lands in `general`, which is what an unmarked tag is.
  const CATEGORY = {
    0: 'general', 1: 'artist', 3: 'copyright', 4: 'character', 5: 'meta',
  };

  /** The canonical name, in the three places it might be, best first. */
  function tagNameFromLi(li) {
    const data = (li.getAttribute('data-tag-name') || '').trim();
    if (data) return data;
    /*  The href, the way rule34 reads its own. `URLSearchParams` undoes the
        percent-escapes a booru wraps round brackets. */
    const link = li.querySelector('a.search-tag[href*="tags="]');
    const href = link ? (link.getAttribute('href') || '') : '';
    if (href.includes('?')) {
      try {
        const name = new URLSearchParams(href.slice(href.indexOf('?') + 1)).get('tags');
        if (name && name.trim()) return name.trim();
      } catch { /* fall through to the printed form */ }
    }
    /*  THE FALLBACK UNDERSCORES WHAT IS ON SCREEN, which is a guess at what
        the other two would have said — but a guess the archive can read beats
        a faithful copy it throws away. */
    const shown = (link ? link.textContent : '').trim();
    return shown ? shown.replace(/\s+/g, '_') : null;
  }

  return {
    /**
     * Check if this extractor can handle the given URL
     * @param {string} url - URL to check
     * @returns {boolean} - Whether this extractor can handle the URL
     */
    canHandle(url) {
      return url.includes('danbooru.donmai.us');
    },
    
    /**
     * Get the tag category based on Danbooru class
     * @param {Element} container - DOM element containing the tag
     * @returns {string} - Category name
     */
    getTagCategory(container) {
      for (const cls of container.classList) {
        if (cls.startsWith('tag-type-')) {
          return CATEGORY[cls.slice('tag-type-'.length)] || 'general';
        }
      }
      return 'general'; // Default category
    },

    /**
     * Extract tags from the current Danbooru page
     * @returns {Array<string>} - Array of extracted tags with categories
     */
    extractTags() {
      const tags = [];

      try {
        /*  BOTH SPELLINGS OF THE CONTAINER, because the id this used to
            depend on may be gone. A comma selector returns each node once,
            so a page carrying both cannot double-count. */
        let items = document.querySelectorAll(
          '.tag-list li[class*="tag-type-"], #tag-list li[class*="tag-type-"]');
        /*  AND IF NEITHER WRAPPER IS THERE, the `<li>` still says what it is.
            Scoped first rather than straight to this, because an edit form
            draws related tags with the same class and they are not on the
            post. */
        if (!items.length) {
          items = document.querySelectorAll('li[data-tag-name][class*="tag-type-"]');
        }

        items.forEach((li) => {
          const category = this.getTagCategory(li);
          const tagName = tagNameFromLi(li);
          if (tagName) tags.push(`${category}:${tagName}`);
        });
      } catch (error) {
        console.error('Error extracting Danbooru tags:', error);
      }

      return tags;
    },
    
    /**
     * Extract the main image URL from the current Danbooru page
     * @returns {string|null} - Image URL or null if not found
     */
    extractImageUrl() {
      // 1. The download link in the sidebar — most reliable.
      //    Href is the full original with ?download=1 appended.
      const downloadLink = document.querySelector('a[download][href*="/original/"]');
      if (downloadLink && downloadLink.href) {
        return downloadLink.href.replace(/[?&]download=1\b/, '');
      }

      // 2. Fall back to data-file-url on the post container.
      const container = document.querySelector('.image-container[data-file-url], #image[data-file-url]');
      if (container) {
        const dataUrl = container.getAttribute('data-file-url');
        if (dataUrl) return dataUrl;
      }

      // 3. Last resort: displayed image (may be the 850px sample).
      const mainImage = document.querySelector('#image');
      return mainImage ? mainImage.src : null;
    },

    /**
     * Get gallery images that should be checked for highlighting
     * @returns {NodeList} - NodeList of image elements to process for highlighting
     */
    getGalleryImages() {
      // For Danbooru, get thumbnail images from post-preview elements in gallery view
      const thumbnails = document.querySelectorAll('.post-preview img.post-preview-image');
      if (thumbnails && thumbnails.length > 0) {
        return thumbnails;
      }
      
      // For Danbooru post view, don't process (we're already saving that main image)
      const postView = document.querySelector('#image');
      if (postView) {
        return [postView];
      }

      // Fallback: if no images found, return an empty array
      console.log('No Danbooru gallery images found');
      return [];
    }
  };
})();