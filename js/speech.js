// speech.js
// Thin wrapper over the browser's built-in text-to-speech (same API the
// Mario game uses), turned into a Promise so the rest of the app can
// `await speakAsync(...)` and know the line actually finished before moving
// on, instead of racing ahead while it's still talking.

function speakAsync(text) {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) { resolve(); return; }
    const utter = new SpeechSynthesisUtterance(text);
    // If speech synthesis never fires an end event (happens occasionally on
    // some platforms/voices), fall back to resolving after a generous
    // timeout based on text length so the app never hangs waiting on audio
    // that isn't coming.
    const fallbackMs = Math.max(1500, text.length * 90);
    const fallback = setTimeout(resolve, fallbackMs);
    utter.onend = () => { clearTimeout(fallback); resolve(); };
    utter.onerror = () => { clearTimeout(fallback); resolve(); };
    window.speechSynthesis.speak(utter);
  });
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Fire-and-forget speech that CUTS OFF whatever's currently talking first,
 * instead of queuing behind it. Two real uses: Debug Mode's "say each item
 * as the cursor reaches it" scan narration -- if that queued normally like
 * speakAsync, pressing the hand switch quickly (exactly what you'd do to
 * test wraparound) would leave the voice falling further and further behind
 * the cursor -- and the Storybook's per-leg narration, where cutting off a
 * leftover line from the previous leg beats letting two legs' narration
 * overlap and garble together. Not used for anything that needs to be
 * guaranteed heard in full and in order -- for that, see speakAsync, which
 * the rest of training playback awaits. */
function speakInterrupt(text) {
  if (!('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
}
