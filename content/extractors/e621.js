/**
 * e621 / e926 content extractor
 *
 * e621 has a few quirks compared to its danbooru-derived cousins:
 *
 *   1. Six categories on most pages: artist, character, copyright,
 *      general, meta, species — plus rarer ones (lore, invalid) we
 *      may also see. Of these, only five map to our internal taxonomy.
 *      species and lore fold into general; invalid tags are filtered
 *      out entirely (they're scheduled-for-removal markers, not real
 *      content tags).
 *
 *   2. The displayed <img id="image"> is usually a downscaled sample,
 *      not the original. The full-resolution URL lives on
 *      <section id="image-container"> as data-file-url, which is
 *      authoritative and present whether or not the user is logged in.
 *      We use that, with the sidebar's "Download" / "view original"
 *      links as fallbacks before resorting to the displayed src.
 *
 *   3. Tag names on each <li> are in two forms:
 *        - data-name="jiangshi_%28artist%29"   (URL-encoded canonical)
 *        - <span class="tag-list-name">jiangshi (artist)</span>  (display)
 *      We always use data-name + decodeURIComponent — underscores stay
 *      underscores, parens round-trip correctly, and we don't have to
 *      worry about whitespace normalization.
 */
window.TagSaver = window.TagSaver || {};

window.TagSaver.E621Extractor = (function() {

  // e621's categories -> our five canonical buckets. Anything not
  // listed (or listed as null) is dropped.
  const CATEGORY_MAP = {
    artist:    'artist',
    character: 'character',
    copyright: 'copyright',
    general:   'general',
    meta:      'meta',
    species:   'general',  // species folds into general
    lore:      'general',  // lore likewise
    invalid:   null,       // filter these out
  };

  return {
    /**
     * Both e621.net (main) and e926.net (SFW mirror) use identical
     * markup; canHandle covers both.
     */
    canHandle(url) {
      return url.includes('e621.net') || url.includes('e926.net');
    },

    /**
     * Walk every #tag-list <li>, read data-category + data-name, map
     * to our taxonomy, emit "category:name" strings.
     *
     * data-name is URL-encoded — e.g. "cuff_%28restraint%29" — so we
     * decode it back to "cuff_(restraint)" before emitting.
     */
    extractTags() {
      const tags = [];
      const items = document.querySelectorAll('#tag-list li.tag-list-item[data-name][data-category]');

      items.forEach(li => {
        const rawCategory = li.getAttribute('data-category');
        const mappedCategory = CATEGORY_MAP[rawCategory];
        if (!mappedCategory) return;  // unknown or deliberately filtered (invalid)

        const rawName = li.getAttribute('data-name') || '';
        let tagName;
        try {
          tagName = decodeURIComponent(rawName);
        } catch {
          // Malformed escapes — fall back to the raw value rather than skip
          tagName = rawName;
        }
        tagName = tagName.trim();
        if (!tagName) return;

        tags.push(`${mappedCategory}:${tagName}`);
      });

      return tags;
    },

    /**
     * Priority chain for the original full-resolution image:
     *
     *   1. #image-container[data-file-url] — server-rendered, full-res,
     *      present for both anonymous and logged-in users.
     *   2. a.ptbr-etc-download[href] — sidebar "Download" button. Same
     *      URL but matched separately in case markup shifts.
     *   3. #image-resize-link[href] — "view original" link, only shown
     *      when the displayed image is a sample.
     *   4. #image[src] — last resort. May be the sample, but better
     *      than nothing.
     */
    extractImageUrl() {
      const container = document.querySelector('#image-container[data-file-url]');
      if (container) {
        const fileUrl = container.getAttribute('data-file-url');
        if (fileUrl) return fileUrl;
      }

      const downloadLink = document.querySelector('a.ptbr-etc-download[href]');
      if (downloadLink && downloadLink.href) return downloadLink.href;

      const resizeLink = document.querySelector('#image-resize-link[href]');
      if (resizeLink && resizeLink.href) return resizeLink.href;

      const mainImage = document.querySelector('#image');
      return mainImage ? mainImage.src : null;
    },

    /**
     * Gallery / search results pages use <article class="thumbnail">
     * containing an <img>. On a post-view page #image is the only
     * image of interest.
     */
    getGalleryImages() {
      // Search / index / pool pages
      const thumbnails = document.querySelectorAll('article.thumbnail img');
      if (thumbnails && thumbnails.length > 0) {
        return thumbnails;
      }

      // Single-post page
      const postImage = document.querySelector('#image');
      if (postImage) return [postImage];

      return [];
    },
  };
})();
