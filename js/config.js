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
  DEMO_STEP_MS: 1400,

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
