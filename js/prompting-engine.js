// prompting-engine.js
// The 3-level state machine that actually runs a scenario against the
// Storybook, the ScanEngine, and the pageMap. This file has no idea what
// the scenario IS about (pain, bedtime, a snack) -- it only knows the
// shape: a short story (a sequence of {text, image} legs), a start page, a
// sequence of {pageId, buttonId} steps, and a final utterance. Everything
// scenario-specific lives in scenarios/*.json.
//
// Levels:
//   1 - show him the end goal (he advances past it with his own hand
//       switch, not a timer), then once, slowly, narrate and demonstrate
//       the WHOLE path front to back -- the same voice he'd hear pressing
//       his own hand switch, announcing every button it passes on the way,
//       not just the targets. THEN the ongoing practice begins: for each
//       step, the correct button glows (green, throbbing -- "the thing
//       we're looking for") on the real page, and HE scans his own way to
//       it with his own hand switch and presses the real head switch to
//       select it -- the system names the target once but never moves the
//       cursor for him here; that would do the finding FOR him, which is
//       the one thing Stage 4 ("he needs to find it himself") is for.
//   2 - show him the end goal, the same narrated full-path demonstration
//       Level 1 opens with, then ask him to do the whole thing unaided --
//       no per-step hints at all.
//   3 - tell the story only, no goal preview, no demonstration -- let him
//       find it with no help.
//
// Rules that apply the SAME way at every level:
//   - A wrong selection resets the attempt to the very first step.
//   - 3 wrong selections in a row (within one scenario attempt) trigger a
//     full demo of the path, then resume asking normally.
//   - No switch input at all for CONFIG.IDLE_REMINDER_MS triggers a "here's
//     the one you want" nudge, then goes back to waiting (repeatedly, if
//     he still doesn't respond).
//   - Whatever he actually presses really happens (it navigates, or it
//     speaks its real utterance) even when it's the WRONG button -- this
//     mirrors his real TD Snap, which doesn't block off-path buttons
//     either. The "that's not it, let's start over" redirect comes AFTER
//     that real consequence plays out, not instead of it.
//
// All of this is expected to change shape once his therapy team and his
// own real use of it surface things we didn't anticipate -- kept as simple
// and as easy to retune (via config.js) as the mechanics allow.

/** Waits for his next hand-switch press, with no choice involved yet -- the
 * "I'm ready, show me more" gate used between beats he isn't being asked to
 * choose anything in (e.g. the goal preview), so HE controls the pace
 * instead of a fixed timer. Distinct from waitForSelectionOrIdle below,
 * which is about an actual choice among real page buttons. */
function waitForHandSwitch() {
  return new Promise((resolve) => {
    function handler(e) {
      if (e.key === CONFIG.HAND_SWITCH_KEY) {
        e.preventDefault();
        window.removeEventListener('keydown', handler);
        resolve();
      }
    }
    window.addEventListener('keydown', handler);
  });
}

/** Waits for either his next real selection, or CONFIG.IDLE_REMINDER_MS of
 * silence, whichever comes first. Leaves live input ENABLED either way --
 * the caller decides what happens next (nudge-and-keep-waiting, or act on
 * the selection). */
function waitForSelectionOrIdle(scanEngine, idleMs) {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({ type: 'idle' });
    }, idleMs);
    scanEngine.setOnSelect((button) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ type: 'select', button });
    });
    scanEngine.enableLiveInput();
  });
}

class PromptingEngine {
  /**
   * @param {object} pageMap - loaded via loadPageMap()
   * @param {ScanEngine} scanEngine
   * @param {Storybook} storybook
   * @param {(status: string) => void} [onStatus] - optional on-screen caption
   * @param {(scenario: object) => void} [onComplete] - called once he reaches
   *   the real final utterance via the correct path
   */
  constructor({ pageMap, scanEngine, storybook, onStatus, onComplete }) {
    this.pageMap = pageMap;
    this.scanEngine = scanEngine;
    this.storybook = storybook;
    this.onStatus = onStatus || (() => {});
    this.onComplete = onComplete || (() => {});
  }

  /** Runs one scenario at one level, start to finish. Resolves once
   * onComplete has fired (i.e. he reached the target phrase the right way). */
  async runScenario(scenario, level) {
    this.scenario = scenario;
    this.level = level;
    this.wrongTries = 0;
    this.pageHistory = [];

    await this._goToPage(this.pageMap.startPageId, { recordHistory: false });
    this.scanEngine.disableLiveInput();

    await this.storybook.play(scenario.story);

    // Levels 1 and 2 both open with a look at the real end goal, and then
    // a full narrated walkthrough of the whole path, before anything is
    // asked of him. Level 3 skips both -- stating the goal and then
    // showing him around it would undercut "find it with no help."
    if (level === 1 || level === 2) {
      await this._previewGoal();
      await this._playFullDemo();
      await this._goToPage(this.pageMap.startPageId, { recordHistory: false });
      this.onStatus("Now it's your turn.");
      await speakAsync("Now it's your turn.");
    }

    await this._attemptLoop();
  }

  async _goToPage(pageId, opts = {}) {
    if (opts.recordHistory !== false && this.currentPageId) {
      this.pageHistory.push(this.currentPageId);
    }
    this.currentPageId = pageId;
    this.scanEngine.renderPage(this.pageMap.pages[pageId]);
  }

  /** Executes whatever a button really does -- navigate, speak, or go back
   * -- regardless of whether it was the "right" one. Real TD Snap doesn't
   * know or care what he's being trained to find; neither should this. */
  async _executeButton(button) {
    if (button.action === 'navigate') {
      await this._goToPage(button.target);
    } else if (button.action === 'speak') {
      await speakAsync(button.utterance);
    } else if (button.action === 'back') {
      const prev = this.pageHistory.pop() || this.pageMap.startPageId;
      await this._goToPage(prev, { recordHistory: false });
    }
  }

  /** The one-time "here's what we're looking for" beat, once per scenario
   * attempt, right after the story: cuts to the REAL final page and glows
   * the REAL final button (a slow brightness pulse, no added graphic),
   * then HOLDS -- no fixed timer -- until he presses his own hand switch to
   * say he's ready to move on. He needs real processing time to take this
   * in, so the pace is entirely his. Not tied to the scan cursor or the
   * path yet, just "here's the actual thing you're working toward." */
  async _previewGoal() {
    const last = this.scenario.path[this.scenario.path.length - 1];
    await this._goToPage(last.pageId, { recordHistory: false });
    const btn = this.scanEngine.getButton(last.buttonId);
    if (btn) {
      this.onStatus(`Here's what we're looking for: ${btn.label}`);
      await speakAsync(`Here's what we're looking for: ${btn.label}.`);
      this.scanEngine.startGlow(last.buttonId);
      await waitForHandSwitch();
      this.scanEngine.stopGlow(last.buttonId);
    }
    await this._goToPage(this.pageMap.startPageId, { recordHistory: false });
  }

  /** Level 1 / idle-timeout cue for Stage 4 ("he needs to find it himself,"
   * Lani's own name for this part): names the target out loud and sets it
   * glowing (the green throb -- see scan-engine.js's header), and does
   * NOTHING else. It deliberately does NOT touch the cursor. That used to
   * demoAdvanceTo() the cursor over to the target for him, which Lani
   * caught doing exactly what this stage isn't supposed to do (find it FOR
   * him) and leaving live input picking up wherever that landed instead of
   * at the start. Now the cursor is untouched here, so the live red cursor
   * that waitForSelectionOrIdle()'s enableLiveInput() starts right after
   * this always begins at the page's first button (nothing highlighted it
   * first), and he scans his own way to the glowing target with his own
   * hand switch, hearing each button named as he passes it. Called again,
   * unchanged, on every idle-timeout re-nudge -- re-stating the name and
   * re-applying an already-applied glow is harmless and just restates the
   * reminder without moving anything under him. */
  async _nudge(buttonId) {
    const btn = this.scanEngine.getButton(buttonId);
    if (!btn) return;
    this.onStatus(`Let's find: ${btn.label}`);
    await speakAsync(`Let's find: ${btn.label}`);
    this.scanEngine.startGlow(buttonId);
  }

  /** Walks the whole path as a passive, narrated rehearsal, from the start
   * page: for each step, the cursor steps through every button it passes
   * on the way to the correct one (not just jumping to it), and EACH one
   * is spoken aloud as the cursor reaches it -- the same voice he'd hear
   * if he were pressing his own hand switch -- before the cursor simulates
   * the head-switch press and the action actually happens (so the final
   * step really speaks the target phrase). This is a full rehearsal, not a
   * hint; the lighter, silent per-step nudge used during his own ongoing
   * practice is _nudge(), below. Used by both Levels 1 and 2's opening
   * walkthrough, and by the "3 wrong tries" fallback at any level. */
  async _playFullDemo() {
    this.scanEngine.disableLiveInput();
    await this._goToPage(this.pageMap.startPageId, { recordHistory: false });
    this.onStatus('Watch and listen...');
    await speakAsync("Let's watch the whole thing first.");
    for (const step of this.scenario.path) {
      const btn = this.scanEngine.getButton(step.buttonId);
      if (!btn) continue; // shouldn't happen once pagemap-loader has validated the scenario
      await this.scanEngine.demoAdvanceTo(step.buttonId, CONFIG.DEMO_STEP_MS, async (visited) => {
        this.onStatus(visited.label);
        await speakAsync(visited.label);
      });
      await this.scanEngine.flashSelect(step.buttonId, 400);
      await this._executeButton(btn);
    }
  }

  /** The core ask-and-wait cycle that drives him through the path, one
   * attempt at a time, applying the wrong/idle rules uniformly. */
  async _attemptLoop() {
    let stepIndex = 0;
    let nudgedThisStep = false;

    while (stepIndex < this.scenario.path.length) {
      const expected = this.scenario.path[stepIndex];

      if (this.level === 1 && !nudgedThisStep) {
        await this._nudge(expected.buttonId);
        nudgedThisStep = true;
      }

      const result = await waitForSelectionOrIdle(this.scanEngine, CONFIG.IDLE_REMINDER_MS);

      if (result.type === 'idle') {
        this.scanEngine.disableLiveInput();
        await this._nudge(expected.buttonId);
        continue; // same step; wait again
      }

      const picked = result.button;
      const isCorrect = picked.id === expected.buttonId;
      this.scanEngine.disableLiveInput();

      // Let his actual choice really happen first, exactly like the real device.
      await this._executeButton(picked);

      if (isCorrect) {
        this.wrongTries = 0;
        if (stepIndex === this.scenario.path.length - 1) {
          this.onComplete(this.scenario);
          return;
        }
        stepIndex++;
        nudgedThisStep = false;
        continue;
      }

      // Wrong: react, then restart the whole attempt from step 1.
      this.wrongTries++;
      if (this.wrongTries >= CONFIG.MAX_WRONG_TRIES) {
        await speakAsync("Let's watch it together.");
        await this._goToPage(this.pageMap.startPageId, { recordHistory: false });
        await this._playFullDemo();
        this.wrongTries = 0;
      } else {
        await speakAsync("That's not it. Let's start again.");
      }
      await this._goToPage(this.pageMap.startPageId, { recordHistory: false });
      stepIndex = 0;
      nudgedThisStep = false;
    }
  }
}
