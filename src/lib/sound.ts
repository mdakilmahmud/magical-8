/** Small synthesized sounds. Off until the player turns them on. */
export type SoundName = "play" | "draw" | "turn" | "chips" | "win" | "alert";

const KEY = "magical8:sound";
let enabled = false;
let context: AudioContext | null = null;
const listeners = new Set<() => void>();

try {
  enabled = localStorage.getItem(KEY) === "on";
} catch {
  enabled = false;
}

export function soundEnabled(): boolean {
  return enabled;
}

export function subscribeSound(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setSoundEnabled(value: boolean): void {
  enabled = value;
  try {
    localStorage.setItem(KEY, value ? "on" : "off");
  } catch {
    // Storage blocked: the choice lasts for this visit only.
  }
  if (value) playSound("play");
  listeners.forEach((listener) => listener());
}

const TONES: Record<SoundName, Array<[frequency: number, start: number, length: number]>> = {
  play: [[520, 0, 0.07]],
  draw: [[300, 0, 0.06]],
  turn: [[660, 0, 0.09], [880, 0.1, 0.12]],
  chips: [[1200, 0, 0.03], [1500, 0.05, 0.03]],
  win: [[523, 0, 0.12], [659, 0.12, 0.12], [784, 0.24, 0.12], [1047, 0.36, 0.25]],
  alert: [[440, 0, 0.1], [330, 0.12, 0.16]],
};

export function playSound(name: SoundName): void {
  if (!enabled) return;

  try {
    context ??= new AudioContext();
    if (context.state === "suspended") void context.resume();
    const base = context.currentTime;

    for (const [frequency, start, length] of TONES[name]) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "triangle";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, base + start);
      gain.gain.exponentialRampToValueAtTime(0.12, base + start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, base + start + length);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(base + start);
      oscillator.stop(base + start + length + 0.02);
    }
  } catch {
    // No audio on this device. The game works without it.
  }
}
