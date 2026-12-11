// app.js
// Wiring layer: loads the page map + scenarios, fills in the controls, and
// starts/stops a run of the PromptingEngine against the ScanEngine. No
// training logic lives here -- that's all in prompting-engine.js.

(async function main() {
  const statusBar = document.getElementById('status-bar');
  const loadErrorsEl = document.getElementById('load-errors');
  const demoSpeedSelect = document.getElementById('demo-speed-select');
  const scenarioSelect = document.getElementById('scenario-select');
  const levelSelect = document.getElementById('level-select');
  const startBtn = document.getElementById('start-btn');
  const gridEl = document.getElementById('scan-grid');
  const completeBanner = document.getElementById('complete-banner');
  const debugToggleBtn = document.getElementById('debug-toggle-btn');
  const debugBar = document.getElementById('debug-bar');
  const debugPageSelect = document.getElementById('debug-page-select');
  const debugJumpBtn = document.getElementById('debug-jump-btn');
  const debugExitBtn = document.getElementById('debug-exit-btn');
  const progressToggleBtn = document.getElementById('progress-toggle-btn');
  const progressOverlay = document.getElementById('progress-overlay');
  const progressCloseBtn = document.getElementById('progress-close-btn');
  const progressExportJsonBtn = document.getElementById('progress-export-json-btn');
  const progressExportCsvBtn = document.getElementById('progress-export-csv-btn');
  const progressEmptyNote = document.getElementById('progress-empty-note');
  const progressSummaryTable = document.getElementById('progress-summary-table');
  const progressSummaryTbody = document.getElementById('progress-summary-tbody');
  const progressRecentHeading = document.getElementById('progress-recent-heading');
  const progressRecentTable = document.getElementById('progress-recent-table');
  const progressRecentTbody = document.getElementById('progress-recent-tbody');
  const storybookRepeatBtn = document.getElementById('storybook-repeat-btn');

  function showStatus(text) {
    statusBar.textContent = text;
  }

  function showLoadErrors(errors) {
    if (!errors.length) return;
    loadErrorsEl.classList.add('visible');
    loadErrorsEl.innerHTML = errors
      .map((e) => `<div>Skipped <strong>${e.file}</strong>: ${e.reason}</div>`)
      .join('');
  }

  // ---- Demo speed ---------------------------------------------------------
  // Lani asked for the Stage-3 demo's pacing (CONFIG.DEMO_STEP_MS /
  // DEMO_SELECT_FLASH_MS -- see config.js) to be adjustable on the spot
  // during a real session, rather than something she has to ask to have
  // changed and redeployed each time. Persisted device-local, same
  // reasoning as ProgressStore (static site, no backend) -- just a single
  // plain string, so it gets its own tiny localStorage key rather than
  // pulling in the whole ProgressStore module for one value. Only pickable
  // before Start, same as Scenario/Level -- changing it mid-demo wouldn't
  // re-pace whatever's already playing, so app.js disables it everywhere
  // those two are disabled (see every other *.disabled = line below).
  const DEMO_SPEED_STORAGE_KEY = 'tdsnap-trainer-demo-speed';
  const savedDemoSpeed = (() => {
    let raw;
    try {
      raw = window.localStorage.getItem(DEMO_SPEED_STORAGE_KEY);
    } catch (e) {
      raw = null;
    }
    // Guard against a stale/unrecognized saved value (e.g. a preset that got
    // renamed) ever leaving the dropdown showing nothing selected.
    return raw && CONFIG.DEMO_SPEED_PRESETS[raw] ? raw : CONFIG.DEFAULT_DEMO_SPEED;
  })();
  demoSpeedSelect.value = savedDemoSpeed;
  applyDemoSpeed(savedDemoSpeed);
  demoSpeedSelect.addEventListener('change', () => {
    applyDemoSpeed(demoSpeedSelect.value);
    try {
      window.localStorage.setItem(DEMO_SPEED_STORAGE_KEY, demoSpeedSelect.value);
    } catch (e) {
      console.warn('[app] could not save demo speed preference:', e);
    }
  });

  // ---- Load pagemap + scenarios ------------------------------------------
  let pageMap;
  try {
    pageMap = await loadPageMap();
  } catch (e) {
    showStatus('Could not load pagemap.json -- the app cannot start.');
    showLoadErrors([{ file: 'pagemap.json', reason: String(e.message || e) }]);
    startBtn.disabled = true;
    return;
  }

  const { scenarios: loadedScenarios, errors: loaderErrors } = await loadScenarios();
  const allErrors = [...loaderErrors];

  // A scenario can be syntactically valid (scenario-loader.js's checks) but
  // still not match the real pagemap (a renamed button, a stale target) --
  // catch that here too, per-file, same skip-don't-crash policy.
  const scenarios = [];
  for (const s of loadedScenarios) {
    const problem = validateScenarioAgainstPageMap(s, pageMap);
    if (problem) {
      allErrors.push({ file: `${s.id}.json`, reason: problem });
      continue;
    }
    scenarios.push(s);
  }
  showLoadErrors(allErrors);

  if (!scenarios.length) {
    showStatus('No valid scenarios found. Check scenarios/ and the messages above.');
    startBtn.disabled = true;
    return;
  }

  scenarioSelect.innerHTML = scenarios
    .map((s, i) => `<option value="${i}">${s.mode ? `[${s.mode}] ` : ''}${s.id}</option>`)
    .join('');

  // ---- Engines ------------------------------------------------------------
  // Tracks whichever scenario/level is actually in flight, purely so the
  // storybook's onRepeat hook (below) knows what to re-start a ProgressStore
  // run for -- the Storybook instance itself is built once at startup, long
  // before any particular scenario is chosen, so it can't close over a
  // per-run scenario/level the way the startBtn click handler can. Set
  // right when a run starts (startBtn handler) and cleared once it ends
  // (onScenarioComplete, or the catch block below).
  let currentScenario = null;
  let currentLevel = null;

  const scanEngine = new ScanEngine(gridEl, () => {});
  const storybook = new Storybook({
    overlayEl: document.getElementById('storybook-overlay'),
    imageEl: document.getElementById('storybook-image'),
    placeholderEl: document.getElementById('storybook-placeholder'),
    textEl: document.getElementById('storybook-text'),
    // Mirrors each leg's caption into the persistent status bar, so the
    // last line of the story stays visible (instead of vanishing with the
    // overlay) once it's time for him to actually make a choice.
    onLegText: showStatus,
    // Lani asked for a "Repeat story" button after a real session where she
    // and the therapists got talking mid-story and enough real time passed
    // that restarting him from the beginning was fairer than expecting him
    // to pick back up where it was paused. Treating that as a fresh
    // ProgressStore run (not just a fresh Storybook playback) keeps the
    // Progress panel's numbers meaningful -- without this, that run's
    // recorded duration would include however long the adults spent
    // talking, which has nothing to do with how he actually did.
    onRepeat: () => {
      if (!currentScenario) return;
      ProgressStore.abandonCurrentRunIfAny();
      ProgressStore.startRun(currentScenario.id, currentLevel);
    },
  });
  const promptingEngine = new PromptingEngine({
    pageMap,
    scanEngine,
    storybook,
    onStatus: showStatus,
    onComplete: onScenarioComplete,
    // Cross-session stats Lani asked for -- see progress-store.js's header
    // and prompting-engine.js's own "PROGRESS TRACKING" note for what each
    // event kind means and how the numbers get persisted.
    onHelpEvent: (kind) => ProgressStore.recordHelpEvent(kind),
  });

  const debugRunner = new DebugRunner({ pageMap, scanEngine, onStatus: showStatus });
  debugPageSelect.innerHTML = Object.keys(pageMap.pages)
    .map((id) => `<option value="${id}">${pageMap.pages[id].label} (${id})</option>`)
    .join('');

  let running = false;
  let debugActive = false;
  let progressOpen = false;

  function enterDebugMode() {
    if (running || progressOpen) return; // don't let a trained run and debug mode collide
    debugActive = true;
    debugToggleBtn.disabled = true;
    progressToggleBtn.disabled = true;
    startBtn.disabled = true;
    scenarioSelect.disabled = true;
    levelSelect.disabled = true;
    demoSpeedSelect.disabled = true;
    debugBar.classList.remove('hidden');
    completeBanner.classList.remove('visible');
    debugRunner.start(debugPageSelect.value || undefined);
  }

  function exitDebugMode() {
    debugActive = false;
    debugRunner.stop();
    debugToggleBtn.disabled = false;
    progressToggleBtn.disabled = false;
    startBtn.disabled = false;
    scenarioSelect.disabled = false;
    levelSelect.disabled = false;
    demoSpeedSelect.disabled = false;
    debugBar.classList.add('hidden');
    showStatus('Pick a scenario and a level, then press Start.');
  }

  debugToggleBtn.addEventListener('click', enterDebugMode);
  debugExitBtn.addEventListener('click', exitDebugMode);
  debugJumpBtn.addEventListener('click', () => {
    if (!debugActive) return;
    debugRunner.jumpTo(debugPageSelect.value);
  });

  // ---- Progress panel -----------------------------------------------------
  // Cross-session stats for Lani and his therapist -- see progress-store.js
  // for what's actually tracked and why it's local-only (no server/database
  // behind this static site). Viewing is blocked while a scenario is
  // actively running or Debug Mode is active, same as those two block each
  // other -- nothing about this NEEDS to be, it's just simpler than
  // reasoning about all three interacting at once, and reviewing past runs
  // together is naturally a between-sessions activity anyway.
  function formatDuration(ms) {
    if (ms === null || ms === undefined) return '--';
    const totalSec = Math.round(ms / 1000);
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return min > 0 ? `${min}m ${sec}s` : `${sec}s`;
  }

  function formatHelpCount(n) {
    return n === null || n === undefined ? '--' : (Math.round(n * 10) / 10).toString();
  }

  function formatWhen(epochMs) {
    return new Date(epochMs).toLocaleString();
  }

  function renderProgressPanel() {
    const stats = ProgressStore.getStatsByScenarioAndLevel();
    const allRuns = ProgressStore.getAllRuns();

    const hasAnyRuns = allRuns.length > 0;
    progressEmptyNote.classList.toggle('hidden', hasAnyRuns);
    progressSummaryTable.classList.toggle('hidden', !hasAnyRuns);
    progressRecentHeading.classList.toggle('hidden', !hasAnyRuns);
    progressRecentTable.classList.toggle('hidden', !hasAnyRuns);
    if (!hasAnyRuns) return;

    progressSummaryTbody.innerHTML = stats
      .map((row) => {
        const avgHelp = (row.avgIdleNudges || 0) + (row.avgWrongPicks || 0) + (row.avgRescueDemos || 0);
        return `<tr>
          <td>${row.scenarioId}</td>
          <td>${row.level}</td>
          <td>${row.attempts}</td>
          <td>${row.completions} / ${row.attempts}</td>
          <td>${formatDuration(row.avgDurationMs)}</td>
          <td>${formatHelpCount(avgHelp)}</td>
        </tr>`;
      })
      .join('');

    const recent = allRuns.slice(-15).reverse();
    progressRecentTbody.innerHTML = recent
      .map((r) => {
        const result = r.completed ? 'Completed' : (r.abandoned ? 'Stopped early' : 'In progress');
        const help = r.idleNudges + r.wrongPicks + r.rescueDemos;
        return `<tr>
          <td>${formatWhen(r.startedAt)}</td>
          <td>${r.scenarioId}</td>
          <td>${r.level}</td>
          <td>${result}</td>
          <td>${formatDuration(r.durationMs)}</td>
          <td>${help}</td>
        </tr>`;
      })
      .join('');
  }

  function openProgressPanel() {
    if (running || debugActive) return;
    progressOpen = true;
    progressToggleBtn.disabled = true;
    debugToggleBtn.disabled = true;
    startBtn.disabled = true;
    scenarioSelect.disabled = true;
    levelSelect.disabled = true;
    demoSpeedSelect.disabled = true;
    renderProgressPanel();
    progressOverlay.classList.add('visible');
  }

  function closeProgressPanel() {
    progressOpen = false;
    progressOverlay.classList.remove('visible');
    progressToggleBtn.disabled = false;
    debugToggleBtn.disabled = false;
    startBtn.disabled = false;
    scenarioSelect.disabled = false;
    levelSelect.disabled = false;
    demoSpeedSelect.disabled = false;
  }

  function downloadFile(filename, contents, mimeType) {
    const blob = new Blob([contents], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  progressToggleBtn.addEventListener('click', openProgressPanel);
  progressCloseBtn.addEventListener('click', closeProgressPanel);
  progressExportJsonBtn.addEventListener('click', () => {
    const stamp = new Date().toISOString().slice(0, 10);
    downloadFile(`tdsnap-progress-${stamp}.json`, ProgressStore.exportJSON(), 'application/json');
  });
  progressExportCsvBtn.addEventListener('click', () => {
    const stamp = new Date().toISOString().slice(0, 10);
    downloadFile(`tdsnap-progress-${stamp}.csv`, ProgressStore.exportCSV(), 'text/csv');
  });

  function onScenarioComplete(scenario) {
    running = false;
    startBtn.disabled = false;
    scenarioSelect.disabled = false;
    levelSelect.disabled = false;
    demoSpeedSelect.disabled = false;
    progressToggleBtn.disabled = false;
    currentScenario = null;
    currentLevel = null;
    ProgressStore.completeRun();
    completeBanner.textContent = `Great job finding: "${scenario.finalUtterance}"`;
    completeBanner.classList.add('visible');
    // The banner's praise text was never actually said aloud -- Lani caught
    // this directly (he can't read, so a flash of on-screen text alone is
    // invisible to him). The real target phrase itself (e.g. "I want to go
    // to bed") already gets spoken as part of actually pressing that real
    // button (see PromptingEngine._executeButton's 'speak' case), so this
    // is just the separate congratulatory line, not a repeat of the phrase.
    // Fire-and-forget (not awaited) -- nothing downstream of onComplete
    // needs to wait on it.
    speakAsync('Great job! You found it!');
    setTimeout(() => completeBanner.classList.remove('visible'), 2500);
  }

  startBtn.addEventListener('click', async () => {
    if (running) return;
    running = true;
    startBtn.disabled = true;
    scenarioSelect.disabled = true;
    levelSelect.disabled = true;
    demoSpeedSelect.disabled = true;
    progressToggleBtn.disabled = true;
    completeBanner.classList.remove('visible');

    const scenario = scenarios[Number(scenarioSelect.value)];
    const level = Number(levelSelect.value);
    currentScenario = scenario;
    currentLevel = level;
    ProgressStore.startRun(scenario.id, level);

    try {
      await promptingEngine.runScenario(scenario, level);
    } catch (e) {
      console.error('[app] scenario run failed:', e);
      showStatus('Something went wrong running that scenario -- see the browser console.');
      ProgressStore.abandonCurrentRunIfAny();
      currentScenario = null;
      currentLevel = null;
      running = false;
      startBtn.disabled = false;
      scenarioSelect.disabled = false;
      levelSelect.disabled = false;
      demoSpeedSelect.disabled = false;
      progressToggleBtn.disabled = false;
    }
  });

  storybookRepeatBtn.addEventListener('click', () => storybook.repeat());

  showStatus('Pick a scenario and a level, then press Start.');
})();
