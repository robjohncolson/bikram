/** A session-owned utterance: completion gates timed advancement, and a
 * cancelled utterance can never complete the next instruction. */
export function narrate(text: string, voiceName: string, done: (error?: string) => void): () => void {
  if (!text) { done(); return () => {}; }
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
    done('Spoken guidance is unavailable. Follow the written instructions.');
    return () => {};
  }
  const synth = window.speechSynthesis;
  let active = true;
  const finish = (error?: string) => {
    if (!active) return;
    active = false;
    clearTimeout(timeout);
    done(error);
  };
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.rate = 0.95;
  utterance.lang = 'en-US';
  utterance.voice = synth.getVoices().find((v) => v.name === voiceName) ?? null;
  utterance.onend = () => finish();
  utterance.onerror = () => finish('The voice stopped. Follow the text or replay this instruction.');
  // Some engines never signal completion after an interruption. Fail visibly.
  const timeout = setTimeout(() => {
    synth.cancel();
    finish('The voice did not finish. Follow the text or replay this instruction.');
  }, Math.max(30_000, text.split(/\s+/).length * 1_500));
  try { synth.cancel(); synth.resume(); synth.speak(utterance); }
  catch { finish('The voice could not start. Follow the written instructions.'); }
  return () => { active = false; clearTimeout(timeout); synth.cancel(); };
}
