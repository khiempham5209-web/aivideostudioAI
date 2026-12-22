/** The owner's default for the "Cài đặt voice" box (user_settings.voice_default). */
export interface VoiceDefault { voiceId: string; voice2Id: string; speed: number; pitch: number; volume: number }

const BUILTIN: VoiceDefault = { voiceId: "vieneu-minan-admin", voice2Id: "", speed: 1, pitch: 0, volume: 100 };

/** Checks what the page sent. null = the voice is unknown, keep the old default. */
export function cleanVoiceDefault(raw: unknown, isVoice: (id: string) => boolean): VoiceDefault | null {
  const v = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (typeof v.voiceId !== "string" || !isVoice(v.voiceId)) return null;
  const within = (value: unknown, min: number, max: number, fallback: number) =>
    typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
  return {
    voiceId: v.voiceId,
    voice2Id: typeof v.voice2Id === "string" && isVoice(v.voice2Id) ? v.voice2Id : "",
    speed: within(v.speed, 0.5, 2, BUILTIN.speed),
    pitch: within(v.pitch, -12, 12, BUILTIN.pitch),
    volume: within(v.volume, 0, 150, BUILTIN.volume),
  };
}

export function readVoiceDefault(stored: string | null | undefined): VoiceDefault {
  try {
    return cleanVoiceDefault(JSON.parse(stored ?? "null"), () => true) ?? BUILTIN;
  } catch {
    return BUILTIN;
  }
}
