/**
 * Rule34.paheal content extractor
 *
 * BROKEN TWICE OVER, and the first one is why the second never showed. The
 * post page's tag table is
 *
 *   <td class="tag_name_cell"><a href="/post/list/Phase_Connect/1"
 *      class="tag" title="View all posts tagged Phase_Connect">Phase Connect</a>
 *
 * and this selected `a.tag_name`, a class that is not on it — so the post
 * view matched nothing and fell through to the hover branch, which reads
 * `data-tags` off a thumbnail and is the one road here that was ever right.
 *
 * AND THE PRINTED FORM AGAIN. `Phase Connect` against `Phase_Connect`: the
 * archive's `readContentKey` refuses a key with a space, so even where this
 * did read a tag it fed the one word in two that gets thrown away. The name
 * is a PATH SEGMENT here rather than a query parameter — paheal is Shimmie,
 * not Gelbooru — and the `title` carries it too.
 *
 * NO CATEGORIES, AND THAT IS THE SITE AND NOT A GAP. Shimmie has no tag
 * categories, so `general:` for everything is the honest answer rather than a
 * default nobody got round to replacing. The case is the site's own, kept as
 * it comes: `YouTube` is how paheal spells it, and the archive's alias lookup
 * folds case at the query.
 */
window.TagSaver = window.TagSaver || {};

window.TagSaver.Rule34PahealExtractor = (function() {

  /** The canonical name out of `/post/list/<NAME>/<page>`, then the title,
   *  then the printed form underscored. */
  function pahealName(a) {
    const href = a.getAttribute('href') || '';
    const seg = /\/post\/list\/([^/?#]+)/.exec(href);
    if (seg && seg[1]) {
      try { return decodeURIComponent(seg[1]).trim(); } catch { return seg[1].trim(); }
    }
    const title = (a.getAttribute('title') || '')
      .replace(/^\s*View all posts tagged\s+/i, '').trim();
    if (title) return title;
    const shown = (a.textContent || '').trim();
    return shown ? shown.replace(/\s+/g, '_') : null;
  }
  // We'll use this to detect if we're being called from the save handler
  let lastCallTime = 0;
  const SAVE_THRESHOLD_MS = 50; // Time threshold to detect multiple calls close together
  
  return {
    /**
     * Check if this extractor can handle the given URL
     * @param {string} url - URL to check
     * @returns {boolean} - Whether this extractor can handle the URL
     */
    canHandle(url) {
      return url.includes('rule34.paheal.net') || url.includes('paheal.net');
    },
    
    /**
     * Extract tags from the current Rule34.paheal page
     * @returns {Array<string>} - Array of extracted tags with categories
     */
    extractTags() {
      const tags = [];
      
      try {
        /*  THE CELL AND THE LINK IT HOLDS, named by where it points rather
            than by a class. `a.tag` is what the markup says today and
            `a.tag_name` is what this looked for; selecting on the href
            survives either. */
        const tagElements = document.querySelectorAll(
          'td.tag_name_cell a[href*="/post/list/"], .tag_name_cell a[href*="/post/list/"]');
        if (tagElements && tagElements.length > 0) {
          tagElements.forEach(tagEl => {
            const tagName = pahealName(tagEl);
            if (tagName) {
              tags.push(`general:${tagName}`);
            }
          });
          return tags;
        }

        // Try to extract from the sidebar tag list if we're on that version of the site
        const sidebarTags = document.querySelectorAll('#Tagsleft a[href*="/post/list/"]');
        if (sidebarTags && sidebarTags.length > 0) {
          sidebarTags.forEach(tagEl => {
            const tagName = pahealName(tagEl);
            if (tagName) {
              tags.push(`general:${tagName}`);
            }
          });
          return tags;
        }
        
        // Gallery page tag extraction (from selected or hovered thumbnail)
        const selectedThumb = document.querySelector('.shm-thumb.thumb.selected, .shm-thumb.thumb:hover');
        if (selectedThumb) {
          const tagString = selectedThumb.getAttribute('data-tags');
          if (tagString) {
            const tagNames = tagString.split(' ');
            tagNames.forEach(tagName => {
              if (tagName.trim()) {
                tags.push(`general:${tagName}`);
              }
            });
          }
        }
      } catch (error) {
        console.error('Error extracting Rule34.paheal tags:', error);
      }
      
      return tags;
    },
    
    /**
     * Extract the main image URL from the current Rule34.paheal page
     * @returns {string|null} - Image URL or null if not found
     */
    extractImageUrl() {
      try {
        let imageUrl = null;
        
        // Try to get the main image
        const mainImage = document.querySelector('#main_image, .shm-main-image');
        if (mainImage && mainImage.src) {
          imageUrl = mainImage.src;
        } else {
          // Try file-only link which is common in paheal
          const fileOnlyLink = document.querySelector('a[href*="r34i.paheal-cdn.net"]');
          if (fileOnlyLink && fileOnlyLink.href) {
            imageUrl = fileOnlyLink.href;
          } else {
            // If no main image, get the original link
            const originalLink = document.querySelector('a[style*="font-weight: bold"]');
            if (originalLink && originalLink.href) {
              imageUrl = originalLink.href;
            }
          }
        }
        
        const now = Date.now();
        
        // Check if we're likely being called from the save handler
        // This works because extractTags and extractImageUrl are called in quick succession
        // during the save process, but not during the preview
        let isSaveContext = false;
        
        if (now - lastCallTime < SAVE_THRESHOLD_MS) {
          // Second call within threshold - likely save context
          isSaveContext = true;
        }
        
        // Update last call time for future reference
        lastCallTime = now;
        
        // Only add extension in what appears to be a save context
        if (isSaveContext && imageUrl && !(/\.(jpg|jpeg|png|gif|webm|mp4)$/i.test(imageUrl))) {
          // Try to get extension from data-mime
          let extension = 'jpg'; // Default
          const mimeImage = document.querySelector('#main_image[data-mime], .shm-main-image[data-mime]');
          if (mimeImage && mimeImage.getAttribute('data-mime')) {
            const mime = mimeImage.getAttribute('data-mime');
            if (mime.includes('png')) extension = 'png';
            else if (mime.includes('gif')) extension = 'gif';
            else if (mime.includes('webm')) extension = 'webm';
            else if (mime.includes('mp4')) extension = 'mp4';
          }
          
          imageUrl = imageUrl + '.' + extension;
        }
        
        return imageUrl;
      } catch (error) {
        console.error('Error extracting Rule34.paheal image URL:', error);
        return null;
      }
    },

    /**
     * Get gallery images that should be checked for highlighting
     * @returns {NodeList|Array} - NodeList or Array of image elements to process for highlighting
     */
    getGalleryImages() {
      try {
        // Check for thumbnails on gallery pages
        const thumbnails = document.querySelectorAll('.shm-thumb.thumb img');
        if (thumbnails && thumbnails.length > 0) {
          return thumbnails;
        }
        
        // If no thumbnails found, check if we're on a post view page
        const postView = document.querySelector('.shm-main-image');
        if (postView) {
          return [postView];
        }
        
        // Default: return empty array
        return [];
      } catch (error) {
        console.error('Error getting Rule34.paheal gallery images:', error);
        return [];
      }
    }
  };
})();