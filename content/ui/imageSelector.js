/**
 * Image Selector Component
 * Handles selecting images from the current page
 */

window.TagSaver = window.TagSaver || {};
window.TagSaver.UI = window.TagSaver.UI || {};

window.TagSaver.UI.ImageSelector = (function() {
  // Create references to other UI components we need
  const Styles = window.TagSaver.UI.Styles;
  const Toast = window.TagSaver.UI.Toast;
  
  let styleElement = null;
  let isSelectionActive = false;
  let selectedImage = null;
  let onSelectCallback = null;

  // Click targets that aren't <img>, contributed by the caller
  // (startImageSelectionMode's opts), plus the function that says what
  // clicking one of them means. Video players are the reason both
  // exist: there is no <img> to click once a player has mounted.
  let extraTargets = [];
  let urlResolver = null;

  /**
   * What URL does clicking this element stand for? The caller's
   * resolver wins; the fallback covers plain images and a bare
   * <video>, whose poster is the only frame we can show.
   */
  function resolveTargetUrl(el) {
    if (urlResolver) {
      try {
        const url = urlResolver(el);
        if (url) return url;
      } catch (error) {
        console.warn('Media URL resolver failed:', error);
      }
    }
    if (el.tagName === 'VIDEO') return el.poster || el.currentSrc || el.src || null;
    return el.src || null;
  }
/**
 * Initialize the image selector
 */
  function initImageSelector() {
    if (!styleElement) {
      styleElement = Styles.injectStyles(Styles.imageSelectorStyles);
    }
  }

  /**
   * Handle image click during selection mode
   * @param {Event} e - Click event
   */
  function handleImageClick(e) {
    // Prevent default click behavior
    e.preventDefault();
    e.stopPropagation();
    
    // First, clear any previous selections
    const prevSelected = document.querySelector('.ts-selected-image');
    if (prevSelected) {
      prevSelected.classList.remove('ts-selected-image');
    }
    
    const url = resolveTargetUrl(this);
    if (!url) {
      Toast.showToast('Could not work out what that media is.', true);
      return;
    }

    // Mark this image as selected
    this.classList.add('ts-selected-image');

    // Store the selected image
    selectedImage = url;

    // Show a brief confirmation
    Toast.showToast('Image selected! Click "Save with Tags" to continue.', false);

    // Update toolbar if it exists
    const toolbar = document.querySelector('.ts-selection-toolbar');
    if (toolbar) {
      const toolbarText = toolbar.querySelector('.ts-toolbar-text');
      const saveBtn = toolbar.querySelector('.save-btn');

      if (toolbarText && saveBtn) {
        // A blob: URL is a player handle, not a picture — there is
        // nothing to draw a thumbnail from.
        const showable = !/^blob:/i.test(url);
        let thumbnailHtml = showable
          ? `<img src="${url}" class="ts-thumbnail" alt="Selected image" />`
          : '';
        toolbarText.innerHTML = thumbnailHtml + (showable ? 'Image selected' : 'Video selected');
        saveBtn.disabled = false;
      }
    }
  }

/**
 * Activate image selection mode
 * @param {Array<Element>} [targets] - Extra non-<img> click targets
 */
function activateImageSelection(targets) {
  // Ensure styles are injected
  initImageSelector();

  // Don't activate if already active
  if (isSelectionActive) return;

  isSelectionActive = true;

  const images = document.querySelectorAll('img');

  images.forEach(img => {
    // Skip tiny images, icons, etc. (likely UI elements)
    if (img.width < 60 || img.height < 60) return;

    // Add selection class
    img.classList.add('ts-selectable-image');

    // Add click handler for selection
    img.addEventListener('click', handleImageClick);
  });

  // Extra targets get a capture-phase listener. A video player lays
  // its own controls over the picture, so the click lands on a button
  // that would handle it — and stop it — long before it bubbled out
  // to the box we actually marked.
  extraTargets = (targets || []).filter(el => {
    if (!el || el.nodeType !== 1) return false;
    const rect = el.getBoundingClientRect();
    return rect.width >= 60 && rect.height >= 60;
  });

  extraTargets.forEach(el => {
    el.classList.add('ts-selectable-image');
    el.addEventListener('click', handleImageClick, true);
  });
}

/**
 * Deactivate image selection mode
 */
function deactivateImageSelection() {
  if (!isSelectionActive) return;

  isSelectionActive = false;

  const images = document.querySelectorAll('.ts-selectable-image');

  images.forEach(img => {
    img.classList.remove('ts-selectable-image', 'ts-selected-image');
    img.removeEventListener('click', handleImageClick);
  });

  // The capture-phase listeners have to come off the same way they
  // went on; the bubble-phase removal above doesn't touch them.
  extraTargets.forEach(el => {
    el.classList.remove('ts-selectable-image', 'ts-selected-image');
    el.removeEventListener('click', handleImageClick, true);
  });
  extraTargets = [];
  urlResolver = null;
}

/**
 * Start image selection mode with toolbar
 * @param {Function} onSelect - Callback when image is selected and Save is clicked
 * @param {Object} [opts] - { targets: Element[], urlFor: (el) => string }
 */
function startImageSelectionMode(onSelect, opts) {
  // Set callback
  onSelectCallback = onSelect;
  urlResolver = (opts && typeof opts.urlFor === 'function') ? opts.urlFor : null;

  // Check if selection mode is already active
  const existingToolbar = document.querySelector('.ts-selection-toolbar');
  if (existingToolbar) {
    // Selection mode is already active, don't create another instance
    return;
  }

  // Create toolbar and activate selection UI
  const toolbar = document.createElement('div');
  toolbar.className = 'ts-selection-toolbar';
  toolbar.innerHTML = `
    <div class="ts-toolbar-text">Click on any image to select it</div>
    <button class="ts-toolbar-button save-btn" disabled>Save with Tags</button>
    <button class="ts-toolbar-button cancel">Cancel</button>
  `;
  
  document.body.appendChild(toolbar);
  
  // Show the toolbar with animation
  setTimeout(() => {
    toolbar.classList.add('active');
  }, 10);
  
  // Activate image selection
  activateImageSelection(opts && opts.targets);

  // Show toast notification
  Toast.showToast('Image selection mode active. Click on any image to select it.', false, 1000);
  
  // Handle save button
  toolbar.querySelector('.save-btn').addEventListener('click', () => {
    // Hide toolbar with animation
    toolbar.classList.remove('active');
    setTimeout(() => {
      toolbar.remove();
    }, 300);
    
    // Deactivate selection mode
    deactivateImageSelection();
    
    // Call the callback with the selected image
    if (onSelectCallback && selectedImage) {
      onSelectCallback(selectedImage);
    }
  });
  
  // Handle cancel button
  toolbar.querySelector('.cancel').addEventListener('click', () => {
    toolbar.classList.remove('active');
    setTimeout(() => {
      toolbar.remove();
    }, 300);
    
    deactivateImageSelection();
    selectedImage = null;
  });
}

/**
 * Get the current selected image
 * @returns {string|null} - URL of selected image or null
 */
function getSelectedImage() {
  return selectedImage;
}

/**
 * Set the current selected image directly
 * @param {string} imageUrl - Image URL to set
 */
function setSelectedImage(imageUrl) {
  selectedImage = imageUrl;
}

return {
  initImageSelector,
  activateImageSelection,
  deactivateImageSelection,
  startImageSelectionMode,
  getSelectedImage,
  setSelectedImage
};
})();