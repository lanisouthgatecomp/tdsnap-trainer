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
 * the rest of training playback awaits.
 *
 * @param {string} text
 * @param {() => void} [onEnd] - optional, called once THIS utterance
 *   actually finishes being heard (SpeechSynthesisUtterance's 'end' event),
 *   NOT once this function returns (it returns immediately -- speech is
 *   asynchronous). Still fire-and-forget from the caller's point of view
 *   (nothing here is awaited), but lets a caller sequence something to
 *   happen strictly after the audio, not merely after the JS call that
 *   kicked it off. Added for scan-engine.js's goal chime: Lani caught the
 *   chime landing before/over the spoken label instead of after it, because
 *   playChime() (near-instant Web Audio) used to fire in the same tick as
 *   this function's call, well before the browser's TTS had actually
 *   produced any audio for the label. Deliberately NOT also fired from
 *   onerror -- if THIS utterance gets cut off by a newer speakInterrupt()
 *   call (see window.speechSynthesis.cancel() below) before it finishes,
 *   its onEnd should just be dropped, not fired late for a label that's no
 *   longer the current one. */
function speakInterrupt(text, onEnd) {
  if (!('speechSynthesis' in window)) { if (onEnd) onEnd(); return; }
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  if (onEnd) utter.onend = onEnd;
  window.speechSynthesis.speak(utter);
}

/** A short, gentle two-note chime -- not speech, just a friendly "you found
 * it" sound. Lani's own suggestion: an extra confirmatory cue, on top of
 * (not instead of) hearing the button's name, for the moment his OWN live
 * scan actually lands on the Stage 4 target -- see scan-engine.js's
 * armGoalChime()/_setHighlight() and prompting-engine.js's _nudge() (Level
 * 1 only) for where this gets called.
 *
 * Synthesized with the Web Audio API rather than an audio file -- nothing
 * to fetch or cache-bust, and it can never go missing/stale on a flaky
 * connection the way an asset could. Two soft sine tones with a smooth
 * fade in and an exponential fade out (no clicks, no sudden onset) --
 * deliberately gentle and brief (well under half a second), not an alarm
 * or a startling sound. */
function playChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    // A5 then E6 -- a small, pleasant rising interval, like a soft doorbell.
    const notes = [
      { freq: 880.0, start: 0, dur: 0.18 },
      { freq: 1318.5, start: 0.09, dur: 0.22 },
    ];
    notes.forEach(({ freq, start, dur }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + start);
      gain.gain.linearRampToValueAtTime(0.16, now + start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + dur + 0.02);
    });
    setTimeout(() => ctx.close(), 700);
  } catch (e) {
    // The chime is a nice-to-have, never something worth breaking the app over.
  }
}
