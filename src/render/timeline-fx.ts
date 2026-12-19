import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { TimelineClipRecord } from "../storage/db.js";

/** Types and loader for public/assets/timeline-fx.js, the file the Edit screen
 *  preview also runs, so preview and export share one set of definitions. */
export interface ClipState { x: number; y: number; s: number; r: number; o: number; b: number; c: number; k: number; wx: number; wy: number }
export interface MotionPart { kind: "win" | "loop"; a: number; b: number; sec: number; lin: boolean; f: (u: number) => Partial<ClipState> }
export interface ColorStage { m: number[]; tables: number[][] }
export interface ClipLook { stages: ColorStage[]; vig: number; grain: number; split: number; pixel: number; blur: number; sharp: number; glow: number; scan: number; bars: number; mirror: "" | "h" | "v" }
export interface PairedTransition { id: string; type: { id: string; cover?: string }; at: number; a: TimelineClipRecord | null; b: TimelineClipRecord | null; d: number }
export interface ClipExtra { fitCover?: number; sound?: number | string; crop?: { l?: number; t?: number; r?: number; b?: number }; mask?: { id?: string; s?: number; f?: number; inv?: number }; key?: { c?: string; s?: number; b?: number } }
export interface TimelineFxApi {
  extra(clip: TimelineClipRecord): ClipExtra;
  look(clip: TimelineClipRecord): ClipLook;
  soundOn(clip: TimelineClipRecord, hasVoice: boolean): boolean;
  maskPixels(mask: ClipExtra["mask"], W: number, H: number): Uint8Array | null;
  keyOf(x: ClipExtra): { hex: string; sim: number; soft: number } | null;
  applyColor(stages: ColorStage[], r: number, g: number, b: number): [number, number, number];
  pairTransitions(visual: TimelineClipRecord[], transitions: TimelineClipRecord[]): PairedTransition[];
  parts(clip: TimelineClipRecord, opts: { text?: boolean; W: number; H: number; transitions?: PairedTransition[] }): MotionPart[];
  partAt(part: MotionPart, t: number): Partial<ClipState>;
  stateAt(parts: MotionPart[], t: number): ClipState;
  heldFor(clip: TimelineClipRecord, transitions: PairedTransition[]): number;
  NEUTRAL: ClipState;
  fontOf(family: string | undefined): { name: string; ratio: number };
  textStyle(clip: TimelineClipRecord): unknown;
}

let loaded: Promise<TimelineFxApi> | undefined;
export function loadTimelineFx(): Promise<TimelineFxApi> {
  loaded ??= import(pathToFileURL(resolve("public", "assets", "timeline-fx.js")).href).then(
    () => (globalThis as unknown as { TimelineFx: TimelineFxApi }).TimelineFx,
  );
  return loaded;
}
