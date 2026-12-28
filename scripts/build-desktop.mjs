// One-command desktop build: node scripts/build-desktop.mjs
//
// The installer is split in two so a new version doesn't re-package ~1.5GB
// that never changes:
//
//   BASE PACK  desktop/build/base-<id>.7z  (rarely rebuilt, ~1GB+)
//              Electron runtime (the .exe + DLLs, with the app icon baked
//              in), portable node, production node_modules, the VieNeu
//              Python venv and its Hugging Face model cache (the voices).
//              <id> is a fingerprint of exactly those inputs, so it changes
//              only when one of them really changes (npm deps, Electron
//              version, icon, node, venv, voice models) — and then this
//              script rebuilds it automatically. Nothing to remember.
//
//   SETUP.EXE  desktop/dist-installer/AI-Video-Studio-Setup.exe  (a few MB)
//              The app's own code (dist, public, templates, assets, scripts,
//              version.json...) plus the base pack's id + SHA-256. On run it
//              checks the base already installed on that machine:
//                - same id  -> only the code is replaced (seconds)
//                - missing / different id -> it installs the base pack first,
//                  from base-<id>.7z sitting next to Setup.exe if present
//                  (offline / local install), otherwise downloaded from the
//                  GitHub release "base-<id>", hash-verified.
//              So a new machine always ends up with the full, latest app and
//              an existing one only receives what changed.
//
// Flags:  --force-base   rebuild the base pack even if one with the same id exists
//         --keep-base    use the one base pack in desktop/build as it is (hash checked), on a
//                        machine without the venv and node it was made from. Only when npm
//                        deps, Electron, icon, node and voices did not change.
import { createHash } from "node:crypto";
import { createReadStream, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const DESKTOP = join(ROOT, "desktop");
const BUILD = join(DESKTOP, "build");
const OUT = join(DESKTOP, "dist-installer");
const APP_NAME = "AI Video Studio";
const RELEASE_REPO = "khiempham5209-web/aivideostudioAI";
// Bump when the base pack's LAYOUT changes (not its contents — contents are
// fingerprinted automatically), so every machine re-installs it once.
const BASE_FORMAT = 2; // 2: non-solid archive
// GitHub refuses release assets of 2 GiB or more.
const MAX_ASSET_BYTES = 2 * 1024 ** 3 - 50 * 1024 ** 2;

const args = new Set(process.argv.slice(2));
const log = (...a) => console.log(...a);
const step = (t) => log(`\n=== ${t} ===`);

function run(cmd, cmdArgs, opts = {}) {
  execFileSync(cmd, cmdArgs, { stdio: "inherit", shell: false, ...opts });
}

function findTool(candidates, name) {
  for (const c of candidates) if (c && existsSync(c)) return c;
  throw new Error(`${name} not found (looked in: ${candidates.filter(Boolean).join(", ")})`);
}

const SEVEN_ZIP = () =>
  findTool(["C:\\Program Files\\7-Zip\\7z.exe", "C:\\Program Files (x86)\\7-Zip\\7z.exe"], "7-Zip (7z.exe)");
const ISCC = () =>
  findTool(
    [
      process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Programs", "Inno Setup 6", "ISCC.exe"),
      "C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe",
      "C:\\Program Files\\Inno Setup 6\\ISCC.exe",
    ],
    "Inno Setup 6 (ISCC.exe) — install with: winget install JRSoftware.InnoSetup",
  );

// Python bytecode caches appear whenever the venv is used on this dev
// machine; they're regenerated on demand, so they must not change the
// fingerprint and aren't shipped.
const IGNORED = (name) => name === "__pycache__" || name.endsWith(".pyc");

function listFiles(dir, base = dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) listFiles(full, base, out);
    else if (entry.isFile()) out.push(`${relative(base, full).replaceAll("\\", "/")}\t${statSync(full).size}`);
  }
  return out;
}

const sha256OfBuffer = (buf) => createHash("sha256").update(buf).digest("hex");

function sha256OfFile(path) {
  return new Promise((res, rej) => {
    const h = createHash("sha256");
    createReadStream(path)
      .on("data", (d) => h.update(d))
      .on("end", () => res(h.digest("hex")))
      .on("error", rej);
  });
}

function electronVersion() {
  return JSON.parse(readFileSync(join(ROOT, "node_modules", "electron", "package.json"), "utf8")).version;
}

function computeBaseId() {
  const lock = JSON.parse(readFileSync(join(ROOT, "package-lock.json"), "utf8"));
  // Only what `npm ci --omit=dev` installs: the root's runtime dependencies
  // and every non-dev package entry. A devDependency bump (vitest, tsx...)
  // must not force a 1GB re-download on every machine.
  const prodPackages = Object.entries(lock.packages ?? {})
    .filter(([key, p]) => key === "" || !p.dev)
    .map(([key, p]) => (key === "" ? `root ${JSON.stringify(p.dependencies ?? {})}` : `${key}@${p.version}#${p.integrity ?? ""}`))
    .sort();
  const parts = [
    `format ${BASE_FORMAT}`,
    `electron ${electronVersion()}`,
    `icon ${sha256OfBuffer(readFileSync(join(DESKTOP, "icon.ico")))}`,
    `node ${sha256OfBuffer(readFileSync(join(DESKTOP, "node", "node.exe")))}`,
    `ffmpeg ${statSync(join(ROOT, "node_modules", "ffmpeg-static", "ffmpeg.exe")).size}`,
    ...prodPackages,
    ...listFiles(join(ROOT, ".vieneu-venv")).sort().map((l) => `venv ${l}`),
    ...listFiles(join(ROOT, "hf-cache")).sort().map((l) => `hf ${l}`),
  ];
  return sha256OfBuffer(Buffer.from(parts.join("\n"))).slice(0, 12);
}

function copyFiltered(src, dest) {
  cpSync(src, dest, { recursive: true, filter: (s) => !IGNORED(s.split(/[\\/]/).pop()) });
}

async function buildBase(baseId, version) {
  const layout = join(BUILD, "base");
  const appDir = join(layout, "resources", "app");
  rmSync(layout, { recursive: true, force: true });

  step("Base 1/4: Electron runtime (exe + DLLs + icon)");
  // Package a tiny placeholder app: only the runtime around it is kept —
  // the real resources/app comes from Setup.exe's code part.
  const shell = join(BUILD, "shell");
  rmSync(shell, { recursive: true, force: true });
  mkdirSync(shell, { recursive: true });
  writeFileSync(
    join(shell, "package.json"),
    JSON.stringify({ name: "ai-video-studio", productName: APP_NAME, version, main: "electron-main.cjs" }, null, 2),
  );
  cpSync(join(DESKTOP, "electron-main.cjs"), join(shell, "electron-main.cjs"));
  const packOut = join(BUILD, "electron-out");
  rmSync(packOut, { recursive: true, force: true });
  run(
    "npx",
    [
      "--no-install",
      "@electron/packager",
      `"${shell}"`,
      `"${APP_NAME}"`, // shell:true — quote the name, it has spaces
      "--platform=win32",
      "--arch=x64",
      `--electron-version=${electronVersion()}`,
      `--out=${packOut}`,
      "--overwrite",
      "--no-asar",
      `--icon=${join(DESKTOP, "icon.ico")}`,
      `--app-version=${version}`,
      "--prune=false",
    ],
    { cwd: ROOT, shell: true },
  );
  const packed = join(packOut, `${APP_NAME}-win32-x64`);
  renameSync(packed, layout);
  rmSync(join(layout, "resources", "app"), { recursive: true, force: true });
  mkdirSync(appDir, { recursive: true });

  step("Base 2/4: portable node + production node_modules");
  cpSync(join(DESKTOP, "node"), join(appDir, "node"), { recursive: true });
  cpSync(join(ROOT, "package.json"), join(appDir, "package.json"));
  cpSync(join(ROOT, "package-lock.json"), join(appDir, "package-lock.json"));
  run("npm", ["ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: appDir, shell: true });
  // ffmpeg-static downloads its binary in an install script that
  // --ignore-scripts skips — reuse the one already on this machine.
  cpSync(join(ROOT, "node_modules", "ffmpeg-static", "ffmpeg.exe"), join(appDir, "node_modules", "ffmpeg-static", "ffmpeg.exe"));
  // These two belong to the code part (Setup.exe always ships them).
  rmSync(join(appDir, "package.json"));
  rmSync(join(appDir, "package-lock.json"));

  step("Base 3/4: VieNeu venv + voice models (hf-cache)");
  copyFiltered(join(ROOT, ".vieneu-venv"), join(appDir, ".vieneu-venv"));
  copyFiltered(join(ROOT, "hf-cache"), join(appDir, "hf-cache"));

  step("Base 4/4: compressing base pack (7z)");
  const archive = join(BUILD, `base-${baseId}.7z`);
  rmSync(archive, { force: true });
  // -ms=off (non-solid) is essential: Setup extracts the archive file by
  // file, and in a solid archive every file means decoding its whole solid
  // block again from the start — 24k files took hours. Non-solid costs a
  // little size and makes extraction streaming-fast.
  run(SEVEN_ZIP(), ["a", "-t7z", "-mx=5", "-ms=off", "-mmt=on", "-bsp1", archive, ".\\*"], { cwd: layout });
  const size = statSync(archive).size;
  if (size > MAX_ASSET_BYTES) {
    throw new Error(`Base pack is ${(size / 1024 ** 3).toFixed(2)} GB — over GitHub's 2 GB asset limit. Split support needed.`);
  }
  const sha256 = await sha256OfFile(archive);
  writeFileSync(join(BUILD, `base-${baseId}.json`), JSON.stringify({ id: baseId, size, sha256, builtAt: new Date().toISOString() }, null, 2));
  rmSync(layout, { recursive: true, force: true });
  rmSync(shell, { recursive: true, force: true });
  rmSync(packOut, { recursive: true, force: true });
  log(`Base pack ready: ${archive} (${(size / 1024 ** 2).toFixed(0)} MB)`);
}

function stageCode() {
  const code = join(BUILD, "code");
  const appDir = join(code, "resources", "app");
  rmSync(code, { recursive: true, force: true });
  mkdirSync(appDir, { recursive: true });
  const copy = (src, dest) => cpSync(join(ROOT, src), join(appDir, dest ?? src), { recursive: true });
  copy("dist");
  copy("public");
  copy("templates");
  copy("assets");
  copy("desktop/version.json", "desktop/version.json");
  for (const s of ["launch-desktop.mjs", "install-edge-tts.mjs", "supertonic-synth.py", "gtts-fallback.py", "vieneu-synth.py", "voice_serve.py", "scene-acting.py", "scene-drawing.py"]) {
    copy(`scripts/${s}`);
  }
  copy("desktop/hidden-launch.vbs", "hidden-launch.vbs");
  copy("desktop/electron-main.cjs", "electron-main.cjs");
  copy("desktop/icon.ico", "icon.ico");
  copy("package-lock.json");
  // Electron reads "main" from resources/app/package.json — the repo's own
  // "main" (src/cli.ts) is the CLI pipeline, not the desktop window.
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  pkg.main = "electron-main.cjs";
  writeFileSync(join(appDir, "package.json"), JSON.stringify(pkg, null, 2));
  return code;
}

async function main() {
  const versionInfo = JSON.parse(readFileSync(join(DESKTOP, "version.json"), "utf8"));
  const version = versionInfo.version;
  log(`AI Video Studio desktop build — version ${version}`);

  step("Compiling TypeScript (npm run build)");
  run("npm", ["run", "build"], { cwd: ROOT, shell: true });

  step("Fingerprinting the base (npm deps, Electron, icon, node, venv, voices)");
  mkdirSync(BUILD, { recursive: true });
  const kept = args.has("--keep-base") ? readdirSync(BUILD).filter((f) => /^base-[0-9a-f]{12}\.7z$/.test(f)) : [];
  if (args.has("--keep-base") && kept.length !== 1) throw new Error(`--keep-base needs exactly one base pack in ${BUILD}, found ${kept.length}`);
  const baseId = kept.length ? kept[0].slice(5, 17) : computeBaseId();
  const baseArchive = join(BUILD, `base-${baseId}.7z`);
  const baseMetaPath = join(BUILD, `base-${baseId}.json`);
  const haveBase = existsSync(baseArchive) && existsSync(baseMetaPath);
  if (haveBase && !args.has("--force-base")) {
    log(`Base ${baseId} unchanged — reusing ${baseArchive}`);
  } else {
    log(`Base ${baseId} ${haveBase ? "forced rebuild" : "is new"} — building it (only happens when the base really changes)`);
    await buildBase(baseId, version);
  }
  const baseMeta = JSON.parse(readFileSync(baseMetaPath, "utf8"));
  if (kept.length && (await sha256OfFile(baseArchive)) !== baseMeta.sha256) throw new Error("The kept base pack does not match its recorded SHA-256");

  step("Staging app code");
  const codeDir = stageCode();

  step("Compiling Setup.exe (Inno Setup)");
  mkdirSync(OUT, { recursive: true });
  const baseUrl = `https://github.com/${RELEASE_REPO}/releases/download/base-${baseId}/base-${baseId}.7z`;
  run(
    ISCC(),
    [
      `/DMyAppVersion=${version}`,
      `/DBaseId=${baseId}`,
      `/DBaseSha256=${baseMeta.sha256}`,
      `/DBaseSize=${baseMeta.size}`,
      `/DBaseUrl=${baseUrl}`,
      `/DCodeDir=${codeDir}`,
      `/O${OUT}`,
      join(DESKTOP, "installer.iss"),
    ],
    { cwd: DESKTOP },
  );

  // Keep exactly the current base pack next to Setup.exe so this folder is
  // also a complete offline installer (Setup.exe picks it up automatically).
  for (const f of readdirSync(OUT)) {
    if (/^base-.*\.7z$/.test(f) && f !== `base-${baseId}.7z`) rmSync(join(OUT, f));
  }
  const outBase = join(OUT, `base-${baseId}.7z`);
  if (!existsSync(outBase) || statSync(outBase).size !== baseMeta.size) cpSync(baseArchive, outBase);

  const setupPath = join(OUT, "AI-Video-Studio-Setup.exe");
  writeFileSync(
    join(OUT, "release.json"),
    JSON.stringify({ version, setup: "AI-Video-Studio-Setup.exe", setupBytes: statSync(setupPath).size, base: baseMeta, baseTag: `base-${baseId}`, baseUrl }, null, 2),
  );
  step("Done");
  log(`Setup.exe : ${setupPath} (${(statSync(setupPath).size / 1024 ** 2).toFixed(1)} MB)`);
  log(`Base pack : ${outBase} (${(baseMeta.size / 1024 ** 2).toFixed(0)} MB, id ${baseId})`);
  log(`Base URL  : ${baseUrl}`);
}

main().catch((err) => {
  console.error(`\nBUILD FAILED: ${err?.message ?? err}`);
  process.exit(1);
});
