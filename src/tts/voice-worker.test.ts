import { afterEach, describe, expect, it } from "vitest";
import { VoiceWorker, type VoiceWorkerOptions } from "./voice-worker.js";

// A stand-in engine: answers each line; "die"/"hang" break it the first time only when a flag file is absent.
const ENGINE = `
const fs=require("fs");const rl=require("readline").createInterface({input:process.stdin});
rl.on("line",l=>{const q=JSON.parse(l);
if(q.text==="die-always")process.exit(3);
if(q.text==="die"||q.text==="hang"){if(!fs.existsSync(q.out)){fs.writeFileSync(q.out,"");if(q.text==="die")process.exit(3);return;}fs.unlinkSync(q.out);}
if(q.text==="bad")return console.log(JSON.stringify({error:"no voice"}));
console.log("noise from a library");console.log(JSON.stringify({ok:true}));});rl.on("close",()=>process.exit(0));`;

const open: VoiceWorker[] = [];
const worker = (options: VoiceWorkerOptions = {}) => {
  const w = new VoiceWorker(process.execPath, ["-e", ENGINE, "--"], options);
  open.push(w);
  return w;
};
const line = (text: string) => ({ text, voice: "v", out: `${process.env.TEMP ?? "/tmp"}/voice-worker-${process.pid}-${text}` });
afterEach(() => { for (const w of open.splice(0)) w.close(); });

describe("voice worker", () => {
  it("reads every sentence with one start of the engine", async () => {
    const w = worker();
    await Promise.all(["một", "hai", "ba"].map((t) => w.read(line(t))));
    await w.read(line("bốn"));
    expect(w.starts).toBe(1);
  });
  it("starts again and rereads the sentence when the engine dies or hangs", async () => {
    const w = worker({ timeoutMs: 1500 });
    await w.read(line("die"));
    await w.read(line("hang"));
    await w.read(line("tiếp"));
    expect(w.starts).toBe(3);
  });
  it("gives up on a sentence that kills the engine twice, and goes on with the next", async () => {
    const w = worker();
    const [dead, next] = await Promise.allSettled([w.read(line("die-always")), w.read(line("sau"))]);
    expect(dead.status).toBe("rejected");
    expect(next.status).toBe("fulfilled");
  });
  it("passes on an engine's error without restarting it", async () => {
    const w = worker();
    await expect(w.read(line("bad"))).rejects.toThrow("no voice");
    await w.read(line("sau"));
    expect(w.starts).toBe(1);
  });
  it("closes when idle and opens again when needed", async () => {
    const w = worker({ idleMs: 50 });
    await w.read(line("một"));
    await new Promise((r) => setTimeout(r, 300));
    await w.read(line("hai"));
    expect(w.starts).toBe(2);
  });
  it("reports an engine that cannot be started", async () => {
    await expect(new VoiceWorker("khong-co-lenh-nay", []).read(line("x"))).rejects.toThrow("Bộ đọc giọng");
  });
});
