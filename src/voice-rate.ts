/** Reading speed (words per second at speed 1.0, pauses included), measured
 *  on 20 finished voiceovers 2026-07..12. The former flat 2.5 made a 30 s
 *  script come out as an 18 s voice. The client copy of this table is
 *  voiceWordsPerSec() in public/index.html — keep both in step. */
const MEASURED_RATES: Array<[RegExp, number]> = [
  [/minan/i, 4.2],
  [/ng[oọ]c[\s_-]*huy[eề]n/i, 3.75],
];
const DEFAULT_RATE = 3.9;

export function voiceWordsPerSec(voice?: string | null): number {
  return MEASURED_RATES.find(([pattern]) => pattern.test(voice ?? ""))?.[1] ?? DEFAULT_RATE;
}

export function targetVoiceWords(durationSec: number, voiceSpeed?: number | null, voice?: string | null): number {
  return Math.round(durationSec * voiceWordsPerSec(voice) * (voiceSpeed && voiceSpeed > 0 ? voiceSpeed : 1));
}
