/**
 * Rule34.xxx content extractor
 *
 * THE WORD AND NOT THE WAY IT IS PRINTED. rule34.xxx shows its tags with
 * spaces -- "phase connect" -- while the tag is `phase_connect`, and the
 * archive refuses a key with a space in it: `readContentKey` returns null and
 * the word is reported unreadable, not parked and not attached. So every
 * multi-word tag was silently deleted at save time, which on a normal post is
 * every copyright, character, artist and meta tag, leaving only the
 * single-word general ones. It read as a site whose categories had been
 * collapsed; it was a site whose categorised tags were being thrown away.
 *
 * The canonical form is in the link each tag points at, which is where this
 * reads it from -- the same way `yandere.js` reads its own.
 */
window.TagSaver = window.TagSaver || {};

window.TagSaver.Rule34Extractor = (function() {

  //  rule34's own category names -> ours. Anything it grows that is not in
  //  here lands in `general`, which is what an unmarked tag is.
  const CATEGORY_MAP = {
    artist: 'artist',
    character: 'character',
    copyright: 'copyright',
    general: 'general',
    metadata: 'meta',
  };

  /** The `tag-type-<x>` on the <li>, as the site spells it. */
  function categoryFromClassList(li) {
    for (const cls of li.classList) {
      if (cls.startsWith('tag-type-')) return cls.slice('tag-type-'.length);
    }
    return null;
  }

  /** The tag itself, out of the href rather than off the screen.
   *
   *    <a href="index.php?page=post&s=list&tags=phase_connect">phase connect</a>
   *
   *  `URLSearchParams` decodes the percent-escapes a booru wraps round
   *  brackets in, so `nishikigi_chisato_%28lycoris_recoil%29` comes back
   *  whole.
   *  THE FALLBACK UNDERSCORES THE DISPLAYED TEXT, which is a guess at what
   *  the href would have said -- but a guess the archive can read beats a
   *  faithful copy that it cannot.
   */
  function tagNameFromLi(li) {
    const link = li.querySelector('a[href*="tags="]');
    if (!link) return null;
    const href = link.getAttribute('href') || '';
    const q = href.slice(href.indexOf('?') + 1);
    let name = null;
    try { name = new URLSearchParams(q).get('tags'); } catch { name = null; }
    if (!name) name = (link.textContent || '').trim().replace(/\s+/g, '_');
    return name ? name.trim() : null;
  }

  return {
    /**
     * Check if this extractor can handle the given URL
     * @param {string} url - URL to check
     * @returns {boolean} - Whether this extractor can handle the URL
     */
    canHandle(url) {
      return url.includes('rule34.xxx');
    },
    
    /**
     * Extract tags from the current Rule34 page
     * @returns {Array<string>} - Array of extracted tags with categories
     */
    extractTags() {
      const tags = [];

      try {
        /*  SELECTED ON THE CATEGORY, as every other booru extractor here
            does. This used to select `li.tag` and then test four class names,
            defaulting to general -- so a renamed class would have produced a
            page of general tags rather than nothing, which is the quiet
            failure this file was already having for another reason. The
            header <li>s carry no class and are skipped by the same rule that
            used to skip them. */
        const items = document.querySelectorAll('#tag-sidebar li[class*="tag-type-"]');

        items.forEach((li) => {
          const raw = categoryFromClassList(li);
          if (!raw) return;
          const category = CATEGORY_MAP[raw] || 'general';

          const tagName = tagNameFromLi(li);
          if (!tagName) return;

          tags.push(`${category}:${tagName}`);
        });
      } catch (error) {
        console.error('Error extracting Rule34 tags:', error);
      }

      return tags;
    },
    
    /**
     * Extract the main image URL from the current Rule34 page
     * @returns {string|null} - Image URL or null if not found
     */
    extractImageUrl() {
      try {
        // Try to get the original image link first (bold link in the sidebar)
        const originalLink = document.querySelector('.link-list a[style*="font-weight: bold"]');
        if (originalLink) {
          return originalLink.href;
        }
        
        // If no direct link, get the main image
        const mainImage = document.querySelector('#image');
        return mainImage ? mainImage.src : null;
      } catch (error) {
        console.error('Error extracting Rule34 image URL:', error);
        return null;
      }
    },

    /**
     * Get gallery images that should be checked for highlighting
     * @returns {NodeList|Array} - NodeList or Array of image elements to process for highlighting
     */
    getGalleryImages() {
      try {
        // Check for thumbnails on search/index pages
        const thumbnails = document.querySelectorAll('span.thumb img.preview');
        if (thumbnails && thumbnails.length > 0) {
          console.log(`Found ${thumbnails.length} Rule34 thumbnails`);
          return thumbnails;
        }
        
        // For post view page, don't process (we're already saving that main image)
        const postView = document.querySelector('#image');
        if (postView) {
          return [postView];
        }
        
        // Default: return empty array
        console.log('No Rule34 gallery images found');
        return [];
      } catch (error) {
        console.error('Error getting Rule34 gallery images:', error);
        return [];
      }
    }
  };
})();