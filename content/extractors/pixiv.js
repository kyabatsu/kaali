/**
 * Pixiv content extractor
 *
 * Tag/artist extraction DECIDES NOTHING.
 *
 * The poster's display name goes out as the handle and every tag chip
 * goes out AS PIXIV SPELLS IT; the archive's own alias tables say what
 * they mean.
 *
 * Until Nov 2026 an ARTIST_MAP and a TAG_MAP here answered first, and
 * everything not in them was dropped on the floor. Two artists and two
 * tags is what a hand-kept dictionary grows to.
 *
 * ONE CONSEQUENCE, STATED: pixiv is not a flat site over there, so a
 * bare chip arrives under `general` and a pixiv rule has to be stored
 * under that category to fire. A chip nobody has ruled on parks for
 * review rather than vanishing, which is the point.
 *
 * Image extraction is unchanged from the previous version.
 */
window.TagSaver = window.TagSaver || {};
window.TagSaver.PixivExtractor = (function() {

  // ─────────────────────────────────────────────────────────────────────
  //  Username extraction
  // ─────────────────────────────────────────────────────────────────────
  function extractArtistUsername() {
    // Strategy 1: <div role="img" title="USERNAME">
    const titleDiv = document.querySelector(
      'h2 a[href*="/users/"] div[role="img"][title]'
    );
    if (titleDiv && titleDiv.title) return titleDiv.title.trim();

    // Strategy 2: <img alt="USERNAME">
    const avatarImg = document.querySelector(
      'h2 a[href*="/users/"] img[alt]'
    );
    if (avatarImg && avatarImg.alt) return avatarImg.alt.trim();

    // Strategy 3: text content of the username link (the user header
    // typically has TWO /users/<id> links — the avatar wraps an <img>,
    // the text link doesn't).
    const headerLink = document.querySelector('h2 a[href*="/users/"]');
    const h2 = headerLink ? headerLink.closest('h2') : null;
    if (h2) {
      const userLinks = h2.querySelectorAll('a[href*="/users/"]');
      for (const link of userLinks) {
        if (!link.querySelector('img')) {
          const text = link.textContent.trim();
          if (text) return text;
        }
      }
    }

    return null;
  }


  // ─────────────────────────────────────────────────────────────────────
  //  Image URL helpers — unchanged from the prior version
  // ─────────────────────────────────────────────────────────────────────

  function getFullSizeImageUrl(url) {
    if (!url) return null;
    if (url.includes('img-original')) return url;

    if (url.includes('img-master')) {
      let originalUrl = url
        .replace('img-master', 'img-original')
        .replace(/_master1200|_square1200|_custom1200/g, '');

      if (originalUrl.match(/\.(jpg|jpeg)(\?|$)/i)) {
        originalUrl = originalUrl.replace(/\.(jpg|jpeg)(\?|$)/i, '_p0.jpg$2');
      } else if (originalUrl.match(/\.png(\?|$)/i)) {
        originalUrl = originalUrl.replace(/\.png(\?|$)/i, '_p0.png$2');
      } else {
        originalUrl = originalUrl.replace(/\.[^.]+$/, '_p0.jpg');
      }

      return originalUrl;
    }

    return url;
  }

  function findOriginalImage(imgElement) {
    const parentAnchor = imgElement.closest('a[href*="img-original"]');
    if (parentAnchor) return parentAnchor.href;

    const expandAnchor = imgElement.closest('a.gtm-expand-full-size-illust');
    if (expandAnchor && expandAnchor.href) return expandAnchor.href;

    let artworkId = null;
    const urlMatch = window.location.href.match(/artworks\/(\d+)/);
    if (urlMatch && urlMatch[1]) {
      artworkId = urlMatch[1];
    } else {
      const metaContent = document.querySelector('meta[name="preload-data"]');
      if (metaContent && metaContent.content) {
        try {
          const preloadData = JSON.parse(metaContent.content);
          const firstIllustId = Object.keys(preloadData.illust)[0];
          if (firstIllustId) artworkId = firstIllustId;
        } catch (e) {
          console.error("Failed to extract artwork ID from meta", e);
        }
      }
    }

    if (artworkId) {
      const imgSrc = imgElement.src;
      if (imgSrc && imgSrc.includes('pximg.net')) {
        const dateMatch = imgSrc.match(/(20\d\d\/\d\d\/\d\d\/\d\d\/\d\d\/\d\d)/);
        if (dateMatch && dateMatch[1]) {
          return `https://i.pximg.net/img-original/img/${dateMatch[1]}/${artworkId}_p0.jpg`;
        }
      }
    }

    return getFullSizeImageUrl(imgElement.src);
  }


  // ─────────────────────────────────────────────────────────────────────
  //  Public API
  // ─────────────────────────────────────────────────────────────────────

  return {
    canHandle(url) {
      return url.includes('pixiv.net');
    },

    /**
     * Every word this page offers, as pixiv spells it. The archive resolves
     * them and parks what it cannot — see the note at the top of this file
     * for why nothing is filtered here any more.
     */
    extractTags() {
      const tags = [];

      //  1) Artist — the poster's display name, for `artist_alias` to answer
      const username = extractArtistUsername();
      if (username) tags.push(`artist:${username}`);

      //  2) Page tags — all of them, bare
      const tagElementsNew = document.querySelectorAll(
        'ul.sc-2e3035f1-0 li a.gtm-new-work-tag-event-click'
      );
      const tagElementsOld = document.querySelectorAll('.tags-container .tag a');
      const tagElementsAlt = document.querySelectorAll(
        'a[href*="/tags/"][class*="gtm-"]'
      );

      const tagElements =
        tagElementsNew.length > 0 ? tagElementsNew :
        tagElementsOld.length > 0 ? tagElementsOld :
        tagElementsAlt;

      tagElements.forEach(tagElement => {
        if (!tagElement) return;
        const tagName = tagElement.textContent.trim();
        if (!tagName || tagName.includes('+')) return;   // skip "+" UI buttons
        //  Deduped for the reason the hashtags are: pixiv's three selectors
        //  can land on the same chip twice.
        if (!tags.includes(tagName)) tags.push(tagName);
      });

      return tags;
    },

    extractImageUrl() {
      // Current layout (2024+)
      const mainImageNew = document.querySelector('img.sc-e1dc2ae6-1');
      if (mainImageNew) return findOriginalImage(mainImageNew);

      // Older layout
      const mainImageOld = document.querySelector('img[src*="pximg.net/img-master"]');
      if (mainImageOld) return findOriginalImage(mainImageOld);

      // Generic fallback — pick any sufficiently large pximg.net image
      const largeImages = document.querySelectorAll('img[width][height]');
      for (const img of largeImages) {
        if (img.width > 500 && img.height > 500 && img.src.includes('pximg.net')) {
          return findOriginalImage(img);
        }
      }

      return null;
    },

    getGalleryImages() {
      const singleImage = document.querySelector(
        'img.sc-e1dc2ae6-1, img[src*="pximg.net/img-master"][width][height]'
      );
      if (singleImage && (singleImage.width > 500 || singleImage.height > 500)) {
        return [singleImage];
      }

      const galleryImagesNew = document.querySelectorAll(
        'img.sc-1bcae9a6-2, a[href*="/artworks/"] img[src*="pximg.net"]'
      );
      const galleryImagesOld = document.querySelectorAll('.SC-QgYYB img, .image-item img');

      return galleryImagesNew.length > 0 ? galleryImagesNew : galleryImagesOld;
    },

    prepareImageDownload(url) {
      return {
        originalUrl: url,
        needsSpecialHandling: true,
        headers: {
          'Referer': 'https://www.pixiv.net/'
        }
      };
    },

    // Exposed for testing / console debugging
    extractArtistUsername
  };
})();
