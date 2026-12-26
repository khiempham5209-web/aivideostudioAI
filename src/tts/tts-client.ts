/**
 * Common TTS client interface.
 */
export interface TtsClient {
  generate(text: string, audioOutPath: string, srtOutPath?: string): Promise<void>;
}

import type { Config, TtsProvider } from "../config.js";
import { EdgeTtsClient } from "./edge-client.js";
import { normalizeTextForSpeech } from "./text-normalize.js";
import { OmniVoiceClient } from "./omnivoice-client.js";
import { PiperClient } from "./piper-client.js";
import { SupertonicClient } from "./supertonic-client.js";
import { VieneuClient } from "./vieneu-client.js";

export interface TtsSelection {
  provider?: TtsProvider;
  voiceName?: string;
  speed?: number;
  /** Set for a voice in another language: Supertonic reads it, without the Vietnamese pronunciation rules. */
  lang?: string;
  /** Apply the shared pronunciation layer (abbreviations/English respell).
   *  Defaults to on; the owner's Settings toggle passes false to skip it. */
  normalizeSpeech?: boolean;
}

export function createTtsClient(cfg: Config, selection: TtsSelection = {}): TtsClient {
  if (selection.lang && selection.lang !== "vi") return new SupertonicClient({ voiceName: selection.voiceName ?? "F1", lang: selection.lang });
  const provider = selection.provider ?? cfg.ttsProvider;
  let client: TtsClient;
  if (provider === "edge") {
    client = new EdgeTtsClient({
      voice: selection.voiceName ?? cfg.ttsVoiceName,
      speed: selection.speed ?? cfg.ttsSpeed,
    });
  } else if (provider === "piper") {
    client = new PiperClient({ voiceId: selection.voiceName ?? "vi_VN-vivos-x_low" });
  } else if (provider === "supertonic") {
    client = new SupertonicClient({ voiceName: selection.voiceName ?? "F1" });
  } else if (provider === "vieneu") {
    client = new VieneuClient({ voiceName: selection.voiceName ?? "Ngọc Huyền" });
  } else {
    client = new OmniVoiceClient({ endpoint: cfg.omnivoiceEndpoint });
  }

  // Shared pronunciation layer: every engine receives text through
  // normalizeTextForSpeech (abbreviation spelling, exception dictionary,
  // English respell) so web, desktop and all voices read consistently.
  // SPEECH_NORMALIZE=0 is a server-wide kill switch.
  if (selection.normalizeSpeech === false || process.env.SPEECH_NORMALIZE === "0") {
    return client;
  }
  return {
    generate: (text, audioOutPath, srtOutPath) =>
      client.generate(normalizeTextForSpeech(text), audioOutPath, srtOutPath),
  };
}
