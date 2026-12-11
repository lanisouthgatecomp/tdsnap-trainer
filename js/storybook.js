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
   * @param {() => void} [onRepeat] - fired every time repeat() actually
   *   takes effect (not on a no-op click when nothing was waiting). Purely
   *   an observability hook, same pattern as prompting-engine.js's
   *   onHelpEvent -- app.js wires it to reset ProgressStore's current run,
   *   since the real-world reason to repeat the story (a long adult-side
   *   interruption) would otherwise leave that run's recorded duration
   *   wildly inflated by dead time that had nothing to do with him.
   */
  constructor({ overlayEl, imageEl, placeholderEl, textEl, onLegText, onRepeat }) {
    this.overlayEl = overlayEl;
    this.imageEl = imageEl;
    this.placeholderEl = placeholderEl;
    this.textEl = textEl;
    this.onLegText = onLegText || (() => {});
    this.onRepeat = onRepeat || (() => {});
    this.active = false;
    this._pendingAdvance = null;
    this._pendingRepeat = null;
    this._keyHandler = this._onKeyDown.bind(this);
    window.addEventListener('keydown', this._keyHandler);
  }

  destroy() {
    window.removeEventListener('keydown', this._keyHandler);
  }

  /** Shows each leg in order, waiting for a hand-switch press between each
   * one. Resolves once he's advanced past the last leg.
   *
   * Lani asked for this directly after a real session: she and the
   * therapists got talking mid-story and enough real time passed that it
   * was no longer fair to expect him to pick up where the story left off --
   * she wanted a way to restart the story cleanly instead of pressing on
   * from wherever it happened to be paused. That's repeat() below, wired to
   * a "Repeat story" button present on EVERY leg (index.html), not just the
   * last one, since the interruption that prompts it can happen at any
   * point -- this loop is index-based (not a plain for-of) so repeat() can
   * reset i back to 0 instead of letting it continue to i+1. */
  async play(legs) {
    this.overlayEl.classList.add('visible');
    let i = 0;
    while (i < legs.length) {
      this._renderLeg(legs[i]);
      const action = await this._waitForAdvanceOrRepeat();
      i = action === 'repeat' ? 0 : i + 1;
    }
    this.overlayEl.classList.remove('visible');
  }

  /** Adult-operated control, not something he presses himself (same
   * category as the header's Start/Debug/Progress buttons) -- restarts the
   * CURRENT play() call at leg 0, re-narrating from the very beginning.
   * A no-op if called while nothing's actually waiting (storybook isn't
   * showing, or he's mid-leg-transition in the brief window between one
   * resolve and the next render). */
  repeat() {
    if (this._pendingRepeat) {
      this._pendingRepeat();
      this.onRepeat();
    }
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

  _waitForAdvanceOrRepeat() {
    this.active = true;
    return new Promise((resolve) => {
      this._pendingAdvance = () => {
        this.active = false;
        this._pendingAdvance = null;
        this._pendingRepeat = null;
        resolve('advance');
      };
      this._pendingRepeat = () => {
        this.active = false;
        this._pendingAdvance = null;
        this._pendingRepeat = null;
        resolve('repeat');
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
