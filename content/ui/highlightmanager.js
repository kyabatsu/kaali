/**
 * Highlight Manager Component
 * Manages highlighting of already-saved images on pages
 */
window.TagSaver = window.TagSaver || {};
window.TagSaver.UI = window.TagSaver.UI || {};

window.TagSaver.UI.HighlightManager = (function() {
  let styleElement = null;
  let observerInstance = null;
  /* ── WHAT IS KEPT HERE IS THE ANSWER, NOT THE HASH ────────────────────
     `Hash.computeAverageHash` keeps its own cache of hashes keyed by URL,
     so the one that used to live here was a second copy of that — and it
     bought nothing, because the cache-hit branch below went on to ask the
     server again anyway. The server question is the expensive half: a
     near-miss used to read all 33,088 rows of `image_log` and
     string-compare every one of them, 90 ms a picture.
     So the VERDICT is what is cached, keyed by hash, and a MISS is the
     one most worth keeping — a miss is the full scan. Pages that recycle
     their thumbnails as you scroll ask about the same picture over and
     over; only the first one costs anything now.
     DROPPED WHEN A SAVE LANDS, because a save is the one thing that can
     turn a cached "no" into a yes. `content.js` calls `clearVerdicts`. */
  let verdict = new Map();
  
  /* ── WHAT HAS BEEN ASKED, AND ABOUT WHICH FILE ───────────────────────
     Keyed on the element AND the src it had at the time, where this was a
     Set of elements. A booru's "Original image" swaps the full-resolution
     file into the same `<img>`; keyed on the element alone, that file was
     never asked about — not checked and dismissed, never checked. */
  const askedFor = new WeakMap();      // img -> the src it was asked about

  /* ── ONE PENDING PASS, WHOEVER ASKED FOR IT ──────────────────────────
     Scrolling debounced itself and the observer did not: every mutation
     batch containing an image started its own `setTimeout`, so a page that
     streams in content — which is every page this runs on — had a queue of
     them, each calling a function whose first line is a re-entrancy guard
     that makes all but one return immediately. Work scheduled in order to
     be thrown away, on the main thread, during a scroll.
     The timer is shared, so a burst of mutations is one pass, and it lives
     out here because three different things now ask for a pass: the
     observer, the scroll handler, and an image that has only just finished
     decoding. */
  let passTimer = null;
  const schedulePass = (delay) => {
    if (passTimer) clearTimeout(passTimer);
    passTimer = setTimeout(() => { passTimer = null; processGalleryImages(); }, delay);
  };

  /* ── AND THE ONES STILL COMING DOWN THE WIRE ─────────────────────────
     An undecoded image measures 0x0, which the size filter below reads as a
     tiny icon. Rather than guess, it is asked again the moment the browser
     knows: one listener per element, once. */
  const awaiting = new WeakSet();
  function passWhenLoaded(img) {
    if (awaiting.has(img)) return;
    awaiting.add(img);
    img.addEventListener('load', () => {
      awaiting.delete(img);
      if (isEnabled) schedulePass(120);
    }, { once: true });
    //  A picture that will never arrive must not hold a listener for ever.
    img.addEventListener('error', () => awaiting.delete(img), { once: true });
  }
  
  // Throttle control
  let isProcessing = false;
  let isEnabled = false;
  
  /**
   * Initialize the highlight manager
   */
  function initHighlightManager() {
    if (!styleElement) {
      const styles = `
        .ts-saved-image-highlight {
          position: relative;
          outline: 2px solid #ff5722 !important;
          outline-offset: -1px;
          box-shadow: 0 0 8px #ff5722;
        }
      `;
      
      styleElement = window.TagSaver.UI.Styles.injectStyles(styles);
    }
  }
  
  /**
   * Check if we're on a supported site and get the appropriate images to process
   * @returns {Array} Array of image elements to process
   */
  function getImagesToProcess() {
    // Check if we're on a supported site
    const currentUrl = window.location.href;
    const Extractors = window.TagSaver.Extractors;
    
    if (!Extractors || !Extractors.isSupportedSite(currentUrl)) return [];
    
    // Get gallery images from the appropriate extractor
    const galleryImages = Extractors.getGalleryImagesToHighlight(currentUrl);
    
    if (!galleryImages || galleryImages.length === 0) return [];
    
    // Convert to array if NodeList
    const imagesArray = Array.from(galleryImages);
    
    const filteredImages = imagesArray.filter((img) => {
      //  Nothing to ask about.
      if (!img.src || img.src.startsWith('data:')) return false;

      //  Asked already, about this very file. A swapped src is a new
      //  question even though it is the same element.
      if (askedFor.get(img) === img.src) return false;

      /*  NOT MEASURED IS NOT TOO SMALL. `width` and `height` are 0 until the
          browser has decoded the picture, and reading that as "tiny icon,
          skip" is why a cold load left the post's own image unmarked until a
          reload served it from cache already sized. `naturalWidth` is the
          file's own size and is likewise 0 before the decode — so the only
          honest answer before `complete` is "ask me again", which is what
          the load listener arranges. */
      if (!img.complete) { passWhenLoaded(img); return false; }
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (w < 60 || h < 60) return false;

      return true;
    });

    return filteredImages;
  }
  
  /**
   * Process site-specific gallery images to check for saved duplicates
   */
  async function processGalleryImages() {
    if (isProcessing || !isEnabled) return;
    isProcessing = true;
    
    try {
      
      // Get relevant images from the site-specific extractor
      const images = getImagesToProcess();
      
      /* ── HASHED IN BATCHES, ASKED ABOUT ONCE ───────────────────────────
         The batching is about the MAIN THREAD — sixty canvases in one go is
         a frozen page — and it stays exactly as it was. It was never about
         the network, and asking inside this loop made it the network's
         problem anyway: five round trips a batch, twelve batches, sixty
         calls for one gallery. Worse over there than here, because
         `/api/pictures/seen` re-reads every hashed row it holds per call and
         takes sixty-four at a time precisely so that is one read.
         So the loop collects, and the asking happens after it. */
      const batchSize = 5;
      const asked = [];                 // [{ img, hash }], in page order
      for (let i = 0; i < images.length; i += batchSize) {
        const batch = images.slice(i, i + batchSize);
        await Promise.all(batch.map(async (img) => {
          /*  READ ONCE AND HELD. The src can change under a pass — that is
              the whole case this now handles — and a hash recorded against
              whichever URL happened to be there afterwards would be a
              verdict about the wrong file. */
          const src = img.src;
          /*  AND THE MARK COMES OFF FIRST, because it belonged to the file
              that earned it. A thumbnail's outline left on an element whose
              full-resolution file has not been asked about yet is a claim
              about a picture nobody has checked. */
          img.classList.remove('ts-saved-image-highlight');
          try {
            //  `computeAverageHash` is itself cached by URL, so there is
            //  no second cache to consult before calling it.
            const hash = await window.TagSaver.Hash.computeAverageHash(src);
            if (hash) asked.push({ img, hash });
          } catch (error) {
            console.error(`Error processing image: ${src}`, error);
          }
          //  Asked either way: a picture that cannot be hashed must not be
          //  retried on every pass for the life of the page — but only about
          //  THIS file, so a later swap still gets its turn.
          askedFor.set(img, src);
        }));
        // Short delay between batches to let UI breathe
        await new Promise(resolve => setTimeout(resolve, 50));
      }

      /*  ONLY THE ONES NOBODY HAS ASKED ABOUT. `verdict` is keyed by hash
          rather than by element, so a page showing the same picture eight
          times is one question — which is what it was before and is now
          simply decided before the call rather than inside it. */
      const unknown = [...new Set(asked.map((a) => a.hash))]
        .filter((h) => verdict.get(h) === undefined);
      if (unknown.length) {
        const answer = await askArchiveAboutMany(unknown);
        /*  A QUESTION THAT FAILED IS NOT AN ANSWER, which `isSaved` was
            careful about one hash at a time and this has to be careful about
            in bulk: a hash the archive did not answer for stays out of
            `verdict`, so the next pass asks again rather than leaving the
            page unmarked until a reload. */
        if (answer) for (const [hash, seen] of answer) verdict.set(hash, seen);
      }
      for (const { img, hash } of asked) {
        if (verdict.get(hash) === true) highlightImage(img);
      }
    } catch (error) {
      console.error("Error in processGalleryImages:", error);
    } finally {
      isProcessing = false;
    }
  }
  
  /** What the archive says about a page of hashes, or null if it could not
   *  be asked at all.
   *
   *  THE DISTINCTION `isSaved` USED TO DRAW, kept: "no" and "I could not ask"
   *  are different answers, and only the first is worth remembering. A `null`
   *  here means the whole question failed, so nothing is cached and the next
   *  pass tries again rather than leaving the page unmarked until a reload.
   */
  async function askArchiveAboutMany(hashes) {
    try {
      const response = await browser.runtime.sendMessage({
        action: 'check-image-hashes', hashes,
      });
      if (!response || !response.ok || !response.seen) return null;
      //  A plain object over the wire — a Map does not survive the hop.
      return new Map(Object.entries(response.seen).map(([h, v]) => [h, !!v]));
    } catch (error) {
      console.error('Error checking image hashes:', error);
      return null;
    }
  }

  /** Forget every cached verdict. Called when the archive changes. */
  function clearVerdicts() {
    verdict.clear();
  }

  
  /**
   * Apply highlight styling to an image
   * @param {HTMLImageElement} img - Image to highlight
   */
  function highlightImage(img) {
    img.classList.add('ts-saved-image-highlight');
  }
  
  /**
   * Start monitoring for images to highlight
   */
  function startMonitoring() {
    // Check if we're on a supported site
    const Extractors = window.TagSaver.Extractors;
    const currentUrl = window.location.href;
    
    if (!Extractors || !Extractors.isSupportedSite(currentUrl)) {
      return;
    }
    isEnabled = true;
    initHighlightManager();
    
    /*  The shared timer is up at the top now, because an image that has
        only just decoded asks for a pass too and cannot reach in here.
        AND THE SCROLL LISTENER IS PASSIVE. One that never calls
        `preventDefault` and does not say so forces the browser to wait for
        it before it can scroll. */
    schedulePass(500);

    const scrollHandler = () => schedulePass(200);
    window.addEventListener('scroll', scrollHandler, { passive: true });
    
    // Set up mutation observer to detect new images
    if (!observerInstance) {
      observerInstance = new MutationObserver((mutations) => {
        let hasNewImages = false;
        
        mutations.forEach(mutation => {
          /*  A PICTURE SWAPPED IN PLACE. "Original image" on a booru keeps
              the element and changes the URL, which is no kind of childList
              change -- so without this the full-resolution file never caused
              a pass and was never asked about. */
          if (mutation.type === 'attributes') {
            if (mutation.target.nodeName === 'IMG') hasNewImages = true;
            return;
          }
          // Check if new nodes were added
          if (mutation.addedNodes.length) {
            // Look for images in added nodes
            mutation.addedNodes.forEach(node => {
              if (node.nodeName === 'IMG') {
                hasNewImages = true;
              } else if (!hasNewImages && node.querySelector) {
                /* `querySelector` AND NOT `querySelectorAll`: the question is
                   "are there any", and the plural form builds a NodeList of
                   every image in the subtree to answer it. Guarded on the
                   flag as well, because once one node in the batch has said
                   yes the rest of the batch cannot change the answer. */
                if (node.querySelector('img')) hasNewImages = true;
              }
            });
          }
        });
        
        if (hasNewImages && isEnabled) schedulePass(200);
      });
      
      observerInstance.observe(document.body, {
        childList: true,
        subtree: true,
        /*  NARROWED TO `src`, the one attribute that changes what a picture
            IS. Watching every attribute on every node of a timeline that
            re-styles itself as it scrolls would be the cost the audit went
            looking for; this fires when a file is replaced, and the shared
            timer turns a burst of them into one pass. */
        attributes: true,
        attributeFilter: ['src']
      });
    }
  }
  
  /**
   * Stop monitoring for images
   */

  
  // Public API
  return {
    initHighlightManager,
    startMonitoring,
    processGalleryImages,
    clearVerdicts
  };
})();