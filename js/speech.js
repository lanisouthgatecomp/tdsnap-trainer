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
