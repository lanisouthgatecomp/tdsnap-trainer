# Adding a new scenario

Each scenario is one `.json` file in this folder, plus one line added to
`manifest.json`. No code changes needed. Steps:

1. Copy the template below into a new file in this folder, e.g.
   `scenarios/snack.json`.
2. Fill it in (see field notes below). Every `pageId`/`buttonId` you use
   must be real entries in `../pagemap.json` -- that's what lets the app
   catch a typo before it ever reaches him, instead of silently breaking
   mid-session.
3. Add the filename to the `files` list in `manifest.json`.
4. Commit and push (redeploy). That's it -- the app picks it up on next load.

If a file has a mistake, the app skips just that one file (with a warning
in the browser console) and keeps every other scenario working. So it's
safe to experiment.

## Template

```json
{
  "id": "snack",
  "mode": "i-want",
  "story": [
    { "text": "The bear was playing outside.", "image": "bear-playing.png" },
    { "text": "His tummy started to rumble.", "image": "bear-tummy-rumble.png" },
    { "text": "He was hungry for a snack.", "image": "bear-hungry.png" }
  ],
  "path": [
    { "pageId": "home", "buttonId": "i-want" },
    { "pageId": "i-want", "buttonId": "a-snack" }
  ],
  "finalUtterance": "I want a snack"
}
```

## Field notes

- **id** -- short unique name for this scenario (used in logs/errors; doesn't need to be pretty).
- **mode** -- which theme/category this belongs to (e.g. `"something-wrong"`, `"i-want"`, `"activities"`). Lets the app group or filter scenarios later; pick whatever matches the top-level button this scenario lives under.
- **story** -- the short story, broken into "legs" he reads one at a time, pressing his hand switch to move to the next one (same switch that advances the scan highlight everywhere else). Each leg is `{ "text": "...", "image": "..." }`:
  - `text` is read aloud and shown on screen. Should describe the situation WITHOUT saying the exact button labels, so he still has to find them (e.g. say "his hips hurt," not "press Hips"). Keep each leg to one short beat -- that's the whole point of splitting it up.
  - `image` names a file in `scenarios/images/` (e.g. `"bear-tummy-rumble.png"`). Optional -- if it's left out, or the file doesn't exist yet, that leg just shows a generic placeholder instead of breaking. So it's fine to write the story before the art exists.
- **path** -- the real sequence of button presses from the home page to the target phrase, in order. Each step is `{ "pageId": "...", "buttonId": "..." }`:
  - `pageId` is the page that button lives on.
  - Every step except the last must be a `"navigate"` button in `pagemap.json` (it leads to the next step's page).
  - The **last** step must be a `"speak"` button, and its `utterance` in `pagemap.json` must exactly match `finalUtterance` below.
- **finalUtterance** -- the exact phrase he's working toward (must match the last button's real utterance in `pagemap.json`).

## Checking your work locally

From this project's folder:

```
python3 -m http.server 8080
```

Then open `http://localhost:8080` in a browser, pick your new scenario from
the dropdown, and run it at Level 2 (full demo) first -- that's the fastest
way to see the whole path play out and confirm it matches what you meant.
