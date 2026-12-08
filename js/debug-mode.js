// debug-mode.js
// A standing "test my mapping" tool, separate from the PromptingEngine's
// training logic. It lets you freely drive the REAL pagemap with the actual
// hand/head switch keys -- next, next, next, select -- across every page,
// with zero story/goal/coaching logic layered on top. This exists because
// every time TD Snap's own layout changes, pagemap.json has to be hand-
// edited to match, and the only way to be sure that edit is actually right
// (borders landing on the correct button, labels read correctly, wraparound
// at the end of a page, navigate buttons going where they say, speak
// buttons speaking) is to drive it by hand and check with your own eyes and
// ears -- so this stays in the app permanently rather than being a one-off.
//
// Deliberately dumb compared to PromptingEngine: no scenario, no wrong/idle
// handling, no levels. Every button does exactly its real action, and nothing
// else happens until you press a switch.

class DebugRunner {
  /**
   * @param {object} pageMap - loaded via loadPageMap()
   * @param {ScanEngine} scanEngine
   * @param {(status: string) => void} [onStatus]
   */
  constructor({ pageMap, scanEngine, onStatus }) {
    this.pageMap = pageMap;
    this.scanEngine = scanEngine;
    this.onStatus = onStatus || (() => {});
    this.pageHistory = [];
    this.currentPageId = null;
    this._onSelectBound = this._onSelect.bind(this);
  }

  /** Begins free navigation from the given page (defaults to the app's real
   * start page). Wires the scan engine's highlight-change hook to update the
   * on-screen status caption as the cursor reaches each button, and its
   * select hook to actually run whatever that button really does. NOTE:
   * this no longer speaks the label itself -- ScanEngine now does that for
   * EVERY live highlight move (any page, not just here), since that was a
   * real gap in the main training flow too ("it does not voice what my
   * selection is on each 'next'"). Debug Mode is always live, so speaking
   * it again here would just double it up. */
  start(pageId) {
    this.pageHistory = [];
    this.currentPageId = null;
    this.scanEngine.setOnHighlightChange((btn) => {
      this.onStatus(`[Debug] On "${this.scanEngine.page.label}" -- highlighted: ${btn.label}`);
    });
    this.scanEngine.setOnSelect(this._onSelectBound);
    this._goToPage(pageId || this.pageMap.startPageId, { recordHistory: false });
  }

  /** Jumps straight to any page (for quickly re-testing just the one page
   * that changed, instead of clicking all the way through Home every time). */
  jumpTo(pageId) {
    this.pageHistory = [];
    this._goToPage(pageId, { recordHistory: false });
  }

  /** Leaves debug mode: stops listening for switches and un-hooks the
   * highlight-change narration, so it can't fire during real scenario runs
   * afterward. */
  stop() {
    this.scanEngine.disableLiveInput();
    this.scanEngine.setOnHighlightChange(() => {});
    this.scanEngine.setOnSelect(() => {});
  }

  _goToPage(pageId, opts = {}) {
    const page = this.pageMap.pages[pageId];
    if (!page) {
      this.onStatus(`[Debug] "${pageId}" isn't a real page in pagemap.json.`);
      return;
    }
    if (opts.recordHistory !== false && this.currentPageId) {
      this.pageHistory.push(this.currentPageId);
    }
    this.currentPageId = pageId;
    this.scanEngine.renderPage(page);
    this.scanEngine.enableLiveInput();
  }

  /** Runs the button's REAL action -- exactly what prompting-engine.js's
   * _executeButton does for an actual attempt, with nothing else attached:
   * navigate buttons just navigate (no speech -- matches the real device,
   * which doesn't announce a page turn), speak buttons speak their real
   * utterance, back buttons go back. */
  async _onSelect(button) {
    this.scanEngine.disableLiveInput();
    if (button.action === 'navigate') {
      const target = this.pageMap.pages[button.target];
      this.onStatus(`[Debug] Selected "${button.label}" -- navigating to "${target ? target.label : button.target}".`);
      this._goToPage(button.target);
    } else if (button.action === 'speak') {
      this.onStatus(`[Debug] Selected "${button.label}" -- speaking: "${button.utterance}"`);
      await speakAsync(button.utterance);
      this.scanEngine.enableLiveInput();
    } else if (button.action === 'back') {
      this.onStatus('[Debug] Selected "go back".');
      const prev = this.pageHistory.pop() || this.pageMap.startPageId;
      this._goToPage(prev, { recordHistory: false });
    }
  }
}
