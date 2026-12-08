// pagemap-loader.js
// Loads pagemap.json -- the static shape of his TD Snap pages (which
// buttons live on which page, and what each one does). Unlike scenarios,
// this isn't meant to change often (only when his real TD Snap layout
// changes), so it's one file, not a folder.

async function loadPageMap() {
  const res = await fetch('pagemap.json', { cache: 'no-store' });
  if (!res.ok) throw new Error(`Failed to load pagemap.json: HTTP ${res.status}`);
  const map = await res.json();
  if (!map.startPageId || !map.pages || !map.pages[map.startPageId]) {
    throw new Error('pagemap.json: startPageId must name a real page');
  }
  return map;
}

/** Checks that every step in a scenario's path actually resolves to a real
 * button on a real page, reachable from wherever its target leads -- so a
 * scenario authored against a stale pagemap (a renamed button id, a typo)
 * is caught with a clear message instead of silently failing partway
 * through a session with him. Returns a problem string, or null if fine. */
function validateScenarioAgainstPageMap(scenario, pageMap) {
  let pageId = pageMap.startPageId;
  for (let i = 0; i < scenario.path.length; i++) {
    const step = scenario.path[i];
    const page = pageMap.pages[step.pageId];
    if (!page) return `step ${i + 1}: page "${step.pageId}" doesn't exist in pagemap.json`;
    if (step.pageId !== pageId) {
      return `step ${i + 1}: expected to be on page "${pageId}" at this point, but the scenario says "${step.pageId}"`;
    }
    const button = page.buttons.find((b) => b.id === step.buttonId);
    if (!button) return `step ${i + 1}: button "${step.buttonId}" doesn't exist on page "${step.pageId}"`;
    if (i === scenario.path.length - 1) {
      if (button.action !== 'speak') return `last step's button "${step.buttonId}" must be a "speak" button`;
      if (button.utterance !== scenario.finalUtterance) {
        return `last step's button speaks "${button.utterance}", but finalUtterance says "${scenario.finalUtterance}"`;
      }
    } else {
      if (button.action !== 'navigate') return `step ${i + 1}: button "${step.buttonId}" doesn't navigate anywhere, but it isn't the last step`;
      pageId = button.target;
    }
  }
  return null;
}
