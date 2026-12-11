// config.js
// Tunable knobs for the whole app. Nothing scene-specific lives here (that's
// pagemap.json and the scenarios/ folder) -- just timing and switch mapping,
// so adjusting how forgiving or fast the app is doesn't mean hunting through
// engine code.

const CONFIG = {
  // How many WRONG selections in a row, within a single attempt at the
  // current scenario, before the app gives up asking and shows a full
  // demo of the whole path instead. Matches "if tries 3 times wrong, it
  // shows him and asks him again."
  MAX_WRONG_TRIES: 3,

  // How long to wait with NO switch input at all (not wrong -- just no
  // response) before nudging him with a reminder of the next correct
  // button. Matches "if he won't participate, it waits a minute before
  // showing him." In milliseconds.
  IDLE_REMINDER_MS: 60 * 1000,

  // How long the scan highlight sits on each button before moving to the
  // next one, when the SYSTEM is auto-scanning (used for the default
  // linear scan strategy below). This is a placeholder value -- once we
  // confirm his real TD Snap scan speed/pattern, this should match it so
  // the muscle-memory timing transfers.
  SCAN_STEP_MS: 900,

  // Keyboard keys standing in for his two physical switches, same mapping
  // the Mario game already uses: Space = hand switch (advance the scan),
  // Enter = head switch (select the highlighted button). If his switches
  // are wired to different keys, change these two lines only -- nothing
  // else in the app refers to raw key codes.
  HAND_SWITCH_KEY: ' ',
  HEAD_SWITCH_KEY: 'Enter',

  // A short silent buffer (ms) inserted right after a speakAsync() line
  // finishes and before the live cursor is handed back to him -- Lani
  // caught this directly on Stage 4's very first choice: "Let's find: I
  // want" was getting cut off, finishing as just "...want" or even losing
  // the target name entirely, because the live cursor landing on the
  // page's first button (e.g. "songs") speaks that button's name
  // (speakInterrupt, which CANCELS whatever's talking) the instant
  // speakAsync's promise resolves. In a real browser's speech engine, that
  // promise can resolve a little before the actual audio has finished
  // playing (the "sound card still has a tail to play out" gap) -- so
  // without this pause, the very next thing that talks can clip the end of
  // the line before it. See waitForSelectionOrIdle() in
  // prompting-engine.js, the one chokepoint every hand-off from
  // "something just finished talking" to "live input is on" goes through
  // (the per-step nudge, the idle-timeout re-nudge, and "Now it's your
  // turn." at the start of every attempt).
  SPEECH_SETTLE_MS: 400,

  // Default scan strategy. 'linear' = highlight moves through every button
  // on the page one at a time, in reading order (left-to-right, top-to-
  // bottom), hand switch advances it, head switch selects it. This is a
  // PLACEHOLDER matching how the Mario game scans -- task is still open to
  // confirm whether his real TD Snap uses linear, row-column, or timed
  // auto-scanning, and swap this if not. See js/scan-engine.js for where
  // a 'row-column' or 'auto' strategy would plug in.
  SCAN_STRATEGY: 'linear',

  // Pause (ms) BETWEEN EACH SIMULATED HAND-SWITCH PRESS while the engine
  // demonstrates "nexting" the scan cursor over to a button -- used for the
  // full narrated walkthrough that opens both Levels 1 and 2 (and the
  // forced demo after 3 wrong tries). Slower than normal scanning, and
  // slower than the per-step nudge below, since this is a full rehearsal
  // with a voice line at every button, not a quick hint -- give him time to
  // actually process each one before it moves on.
  //
  // THESE TWO ARE NOW RUNTIME-MUTABLE, not fixed constants -- see
  // DEMO_SPEED_PRESETS below. After the first real in-person session with
  // his SLP and the aide (everyone loved the app, but both the "nexting"
  // between items here AND the pause while a category is actually being
  // entered, DEMO_SELECT_FLASH_MS just below, were too fast for him to
  // follow in person), Lani asked to make this adjustable on the fly rather
  // than something she has to ask to have changed and redeployed each time.
  // So these two fields hold whichever preset is CURRENTLY ACTIVE (applied
  // by applyDemoSpeed(), called from app.js on load with whatever was last
  // saved, and again whenever the header's "Demo speed" control changes) --
  // prompting-engine.js just reads CONFIG.DEMO_STEP_MS /
  // CONFIG.DEMO_SELECT_FLASH_MS as plain values and has no idea presets
  // exist. Initialized here to the 'normal' preset's values so the app
  // still behaves sanely even if applyDemoSpeed() were never called.
  DEMO_STEP_MS: 2200,

  // How long the demo HOLDS on a button once it's actually been chosen
  // (the white "this was just picked" flash, scan-engine.js's
  // .scan-demo-select) before the real action -- navigating to the next
  // page, or speaking the final phrase -- actually happens. This is the
  // "entering a category" pause Lani flagged alongside DEMO_STEP_MS above:
  // previously a 400ms constant inlined at the one call site
  // (prompting-engine.js's _playDemo), now named and tunable here for the
  // same reason as every other timing knob in this file. See
  // DEMO_SPEED_PRESETS below -- this is the other runtime-mutable half of
  // the same "Demo speed" control.
  DEMO_SELECT_FLASH_MS: 900,

  // The three presets the header's "Demo speed" dropdown picks between, and
  // the one picked when nothing's been saved yet (a fresh browser, or the
  // very first load). 'normal' matches the two defaults just above (today's
  // post-SLP-session bump); 'fast' matches what the demo ran at before that
  // bump, for whenever he's comfortable enough to speed back up; 'slow' is
  // slower still, for an even earlier session or a particularly hard
  // scenario. Both numbers scale together in each preset (not independently
  // tunable per preset) since they've moved together both times Lani's
  // asked for a change so far -- if that stops being true, split them.
  DEMO_SPEED_PRESETS: {
    slow: { stepMs: 3200, flashMs: 1400 },
    normal: { stepMs: 2200, flashMs: 900 },
    fast: { stepMs: 1400, flashMs: 400 },
  },
  DEFAULT_DEMO_SPEED: 'normal',

  // NOTE on the per-step hint during his own ongoing practice (Level 1) and
  // the idle-timeout reminder (prompting-engine.js's _nudge()): there used
  // to be a NUDGE_PULSE_MS here, for the cursor auto-stepping over to the
  // target. That's gone -- Lani asked for Stage 4 ("he needs to find it
  // himself") to never move the cursor for him, only glow the target and
  // let him scan his own way there. No timing knob needed for a hint that's
  // just "name it, glow it, wait."
  //
  // NOTE on the "here's what we're looking for" goal preview (Levels 1 and
  // 2, once per attempt, right after the story): it does NOT run on a
  // timer. It holds -- glowing -- until he presses his own hand switch to
  // move on, because he needs real, untimed processing time to take it in.
  // See prompting-engine.js's _previewGoal(). The glow's throb speed/
  // amplitude lives in style.css (goal-glow-throb) and is deliberately slow
  // and low-contrast -- he has epilepsy, so that must never become a fast
  // or high-contrast flash.

  // ---- Scenario loading -------------------------------------------------
  // This runs on an iPad (Safari) deployed as a static site from GitHub.
  // A live "read the folder over the network at runtime" trick (hitting
  // GitHub's REST API to list scenarios/ on every load) was considered and
  // deliberately dropped: you're fine with a redeploy per new scenario, so
  // there's no reason to carry that extra moving part (a network call to
  // GitHub, its rate limit, its failure modes) just to avoid one commit.
  //
  // What "easy to add" means instead: scenarios/ holds one self-contained
  // .json file per scenario (see scenarios/README.md for the exact shape
  // and a template to copy), and scenarios/manifest.json is a one-line-per-
  // scenario list of which files to load -- adding a scenario is "add a
  // file, add its name to one array, commit, push." The loader also skips
  // (rather than crashes on) any one file that fails to parse, and says so
  // on screen, so a single typo can't take down every other scenario.
  SCENARIOS_MANIFEST_URL: 'scenarios/manifest.json',
};

/** Switches the currently-active demo pacing to one of DEMO_SPEED_PRESETS
 * (falls back to CONFIG.DEFAULT_DEMO_SPEED for an unrecognized name, e.g. a
 * stale localStorage value from before a preset was renamed). Mutates
 * CONFIG.DEMO_STEP_MS / CONFIG.DEMO_SELECT_FLASH_MS in place -- everything
 * downstream (prompting-engine.js) just reads those two fields plainly, so
 * this is the one place that needs to know presets exist at all.
 *
 * Called once from app.js on load (with whatever speed was last saved to
 * localStorage, or DEFAULT_DEMO_SPEED if nothing was saved yet), and again
 * every time the header's "Demo speed" control changes. Only takes effect
 * for the NEXT demo that runs -- it deliberately does not try to re-pace a
 * demo that's already mid-walkthrough, which is also why app.js disables
 * the control while a scenario is running, the same as Scenario/Level. */
function applyDemoSpeed(name) {
  const preset = CONFIG.DEMO_SPEED_PRESETS[name] || CONFIG.DEMO_SPEED_PRESETS[CONFIG.DEFAULT_DEMO_SPEED];
  CONFIG.DEMO_STEP_MS = preset.stepMs;
  CONFIG.DEMO_SELECT_FLASH_MS = preset.flashMs;
}
