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
  // full-path walkthrough (Level 2's upfront demo, or the forced demo after
  // 3 wrong tries). Slower than normal scanning so it's easy to follow as a
  // "watch me" moment rather than a blur.
  DEMO_STEP_MS: 1400,

  // Same pacing, but for Level 1's per-step nudge and the idle-timeout
  // reminder: how long between each simulated hand-switch press while the
  // cursor steps toward the correct next button. Unlike the full demo, this
  // stops once the cursor lines up with the glowing target -- it doesn't
  // simulate the head-switch press too, so the real press to select it stays
  // his to make.
  NUDGE_PULSE_MS: 900,

  // How long (ms) the one-time "here's what we're looking for" goal preview
  // sits on the real target button before the app heads back to the start
  // page -- used by Levels 1 and 2, once per scenario attempt, right after
  // the story and before any step-by-step guidance. This doesn't draw a new
  // border or icon; it pulses the brightness of the real button that's
  // already on screen, so what he sees glow is the actual thing he's
  // working toward, not a stand-in.
  GOAL_GLOW_MS: 1800,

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
