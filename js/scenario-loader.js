// scenario-loader.js
// Loads every scenario listed in scenarios/manifest.json. Each scenario is
// its own small .json file (see scenarios/README.md for the shape and a
// copy-paste template) so a typo in one doesn't risk the others -- a file
// that fails to fetch or fails validation is skipped with a console warning
// and reported back in `errors`, rather than throwing and blanking the
// whole app.

/**
 * @returns {Promise<{ scenarios: object[], errors: {file:string, reason:string}[] }>}
 */
async function loadScenarios() {
  const errors = [];
  let filenames = [];

  try {
    const res = await fetch(CONFIG.SCENARIOS_MANIFEST_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const manifest = await res.json();
    if (!Array.isArray(manifest.files)) throw new Error('manifest.json has no "files" array');
    filenames = manifest.files;
  } catch (e) {
    errors.push({ file: CONFIG.SCENARIOS_MANIFEST_URL, reason: String(e.message || e) });
    return { scenarios: [], errors };
  }

  const scenarios = [];
  for (const filename of filenames) {
    const path = `scenarios/${filename}`;
    try {
      const res = await fetch(path, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const problem = validateScenario(data);
      if (problem) throw new Error(problem);
      scenarios.push(data);
    } catch (e) {
      console.warn(`[scenario-loader] skipping ${path}:`, e);
      errors.push({ file: path, reason: String(e.message || e) });
    }
  }
  return { scenarios, errors };
}

/** Returns a human-readable problem description, or null if the scenario
 * is well-formed. Kept deliberately simple/readable -- this is the error
 * message a parent (not just a developer) would see if a hand-edited file
 * has a mistake. */
function validateScenario(s) {
  if (!s || typeof s !== 'object') return 'not a JSON object';
  if (!s.id) return 'missing "id"';
  if (!s.mode) return 'missing "mode"';
  if (!Array.isArray(s.story) || s.story.length === 0) {
    return '"story" must be a non-empty array of { text, image? } legs';
  }
  for (let i = 0; i < s.story.length; i++) {
    const leg = s.story[i];
    if (!leg || typeof leg.text !== 'string' || !leg.text.trim()) {
      return `story[${i}] needs a non-empty "text"`;
    }
  }
  if (!Array.isArray(s.path) || s.path.length === 0) return '"path" must be a non-empty array';
  for (let i = 0; i < s.path.length; i++) {
    const step = s.path[i];
    if (!step || !step.pageId || !step.buttonId) {
      return `path[${i}] needs both "pageId" and "buttonId"`;
    }
  }
  if (!s.finalUtterance) return 'missing "finalUtterance"';
  return null;
}
