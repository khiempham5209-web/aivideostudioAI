import { GoogleGenAI } from "@google/genai";

// Veo (2.0/3.0/3.1) was shut down entirely on the plain Gemini Developer
// API in late 2026 — not an allowlist/approval gap, Google retired the
// whole ai.models.generateVideos()/ai.operations.getVideosOperation()
// route for this API tier and split Flow (consumer product) off from it.
// gemini-omni-1.2-flash via the Interactions API (ai.interactions.create)
// is the documented replacement, generally available to any paid-tier
// project — no special allowlist needed. See
// https://ai.google.dev/gemini-api/docs/omni before changing this.
export const OMNI_MODEL = "gemini-omni-1.2-flash";

export interface VeoReferenceImage {
  /** Raw image bytes (e.g. a PNG/JPEG read from disk). */
  bytes: Buffer;
  mimeType: string;
}

export interface StartVeoGenerationOptions {
  prompt: string;
  referenceImage?: VeoReferenceImage;
  aspectRatio?: "9:16" | "16:9" | "1:1";
  durationSeconds?: number;
}

export interface VeoGenerationResult {
  videoBytes?: Buffer;
  videoUri?: string;
}

function requireClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("Missing GEMINI_API_KEY — không gọi được Gemini Omni.");
  return new GoogleGenAI({ apiKey });
}

// Omni only generates 9:16 or 16:9 — there's no square output. "1:1" falls
// back to "9:16" (closest to what this app's vertical-first UI defaults to)
// rather than erroring out a request the old Veo config used to accept.
function resolveAspectRatio(aspectRatio: StartVeoGenerationOptions["aspectRatio"]): "9:16" | "16:9" {
  return aspectRatio === "16:9" ? "16:9" : "9:16";
}

// Omni accepts whole seconds from "3s" to "15s" (default "10s") — the old
// Veo config allowed up to 60s, so a scene duration carried over from that
// UI needs clamping instead of silently failing on an out-of-range value.
function resolveDuration(durationSeconds?: number): string {
  const clamped = Math.min(15, Math.max(3, Math.round(durationSeconds ?? 10)));
  return `${clamped}s`;
}

/** Generates a video with Gemini Omni Flash and returns it once finished —
 *  unlike the old Veo long-running-operation pattern, interactions.create()
 *  is synchronous: there's no separate operation to poll. Callers should
 *  expect this call to take anywhere from several seconds to roughly a
 *  minute depending on duration/resolution. */
export async function generateOmniVideo(opts: StartVeoGenerationOptions): Promise<VeoGenerationResult> {
  const ai = requireClient();
  const input: Array<Record<string, unknown>> = [];
  if (opts.referenceImage) {
    input.push({
      type: "image",
      data: opts.referenceImage.bytes.toString("base64"),
      mime_type: opts.referenceImage.mimeType,
    });
  }
  input.push({ type: "text", text: opts.prompt });

  const interaction = await ai.interactions.create({
    model: OMNI_MODEL,
    input: input.length === 1 ? opts.prompt : input,
    response_format: {
      type: "video",
      aspect_ratio: resolveAspectRatio(opts.aspectRatio),
      duration: resolveDuration(opts.durationSeconds),
    },
  });

  const video = interaction.output_video;
  if (!video) throw new Error("Gemini Omni không trả về video nào.");
  if (video.data) return { videoBytes: Buffer.from(video.data, "base64") };
  if (video.uri) return { videoUri: video.uri };
  throw new Error("Gemini Omni trả về video nhưng không có dữ liệu (không data, không uri).");
}

/** Downloads a video returned as a URI (delivery:"uri" responses, used for
 *  outputs over 4MB) to a local file path. */
export async function downloadVeoVideoFromUri(videoUri: string, destPath: string): Promise<void> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("Missing GEMINI_API_KEY");
  const sep = videoUri.includes("?") ? "&" : "?";
  const resp = await fetch(`${videoUri}${sep}key=${encodeURIComponent(apiKey)}`);
  if (!resp.ok) throw new Error(`Tải video thất bại: HTTP ${resp.status}`);
  const buffer = Buffer.from(await resp.arrayBuffer());
  const { writeFile } = await import("node:fs/promises");
  await writeFile(destPath, buffer);
}
