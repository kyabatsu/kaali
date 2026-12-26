/**
 * HentaiFoundry content extractor
 */
window.TagSaver = window.TagSaver || {};

window.TagSaver.HentaiFoundryExtractor = (function() {
  // Normalize protocol-relative URLs to https.
  function normalizeImageUrl(url) {
    if (!url) return url;
    if (url.startsWith('//')) return 'https:' + url;
    return url;
  }

  // Build a proxy <img> for a gallery thumbnail (which is a span with background-image).
  function createProxyImageForThumb(thumbElement) {
    const style = thumbElement.getAttribute('style');
    if (!style) return null;

    const match = style.match(/background-image: url\(([^)]+)\)/);
    if (!match || !match[1]) return null;

    const imageUrl = match[1].replace(/['"]/g, '');

    const imgProxy = document.createElement('img');
    imgProxy.src = imageUrl;
    imgProxy.width = 100;
    imgProxy.height = 100;
    imgProxy._thumbElement = thumbElement;

    // Forward the highlight class onto the real thumb element so the user sees it.
    const originalAddMethod = imgProxy.classList.add.bind(imgProxy.classList);
    imgProxy.classList.add = function(className) {
      originalAddMethod(className);
      if (className === 'ts-saved-image-highlight') {
        thumbElement.classList.add(className);
      }
    };

    return imgProxy;
  }

  // Find the main image on a single-post page. Older code looked for
  // `img.center[onclick]`, which misses posts where the displayed image is
  // already the full-size image (no click-to-reveal). Drop the [onclick] filter.
  function findMainImage() {
    const picBox = document.getElementById('picBox') || document;
    return picBox.querySelector('img.center');
  }

  return {
    canHandle(url) {
      return url.includes('hentai-foundry.com');
    },

    extractTags() {
      const tags = [];
      const tagElements = document.querySelectorAll('.tagsContainer .tag a.tagLink');
      tagElements.forEach(tagElement => {
        if (tagElement) {
          const tagName = tagElement.textContent.trim();
          tags.push(`general:${tagName}`);
        }
      });
      return tags;
    },

    extractImageUrl() {
      const mainImage = findMainImage();
      if (!mainImage) return null;

      // Case 1: click-to-reveal. Full image URL is hidden in the onclick handler:
      //   <img class="center" onclick="this.src='//pictures.../full.png'; ...">
      const onclickAttr = mainImage.getAttribute('onclick');
      if (onclickAttr) {
        const match = onclickAttr.match(/this\.src\s*=\s*['"]([^'"]+)['"]/);
        if (match && match[1]) {
          return normalizeImageUrl(match[1]);
        }
        // regex miss — fall through to displayed src as a last resort
      }

      // Case 2: direct embed. Full == displayed, no onclick. The src IS the real image.
      if (mainImage.src) {
        return normalizeImageUrl(mainImage.src);
      }

      return null;
    },

    // Exposed so content.js can normalize HF URLs in the right-click flow,
    // matching the pattern used by the Twitter extractor.
    normalizeImageUrl,

    getGalleryImages() {
      // Single-image view. Return the main image whether or not it has [onclick];
      // direct-embed posts don't have it but still need highlighting.
      const singleImage = findMainImage();
      if (singleImage) {
        return [singleImage];
      }

      // Gallery view — thumbnails are <span class="thumb"> with background-image.
      const thumbElements = document.querySelectorAll('.thumb');
      if (thumbElements && thumbElements.length > 0) {
        const proxyImages = [];
        thumbElements.forEach(thumbElement => {
          const proxyImg = createProxyImageForThumb(thumbElement);
          if (proxyImg) {
            proxyImages.push(proxyImg);
          }
        });
        return proxyImages;
      }

      return [];
    }
  };
})();
