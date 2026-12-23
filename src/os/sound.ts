// The desktop's sounds, made with the Web Audio API at the system volume: the alert, the timer's chime and the alarm.
import { useOS } from "./store";

/** Frequency (Hz), start and length (seconds). */
type Tone = [frequency: number, at: number, length: number];

const LOUDEST = 0.2;
const FADE = 0.02;
let context: AudioContext | undefined;

/** Plays `tones` once; the function it returns stops them early. */
function play(tones: Tone[]): () => void {
  const { volume } = useOS.getState().settings;
  if (typeof AudioContext === "undefined" || !volume) return () => undefined;
  context ??= new AudioContext();
  const start = context.currentTime + 0.02;
  const gain = context.createGain();
  gain.connect(context.destination);
  for (const [frequency, at, length] of tones) {
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.frequency.value = frequency;
    envelope.gain.setValueAtTime(0, start + at);
    envelope.gain.linearRampToValueAtTime((volume / 100) * LOUDEST, start + at + FADE);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + at + length);
    oscillator.connect(envelope).connect(gain);
    oscillator.start(start + at);
    oscillator.stop(start + at + length);
  }
  return () => gain.disconnect();
}

/** The alert sound, as Settings › Sound previews it. */
export const beep = () => play([[660, 0, 0.18]]);

/** A finished timer. */
export const chime = () =>
  play([
    [784, 0, 0.5],
    [988, 0.18, 0.5],
    [1319, 0.36, 0.9],
  ]);

const ALARM: Tone[] = [0, 0.18, 0.36, 0.54].map((at) => [988, at, 0.14]);
const ALARM_EVERY = 1500;

/** Rings until the returned function is called. */
export function ring(): () => void {
  let silence = play(ALARM);
  const timer = setInterval(() => (silence = play(ALARM)), ALARM_EVERY);
  return () => {
    clearInterval(timer);
    silence();
  };
}
