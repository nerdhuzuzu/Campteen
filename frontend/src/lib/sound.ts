/**
 * Lightweight Web Audio API sound alerts for KDS new orders and Pickup Display calls.
 * Fails silently when browser audio context is blocked or unavailable.
 */

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctor();
  }
  if (sharedCtx.state === "suspended") {
    void sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

function playTone(freq: number, startOffsetSec: number, durationSec: number, gainPeak = 0.14) {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const startAt = ctx.currentTime + startOffsetSec;
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, startAt);
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(gainPeak, startAt + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startAt);
    osc.stop(startAt + durationSec + 0.02);
  } catch {
    // Ignore audio context restriction errors
  }
}

export function playKitchenAlertChime(): void {
  playTone(784, 0, 0.16, 0.14); // G5
  playTone(1046.5, 0.14, 0.24, 0.16); // C6
}

export function playPickupReadyChime(): void {
  playTone(659.25, 0, 0.16, 0.15); // E5
  playTone(880, 0.15, 0.18, 0.15); // A5
  playTone(1174.66, 0.3, 0.28, 0.16); // D6
}
