/**
 * Chuông báo động tổng hợp bằng Web Audio (2 tông luân phiên), không cần file âm thanh.
 * Trình duyệt chỉ cho phát âm thanh sau khi người dùng tương tác → gọi unlock() ở lần bấm đầu tiên.
 */
export function createSiren() {
  let ctx = null;
  let osc = null;
  let gain = null;
  let timer = null;

  function ensureContext() {
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
    }
    return ctx;
  }

  return {
    unlock() {
      const c = ensureContext();
      if (c && c.state === 'suspended') return c.resume();
      return Promise.resolve();
    },
    isUnlocked() {
      return !!ctx && ctx.state === 'running';
    },
    isPlaying() {
      return !!osc;
    },
    async beepOnce() {
      const c = ensureContext();
      if (!c) return false;
      if (c.state === 'suspended') await c.resume();
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(880, c.currentTime);
      g.gain.setValueAtTime(0.05, c.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.18);
      o.connect(g).connect(c.destination);
      o.start();
      o.stop(c.currentTime + 0.19);
      return c.state === 'running';
    },
    start() {
      const c = ensureContext();
      if (!c || osc) return;
      osc = c.createOscillator();
      gain = c.createGain();
      osc.type = 'square';
      gain.gain.value = 0.05;
      osc.connect(gain).connect(c.destination);
      osc.start();
      let high = false;
      const tick = () => {
        high = !high;
        osc.frequency.setValueAtTime(high ? 960 : 700, c.currentTime);
      };
      tick();
      timer = setInterval(tick, 420);
    },
    stop() {
      clearInterval(timer);
      timer = null;
      if (osc) {
        osc.stop();
        osc.disconnect();
        gain.disconnect();
        osc = null;
        gain = null;
      }
    },
  };
}
