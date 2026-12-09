// app.js
// Wiring layer: loads the page map + scenarios, fills in the controls, and
// starts/stops a run of the PromptingEngine against the ScanEngine. No
// training logic lives here -- that's all in prompting-engine.js.

(async function main() {
  const statusBar = document.getElementById('status-bar');
  const loadErrorsEl = document.getElementById('load-errors');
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
  });
  const promptingEngine = new PromptingEngine({
    pageMap,
    scanEngine,
    storybook,
    onStatus: showStatus,
    onComplete: onScenarioComplete,
  });

  const debugRunner = new DebugRunner({ pageMap, scanEngine, onStatus: showStatus });
  debugPageSelect.innerHTML = Object.keys(pageMap.pages)
    .map((id) => `<option value="${id}">${pageMap.pages[id].label} (${id})</option>`)
    .join('');

  let running = false;
  let debugActive = false;

  function enterDebugMode() {
    if (running) return; // don't let a trained run and debug mode collide
    debugActive = true;
    debugToggleBtn.disabled = true;
    startBtn.disabled = true;
    scenarioSelect.disabled = true;
    levelSelect.disabled = true;
    debugBar.classList.remove('hidden');
    completeBanner.classList.remove('visible');
    debugRunner.start(debugPageSelect.value || undefined);
  }

  function exitDebugMode() {
    debugActive = false;
    debugRunner.stop();
    debugToggleBtn.disabled = false;
    startBtn.disabled = false;
    scenarioSelect.disabled = false;
    levelSelect.disabled = false;
    debugBar.classList.add('hidden');
    showStatus('Pick a scenario and a level, then press Start.');
  }

  debugToggleBtn.addEventListener('click', enterDebugMode);
  debugExitBtn.addEventListener('click', exitDebugMode);
  debugJumpBtn.addEventListener('click', () => {
    if (!debugActive) return;
    debugRunner.jumpTo(debugPageSelect.value);
  });

  function onScenarioComplete(scenario) {
    running = false;
    startBtn.disabled = false;
    scenarioSelect.disabled = false;
    levelSelect.disabled = false;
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
    completeBanner.classList.remove('visible');

    const scenario = scenarios[Number(scenarioSelect.value)];
    const level = Number(levelSelect.value);

    try {
      await promptingEngine.runScenario(scenario, level);
    } catch (e) {
      console.error('[app] scenario run failed:', e);
      showStatus('Something went wrong running that scenario -- see the browser console.');
      running = false;
      startBtn.disabled = false;
      scenarioSelect.disabled = false;
      levelSelect.disabled = false;
    }
  });

  showStatus('Pick a scenario and a level, then press Start.');
})();
