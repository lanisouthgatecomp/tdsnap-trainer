// progress-store.js
// Keeps a record of every practice attempt ("run") so Lani and his speech
// therapist can look at progress ACROSS sessions, not just watch one live
// run -- she asked directly for something that tracks, over time: how often
// he needs help, how long a scenario takes (or whether he finishes it at
// all), how many times he needs help, how long he spends at Level 1 vs. 2
// vs. 3, and how many scenarios he's mastering.
//
// This is a static site with no server or database behind it (GitHub
// Pages), so there's nowhere else for this to live -- it's saved in the
// browser's own localStorage, on whatever device/browser he actually plays
// on. That's a real limitation Lani explicitly accepted: this will NOT
// follow him to a different iPad, and clearing browser data wipes it. If
// that ever needs to change, it would mean standing up a real backend --
// a separate, much bigger project, not a tweak to this file.
//
// A "run" is one attempt at one scenario at one level, start to finish (or
// to however far he got before it was abandoned). Shape of one run record:
//   {
//     id: string,            -- unique, also its sort key (see _newId)
//     scenarioId: string,    -- scenario.id, e.g. "pain-hips"
//     level: 1 | 2 | 3,
//     startedAt: number,     -- epoch ms
//     finishedAt: number | null,
//     completed: boolean,    -- true only if he reached the real target
//     durationMs: number,    -- finishedAt - startedAt (or "now" - startedAt
//                               for a run still in progress, kept fresh so
//                               an abandoned run still records how long he
//                               was actually engaged before stopping)
//     idleNudges: number,    -- times CONFIG.IDLE_REMINDER_MS of silence
//                               triggered a "here's what we're looking for"
//                               re-nudge (every level)
//     wrongPicks: number,    -- wrong selections: BLOCKED ones at Levels 1/2
//                               (see prompting-engine.js's
//                               _attemptLoopGuided), real wrong navigations
//                               at Level 3 (_attemptLoopUnassisted) -- the
//                               two levels mean different things by "wrong"
//                               (blocked vs. actually happened), which is
//                               exactly why this is tracked per level, not
//                               collapsed into one cross-level number
//     rescueDemos: number,   -- times 3-wrong-tries-in-a-row triggered the
//                               "let's watch it together" re-demo (Levels
//                               1/2 only -- Level 3 has no rescue)
//     abandoned: boolean,    -- true if this run never reached completed OR
//                               a clean stop (he picked a new scenario, or
//                               the page was closed/reloaded mid-run)
//   }
//
// Deliberately NOT computed here: any "mastered" label. Mastery is a
// clinical judgment for Lani and the therapist to make by looking at the
// trend (getStatsByScenarioAndLevel's recentRuns), not something this file
// should assert on its own.

const ProgressStore = (function () {
  const STORAGE_KEY = 'tdsnap-trainer-progress-v1';

  let currentRun = null; // the in-progress run record, or null

  function _newId() {
    // Sortable (timestamp-prefixed) and unique enough for a single-user,
    // single-device log -- no need for a real UUID here.
    return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  /** All localStorage access goes through these two -- wrapped in
   * try/catch because private browsing, a full quota, or a locked-down
   * browser setting can make localStorage throw on read OR write, and
   * losing a bit of progress history must never be the thing that crashes
   * the app for him mid-scenario. */
  function _loadAll() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed.runs) ? parsed.runs : [];
    } catch (e) {
      console.warn('[progress-store] could not read saved progress:', e);
      return [];
    }
  }

  function _saveAll(runs) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, runs }));
    } catch (e) {
      console.warn('[progress-store] could not save progress:', e);
    }
  }

  function _upsert(run) {
    const runs = _loadAll();
    const idx = runs.findIndex((r) => r.id === run.id);
    if (idx === -1) runs.push(run);
    else runs[idx] = run;
    _saveAll(runs);
  }

  /** Finalizes whatever run is currently open as abandoned (if any) --
   * called right before starting a new one, and best-effort on page
   * unload, so a run that never reaches completed/abandon explicitly still
   * ends up with a real finishedAt/durationMs instead of hanging open
   * forever. Safe to call when there's nothing open. */
  function abandonCurrentRunIfAny() {
    if (!currentRun || currentRun.completed) { currentRun = null; return; }
    const now = Date.now();
    currentRun.finishedAt = now;
    currentRun.durationMs = now - currentRun.startedAt;
    currentRun.abandoned = true;
    _upsert(currentRun);
    currentRun = null;
  }

  function startRun(scenarioId, level) {
    abandonCurrentRunIfAny();
    const now = Date.now();
    currentRun = {
      id: _newId(),
      scenarioId,
      level,
      startedAt: now,
      finishedAt: null,
      completed: false,
      durationMs: 0,
      idleNudges: 0,
      wrongPicks: 0,
      rescueDemos: 0,
      abandoned: false,
    };
    _upsert(currentRun);
  }

  /** kind: 'idle' | 'wrong' | 'rescue' -- see prompting-engine.js's
   * onHelpEvent calls for exactly where each one fires. No-ops (with a
   * console warning) if called with no run open, which shouldn't happen in
   * normal use but must never throw and break a live attempt over a
   * logging detail. */
  function recordHelpEvent(kind) {
    if (!currentRun) { console.warn('[progress-store] help event with no run open:', kind); return; }
    if (kind === 'idle') currentRun.idleNudges++;
    else if (kind === 'wrong') currentRun.wrongPicks++;
    else if (kind === 'rescue') currentRun.rescueDemos++;
    else { console.warn('[progress-store] unknown help event kind:', kind); return; }
    _upsert(currentRun);
  }

  function completeRun() {
    if (!currentRun) return;
    const now = Date.now();
    currentRun.finishedAt = now;
    currentRun.durationMs = now - currentRun.startedAt;
    currentRun.completed = true;
    currentRun.abandoned = false;
    _upsert(currentRun);
    currentRun = null;
  }

  function getAllRuns() {
    return _loadAll().sort((a, b) => a.startedAt - b.startedAt);
  }

  /** One summary row per (scenarioId, level) pair actually attempted, plus
   * the most recent few runs for that pair so a human can read the trend
   * (getting faster? needing less help?) rather than just a flat average
   * that can hide improvement. */
  function getStatsByScenarioAndLevel(recentCount = 5) {
    const runs = getAllRuns();
    const groups = new Map(); // "scenarioId|level" -> run[]
    for (const r of runs) {
      const key = `${r.scenarioId}|${r.level}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(r);
    }
    const rows = [];
    for (const [key, groupRuns] of groups) {
      const [scenarioId, levelStr] = key.split('|');
      const completedRuns = groupRuns.filter((r) => r.completed);
      const avg = (arr, fn) => (arr.length ? arr.reduce((s, r) => s + fn(r), 0) / arr.length : null);
      rows.push({
        scenarioId,
        level: Number(levelStr),
        attempts: groupRuns.length,
        completions: completedRuns.length,
        avgDurationMs: avg(completedRuns, (r) => r.durationMs),
        avgIdleNudges: avg(groupRuns, (r) => r.idleNudges),
        avgWrongPicks: avg(groupRuns, (r) => r.wrongPicks),
        avgRescueDemos: avg(groupRuns, (r) => r.rescueDemos),
        recentRuns: groupRuns.slice(-recentCount),
      });
    }
    rows.sort((a, b) => a.scenarioId.localeCompare(b.scenarioId) || a.level - b.level);
    return rows;
  }

  function exportJSON() {
    return JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), runs: getAllRuns() }, null, 2);
  }

  function exportCSV() {
    const cols = ['id', 'scenarioId', 'level', 'startedAt', 'finishedAt', 'durationMs', 'completed', 'abandoned', 'idleNudges', 'wrongPicks', 'rescueDemos'];
    const esc = (v) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [cols.join(',')];
    for (const r of getAllRuns()) {
      lines.push(cols.map((c) => esc(c.endsWith('At') && r[c] ? new Date(r[c]).toISOString() : r[c])).join(','));
    }
    return lines.join('\n');
  }

  function clearAll() {
    currentRun = null;
    _saveAll([]);
  }

  // Best-effort: catch the common "he just closes the tab/app mid-run"
  // case. Not guaranteed to run on every platform (iPad Safari in
  // particular can be inconsistent about firing this), but costs nothing
  // to attempt, and startRun()'s own abandon-the-previous-run call is the
  // real safety net for the far more common "picked a new scenario" case.
  window.addEventListener('beforeunload', abandonCurrentRunIfAny);

  return {
    startRun,
    recordHelpEvent,
    completeRun,
    abandonCurrentRunIfAny,
    getAllRuns,
    getStatsByScenarioAndLevel,
    exportJSON,
    exportCSV,
    clearAll,
  };
})();
