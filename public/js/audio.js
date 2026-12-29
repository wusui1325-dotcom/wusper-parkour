// Wusper Parkour - Procedural Web Audio Sound Engine
// Synthesizes crisp cartoon-arcade sound effects and optional upbeat rhythm loop

window.ParkourAudio = (function () {
  let ctx = null;
  let muted = localStorage.getItem('wp_muted') === '1';
  let bgmTimer = null;
  let bgmStep = 0;

  function ensureCtx() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ctx = new AC();
    }
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function tone(freq, duration, type = 'triangle', gainVal = 0.14, freqEnd = null, delay = 0) {
    if (muted) return;
    const c = ensureCtx();
    if (!c) return;
    const now = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (freqEnd !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gainVal, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function noiseBurst(duration = 0.16, gainVal = 0.14, highpass = 600) {
    if (muted) return;
    const c = ensureCtx();
    if (!c) return;
    const bufferSize = Math.floor(c.sampleRate * duration);
    const buffer = c.createBuffer(1, bufferSize, c.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.35));
    }
    const src = c.createBufferSource();
    src.buffer = buffer;
    const filter = c.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = highpass;
    const g = c.createGain();
    g.gain.setValueAtTime(gainVal, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + duration);
    src.connect(filter);
    filter.connect(g);
    g.connect(c.destination);
    src.start();
  }

  let coinStreak = 0;
  let lastCoinTs = 0;

  return {
    isMuted() {
      return muted;
    },
    toggleMute() {
      muted = !muted;
      localStorage.setItem('wp_muted', muted ? '1' : '0');
      if (muted) this.stopBgm();
      return muted;
    },
    unlock() {
      ensureCtx();
    },
    coin() {
      const now = performance.now();
      if (now - lastCoinTs < 380) {
        coinStreak = Math.min(coinStreak + 1, 10);
      } else {
        coinStreak = 0;
      }
      lastCoinTs = now;
      const base = 780 + coinStreak * 55;
      tone(base, 0.09, 'sine', 0.13, base * 1.25);
      tone(base * 1.5, 0.08, 'triangle', 0.07, base * 1.6, 0.03);
    },
    jump(high = false) {
      tone(high ? 260 : 210, 0.16, 'triangle', 0.14, high ? 680 : 500);
    },
    roll() {
      tone(280, 0.12, 'sine', 0.12, 110);
      noiseBurst(0.08, 0.07, 900);
    },
    lane() {
      tone(320, 0.06, 'sine', 0.09, 440);
    },
    powerup() {
      tone(523.25, 0.1, 'triangle', 0.14, null, 0);
      tone(659.25, 0.1, 'triangle', 0.14, null, 0.07);
      tone(783.99, 0.12, 'triangle', 0.15, null, 0.14);
      tone(1046.5, 0.22, 'sine', 0.16, null, 0.21);
    },
    hoverboard() {
      tone(220, 0.12, 'sawtooth', 0.08, 520, 0);
      tone(440, 0.18, 'triangle', 0.14, 880, 0.08);
    },
    shieldBreak() {
      noiseBurst(0.28, 0.22, 420);
      tone(420, 0.26, 'sawtooth', 0.12, 95);
    },
    stumble() {
      noiseBurst(0.18, 0.18, 300);
      tone(180, 0.18, 'square', 0.1, 80);
    },
    crash() {
      noiseBurst(0.32, 0.24, 260);
      tone(190, 0.32, 'sawtooth', 0.15, 55);
      tone(130, 0.35, 'triangle', 0.15, 48, 0.08);
    },
    trainHorn() {
      tone(277, 0.28, 'sawtooth', 0.06);
      tone(349, 0.28, 'sawtooth', 0.05);
    },
    countdown(go = false) {
      tone(go ? 880 : 440, go ? 0.26 : 0.14, 'triangle', 0.16);
    },
    win() {
      const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
      const times = [0, 0.1, 0.2, 0.32, 0.48, 0.6];
      notes.forEach((n, i) => tone(n, 0.22, 'triangle', 0.15, null, times[i]));
    },
    startBgm() {
      if (muted || bgmTimer) return;
      ensureCtx();
      const bass = [130.81, 130.81, 164.81, 196.0, 146.83, 146.83, 196.0, 164.81];
      const lead = [523.25, 0, 659.25, 587.33, 523.25, 0, 783.99, 659.25];
      bgmStep = 0;
      bgmTimer = setInterval(() => {
        if (muted) return;
        const b = bass[bgmStep % bass.length];
        const l = lead[bgmStep % lead.length];
        tone(b, 0.13, 'triangle', 0.045);
        if (l > 0) tone(l, 0.1, 'sine', 0.032);
        if (bgmStep % 2 === 1) noiseBurst(0.035, 0.025, 3200);
        bgmStep++;
      }, 210);
    },
    stopBgm() {
      if (bgmTimer) {
        clearInterval(bgmTimer);
        bgmTimer = null;
      }
    },
  };
})();
