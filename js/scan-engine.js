// scan-engine.js
// Renders one page's buttons as a grid and handles switch-driven scanning:
// hand switch moves a highlight from button to button, head switch selects
// whichever one is currently highlighted. This is the SAME two-switch
// linear-scan shape the Mario game already uses and that he's already
// practiced with -- see config.js's SCAN_STRATEGY comment for where a
// row-column or timed auto-scan strategy would replace this once his real
// TD Snap scan pattern is confirmed; everything else in the app only talks
// to this file's public methods, so that swap stays contained here.
//
// Two separate concerns are kept apart on purpose:
//   - LIVE scanning: his own hand/head switch presses, listened for here.
//   - DEMO highlighting: the prompting engine moving the highlight itself
//     to show him something. Demos call highlightButton()/flashSelect()/
//     demoAdvanceTo() directly and never touch the live key-listening
//     state, so a demo can run (or his real presses can be ignored
//     mid-demo) without the two fighting over the same highlight.
//
// Three distinct visual cues, never conflated:
//   - .scan-highlight -- a solid border: "the thing we are actually on"
//     (the scan cursor), whether that's really him scanning or a demo
//     stepping through it for him.
//   - .scan-goal-glow -- a brightness pulse on the button's OWN pixels,
//     no added border or icon: "the thing we are trying to get to."
//   - .scan-demo-select -- a brief distinct flash: "this was just picked,"
//     used only when a demo simulates the head-switch press itself.
//
// Two render modes, picked per page by whether pagemap.json gives it a
// "background" (a real TD Snap screenshot):
//   - SCREENSHOT mode (real pages): the actual screenshot is the page --
//     every button is an invisible-looking "sprite" div, a CSS-sprite crop
//     of that SAME screenshot positioned in a percentage-based box
//     (button.region) exactly over where that button really sits. At rest
//     it's pixel-identical to the screenshot underneath it (same image,
//     same crop), so nothing looks added -- it's just the real TD Snap
//     screen. Highlighting/glowing/flashing then apply to that sprite,
//     which is why they read as "this real button," not a shape drawn over
//     it. The sprite math (see _spriteStyle) only needs each region's
//     xPct/yPct/wPct/hPct -- no pixel dimensions -- so it's resolution-
//     independent by construction.
//   - GRID mode (pages with no screenshot yet, e.g. a not-yet-photographed
//     stub): the original plain colored-box-with-text-label renderer, kept
//     as the fallback so a page nobody's photographed yet still works.

/** Fits the largest box of the given aspect ratio inside (containerW,
 * containerH) -- used to size a screenshot page so it always shows the
 * WHOLE screen un-distorted, however the device is rotated or resized,
 * instead of being stretched to fill the container or spilling off it. */
function fitAspectBox(containerW, containerH, aspectW, aspectH) {
  const containerRatio = containerW / containerH;
  const targetRatio = aspectW / aspectH;
  if (containerRatio > targetRatio) {
    const h = containerH;
    return { w: h * targetRatio, h };
  }
  const w = containerW;
  return { w, h: w / targetRatio };
}

class ScanEngine {
  /**
   * @param {HTMLElement} container -- element the button grid renders into
   * @param {(button: object) => void} onSelect -- called when HE selects a
   *   button via a real head-switch press during live scanning
   */
  constructor(container, onSelect) {
    this.container = container;
    this.onSelect = onSelect;
    this.page = null;
    this.buttonEls = [];
    this.orderedButtons = [];
    this.highlightIdx = -1;
    this.liveInputEnabled = false;
    this.onHighlightChange = () => {};
    this._wrap = null; // the current screenshot-mode page's aspect-ratio box, if any
    this._keyHandler = this._onKeyDown.bind(this);
    window.addEventListener('keydown', this._keyHandler);
    this._resizeHandler = () => this._refitWrap();
    window.addEventListener('resize', this._resizeHandler);
  }

  /** Optional hook: called with the button object every time the scan
   * cursor lands on one, whether that's a real hand-switch press, a demo
   * stepping through it, or enableLiveInput() landing on button 0. Default
   * is a no-op, so this changes nothing for existing callers (the
   * PromptingEngine never sets it) -- Debug Mode is the one real user,
   * wiring it up to speak each button's label as the cursor reaches it so
   * "next next next" can be checked by ear, not just by eye. */
  setOnHighlightChange(fn) {
    this.onHighlightChange = fn || (() => {});
  }

  destroy() {
    window.removeEventListener('keydown', this._keyHandler);
    window.removeEventListener('resize', this._resizeHandler);
  }

  /** Renders a new page's buttons. Does NOT start live scanning -- call
   * enableLiveInput() separately once any intro/demo for this page is
   * done, so his presses can't jump ahead of a "watch this first" moment. */
  renderPage(page) {
    this.page = page;
    this.liveInputEnabled = false;
    this.highlightIdx = -1;
    this.container.innerHTML = '';
    this._wrap = null;

    if (page.background) {
      this._renderScreenshotPage(page);
    } else {
      this._renderGridPage(page);
    }
  }

  /** SCREENSHOT mode: see the big comment at the top of this file. */
  _renderScreenshotPage(page) {
    this.container.classList.add('screenshot-mode');
    this.container.classList.remove('grid-mode');

    const wrap = document.createElement('div');
    wrap.className = 'page-bg-wrap';

    const bgImg = document.createElement('img');
    bgImg.className = 'page-bg-image';
    bgImg.src = page.background;
    bgImg.alt = page.label || '';
    wrap.appendChild(bgImg);

    // Reading order: top-to-bottom, left-to-right by real on-screen
    // position, exactly like a person would scan the real page -- derived
    // straight from each button's measured region, not a separate row/col
    // field that could drift out of sync with where it actually is.
    this.orderedButtons = [...page.buttons].sort(
      (a, b) => (a.region.yPct - b.region.yPct) || (a.region.xPct - b.region.xPct)
    );

    this.buttonEls = this.orderedButtons.map((btn) => {
      const el = document.createElement('div');
      el.className = 'scan-sprite';
      el.dataset.buttonId = btn.id;
      Object.assign(el.style, this._spriteStyle(btn.region, page.background));
      wrap.appendChild(el);
      return el;
    });

    this.container.appendChild(wrap);
    this._wrap = wrap;
    this._wrapAspect = this._parseAspect(page.imageAspect);
    this._refitWrap();
  }

  /** Computes the CSS for one button's "sprite": a div positioned over its
   * real on-screen region (as percentages of the page container, matching
   * its region's xPct/yPct/wPct/hPct) whose background is the SAME
   * screenshot, scaled/offset so it shows exactly that crop -- the standard
   * responsive-CSS-sprite formulas, expressed purely in percentages so they
   * hold at any display size without needing the screenshot's pixel
   * dimensions at all. At rest this is indistinguishable from the full
   * screenshot showing through underneath; highlight/glow/flash classes
   * then target this element, not the (publicly invisible) seam. */
  _spriteStyle(region, backgroundUrl) {
    const { xPct, yPct, wPct, hPct } = region;
    const bgSizeX = 10000 / wPct;
    const bgSizeY = 10000 / hPct;
    const bgPosX = (100 - wPct) === 0 ? 0 : (100 * xPct) / (100 - wPct);
    const bgPosY = (100 - hPct) === 0 ? 0 : (100 * yPct) / (100 - hPct);
    return {
      left: `${xPct}%`,
      top: `${yPct}%`,
      width: `${wPct}%`,
      height: `${hPct}%`,
      backgroundImage: `url(${backgroundUrl})`,
      backgroundSize: `${bgSizeX}% ${bgSizeY}%`,
      backgroundPosition: `${bgPosX}% ${bgPosY}%`,
    };
  }

  _parseAspect(aspectStr) {
    if (!aspectStr) return 4 / 3; // all his real screenshots are 4:3 (iPad); a reasonable default
    const [w, h] = aspectStr.split('/').map(Number);
    return w && h ? w / h : 4 / 3;
  }

  /** Re-sizes the current screenshot page's box to the largest it can be
   * while keeping the real screenshot's aspect ratio and fitting inside the
   * available space -- called on render and on every window resize/rotate,
   * so the real screen is always shown whole and undistorted. A no-op in
   * grid mode or when nothing's rendered yet. */
  _refitWrap() {
    if (!this._wrap) return;
    const { clientWidth, clientHeight } = this.container;
    if (!clientWidth || !clientHeight) return;
    const { w, h } = fitAspectBox(clientWidth, clientHeight, this._wrapAspect, 1);
    this._wrap.style.width = `${w}px`;
    this._wrap.style.height = `${h}px`;
  }

  /** GRID mode: the original plain colored-box-with-text-label renderer,
   * kept only as a fallback for a page nobody's photographed yet (see
   * pagemap.json's "_stub" pages) -- everything with a real screenshot uses
   * _renderScreenshotPage above instead. */
  _renderGridPage(page) {
    this.container.classList.add('grid-mode');
    this.container.classList.remove('screenshot-mode');
    this.container.style.setProperty('--grid-rows', page.grid.rows);
    this.container.style.setProperty('--grid-cols', page.grid.cols);

    this.orderedButtons = [...page.buttons].sort((a, b) => (a.row - b.row) || (a.col - b.col));

    this.buttonEls = this.orderedButtons.map((btn) => {
      const el = document.createElement('div');
      el.className = 'scan-button';
      el.style.gridRow = btn.row + 1;
      el.style.gridColumn = btn.col + 1;
      el.textContent = btn.label;
      el.dataset.buttonId = btn.id;
      this.container.appendChild(el);
      return el;
    });
  }

  /** Switch on real hand/head-switch input. Call after any per-page intro
   * or demo has finished. */
  enableLiveInput() {
    this.liveInputEnabled = true;
    if (this.highlightIdx === -1) this._setHighlight(0);
  }

  disableLiveInput() {
    this.liveInputEnabled = false;
  }

  _onKeyDown(e) {
    if (!this.liveInputEnabled) return;
    if (e.key === CONFIG.HAND_SWITCH_KEY) {
      e.preventDefault();
      this._advanceHighlight();
    } else if (e.key === CONFIG.HEAD_SWITCH_KEY) {
      e.preventDefault();
      this._selectHighlighted();
    }
  }

  _advanceHighlight() {
    const next = (this.highlightIdx + 1) % this.orderedButtons.length;
    this._setHighlight(next);
  }

  _setHighlight(idx) {
    this.buttonEls.forEach((el) => el.classList.remove('scan-highlight'));
    this.highlightIdx = idx;
    if (idx >= 0) {
      this.buttonEls[idx].classList.add('scan-highlight');
      this.onHighlightChange(this.orderedButtons[idx]);
    }
  }

  _selectHighlighted() {
    if (this.highlightIdx < 0) return;
    const btn = this.orderedButtons[this.highlightIdx];
    this.onSelect(btn);
  }

  /** Demo support: sets the scan cursor directly to a specific button by
   * id, with no stepping animation. Used where we're not trying to
   * demonstrate the scanning process itself (e.g. nothing to step through
   * yet on a freshly rendered page) -- for actually teaching "next your
   * way to it," see demoAdvanceTo() instead. Returns false if the id isn't
   * on the current page (a caller bug, not a him-did-something-wrong case). */
  highlightButtonId(buttonId) {
    const idx = this.orderedButtons.findIndex((b) => b.id === buttonId);
    if (idx === -1) return false;
    this._setHighlight(idx);
    return true;
  }

  /** Briefly flashes a "this one was picked" visual on the given button --
   * used by the demo walkthrough so it's visually distinct from his own
   * live selections (which just act immediately with no flash). */
  async flashSelect(buttonId, ms) {
    const idx = this.orderedButtons.findIndex((b) => b.id === buttonId);
    if (idx === -1) return;
    this.buttonEls[idx].classList.add('scan-demo-select');
    await wait(ms);
    this.buttonEls[idx].classList.remove('scan-demo-select');
  }

  /** Turns the slow brightness-pulse "this is the goal" glow on/off for a
   * specific button. Split into start/stop (rather than a single timed
   * call) so a caller can hold it for as long as it needs to -- e.g. until
   * HE presses his hand switch to say he's ready to move on, not a fixed
   * clock. IMPORTANT: the pulse speed/amplitude live entirely in
   * style.css's goal-glow-pulse keyframes, deliberately slow and gentle
   * (he has epilepsy) -- never make this faster or higher-contrast without
   * rechecking that. */
  startGlow(buttonId) {
    const idx = this.orderedButtons.findIndex((b) => b.id === buttonId);
    if (idx !== -1) this.buttonEls[idx].classList.add('scan-goal-glow');
  }

  stopGlow(buttonId) {
    const idx = this.orderedButtons.findIndex((b) => b.id === buttonId);
    if (idx !== -1) this.buttonEls[idx].classList.remove('scan-goal-glow');
  }

  /** The actual teaching moment: the target button glows and STAYS glowing,
   * while the scan cursor -- the solid border marking "the thing we are
   * actually on" -- steps forward one button at a time, exactly like a
   * real hand-switch press would, in the same order/wraparound live
   * scanning uses. It keeps stepping until the cursor lines up with the
   * glowing target. This is what actually demonstrates the "next your way
   * to it" process, instead of just revealing the answer.
   *
   * @param {(button: object) => (void | Promise<void>)} [onVisit] - called
   *   each time the cursor lands on a NEW button, including the very first
   *   one it starts from -- lets a caller narrate every button it passes
   *   on the way, the same audio feedback he'd hear pressing his own hand
   *   switch. Omit it for a silent step (used by the lightweight per-step
   *   shimmer nudge, which only announces the target once up front); pass
   *   it for a full rehearsal (used by the narrated full-path walkthrough).
   *
   * Leaves the glow ON and the cursor sitting on the target when it
   * returns -- deliberately doesn't press it for him. A caller doing a
   * PASSIVE full walkthrough (see prompting-engine.js's _playFullDemo)
   * follows this with its own flashSelect() to simulate that head-switch
   * press too; a caller just nudging him toward his OWN next real press
   * (Level 1's ongoing practice) leaves it right here, lined up and ready. */
  async demoAdvanceTo(buttonId, stepMs, onVisit) {
    const targetIdx = this.orderedButtons.findIndex((b) => b.id === buttonId);
    if (targetIdx === -1) return;

    this.startGlow(buttonId);
    if (this.highlightIdx === -1) this._setHighlight(0);
    if (onVisit) await onVisit(this.orderedButtons[this.highlightIdx]);

    while (this.highlightIdx !== targetIdx) {
      await wait(stepMs);
      this._advanceHighlight();
      if (onVisit) await onVisit(this.orderedButtons[this.highlightIdx]);
    }
    await wait(stepMs);
  }

  getButton(buttonId) {
    return this.orderedButtons.find((b) => b.id === buttonId);
  }

  /** Lets a caller (the prompting engine) temporarily take over what
   * happens on a head-switch select, instead of the fixed callback passed
   * to the constructor -- used to implement "wait for his next selection"
   * as a one-shot promise. */
  setOnSelect(fn) {
    this.onSelect = fn;
  }
}
