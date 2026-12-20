import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { TimelineClipRecord } from "../storage/db.js";

/** Types and loader for public/assets/timeline-fx.js, the file the Edit screen
 *  preview also runs, so preview and export share one set of definitions. */
export interface ClipState { x: number; y: number; s: number; sx: number; sy: number; r: number; o: number; b: number; c: number; k: number; wx: number; wy: number }
export interface MotionPart { kind: "win" | "loop"; a: number; b: number; sec: number; lin: boolean; knots?: number[]; f: (u: number) => Partial<ClipState> }
export interface ColorStage { m: number[]; tables: number[][] }
export interface ClipLook { stages: ColorStage[]; vig: number; grain: number; split: number; pixel: number; blur: number; sharp: number; glow: number; scan: number; bars: number; mirror: "" | "h" | "v" | "hv" }
export interface PairedTransition { id: string; type: { id: string; cover?: string; m?: unknown; rim?: unknown }; at: number; a: TimelineClipRecord | null; b: TimelineClipRecord | null; d: number }
export interface ClipExtra { fitCover?: number; stab?: number; sound?: number | string; crop?: { l?: number; t?: number; r?: number; b?: number }; mask?: { id?: string; s?: number; f?: number; inv?: number }; key?: { c?: string; s?: number; b?: number } }
export type PathStep = ["m" | "l" | "b", ...number[]];
export interface Flyer { p: string; a: number; b: number; x0: number; x1: number; y0: number; y1: number; s0: number; s1: number; ar: number; r0: number; r1: number; c: string; o: number; fi: number; fo: number; bl: number }
export interface TextLook {
  text: string; font: { name: string; ratio: number }; size: number; color: string; bold: boolean; italic: boolean; strokeW: number; strokeC: string; spacing: number;
  bg: string; bgA: number; pad: number; glow: string; shadow: boolean; lit: string; width: number; shape: string; shapeC: string; shapeA: number;
}
export interface TextLayout { w: number; h: number; lh: number; size: number; letters: unknown[] }
export interface PlacedLetter { ch: string; w: number; x: number; y: number; r: number; s: number; o: number; c: string; grad: [string, string] | null }
export interface SpeedMap { q(v: number): number; g(v: number): number; table: number[]; mean: number }
export interface TimelineFxApi {
  SPRITES: Record<string, PathStep[]>;
  sprites(clip: TimelineClipRecord, end: number, W: number, H: number): Flyer[];
  lightSprites(transitions: PairedTransition[], W: number, H: number): Flyer[];
  wipePixels(type: PairedTransition["type"], u: number, W: number, H: number): { mask: Uint8Array; grey: Uint8Array | null; alpha: Uint8Array | null };
  byLetter(clip: TimelineClipRecord): boolean;
  layoutText(look: TextLook, size: number, spacing: number, max: number, widthOf: (letter: string) => number): TextLayout;
  lettersAt(clip: TimelineClipRecord, look: TextLook, layout: TextLayout, t: number, s: ClipState): { letters: PlacedLetter[]; boxes: Array<{ x: number; y: number; r: number; w: number; h: number }> };
  shapePath(id: string, w: number, h: number, lh: number): PathStep[];
  pathBox(path: PathStep[]): { l: number; t: number; r: number; b: number };
  mixHex(a: string, b: string, u: number): string;
  speedMap(clip: TimelineClipRecord): SpeedMap | null;
  splitExtra(clip: TimelineClipRecord, at: number): { left: string; right: string; share: number; curved: boolean; leftSpeed: number; rightSpeed: number };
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
  textStyle(clip: TimelineClipRecord): TextLook;
}

let loaded: Promise<TimelineFxApi> | undefined;
export function loadTimelineFx(): Promise<TimelineFxApi> {
  loaded ??= import(pathToFileURL(resolve("public", "assets", "timeline-fx.js")).href).then(
    () => (globalThis as unknown as { TimelineFx: TimelineFxApi }).TimelineFx,
  );
  return loaded;
}
