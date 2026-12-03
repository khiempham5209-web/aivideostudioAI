import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";

const root = process.cwd();
const venvDir = resolve(root, ".edge-tts-venv");
const piperVoicesDir = resolve(root, ".piper-voices");
const edgeTtsBin =
  process.platform === "win32"
    ? join(venvDir, "Scripts", "edge-tts.exe")
    : join(venvDir, "bin", "edge-tts");
const pythonBin =
  process.platform === "win32"
    ? join(venvDir, "Scripts", "python.exe")
    : join(venvDir, "bin", "python");

// Local Vietnamese Piper voices — offline, CPU-only, no GPU needed. Quality
// is lower than Edge TTS's neural voices, but they're 3 more real, distinct
// local voice options alongside Edge's 2 — see voice-catalog.ts.
const PIPER_VOICES = ["vi_VN-25hours_single-low", "vi_VN-vais1000-medium", "vi_VN-vivos-x_low"];

// A second, larger voice pack (custom-trained models, not on Piper's own
// public voice index) — hosted in our own R2 bucket instead, since
// `piper.download_voices` only knows about Piper's official catalog.
// "trumpviet" is deliberately excluded: its .onnx.json config is missing
// from the source pack, so Piper can't load it.
const CUSTOM_PIPER_VOICES = [
  "adam1", "banmai", "calmwoman3688", "chieuthanh", "deepman3909", "duyoryx3175",
  "indo_goreng", "john", "lacphi", "maiphuong", "manhdung", "mattheo", "mattheo1",
  "minhkhang", "minhquang", "minhthu", "mytam2", "mytam2794", "ngochuyen",
  "ngochuyennew", "ngocngan3701", "phuongtrang", "taian2", "taian4", "thanhphuong2",
  "thientam", "tranthanh3870", "vietthao3886", "yannew",
];
const CUSTOM_PIPER_VOICES_BACKEND_URL = "https://aivideostudioaibackend.onrender.com";

// Production Piper voices: the small set of Piper voices the web build
// (Render) actually installs and serves — the two voices the owner picked
// for creating voices from the web/phone: "ngochuyen" (Piper - Ngoc Huyen,
// female) and "adam1" (Piper - Adam, male). Piper is CPU-light (built for
// embedded devices), so these are safe on Render's free 512MB tier —
// unlike VieNeu/Supertonic, which stay desktop-only. Keep this list short:
// re-check Render memory headroom before growing it.
const PRODUCTION_PIPER_VOICES = ["ngochuyen", "adam1"];

// The desktop .exe does all rendering and the heavy TTS (VieNeu/Supertonic,
// the full Piper pack) — the server skips that whole setup. It used to skip
// this script entirely up front, because unconditionally building the
// edge-tts venv first once hit process.exit(1) on a build image with no
// Python and failed the whole "npm ci" deploy. The server branch below now
// does ONLY the production-Piper setup (create the shared venv if missing,
// pip-install piper-tts, download the PRODUCTION_PIPER_VOICES models) and
// is fully fail-soft: any failure is logged and the script still exits 0,
// so a voice problem can never break a deploy again.
if (process.env.RENDER || process.env.VERCEL || process.env.APP_ENV === "production") {
  try {
    if (!existsSync(pythonBin)) {
      const python = findPython();
      if (!python) {
        console.log("No system Python found — production Piper voices unavailable on this server.");
      } else if (!run(python.command, [...python.prefixArgs, "-m", "venv", venvDir])) {
        console.error("Failed to create the Python venv — production Piper voices unavailable.");
      }
    }
    if (existsSync(pythonBin)) {
      installPiperVoices();
      await downloadCustomPiperVoices();
    }
  } catch (error) {
    console.error("Production Piper setup failed — deploy continues without it:", error);
  }
  process.exit(0);
}

function quoteIfNeeded(value) {
  return typeof value === "string" && value.includes(" ") && !value.startsWith('"') ? `"${value}"` : value;
}

function run(command, args, options = {}) {
  // shell:true on Windows joins the command + args with plain spaces without
  // quoting them — any piece containing a space (e.g. an install path like
  // "Program Files" or "AI Video Studio") silently gets split into two
  // tokens by cmd.exe. Quote both the command itself and every arg.
  const isWin = process.platform === "win32";
  const quotedCommand = isWin ? quoteIfNeeded(command) : command;
  const quotedArgs = isWin ? args.map(quoteIfNeeded) : args;
  const result = spawnSync(quotedCommand, quotedArgs, {
    stdio: "inherit",
    shell: isWin,
    ...options,
  });
  return result.status === 0;
}

function findPython() {
  const candidates =
    process.platform === "win32"
      ? [
          ["py", ["-3"]],
          ["python", []],
          ["python3", []],
        ]
      : [
          ["python3", []],
          ["python", []],
        ];

  for (const [command, prefixArgs] of candidates) {
    const ok = spawnSync(command, [...prefixArgs, "--version"], {
      stdio: "ignore",
      shell: process.platform === "win32",
    }).status === 0;
    if (ok) return { command, prefixArgs };
  }

  return null;
}

function installPiperVoices() {
  // Piper is mostly a desktop-app-only feature (local CPU voices for the
  // installed .exe) — running the full setup during a Render deploy added
  // real risk: pip-installing piper-tts plus downloading 3 voice models
  // (15-90MB each, from Hugging Face) inside the production build step,
  // which can slow down or outright break a deploy that previously had no
  // such network dependency. Skip that part in that environment; the
  // desktop build's own first-run setup handles it. We still need
  // piper-tts itself installed on the server when PRODUCTION_PIPER_VOICES
  // is non-empty (the default voice depends on it) — see downloadCustomPiperVoices.
  if (process.env.RENDER || process.env.VERCEL || process.env.APP_ENV === "production") {
    if (PRODUCTION_PIPER_VOICES.length === 0) {
      console.log("Skipping Piper voice setup (server/production environment — desktop-only feature).");
      return;
    }
    console.log(`Server environment: installing piper-tts for production-enabled voice(s): ${PRODUCTION_PIPER_VOICES.join(", ")}`);
    if (!run(pythonBin, ["-m", "pip", "install", "piper-tts"])) {
      console.error("Failed to install piper-tts — the default voice will fall back to Edge TTS.");
    }
    return;
  }
  console.log("Ensuring piper-tts is installed");
  if (!run(pythonBin, ["-m", "pip", "install", "piper-tts"])) {
    console.error("Failed to install piper-tts — local Vietnamese voices will be unavailable.");
    return;
  }
  for (const voice of PIPER_VOICES) {
    const modelPath = join(piperVoicesDir, `${voice}.onnx`);
    if (existsSync(modelPath)) {
      console.log(`Piper voice already downloaded: ${voice}`);
      continue;
    }
    console.log(`Downloading Piper voice: ${voice}`);
    if (!run(pythonBin, ["-m", "piper.download_voices", "--download-dir", piperVoicesDir, voice])) {
      console.error(`Failed to download Piper voice "${voice}" — it will be unavailable.`);
    }
  }
}

async function downloadCustomPiperVoices() {
  // Same server-only skip as installPiperVoices() — desktop-only feature,
  // except for PRODUCTION_PIPER_VOICES which the web build also needs.
  const isServerEnv = process.env.RENDER || process.env.VERCEL || process.env.APP_ENV === "production";
  const voicesToDownload = isServerEnv ? PRODUCTION_PIPER_VOICES : CUSTOM_PIPER_VOICES;
  if (isServerEnv && voicesToDownload.length === 0) {
    console.log("Skipping custom Piper voice pack (server/production environment — desktop-only feature).");
    return;
  }
  // A fresh server has no .piper-voices dir yet (on desktop the standard
  // voice downloads create it first) — without this, writeFile fails with
  // ENOENT and every production voice silently stays unavailable.
  await mkdir(piperVoicesDir, { recursive: true });
  for (const voice of voicesToDownload) {
    const modelPath = join(piperVoicesDir, `${voice}.onnx`);
    const configPath = join(piperVoicesDir, `${voice}.onnx.json`);
    if (existsSync(modelPath) && existsSync(configPath)) {
      console.log(`Custom Piper voice already downloaded: ${voice}`);
      continue;
    }
    console.log(`Downloading custom Piper voice: ${voice}`);
    try {
      for (const [file, dest] of [[`${voice}.onnx`, modelPath], [`${voice}.onnx.json`, configPath]]) {
        const resp = await fetch(`${CUSTOM_PIPER_VOICES_BACKEND_URL}/api/voices/piper-asset?file=${encodeURIComponent(file)}`);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        await writeFile(dest, Buffer.from(await resp.arrayBuffer()));
      }
    } catch (error) {
      console.error(`Failed to download custom Piper voice "${voice}" — it will be unavailable. (${error instanceof Error ? error.message : error})`);
    }
  }
}

function installSupertonic() {
  // Same reasoning as installPiperVoices() — desktop-only, skip on the server.
  if (process.env.RENDER || process.env.VERCEL || process.env.APP_ENV === "production") {
    console.log("Skipping Supertonic voice setup (server/production environment — desktop-only feature).");
    return;
  }
  console.log("Ensuring supertonic is installed");
  if (!run(pythonBin, ["-m", "pip", "install", "supertonic"])) {
    console.error("Failed to install supertonic — those local voices will be unavailable.");
    return;
  }
  const supertonicDir = join(venvDir, "Lib", "site-packages", "supertonic");
  const cacheMarker = join(process.env.USERPROFILE || process.env.HOME || ".", ".cache", "supertonic3");
  if (existsSync(supertonicDir) && existsSync(cacheMarker)) {
    console.log("Supertonic model already downloaded.");
    return;
  }
  console.log("Downloading Supertonic model (~400MB, first run only)...");
  if (!run(pythonBin, ["-c", "from supertonic import TTS; TTS(auto_download=True)"])) {
    console.error("Failed to download the Supertonic model — it will download lazily on first real use instead.");
  }
}

if (existsSync(edgeTtsBin) && existsSync(pythonBin)) {
  console.log(`edge-tts virtualenv already exists: ${edgeTtsBin}`);
  console.log("Ensuring gTTS fallback is installed");
  if (!run(pythonBin, ["-m", "pip", "install", "gTTS"])) {
    console.error("Failed to install gTTS fallback.");
    process.exit(1);
  }
  installPiperVoices();
  await downloadCustomPiperVoices();
  installSupertonic();
  process.exit(0);
}

const python = findPython();
if (!python) {
  console.error("Python is required to install edge-tts, but no python command was found.");
  process.exit(1);
}

console.log(`Creating edge-tts virtualenv at ${venvDir}`);
if (!run(python.command, [...python.prefixArgs, "-m", "venv", venvDir])) {
  console.error("Failed to create edge-tts virtualenv.");
  process.exit(1);
}

console.log("Installing edge-tts and gTTS into virtualenv");
if (!run(pythonBin, ["-m", "pip", "install", "--upgrade", "pip", "edge-tts", "gTTS"])) {
  console.error("Failed to install edge-tts.");
  process.exit(1);
}

if (!existsSync(edgeTtsBin)) {
  console.error(`edge-tts was installed, but binary was not found at ${edgeTtsBin}`);
  process.exit(1);
}

console.log(`edge-tts installed: ${edgeTtsBin}`);
installPiperVoices();
await downloadCustomPiperVoices();
installSupertonic();
