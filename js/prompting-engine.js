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
//       step, the correct button glows (bright yellow, throbbing -- "the
//       thing we're looking for") on the real page, and HE scans his own
//       way to it with his own hand switch and presses the real head
//       switch to select it -- the system names the target once but never
//       moves the cursor for him here; that would do the finding FOR him,
//       which is the one thing Stage 4 ("he needs to find it himself") is
//       for.
//       A WRONG press here is BLOCKED (see _attemptLoopGuided): nothing
//       actually navigates or speaks, it just reminds him what he's
//       looking for and lets him try again from right where he is.
//   2 - show him the end goal, the same narrated full-path demonstration
//       Level 1 opens with, then ask him to do the whole thing unaided --
//       no per-step hints at all. A wrong press is BLOCKED the exact same
//       way Level 1's is (see _attemptLoopGuided) -- the only difference
//       from Level 1 is nothing glows proactively, only the verbal
//       reminder on an actual wrong try.
//   3 - tell the story only, no goal preview, no demonstration -- the real
//       device, unassisted (see _attemptLoopUnassisted): every press
//       really happens, right or wrong, exactly like his actual TD Snap.
//       Going the wrong way is never blocked and never force-resets him to
//       the start -- he has to notice it himself and navigate back with
//       the real go-back button (already works everywhere he'd need it;
//       see _executeButton's 'back' case, untouched by any of this), then
//       pick up again from wherever he'd actually gotten to. No "3 wrong
//       tries" rescue demo either -- that would be exactly the kind of
//       unasked-for help this level exists to go without.
//
// Lani asked for this Level 1&2 vs. Level 3 split directly: 1 and 2 should
// never let him navigate or speak the wrong thing at all, while 3 should
// behave exactly like his real device -- wrong turns included -- with him
// correcting himself via the real go-back button, no system-triggered
// "start over."
//
// Rules that still apply the same way at every level:
//   - No switch input at all for CONFIG.IDLE_REMINDER_MS triggers a "here's
//     the one you want" nudge (glowing the CURRENT expected target), then
//     goes back to waiting (repeatedly, if he still doesn't respond). At
//     Level 3 this can be a silent no-op if he's wandered off to a page
//     the expected button isn't even on -- see _nudge()'s and
//     _attemptLoopUnassisted()'s comments for why that's left as is rather
//     than reaching across pages to point at something, which would itself
//     be a hint Level 3 isn't supposed to give.
//
// All of this is expected to change shape once his therapy team and his
// own real use of it surface things we didn't anticipate -- kept as simple
// and as easy to retune (via config.js) as the mechanics allow.
//
// PROGRESS TRACKING: this file has no idea localStorage or ProgressStore
// exist -- it just calls the onHelpEvent(kind) hook (constructor option)
// at the exact three moments "he needed help" happens: 'idle' (the
// no-input re-nudge, every level), 'wrong' (a wrong pick -- BLOCKED at
// Levels 1/2, really happened at Level 3), and 'rescue' (the 3-wrong-tries
// re-demo, Levels 1/2 only). app.js wires that hook to ProgressStore so
// Lani and his therapist can see this trend across sessions, not just
// during one live run -- see progress-store.js for the actual persistence
// and what each kind means for the numbers they'll be looking at.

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
 * the selection).
 *
 * Every caller gets here right after something just finished talking (the
 * per-step nudge's "Let's find: ...", the idle re-nudge, or "Now it's your
 * turn." before the very first step) -- and enabling live input here can
 * itself trigger speech immediately, via enableLiveInput()'s "nothing
 * highlighted yet -> land on button 0" rule, which speaks that button's
 * label with speakInterrupt (CANCELS whatever's still talking). So this
 * pauses for CONFIG.SPEECH_SETTLE_MS first -- see that constant's comment
 * in config.js for exactly why a brief silent gap is needed even though
 * the previous speakAsync() call has already resolved. */
async function waitForSelectionOrIdle(scanEngine, idleMs) {
  await wait(CONFIG.SPEECH_SETTLE_MS);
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
   * @param {(kind: 'idle'|'wrong'|'rescue') => void} [onHelpEvent] - fired
   *   each time he needed some form of help, for ProgressStore (app.js) to
   *   tally -- see progress-store.js's header for what each kind means.
   *   Purely an observability hook: nothing here changes behavior based on
   *   whether a listener is attached.
   */
  constructor({ pageMap, scanEngine, storybook, onStatus, onComplete, onHelpEvent }) {
    this.pageMap = pageMap;
    this.scanEngine = scanEngine;
    this.storybook = storybook;
    this.onStatus = onStatus || (() => {});
    this.onComplete = onComplete || (() => {});
    this.onHelpEvent = onHelpEvent || (() => {});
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
      await this._playDemo(0);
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

  /** Looks up a path step's button label straight from the pageMap, keyed
   * by the step's OWN {pageId, buttonId} -- unlike scanEngine.getButton(),
   * which only knows about whatever page is currently rendered, this works
   * even after his wrong pick has already navigated somewhere else
   * entirely. Falls back to the raw id (never throws) if a scenario's
   * pagemap reference were ever bad -- shouldn't happen once
   * pagemap-loader has validated it, but a wrong-answer reminder is the
   * last place that should ever crash the app. */
  _labelFor(step) {
    const page = this.pageMap.pages[step.pageId];
    const btn = page && (page.buttons || []).find((b) => b.id === step.buttonId);
    return btn ? btn.label : step.buttonId;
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
   * glowing (the yellow throb -- see scan-engine.js's header), and does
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
   * reminder without moving anything under him.
   *
   * At Level 1 ONLY, also arms a friendly chime (Lani's suggestion) that
   * plays the moment his live scan actually lands on the glowing target --
   * an extra confirmatory sound on top of hearing its name, not instead of
   * it. Deliberately gated to Level 1: this function is also what the
   * idle-timeout rescue calls at EVERY level (2 and 3 included), and the
   * chime is meant as more handholding for the most-scaffolded level, not
   * something that should leak into "find it with less/no help." */
  async _nudge(buttonId) {
    const btn = this.scanEngine.getButton(buttonId);
    if (!btn) return;
    this.onStatus(`Let's find: ${btn.label}`);
    await speakAsync(`Let's find: ${btn.label}`);
    this.scanEngine.startGlow(buttonId);
    if (this.level === 1) this.scanEngine.armGoalChime(buttonId);
  }

  /** Walks part (or all) of the path as a passive, narrated rehearsal,
   * starting at the GIVEN step's own page (not necessarily the overall
   * start page) and covering `count` steps from there (default: the rest
   * of the path). For each of those steps, the cursor steps through every
   * button it passes on the way to the correct one (not just jumping to
   * it), and EACH one is spoken aloud as the cursor reaches it -- the same
   * voice he'd hear if he were pressing his own hand switch -- before the
   * cursor simulates the head-switch press and the action actually happens
   * (so the final step shown really speaks/navigates for real).
   *
   * Two call sites, two different scopes:
   *  - Levels 1 & 2's OPENING walkthrough (runScenario): _playDemo(0) --
   *    the whole path, "let's watch the whole thing first."
   *  - The Level-1/2 "3 wrong tries" rescue (_attemptLoopGuided):
   *    _playDemo(stepIndex, 1) -- ONLY the one leg he's actually stuck on,
   *    never the whole path, even when that's the very first leg. Lani
   *    talked this through directly: re-showing legs he's already gotten
   *    right would be re-teaching something he doesn't need, and showing
   *    ONLY the current leg (rather than "everything from here to the
   *    end," which could include legs he hasn't even attempted yet) keeps
   *    each rescue scoped to exactly what he's demonstrably stuck on. */
  async _playDemo(fromIndex, count = Infinity) {
    const steps = this.scenario.path.slice(fromIndex, fromIndex + count);
    this.scanEngine.disableLiveInput();
    await this._goToPage(steps[0].pageId, { recordHistory: false });
    const isWholePath = fromIndex === 0 && steps.length === this.scenario.path.length;
    this.onStatus(isWholePath ? 'Watch and listen...' : "Let's watch this part again...");
    await speakAsync(isWholePath ? "Let's watch the whole thing first." : "Let's watch this part again.");
    for (const step of steps) {
      const btn = this.scanEngine.getButton(step.buttonId);
      if (!btn) continue; // shouldn't happen once pagemap-loader has validated the scenario
      await this.scanEngine.demoAdvanceTo(step.buttonId, CONFIG.DEMO_STEP_MS, async (visited) => {
        this.onStatus(visited.label);
        await speakAsync(visited.label);
      });
      await this.scanEngine.flashSelect(step.buttonId, CONFIG.DEMO_SELECT_FLASH_MS);
      // Lani caught this directly: for a NAVIGATE button (a category, not
      // yet the final phrase), the only "this one got picked" signal used
      // to be the white scan-demo-select flash just above -- a VISUAL-ONLY
      // cue, and she doesn't want him relying on a visual indicator alone
      // for "this was selected." A 'speak' button doesn't have this gap:
      // _executeButton below actually speaks its real utterance as part of
      // really pressing it, which doubles as an audible "yes, this one"
      // confirmation on top of the name he already heard landing on it
      // (demoAdvanceTo's onVisit, just above). A navigate button has no
      // utterance of its own to fall back on, so without this it would go
      // straight from "visited" to silently cutting to the next page.
      // Repeating the label here -- not a generic "selected!" -- keeps the
      // voice saying the one thing that actually matters: which button this
      // was. Scoped to _playDemo only (Stage 3's full walkthrough and the
      // Level-1/2 rescue re-demo): this is deliberately NOT applied to his
      // own real live presses in the attempt loops below, since Level 3 in
      // particular is supposed to behave exactly like his actual TD Snap,
      // and the real device doesn't announce a category selection either
      // -- only this narrated/teaching demo needs the extra confirmation.
      if (btn.action === 'navigate') {
        await speakAsync(btn.label);
      }
      await this._executeButton(btn);
    }
  }

  /** Dispatches to the right attempt loop for this level -- see the file
   * header for the full reasoning. Levels 1 & 2 are a BLOCKED/guided
   * practice (a wrong press never actually happens); Level 3 is the real,
   * unassisted device (every press really happens, nothing forces him back
   * to the start). */
  async _attemptLoop() {
    if (this.level === 3) {
      await this._attemptLoopUnassisted();
    } else {
      await this._attemptLoopGuided();
    }
  }

  /** Levels 1 & 2: he can never actually navigate or speak the WRONG thing.
   * A wrong press is caught BEFORE _executeButton runs, so it has no real
   * effect at all -- the button just doesn't do anything -- he's told what
   * he's actually looking for, and he's free to just try again right where
   * he is (the cursor stays wherever his wrong press left it; nothing
   * re-renders the page, so a Level-1 glow stays visibly lit the whole
   * time he's trying, across as many wrong tries as it takes). Only ever a
   * CORRECT press really happens. This is a deliberate departure from the
   * real device's behavior -- Level 3's _attemptLoopUnassisted keeps that
   * realism -- because Lani asked for Levels 1 & 2 to actively prevent
   * incorrect navigation, not just discourage it after the fact.
   *
   * 3 wrong tries IN A ROW on the same step triggers a rescue re-demo --
   * but only of THAT ONE leg (_playDemo(stepIndex, 1)), never the whole
   * path and never "everything from here to the end," even when stepIndex
   * is 0. He doesn't lose progress for it either: stepIndex is never reset
   * to 0 here, so a rescue partway through the scenario just re-teaches and
   * re-tries that one leg, not the legs he's already gotten right. */
  async _attemptLoopGuided() {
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
        this.onHelpEvent('idle');
        await this._nudge(expected.buttonId);
        continue; // same step; wait again
      }

      const picked = result.button;
      const isCorrect = picked.id === expected.buttonId && this.currentPageId === expected.pageId;
      this.scanEngine.disableLiveInput();

      if (isCorrect) {
        // Only now does the real consequence happen -- exactly like the
        // real device, but gated to the one button that's actually right.
        await this._executeButton(picked);
        this.wrongTries = 0;
        if (stepIndex === this.scenario.path.length - 1) {
          this.onComplete(this.scenario);
          return;
        }
        stepIndex++;
        nudgedThisStep = false;
        continue;
      }

      // Wrong: BLOCKED. Nothing navigates, nothing speaks its real
      // utterance -- see the method comment above. Just name what he's
      // actually looking for (Lani asked for this directly -- see
      // _labelFor()) and go back to waiting, same step, same page.
      this.wrongTries++;
      this.onHelpEvent('wrong');
      if (this.wrongTries >= CONFIG.MAX_WRONG_TRIES) {
        // Re-demo ONLY the leg he's stuck on (_playDemo(stepIndex, 1)) --
        // see _playDemo's own comment for why that's true even when
        // stepIndex is 0, not "the whole path" vs. "the rest of it."
        // _playDemo ends having actually executed that leg for real (it
        // navigated to -- or spoke -- the step's own target), so it
        // explicitly returns here to expected.pageId, the leg's STARTING
        // page, before handing back to live input -- otherwise he'd be
        // asked to "try again" from wherever the demo itself ended up,
        // not from where the actual retry needs to start.
        this.onHelpEvent('rescue');
        await speakAsync("Let's watch it together.");
        await this._playDemo(stepIndex, 1);
        await this._goToPage(expected.pageId, { recordHistory: false });
        this.wrongTries = 0;
        nudgedThisStep = false;
      } else {
        const targetLabel = this._labelFor(expected);
        this.onStatus(`That's not it. Let's find: ${targetLabel}`);
        await speakAsync(`That's not it. Let's find: ${targetLabel}.`);
      }
    }
  }

  /** Level 3: the real device, unassisted. Every press really happens
   * (navigate, speak, or go back) exactly like his actual TD Snap, and
   * NOTHING here ever blocks a button or forces him back to the start.
   * Lani asked for this directly: "allow him to go wrong, go back if need
   * be... and let him correct himself." A wrong pick just leaves him
   * wherever it actually goes -- the ordinary auditory/visual feedback of
   * being on the wrong page IS the only signal -- and he navigates his own
   * way back with the real go-back button, which needs no special handling
   * here: _executeButton's 'back' case already pops whatever page he's
   * actually been to, wrong turns included. His progress toward the
   * scenario's real path is NOT reset by a wrong turn either: stepIndex
   * only ever advances on a genuinely correct press, so if he backs
   * himself out to the right page and picks correctly, he resumes from
   * there, not from the very beginning. No "3 wrong tries" rescue demo --
   * that would be exactly the kind of unasked-for help this level is
   * supposed to go without. */
  async _attemptLoopUnassisted() {
    let stepIndex = 0;

    while (stepIndex < this.scenario.path.length) {
      const expected = this.scenario.path[stepIndex];

      const result = await waitForSelectionOrIdle(this.scanEngine, CONFIG.IDLE_REMINDER_MS);

      if (result.type === 'idle') {
        this.scanEngine.disableLiveInput();
        this.onHelpEvent('idle');
        // If he's wandered off to a page the expected button isn't on,
        // _nudge() -> scanEngine.getButton() finds nothing and this is a
        // harmless no-op -- intentionally so, since reaching across pages
        // to name or glow it would itself be a hint this level shouldn't
        // give. See the file header's "Rules that still apply" note.
        await this._nudge(expected.buttonId);
        continue; // same step; wait again
      }

      const picked = result.button;
      const isCorrect = picked.id === expected.buttonId && this.currentPageId === expected.pageId;
      this.scanEngine.disableLiveInput();
      if (!isCorrect) this.onHelpEvent('wrong');

      // Whatever he actually pressed really happens, right or wrong --
      // exactly like his real device.
      await this._executeButton(picked);

      if (isCorrect) {
        if (stepIndex === this.scenario.path.length - 1) {
          this.onComplete(this.scenario);
          return;
        }
        stepIndex++;
      }
      // Wrong: no message, no reset. He's just wherever that real press
      // took him -- it's on him to notice and find his own way back.
    }
  }
}
