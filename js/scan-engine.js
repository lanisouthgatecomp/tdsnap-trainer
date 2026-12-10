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
// Four distinct visual cues, never conflated (Lani: the live cursor and the
// demo/hint cursor used to share one look -- fixed so they never do again):
//   - .scan-highlight -- a solid BRIGHT RED border: "the thing YOU are
//     actually on right now," used ONLY while liveInputEnabled is true,
//     i.e. only for his own real hand/head-switch presses. This cursor
//     now also SPEAKS the button's label every time it lands on one
//     (see _setHighlight) -- his own presses were silent before, which
//     Lani flagged directly.
//   - .scan-demo-cursor -- a dashed ORANGE border: "this is the system
//     showing you something," used ONLY while liveInputEnabled is false.
//     As of Stage 4's redesign (below) this now applies ONLY to Stage 3,
//     the full narrated walkthrough that demoAdvanceTo() steps through --
//     Stage 4's per-step hint no longer moves the cursor at all, so this
//     class no longer appears there. Same underlying cursor state/position
//     as .scan-highlight, just a deliberately different look so it's never
//     mistaken for "this is you, in control" (red is reserved for that).
//   - .scan-goal-glow -- "the thing we are trying to get to": a
//     bright-YELLOW, semi-transparent layer painted OVER the button's own
//     pixels (an ::after overlay, not a filter on the image itself) whose
//     OPACITY throbs slowly from dark to light and back. Lani asked for
//     this directly, in these terms, after the earlier brightness-pulse
//     version turned out too subtle to spot against a busy real screenshot
//     for a child with cortical visual impairment -- a tinted layer you can
//     still see the real button's shape through reads far more clearly
//     than a brightness tweak. Originally a green tint; Lani later asked
//     for brighter still, so it's now yellow (#ffe600), which pops much
//     more against the dark UI chrome and the mostly-cool real TD Snap
//     screenshots than green did at the same opacity. Used in TWO places:
//     Stage 2's goal preview (_previewGoal) and Stage 4's "find it
//     yourself" hint (_nudge) -- see the Stage 4 note below for why it's
//     alone there, with no cursor.
//   - .scan-demo-select -- a brief WHITE flash: "this was just picked,"
//     used only when a demo simulates the head-switch press itself
//     (Stage 3's walkthrough). Deliberately NOT yellow, so it can never be
//     mistaken for the goal glow sitting on a neighboring button.
//
// STAGE 4 REDESIGN ("he needs to find it himself" -- Lani's own name for
// this stage): _nudge() used to silently drive the cursor to the target
// with demoAdvanceTo(), then hand control back from wherever it landed.
// Lani caught both problems this caused -- it did the finding FOR him, and
// then live input picked up mid-page instead of at the start -- and asked
// for the opposite: no cursor animation at all here, just the yellow throb
// sitting on the real target while he scans the page himself from button
// one with his own hand switch, hearing each one named as he passes it.
// So _nudge() now only speaks the target's name and calls startGlow() --
// it never touches the cursor -- and the live red cursor that follows
// always starts at the page's first button (enableLiveInput()'s existing
// "if nothing is highlighted yet, start at 0" rule), because nothing
// upstream of it moved the highlight first. Stage 3 is unaffected: it's
// still a full system-driven demo, so .scan-demo-cursor's stepping stays
// exactly as it was.
//
// LEVEL-1 CHIME: at Level 1 only, _nudge() also arms a short friendly chime
// (playChime(), speech.js) via armGoalChime() -- Lani's own suggestion, as
// an extra audio confirmation on top of (not instead of) hearing the
// target's name. It fires from _setHighlight() the moment his live cursor
// actually lands on the armed button, every time (not just the first), and
// is gone automatically on the next page/step since renderPage() always
// resets the armed target. See armGoalChime()'s own comment for exactly
// why this is gated to Level 1 and not every level the nudge runs at.
//
// Picking red/orange/yellow/white was a reasonable first pass for strong,
// unambiguous contrast against each other and against real TD Snap button
// colors -- not a clinical judgment. If his therapy team wants different
// colors for his specific vision needs, they're the four CSS custom
// properties --highlight / --demo-cursor / --goal-glow / --demo-select at
// the top of style.css, nothing else needs to change.
//
// SAFETY: he has epilepsy. The goal glow's throb is a pure opacity
// animation (no color shift, no added flicker) on the same slow ~4s
// cycle the old brightness pulse used -- swapping the technique (overlay
// instead of filter) did not change the timing/amplitude safety budget.
// Never speed up or add a second overlapping animation to a glowing
// button without re-reading this note and goal-glow-throb's keyframes in
// style.css.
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
    this._chimeTargetIdx = -1; // see armGoalChime() -- which button (if any) plays a chime when HE lands on it live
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
    this._chimeTargetIdx = -1;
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
    // Exposed as a plain DOM attribute (not just the JS flag above) so
    // tooling/tests can poll for "his real turn has actually started" from
    // outside this class -- see CONFIG.SPEECH_SETTLE_MS: there's a brief,
    // deliberate gap between something finishing speaking and this actually
    // being called, so a test (or a future feature) that assumed "the
    // status text changed" == "live input is on" would be racing this gap.
    if (this.container) this.container.dataset.liveInput = 'true';
    if (this.highlightIdx === -1) this._setHighlight(0);
  }

  disableLiveInput() {
    this.liveInputEnabled = false;
    if (this.container) this.container.dataset.liveInput = 'false';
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

  /** Moves the cursor to a given button index (or -1 for "nothing"),
   * painting it as the RED "this is you" cursor while liveInputEnabled is
   * true, or the ORANGE dashed "this is the system" cursor otherwise --
   * see the file header for why those must never share a look. Live moves
   * also speak the button's label immediately (speakInterrupt, not
   * speakAsync -- a fast run of hand-switch presses must never pile up a
   * backlog of queued speech): his own presses were silent before this,
   * which Lani flagged directly ("it does not voice what my selection is
   * on each 'next'"). Demo/system-driven moves (liveInputEnabled false)
   * stay silent here because those callers (the Stage 3 walkthrough, via
   * demoAdvanceTo's onVisit) already narrate deliberately, in full and in
   * order with speakAsync -- speaking again here would double it up.
   *
   * Also plays a short friendly chime (playChime(), speech.js) AFTER the
   * spoken label finishes whenever this live landing is on the button
   * armGoalChime() last armed -- Lani's own suggestion: an extra audio
   * confirmation that he's actually ON the target, layered on top of (not
   * instead of) hearing its name. The caller decides when to arm it
   * (prompting-engine.js's _nudge only does so at Level 1); this just fires
   * it, every time he lands there, including a repeat pass if he scans by
   * and comes back around.
   *
   * The chime is scheduled via speakInterrupt's onEnd callback, not played
   * right alongside the speakInterrupt() call -- Lani caught the chime
   * landing before/over the spoken word, because playChime() is near-
   * instant (Web Audio) while the browser's TTS still has to actually
   * start producing audio, so firing both in the same tick had the chime
   * finishing before the label was even properly underway. Routing it
   * through onEnd means it only plays once the label has genuinely
   * finished being heard, and naturally gets dropped (not fired late) if a
   * quick second press cancels this utterance before it ends. */
  _setHighlight(idx) {
    this.buttonEls.forEach((el) => el.classList.remove('scan-highlight', 'scan-demo-cursor'));
    this.highlightIdx = idx;
    if (idx >= 0) {
      const cursorClass = this.liveInputEnabled ? 'scan-highlight' : 'scan-demo-cursor';
      this.buttonEls[idx].classList.add(cursorClass);
      const btn = this.orderedButtons[idx];
      this.onHighlightChange(btn);
      if (this.liveInputEnabled) {
        const shouldChime = idx === this._chimeTargetIdx;
        speakInterrupt(btn.label, shouldChime ? playChime : undefined);
      }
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

  /** Turns the slow throbbing yellow "this is the goal" overlay on/off for a
   * specific button. Split into start/stop (rather than a single timed
   * call) so a caller can hold it for as long as it needs to -- e.g. until
   * HE presses his hand switch to say he's ready to move on, not a fixed
   * clock. IMPORTANT: the throb speed/amplitude live entirely in
   * style.css's goal-glow-throb keyframes, deliberately slow and gentle
   * (he has epilepsy) -- never make it faster or higher-contrast without
   * rechecking that. */
  startGlow(buttonId) {
    const idx = this.orderedButtons.findIndex((b) => b.id === buttonId);
    if (idx !== -1) this.buttonEls[idx].classList.add('scan-goal-glow');
  }

  /** Arms the friendly "you found it" chime (Lani's suggestion) for a
   * specific button: the next time (and every time) the LIVE cursor -- his
   * own real presses, not a demo -- lands on this button, playChime() fires
   * alongside the usual spoken label. A separate on/off from startGlow/
   * stopGlow on purpose: the glow is a visual Lani wants at every level the
   * nudge runs at, but she asked for the chime as an extra layer of
   * confirmation at Level 1 only -- so prompting-engine.js's _nudge() calls
   * this conditionally, right next to an unconditional startGlow() call.
   * Cleared automatically by renderPage() on every page change, same as
   * the glow; disarmGoalChime() is there for a caller that wants to turn
   * it off without a page change. */
  armGoalChime(buttonId) {
    this._chimeTargetIdx = this.orderedButtons.findIndex((b) => b.id === buttonId);
  }

  disarmGoalChime() {
    this._chimeTargetIdx = -1;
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
   *   switch.
   *
   * As of the Stage 4 redesign, this is used ONLY by Stage 3's passive,
   * narrated walkthrough (prompting-engine.js's _playDemo -- the opening
   * full walkthrough AND the scoped, single-leg "3 wrong tries" rescue
   * both go through this same method) -- Stage 4's per-step hint (_nudge)
   * no longer calls this at all, since Lani asked for that stage to never
   * move the cursor for him, only glow the target and let him scan his own
   * way there. Leaves the glow ON and the cursor sitting on the target when
   * it returns -- deliberately doesn't press it for him; _playDemo follows
   * this with its own flashSelect() to simulate that head-switch press
   * too. */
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
