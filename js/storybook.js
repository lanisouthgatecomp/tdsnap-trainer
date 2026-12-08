// storybook.js
// Shows a scenario's short story one "leg" at a time -- an image plus a
// line of text -- advanced by his HAND switch, the same one that advances
// the scan highlight everywhere else in the app. Pressing forward always
// means the same thing, whether he's reading a story page or scanning
// buttons.
//
// Placeholder art: scenarios/images/ doesn't have real pictures yet (the
// plan is ChatGPT-rendered storybook art, maybe sprites later). Until a
// leg's image file actually exists, its <img> fails to load and this falls
// back to a generic placeholder so the story still reads fine without art.
// Swapping in real art later is just dropping files into scenarios/images/
// and pointing a leg's "image" field at the filename -- no code changes.
//
// Deliberately simple on purpose: this app is expected to change shape
// once his therapy team and his own real use of it surface things we
// didn't anticipate, so this doesn't try to be clever about pacing yet --
// it just waits for his press, however long that takes, with no idle
// nudge during the story itself (unlike the real navigation attempts).

class Storybook {
  /**
   * @param {HTMLElement} overlayEl - full-screen container, toggled visible/hidden
   * @param {HTMLImageElement} imageEl
   * @param {HTMLElement} placeholderEl - shown instead of imageEl when there's no image or it fails to load
   * @param {HTMLElement} textEl
   * @param {(text: string) => void} [onLegText] - mirrors each leg's caption
   *   to a PERSISTENT caption area (the app's status bar) as it's shown, so
   *   the last line of the story stays visible once this overlay closes and
   *   it's time to make a choice, instead of just vanishing with it.
   */
  constructor({ overlayEl, imageEl, placeholderEl, textEl, onLegText }) {
    this.overlayEl = overlayEl;
    this.imageEl = imageEl;
    this.placeholderEl = placeholderEl;
    this.textEl = textEl;
    this.onLegText = onLegText || (() => {});
    this.active = false;
    this._pendingAdvance = null;
    this._keyHandler = this._onKeyDown.bind(this);
    window.addEventListener('keydown', this._keyHandler);
  }

  destroy() {
    window.removeEventListener('keydown', this._keyHandler);
  }

  /** Shows each leg in order, waiting for a hand-switch press between each
   * one. Resolves once he's advanced past the last leg. */
  async play(legs) {
    this.overlayEl.classList.add('visible');
    for (const leg of legs) {
      this._renderLeg(leg);
      await this._waitForAdvance();
    }
    this.overlayEl.classList.remove('visible');
  }

  _renderLeg(leg) {
    this.textEl.textContent = leg.text;
    this.onLegText(leg.text);
    // He can't read -- the on-screen text and picture are for Lani/the
    // therapy team watching, not for him. Every leg has to be SPOKEN or it
    // has no content for him at all. speakInterrupt (not speakAsync) so a
    // quick extra hand-switch press can't leave two legs' narration
    // overlapping and garbled -- it just cuts the old one off cleanly and
    // starts the new leg's line.
    speakInterrupt(leg.text);
    this.imageEl.onerror = () => {
      this.imageEl.style.display = 'none';
      this.placeholderEl.style.display = 'flex';
    };
    if (leg.image) {
      this.imageEl.style.display = '';
      this.placeholderEl.style.display = 'none';
      this.imageEl.src = `scenarios/images/${leg.image}`;
    } else {
      this.imageEl.style.display = 'none';
      this.placeholderEl.style.display = 'flex';
    }
  }

  _waitForAdvance() {
    this.active = true;
    return new Promise((resolve) => {
      this._pendingAdvance = () => {
        this.active = false;
        this._pendingAdvance = null;
        resolve();
      };
    });
  }

  _onKeyDown(e) {
    if (!this.active) return;
    if (e.key === CONFIG.HAND_SWITCH_KEY) {
      e.preventDefault();
      if (this._pendingAdvance) this._pendingAdvance();
    }
  }
}
