"""Story pictures drawn on this machine (owner, 2026-12-27).

First one sheet per character, then every scene from those sheets, with FLUX.2
Klein through ComfyUI (the same engine as scene-acting.py). Words are never left
to the generator: it draws blank paper and screens, this script prints them.

Run with ComfyUI's own Python:  python -X utf8 scene-drawing.py <job.json>
job: {comfy, coloured, items: [{id, text, refs: [picture], width, height, size: [w, h], seed, out, labels: [text], mark, people, others: [text]}]}
people = how many must be in the picture; 0 or missing = do not count.
Prints one JSON line per step; {"id", "ok", "why"} ends each item.
"""
import importlib.util, io, json, os, sys, time, urllib.parse, urllib.request
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage

spec = importlib.util.spec_from_file_location("scene_acting", os.path.join(os.path.dirname(os.path.abspath(__file__)), "scene-acting.py"))
engine = importlib.util.module_from_spec(spec)
spec.loader.exec_module(engine)
say, call, URL = engine.say, engine.call, engine.URL

RED = (200, 40, 40)
FONTS = os.path.join(os.environ.get("WINDIR", "C:/Windows"), "Fonts")


def font(name, size):
    return ImageFont.truetype(os.path.join(FONTS, name), size)


def draw(text, refs, w, h, seed):
    n = lambda t, **i: {"class_type": t, "inputs": i}
    g = {
        "1": n("UNETLoader", unet_name="flux-2-klein-4b.safetensors", weight_dtype="default"),
        "2": n("CLIPLoader", clip_name="qwen_3_4b_fp8_mixed.safetensors", type="flux2", device="default"),
        "3": n("VAELoader", vae_name="flux2-vae.safetensors"),
        "4": n("CLIPTextEncode", clip=["2", 0], text=text),
        "5": n("ConditioningZeroOut", conditioning=["4", 0]),
        "10": n("EmptyFlux2LatentImage", width=w, height=h, batch_size=1),
        "11": n("Flux2Scheduler", steps=4, width=w, height=h),
        "12": n("KSamplerSelect", sampler_name="euler"),
        "13": n("RandomNoise", noise_seed=seed),
        "15": n("SamplerCustomAdvanced", noise=["13", 0], guider=["14", 0], sampler=["12", 0], sigmas=["11", 0], latent_image=["10", 0]),
        "16": n("VAEDecode", samples=["15", 0], vae=["3", 0]),
        "17": n("PreviewImage", images=["16", 0]),
    }
    at = ["4", 0]
    for i, name in enumerate(refs):
        g[f"2{i}"] = n("LoadImage", image=name)
        g[f"3{i}"] = n("VAEEncode", pixels=[f"2{i}", 0], vae=["3", 0])
        g[f"4{i}"] = n("ReferenceLatent", conditioning=at, latent=[f"3{i}", 0])
        at = [f"4{i}", 0]
    g["14"] = n("CFGGuider", model=["1", 0], positive=at, negative=["5", 0], cfg=1.0)
    pid = call("/prompt", {"prompt": g})["prompt_id"]
    until = time.time() + 480
    while time.time() < until:
        r = call("/history/" + pid).get(pid)
        if r and r["status"].get("completed"):
            url = URL + "/view?" + urllib.parse.urlencode(r["outputs"]["17"]["images"][0])
            return Image.open(io.BytesIO(urllib.request.urlopen(url, timeout=60).read())).convert("RGB")
        if r and r["status"].get("status_str") == "error":
            raise RuntimeError("Bộ vẽ báo lỗi: " + json.dumps(r["status"]["messages"][-1])[:300])
        time.sleep(0.2)
    raise RuntimeError("Bộ vẽ không trả hình sau 8 phút")


def count_heads(im, seed=1):
    """How many people are in the picture: the generator paints all hair red, then the red spots are counted."""
    small = im.resize((768, round(768 * im.height / im.width / 16) * 16) if im.width >= im.height else (round(768 * im.width / im.height / 16) * 16, 768), Image.LANCZOS)
    marked = draw("Paint the hair of every person solid pure red, one flat red shape per head. Faces, hands, clothes and everything else stay exactly as they are.", [engine.upload(small)], *small.size, seed)
    red = lambda x: (x[..., 0] > 150) & (x[..., 1] < 95) & (x[..., 2] < 95)
    new = red(np.asarray(marked, np.int16)) & ~ndimage.binary_dilation(red(np.asarray(small, np.int16)), iterations=4)
    spots, n = ndimage.label(ndimage.binary_opening(ndimage.binary_closing(np.pad(new, 8), iterations=3), iterations=3)[8:-8, 8:-8])
    sizes = ndimage.sum(new, spots, range(1, n + 1)) if n else np.zeros(0)
    # A head is never a speck beside the others.
    return int((np.asarray(sizes) > max(60, 0.15 * np.max(sizes, initial=0))).sum())


def lighten(im):
    """Black-and-white styles: a brighter paper, every tint gone except the accent. Returns the accent colour too."""
    a = np.asarray(im, np.float32)
    grey, accent = a @ np.float32([0.299, 0.587, 0.114]), (a.max(2) - a.min(2)) > 60
    b = np.repeat((255 * np.clip(grey / 255, 0, 1) ** 0.86)[..., None], 3, 2)
    b[accent] = a[accent]
    colour = tuple(int(v) for v in np.median(a[accent], 0)) if accent.sum() > 200 else RED
    return Image.fromarray(b.clip(0, 255).astype(np.uint8)), colour


def fill(im, size):
    """Exact output size: scaled to cover, the few extra rows cut off."""
    w, h = size
    s = max(w / im.width, h / im.height)
    im = im.resize((max(w, round(im.width * s)), max(h, round(im.height * s))), Image.LANCZOS)
    x, y = (im.width - w) // 2, (im.height - h) // 2
    return im.crop((x, y, x + w, y + h))


def wrap(d, text, f, width):
    lines, line = [], ""
    for word in text.split():
        if line and d.textlength(line + " " + word, font=f) > width:
            lines.append(line)
            line = word
        else:
            line = (line + " " + word).strip()
    return lines + [line]


def quietest(im, w, h, taken):
    """Where a w x h card hides the least drawing: along the top first, then the sides."""
    g = np.asarray(im.convert("L"), np.float32)
    ink = np.abs(np.diff(g, axis=0))[:, :-1] + np.abs(np.diff(g, axis=1))[:-1] + (255 - g[:-1, :-1]) * 0.15
    total = np.pad(ink.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    H, W = ink.shape
    pad, best = round(im.height * 0.035), None
    for y in range(pad, max(pad + 1, round(H * 0.55) - h), max(8, H // 40)):
        for x in range(pad, max(pad + 1, W - w - pad), max(8, W // 48)):
            if any(x < tx + tw + 12 and tx < x + w + 12 and y < ty + th + 12 and ty < y + h + 12 for tx, ty, tw, th in taken):
                continue
            cost = (total[y + h, x + w] - total[y, x + w] - total[y + h, x] + total[y, x]) / (w * h) + 6 * y / H
            if best is None or cost < best[0]:
                best = (cost, x, y)
    return best and best[1:]


def print_labels(im, labels):
    d, taken = ImageDraw.Draw(im), []
    short = min(im.size)
    for text in labels[:3]:
        z = round(short * (0.052 if len(text) < 24 else 0.04 if len(text) < 60 else 0.034))
        f = font("segoeuib.ttf", z)
        lines = wrap(d, text, f, im.width * (0.34 if im.width > im.height else 0.6))
        m = round(z * 0.6)
        w, h = round(max(d.textlength(l, font=f) for l in lines)) + 2 * m, round(len(lines) * z * 1.3) + round(m * 1.4)
        at = quietest(im, w, h, taken)
        if not at:
            continue
        x, y = at
        taken.append((x, y, w, h))
        d.rounded_rectangle((x + 5, y + 6, x + w + 5, y + h + 6), m, fill="#bdbdbd")
        d.rounded_rectangle((x, y, x + w, y + h), m, fill="white", outline="#111", width=max(2, z // 12))
        for i, line in enumerate(lines):
            d.text((x + (w - d.textlength(line, font=f)) / 2, y + m * 0.45 + i * z * 1.3), line, font=f, fill="#111")
    return im


def sign(im, colour):
    r = round(min(im.size) * 0.023)
    x, y = im.width - round(r * 2), im.height - round(r * 2)
    layer = Image.new("RGBA", im.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.ellipse((x - r, y - r, x + r, y + r), outline=(*colour, 150), width=2)
    d.text((x, y - 1), "K", font=font("segoesc.ttf", round(r * 1.1)), fill=(*colour, 170), anchor="mm")
    im.paste(layer, (0, 0), layer)
    return im


def main():
    job = json.load(open(sys.argv[1], encoding="utf8"))
    sent, comfy = {}, None

    def ref(path):
        if path not in sent:
            im = Image.open(path).convert("RGB" if job.get("coloured") else "L").convert("RGB")
            im.thumbnail((768, 768), Image.LANCZOS)
            im = im.resize((max(256, im.width // 16 * 16), max(256, im.height // 16 * 16)))
            sent[path] = engine.upload(im)
        return sent[path]

    try:
        comfy = engine.start_comfy(job["comfy"])
        for it in job["items"]:
            say(id=it["id"], step="đang vẽ")
            why, best, want = "", None, it.get("people") or 0
            for again in (0, 1):
                try:
                    # The generator likes to draw someone twice: count, and draw again with other wording until the number is right.
                    texts = [it["text"], *(it.get("others") or [])]
                    for turn in range(4 if want else 1):
                        im = draw(texts[turn % len(texts)], [ref(p) for p in it.get("refs", [])], it["width"], it["height"], it["seed"] + again * 1000 + turn * 37)
                        heads = count_heads(im) if want else 0
                        say(id=it["id"], turn=turn + 1, heads=heads)
                        if best is None or abs(heads - want) < abs(best[0] - want):
                            best = (heads, im)
                        if heads == want:
                            break
                    im = best[1]
                    im, colour = (im, RED) if job.get("coloured") else lighten(im)
                    im = print_labels(fill(im, it["size"]), it.get("labels") or [])
                    if it.get("mark"):
                        im = sign(im, colour)
                    im.save(it["out"] + ".tmp", "PNG")
                    os.replace(it["out"] + ".tmp", it["out"])
                    say(id=it["id"], ok=True, **({"heads": best[0]} if want else {}))
                    break
                except Exception as e:
                    why = str(e)[:300]
                    time.sleep(2)
            else:
                say(id=it["id"], ok=False, why=why)
    finally:
        if comfy:
            comfy[0].kill()


if __name__ == "__main__":
    main()
