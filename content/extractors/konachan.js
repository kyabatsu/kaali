/**
 * Konachan content extractor (Moebooru)
 *
 * Konachan runs Moebooru, so the DOM looks similar to e621/danbooru
 * but the download mechanics are different and worth being deliberate
 * about:
 *
 *   - <img id="image"> displays the *sample* when the original is too
 *     large, or the original itself when it fits. There's no single
 *     "data-file-url" attribute we can lean on; the canonical full-res
 *     URL lives on the sidebar download links.
 *
 *   - The sidebar exposes up to two download links:
 *       a#png       "Download PNG (4.72 MB)"           — original PNG
 *       a#highres   "Download larger version (979 KB JPG)"  — larger JPG
 *     Konachan emits a#png only when the original is a PNG and the
 *     site has additionally generated a JPG variant. When present,
 *     a#png is the truest original (no recompression). Otherwise
 *     a#highres is the best we can get.
 *
 *   - On posts where the image is small enough that no sample/JPG
 *     was generated, neither link exists and #image is itself the
 *     full-resolution original.
 *
 *   - Note that a#highres-show ("View larger") points to the same URL
 *     as a#highres but is the in-browser viewer link, not the download
 *     link. We match a#highres specifically.
 *
 * Tag categories come from data-type. Moebooru's vocabulary doesn't
 * line up 1:1 with our five buckets — `style`, `circle`, and `faults`
 * are Moebooru-only — so they fold into `meta` rather than getting
 * dropped on the floor.
 */
window.TagSaver = window.TagSaver || {};

window.TagSaver.KonachanExtractor = (function() {

  // Moebooru categories -> our internal taxonomy. Anything missing
  // here defaults to general (defensive — better to keep a stray tag
  // than drop it).
  const CATEGORY_MAP = {
    general:   'general',
    artist:    'artist',
    character: 'character',
    copyright: 'copyright',
    style:     'meta',   // style tags: 'uncensored', 'close-up', etc.
    circle:    'meta',   // doujin circle attribution
    faults:    'meta',   // image flaw markers: 'watermark', 'jpeg_artifacts'
  };

  return {
    /**
     * konachan.com (NSFW) and konachan.net (SFW mirror) share markup.
     */
    canHandle(url) {
      return url.includes('konachan.com') || url.includes('konachan.net');
    },

    /**
     * Walk #tag-sidebar <li>s, read data-type + data-name, emit
     * "category:name". Konachan's data-name is already in canonical
     * form (underscores, no URL escapes).
     */
    extractTags() {
      const tags = [];
      const items = document.querySelectorAll('#tag-sidebar li.tag-link[data-name][data-type]');

      items.forEach(li => {
        const rawType = li.getAttribute('data-type');
        const category = CATEGORY_MAP[rawType] || 'general';

        const tagName = (li.getAttribute('data-name') || '').trim();
        if (!tagName) return;

        tags.push(`${category}:${tagName}`);
      });

      return tags;
    },

    /**
     * Download priority:
     *   1. a#png  — original PNG (when site offers a PNG download)
     *   2. a#highres — larger JPG version (when image was sampled down)
     *   3. #image[src] — the displayed image IS the original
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
     * Index / search pages on Moebooru wrap thumbnails in
     * <span class="thumb"><a><img></a></span>. Single-post pages
     * just have #image.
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
