/* Máy này có tự tạo hình / video được không (Cài đặt ▸ Video, chủ chốt 2026-12-26).
 * Chỉ kiểm tra và báo, không chạy gì. Bộ tạo nằm ở AI-tao-hinh cạnh thư mục
 * chứa app; tìm ngược lên từ chỗ app đang chạy. */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

export type MakerState = { ok: boolean; text: string };
export type LocalMaker = { gpu: string; image: MakerState; acting: MakerState; drawing: MakerState };
type Gpu = { name: string; gb: number } | null;

const ENGINE = "AI-tao-hinh/ComfyUI/python_embeded/python.exe";
const KLEIN = ["diffusion_models/flux-2-klein-4b.safetensors", "text_encoders/qwen_3_4b_fp8_mixed.safetensors", "vae/flux2-vae.safetensors"].map((f) => `AI-tao-hinh/ComfyUI/ComfyUI/models/${f}`);
const FILES = {
  image: ["diffusion_models/z_image_turbo_int8_convrot.safetensors", "text_encoders/qwen_3_4b_fp8_mixed.safetensors", "vae/ae.safetensors"].map((f) => `AI-tao-hinh/ComfyUI/ComfyUI/models/${f}`),
  acting: KLEIN,
  drawing: KLEIN,
};

export function parseGpu(out: string): Gpu {
  const cards = out.split(/\r?\n/).map((line) => {
    const cut = line.lastIndexOf(",");
    return { name: line.slice(0, cut).trim(), gb: Math.round(Number(line.slice(cut + 1)) / 1024) };
  }).filter((c) => c.name && c.gb > 0);
  return cards.sort((a, b) => b.gb - a.gb)[0] ?? null;
}

/** 12 GB là mức đã đo thật (RTX 3060); 8–11 GB chưa thử; dưới 8 GB thì không. */
export function judgeMaker(gpu: Gpu, installed: boolean, what: "hình" | "tranh cử động" | "tranh cảnh"): MakerState {
  if (!gpu) return { ok: false, text: `Không tạo được ${what}: máy không có card NVIDIA.` };
  if (gpu.gb < 8) return { ok: false, text: `Không tạo được ${what}: card chỉ có ${gpu.gb} GB, cần từ 8 GB, tốt nhất 12 GB.` };
  if (!installed) return { ok: false, text: `Card đủ sức nhưng chưa cài bộ tạo ${what}.` };
  if (gpu.gb < 12) return { ok: true, text: `Đã cài bộ tạo ${what}, card ${gpu.gb} GB có thể chạy chậm.` };
  return { ok: true, text: `Tạo được ${what} trên máy này.` };
}

/** Thư mục chứa AI-tao-hinh có đủ file, null = chưa cài. */
export function findMakerRoot(start: string, what: keyof typeof FILES): string | null {
  for (let dir = start; ; dir = dirname(dir)) {
    if ([ENGINE, ...FILES[what]].every((f) => existsSync(join(dir, f)))) return dir;
    if (dirname(dir) === dir) return null;
  }
}

export async function checkLocalMaker(start = process.cwd()): Promise<LocalMaker> {
  const out = await new Promise<string>((done) => execFile("nvidia-smi", ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
    { timeout: 5000, windowsHide: true }, (err, stdout) => done(err ? "" : stdout)));
  const gpu = parseGpu(out);
  return {
    gpu: gpu ? `${gpu.name}, ${gpu.gb} GB` : "không có card NVIDIA",
    image: judgeMaker(gpu, findMakerRoot(start, "image") !== null, "hình"),
    acting: judgeMaker(gpu, findMakerRoot(start, "acting") !== null, "tranh cử động"),
    drawing: judgeMaker(gpu, findMakerRoot(start, "drawing") !== null, "tranh cảnh"),
  };
}
