// Initialize global namespace
window.TagSaver = window.TagSaver || {};

// Initialize Extractors namespace
window.TagSaver.Extractors = (function() {
  /* THE ONES THAT ARE ACTUALLY ON THIS PAGE.
   *
   *  Every site extractor used to be injected into every page on earth — a
   *  hundred and twenty-four kilobytes of parse to call `canHandle()` sixteen
   *  times and hear "no" fifteen of them. They are keyed on their own hosts
   *  in the manifest now, so on an ordinary page most of these names are
   *  `undefined` and `.filter(Boolean)` is what makes that a non-event.
   *
   *  THE ORDER STILL MATTERS and is still this one: `getExtractorForUrl`
   *  takes the FIRST that will have it, and `GenericImageExtractor` — which
   *  asks the DOM rather than the URL, "is there exactly one image here" —
   *  has to stay last or it would answer for every site in the list above it.
   *  Filtering preserves order, so the rule survives the change.
   */
  const extractors = [
    window.TagSaver.TwitterExtractor,
    window.TagSaver.DanbooruExtractor, 
    window.TagSaver.GelbooruExtractor,
    window.TagSaver.Rule34Extractor,
    window.TagSaver.Rule34PahealExtractor,
    window.TagSaver.HentaiFoundryExtractor,
    window.TagSaver.PixivExtractor,
    window.TagSaver.E621Extractor,
    window.TagSaver.KonachanExtractor,
    window.TagSaver.YandereExtractor,

    /*  BEFORE THE GENERIC ONE, like every site above it — and the only entry
        here whose `canHandle` asks the DOM as well as the host: it answers
        yes for a POST WITH FILES and no for a listing or a profile, so the
        rest of pawchive falls through to Generic and behaves like any
        unknown page. The contact sheet cannot reach a page this did not
        claim. */
    window.TagSaver.PawchiveExtractor,

    window.TagSaver.NhentaiExtractor,
    window.TagSaver.HentainexusExtractor,
    window.TagSaver.Hentai2readExtractor,
    window.TagSaver.HitomiExtractor,
    window.TagSaver.HentaifoxExtractor,

    window.TagSaver.GenericImageExtractor
  ].filter(Boolean);

  /**
   * Find the appropriate extractor for the current URL
   * @param {string} url - The URL to check
   * @returns {object|null} - The matching extractor or null if none found
   */
  function getExtractorForUrl(url) {
    for (const extractor of extractors) {
      if (extractor.canHandle(url)) {
        return extractor;
      }
    }
    return null;
  }

  /**
   * Check if the current site is supported for automatic extraction
   * @param {string} url - The URL to check
   * @returns {boolean} - Whether the site is supported
   */
  function isSupportedSite(url) {
    /* THE GENERIC ONE DOES NOT COUNT, and leaving it in was costing two
       separate things.
       It answers `canHandle` by COUNTING THE IMAGES ON THE PAGE, so asking
       this question walked the whole DOM — on every page, during init.
       And when it said yes, which it does for any page carrying exactly one
       image, the duplicate watcher started: a MutationObserver over
       `document.body` with `subtree: true`, looking for gallery images
       through an extractor that has no `getGalleryImages` and therefore
       never had any to find. A scan, an observer and a scroll listener, for
       nothing, on a large share of the web.
       `getExtractorForUrl` is untouched — the fallback is exactly as
       available to F2 as it ever was. This is the narrower question of
       whether the page is one the archive knows how to WATCH. */
    return extractors.some(extractor =>
      extractor !== window.TagSaver.GenericImageExtractor
      && extractor.canHandle(url));
  }

  /**
   * Extract content from the current page using the appropriate extractor
   * @param {string} url - The current page URL
   * @returns {object} - The extracted content (tags, imageUrl, pageUrl)
   */
  function extractPageContent(url, hint) {
    const extractor = getExtractorForUrl(url);
    
    if (!extractor) {
      return {
        tags: [],
        imageUrl: null,
        pageUrl: url
      };
    }
    
    const tags = extractor.extractTags(hint);
    const imageUrl = extractor.extractImageUrl(hint);
    
    return {
      tags,
      imageUrl,
      pageUrl: url
    };
  }

  function getGalleryImagesToHighlight(url) {
    const extractor = getExtractorForUrl(url);
    
    if (!extractor || !extractor.getGalleryImages) {
      return []; // Return empty array if no extractor or method not implemented
    }
    
    return extractor.getGalleryImages();
  }

  // Public API
  return {
    getExtractorForUrl,
    isSupportedSite,
    extractPageContent,
    getGalleryImagesToHighlight
  };
})();