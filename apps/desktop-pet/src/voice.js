'use strict';

// One utterance owns the request, playback and animation timer. Late callbacks
// from an old source must not stop or restart the new one.
function createVoicePlayer({ context, amplitude, request = fetch }) {
  let active;

  function stop() {
    const session = active;
    if (!session) return;
    active = null;
    session.controller.abort();
    clearInterval(session.envelope);
    clearTimeout(session.timeout);
    if (session.utterance) window.speechSynthesis.cancel();
    if (session.source) {
      session.source.onended = null;
      if (session.started) session.source.stop();
      session.source.disconnect();
      session.analyser?.disconnect();
    }
    amplitude(0);
  }

  async function speak(mode, rawText) {
    stop();
    const text = String(rawText || '').replace(/^\[[^\]]+\]\s*/, '').trim();
    if (!text || !['system', 'sovits'].includes(mode)) return;
    const session = { controller: new AbortController() };
    active = session;
    const finish = () => { if (active === session) stop(); };
    const pump = read => {
      if (active !== session) return;
      session.envelope = setInterval(() => amplitude(read()), 33);
    };
    session.timeout = setTimeout(finish, 60000);
    try {
      if (mode === 'system') {
        const synth = window.speechSynthesis;
        let voices = synth?.getVoices() || [];
        const chinese = () => voices.find(v => v.localService && /^(zh|cmn)/i.test(v.lang));
        if (!voices.length && synth) {
          await new Promise(resolve => {
            const ready = () => {
              clearTimeout(timer);
              synth.removeEventListener('voiceschanged', ready);
              resolve();
            };
            const timer = setTimeout(ready, 1500);
            synth.addEventListener('voiceschanged', ready);
            session.controller.signal.addEventListener('abort', ready, { once: true });
          });
          if (active !== session) return;
          voices = synth.getVoices();
        }
        const voice = chinese();
        if (!voice) return finish();
        const utterance = session.utterance = new SpeechSynthesisUtterance(text);
        utterance.voice = voice;
        utterance.rate = 1.05;
        utterance.pitch = 1.18;
        utterance.onstart = () => {
          const start = performance.now();
          pump(() => {
            const t = (performance.now() - start) * 0.018;
            return Math.max(0, Math.sin(t) * Math.sin(t * 0.37)) * 0.72;
          });
        };
        utterance.onend = utterance.onerror = finish;
        synth.speak(utterance);
        return;
      }

      const url = 'http://127.0.0.1:9880/?text=' + encodeURIComponent(text) + '&text_language=zh';
      const response = await request(url, { signal: session.controller.signal, redirect: 'error' });
      if (!response.ok) return finish();
      const bytes = await response.arrayBuffer();
      if (active !== session) return;
      const audio = context();
      if (audio.state === 'suspended') await audio.resume();
      const buffer = await audio.decodeAudioData(bytes);
      if (active !== session) return;
      const source = session.source = audio.createBufferSource();
      const analyser = session.analyser = audio.createAnalyser();
      analyser.fftSize = 256;
      const samples = new Uint8Array(analyser.fftSize);
      source.buffer = buffer;
      source.connect(analyser);
      analyser.connect(audio.destination);
      source.onended = finish;
      source.start();
      session.started = true;
      pump(() => {
        analyser.getByteTimeDomainData(samples);
        let energy = 0;
        for (const sample of samples) energy += ((sample - 128) / 128) ** 2;
        return Math.min(1, Math.sqrt(energy / samples.length) * 4.2);
      });
    } catch {
      finish();
    }
  }

  return { speak, stop };
}

if (typeof module !== 'undefined') module.exports = { createVoicePlayer };
