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
//     to show him something. Demos call highlightButton()/flashSelect()
//     directly and never touch the live key-listening state, so a demo
//     can run (or his real presses can be ignored mid-demo) without the
//     two fighting over the same highlight.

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
    this._keyHandler = this._onKeyDown.bind(this);
    window.addEventListener('keydown', this._keyHandler);
  }

  destroy() {
    window.removeEventListener('keydown', this._keyHandler);
  }

  /** Renders a new page's buttons. Does NOT start live scanning -- call
   * enableLiveInput() separately once any intro/demo for this page is
   * done, so his presses can't jump ahead of a "watch this first" moment. */
  renderPage(page) {
    this.page = page;
    this.liveInputEnabled = false;
    this.highlightIdx = -1;
    this.container.innerHTML = '';
    this.container.style.setProperty('--grid-rows', page.grid.rows);
    this.container.style.setProperty('--grid-cols', page.grid.cols);

    // Reading order (top-to-bottom, left-to-right) for linear scanning --
    // matches how a person would naturally read the grid, same as the
    // Mario game's ScanUI option ordering.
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
    if (idx >= 0) this.buttonEls[idx].classList.add('scan-highlight');
  }

  _selectHighlighted() {
    if (this.highlightIdx < 0) return;
    const btn = this.orderedButtons[this.highlightIdx];
    this.onSelect(btn);
  }

  /** Demo/nudge support: highlight a specific button by id WITHOUT going
   * through live scanning (used to point at the next correct button, or
   * step through a full-path demo). Returns false if the id isn't on the
   * current page (a caller bug, not a him-did-something-wrong case). */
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
