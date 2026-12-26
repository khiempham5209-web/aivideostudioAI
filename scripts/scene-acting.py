"""Still picture -> clip where only the characters act (owner, 2026-12-26).

The speaker's mouth follows the voice, listeners keep their lips closed and only
blink, a hand resting on someone can pat twice. Everything else is the picture
itself, pixel for pixel: poses are drawn on enlarged face crops by FLUX.2 Klein
(ComfyUI on this machine) and only the parts that differ are pasted back.

Run with ComfyUI's own Python:  python -X utf8 scene-acting.py <job.json>
job: {comfy, ffmpeg, cache, fps, scenes: [{id, image, voice, voiceStart, duration, out,
      people: [{who, mood, speaks}] left to right, hand?}]}
Prints one JSON line per step; {"id", "ok", "why"} ends each scene.
"""
import ctypes, hashlib, json, os, subprocess, sys, time, urllib.parse, urllib.request, uuid
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as nd

VERSION = "3"
S = 768  # face and hand crops are drawn at this size
px = lambda v: max(1, round(v * S / 1024))
URL = "http://127.0.0.1:8188"
KEEP = (" Keep everything else exactly the same: same person, same age, same head position and size, same hair, same clothes,"
        " same background, same drawing style, same lines, same colours. No text.")


class Skip(Exception):
    """This scene stays a still picture; the message says why."""


def say(**kw):
    print(json.dumps(kw, ensure_ascii=False), flush=True)


# ---------- ComfyUI ----------
def call(path, data=None):
    req = urllib.request.Request(URL + path, data=json.dumps(data).encode() if data is not None else None, headers={"Content-Type": "application/json"})
    return json.loads(urllib.request.urlopen(req, timeout=60).read())


def alive():
    try:
        urllib.request.urlopen(URL + "/queue", timeout=2).read()
        return True
    except OSError:
        return False


def tie_to_me(proc):
    """Windows ends the generator together with this script, even when the script is killed."""
    if os.name != "nt":
        return None
    k = ctypes.windll.kernel32
    k.CreateJobObjectW.restype = ctypes.c_void_p
    k.SetInformationJobObject.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p, ctypes.c_ulong]
    k.AssignProcessToJobObject.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
    job = k.CreateJobObjectW(None, None)
    info = (ctypes.c_byte * 144)()  # JOBOBJECT_EXTENDED_LIMIT_INFORMATION, x64
    ctypes.c_ulong.from_buffer(info, 16).value = 0x2000  # KILL_ON_JOB_CLOSE
    k.SetInformationJobObject(job, 9, info, 144)
    k.AssignProcessToJobObject(job, int(proc._handle))
    return job


def start_comfy(folder):
    if alive():
        return None
    say(step="Đang mở bộ vẽ trên máy")
    proc = subprocess.Popen([os.path.join(folder, "python_embeded", "python.exe"), "-s", "ComfyUI/main.py", "--windows-standalone-build", "--listen", "127.0.0.1",
                             "--port", "8188", "--disable-auto-launch", "--disable-api-nodes"], cwd=folder, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    job = tie_to_me(proc)
    for _ in range(180):
        if alive():
            return proc, job
        if proc.poll() is not None:
            break
        time.sleep(1)
    proc.kill()
    raise RuntimeError("Không mở được bộ vẽ ComfyUI")


def upload(img):
    import io
    buf = io.BytesIO()
    img.convert("RGB").save(buf, "PNG")
    b, name = uuid.uuid4().hex, "canh-" + hashlib.sha1(buf.getvalue()).hexdigest()[:16] + ".png"
    body = (f'--{b}\r\nContent-Disposition: form-data; name="overwrite"\r\n\r\ntrue\r\n--{b}\r\nContent-Disposition: form-data; name="type"\r\n\r\ntemp\r\n--{b}\r\n'
            f'Content-Disposition: form-data; name="image"; filename="{name}"\r\nContent-Type: image/png\r\n\r\n').encode() + buf.getvalue() + f"\r\n--{b}--\r\n".encode()
    req = urllib.request.Request(URL + "/upload/image", data=body, headers={"Content-Type": "multipart/form-data; boundary=" + b})
    return json.loads(urllib.request.urlopen(req, timeout=60).read())["name"] + " [temp]"


def edit(img, text, seed=77):
    """One picture with one small change, same size as the input."""
    w, h = img.size
    n = lambda t, **i: {"class_type": t, "inputs": i}
    g = {
        "1": n("UNETLoader", unet_name="flux-2-klein-4b.safetensors", weight_dtype="default"),
        "2": n("CLIPLoader", clip_name="qwen_3_4b_fp8_mixed.safetensors", type="flux2", device="default"),
        "3": n("VAELoader", vae_name="flux2-vae.safetensors"),
        "4": n("CLIPTextEncode", clip=["2", 0], text="Edit image 1. " + text + KEEP),
        "5": n("ConditioningZeroOut", conditioning=["4", 0]),
        "6": n("LoadImage", image=upload(img)),
        "7": n("VAEEncode", pixels=["6", 0], vae=["3", 0]),
        "8": n("ReferenceLatent", conditioning=["4", 0], latent=["7", 0]),
        "9": n("CFGGuider", model=["1", 0], positive=["8", 0], negative=["5", 0], cfg=1.0),
        "10": n("EmptyFlux2LatentImage", width=w, height=h, batch_size=1),
        "11": n("Flux2Scheduler", steps=4, width=w, height=h),
        "12": n("KSamplerSelect", sampler_name="euler"),
        "13": n("RandomNoise", noise_seed=seed),
        "14": n("SamplerCustomAdvanced", noise=["13", 0], guider=["9", 0], sampler=["12", 0], sigmas=["11", 0], latent_image=["10", 0]),
        "15": n("VAEDecode", samples=["14", 0], vae=["3", 0]),
        "16": n("PreviewImage", images=["15", 0]),
    }
    pid = call("/prompt", {"prompt": g})["prompt_id"]
    until = time.time() + 480
    while time.time() < until:
        r = call("/history/" + pid).get(pid)
        if r and r["status"].get("completed"):
            url = URL + "/view?" + urllib.parse.urlencode(r["outputs"]["16"]["images"][0])
            import io
            return Image.open(io.BytesIO(urllib.request.urlopen(url, timeout=60).read())).convert("RGB")
        if r and r["status"].get("status_str") == "error":
            raise RuntimeError("Bộ vẽ báo lỗi: " + json.dumps(r["status"]["messages"][-1])[:300])
        time.sleep(0.2)
    raise RuntimeError("Bộ vẽ không trả hình sau 8 phút")


# ---------- finding and drawing ----------
arr = lambda im: np.asarray(im, float)


def red_mask(marked, before, n_open=3):
    """What the generator painted red. Things that were red already do not count."""
    a, b = arr(marked), arr(before)
    red = lambda x: x[..., 0] - x[..., 1:].max(2)
    return nd.binary_opening((a[..., 0] > 130) & (red(a) > 100) & (red(a) - red(b) > 60), iterations=n_open)


def fit16(im, area=1_330_000):
    s = min(1.0, (area / (im.size[0] * im.size[1])) ** 0.5)
    return im.resize((max(256, round(im.size[0] * s / 16) * 16), max(256, round(im.size[1] * s / 16) * 16)), Image.LANCZOS)


def square(box, scale, size):
    x0, y0, x1, y1 = box
    side = int(min(max(x1 - x0, y1 - y0) * scale, *size))
    return [int(np.clip((x0 + x1 - side) / 2, 0, size[0] - side)), int(np.clip((y0 + y1 - side) / 2, 0, size[1] - side)), side]


def drift(a, b, inside):
    """How far a drawing moved outside the part it was asked to change."""
    d = np.abs(nd.gaussian_filter(arr(a.convert("L")), 3) - nd.gaussian_filter(arr(b.convert("L")), 3))
    return float(d[~inside].mean())


def steady_edit(img, text, inside, check=None):
    """Try again with other seeds when the picture moved or the change is missing."""
    best = None
    for seed in (77, 5, 21):
        e = edit(img, text, seed)
        d = drift(e, img, inside)
        ok = d < 7 and (check is None or check(e))
        if best is None or (ok, -d) > best[0]:
            best = ((ok, -d), e)
        if ok:
            break
    return best[1], best[0][0]


def draw_poses(sc, folder):
    img = Image.open(sc["image"]).convert("RGB")
    W, H = img.size
    small = fit16(img)
    people = sc["people"]
    P = lambda n: os.path.join(folder, n + ".png")
    boxes = None
    for seed in (77, 5):
        marked = edit(small, "Paint the whole face of every person solid pure red, a flat red shape covering each face from forehead to chin.", seed)
        m = red_mask(marked, small)
        lb, n = nd.label(m)
        if not n:
            continue
        size = nd.sum(m, lb, range(1, n + 1))
        pick = [i + 1 for i in np.argsort(size)[::-1][: len(people)] if size[i] > size.max() * 0.08]
        if len(pick) == len(people):
            boxes = sorted(pick, key=lambda i: nd.center_of_mass(lb == i)[1])
            break
    if not boxes:
        raise Skip("không thấy đủ mặt nhân vật trong tranh")
    out = []
    for k, (i, who) in enumerate(zip(boxes, people)):
        face = nd.binary_fill_holes(lb == i)
        face = arr(Image.fromarray((face * 255).astype("uint8")).resize((W, H), Image.BILINEAR)) > 128
        ys, xs = np.where(face)
        if np.ptp(ys) < max(56, 0.055 * min(W, H)):
            raise Skip("mặt nhân vật quá nhỏ để cử động")
        x, y, side = square((xs.min(), ys.min(), xs.max(), ys.max()), 1.9, (W, H))
        crop = img.crop((x, y, x + side, y + side)).resize((S, S), Image.LANCZOS)
        fm = Image.fromarray((face[y:y + side, x:x + side] * 255).astype("uint8")).resize((S, S))
        inside = nd.binary_dilation(arr(fm) > 128, iterations=px(30))
        name, mood = who["who"], who["mood"]
        # The strict wording keeps a listener silent but makes a warm speaker look stern.
        rest, ok = steady_edit(crop, f"Change only the facial expression of {name}: {mood}, lips closed together, no teeth visible, eyes open." if who.get("speaks")
                               else f"Change only the mouth and the expression of {name}: mouth fully shut, upper and lower lip touching, silent, no teeth. The eyes, eyebrows and lips show the mood: {mood}. Eyes open.", inside)
        if not ok:
            raise Skip("vẽ nét mặt bị lệch khỏi tranh gốc")
        # A new mood moves a real face by 5 to 10; a face drawn on the back of a head by over 20.
        if drift(rest, crop, arr(fm) <= 128) > 15:
            raise Skip("nhân vật quay lưng hoặc bị che mặt")
        fm.save(P(f"{k}-face")); rest.save(P(f"{k}-rest"))
        poses = {"blink": (f"Change only the eyes of {name}: eyelids closed, in the middle of a blink. The mouth and the mood stay the same.", "eyes")}
        if who.get("speaks"):
            poses["half"] = (f"Change only the mouth of {name}: mouth half open in the middle of a word, a small dark gap between the lips, mood stays {mood}. The eyes stay open.", "mouth")
            poses["open"] = (f"Change only the mouth of {name}: mouth open as if saying the vowel 'ah', mood stays {mood}. The eyes stay open.", "mouth")
        have, eyes = {}, None
        for p, (text, part) in poses.items():
            e, ok = steady_edit(rest, text, inside, lambda im, part=part: change_mask(im, rest, fm, part, eyes) is not None)
            if ok:
                e.save(P(f"{k}-{p}")); have[p] = part
                if p == "blink":
                    eyes = eye_line(e, rest, fm)
        if who.get("speaks") and "open" not in have:
            raise Skip("không vẽ được miệng nói")
        out.append({"box": [x, y, side], "speaks": bool(who.get("speaks")), "poses": have})
        say(id=sc["id"], step=f"vẽ xong nét mặt {k + 1}/{len(people)}")
    hand = None
    if sc.get("hand"):
        try:
            hand = draw_hand(sc, img, out, P)
        except Skip as e:
            say(id=sc["id"], note=str(e))
    json.dump({"people": out, "hand": hand}, open(os.path.join(folder, "poses.json"), "w"))


def eye_line(blink, rest, face):
    """Lowest row of the eyes, or None. The painted face can include the neck, so its height alone does not say where the mouth is."""
    m = change_mask(blink, rest, face, "eyes")
    return None if m is None else int(np.where(m.any(1))[0][-1])


def change_mask(pose, rest, face, part, eyes=None):
    """The part of the face that differs, at S px; None when nothing did."""
    f = arr(face.convert("L")) > 128
    ys = np.where(f.any(1))[0]
    top, tall = ys[0], np.ptp(ys)
    row = np.arange(S)[:, None]
    room = nd.binary_dilation(f, iterations=px(22)) & ((row < top + 0.60 * tall) if part == "eyes" else (row > (top + 0.45 * tall if eyes is None else eyes + 0.06 * tall)))
    diff = nd.gaussian_filter(np.abs(arr(pose) - arr(rest)).mean(2), 7 * S / 1024)
    hit = (diff > (14 if part == "eyes" else 8)) & room
    lb, n = nd.label(nd.binary_dilation(hit, iterations=px(12)))
    if not n:
        return None
    s = nd.sum(diff * hit, lb, range(1, n + 1))
    if s.max() < 4 * (tall / 10) ** 2:
        return None
    hit = np.isin(lb, 1 + np.where(s > s.max() * (0.12 if part == "eyes" else 0.25))[0])
    return nd.binary_fill_holes(nd.binary_dilation(hit, iterations=px(6))) & room


def draw_hand(sc, img, people, P):
    W, H = img.size
    small = fit16(img)
    text = f"Paint {sc['hand']} solid pure red, a flat red shape with exactly the same outline, from the fingertips to the wrist."
    m = red_mask(edit(small, text), small, 2)
    lb, n = nd.label(m)
    fs = min(p["box"][2] for p in people) * small.size[0] / W
    size = nd.sum(m, lb, range(1, n + 1)) if n else []
    ok = [i for i in range(n) if 0.002 * fs * fs < size[i] < 0.25 * fs * fs]
    if not ok:
        raise Skip("không tách được bàn tay, tay giữ yên")
    heads = np.array([[p["box"][0] + p["box"][2] / 2, p["box"][1] + p["box"][2] / 2] for p in people])
    other = heads[[not p["speaks"] for p in people]] if len(people) > 1 and not all(p["speaks"] for p in people) else heads
    r = W / small.size[0]
    mid = [np.array(nd.center_of_mass(lb == i + 1))[::-1] * r for i in ok]
    i = ok[int(np.argmin([np.hypot(*(other - c).T).min() for c in mid]))]
    ys, xs = np.where(lb == i + 1)
    x, y, side = square((xs.min() * r, ys.min() * r, xs.max() * r, ys.max() * r), 3.2, (W, H))
    crop = img.crop((x, y, x + side, y + side)).resize((S, S), Image.LANCZOS)
    first = arr(Image.fromarray(((lb == i + 1) * 255).astype("uint8")).resize((W, H)).crop((x, y, x + side, y + side)).resize((S, S))) > 128
    m = red_mask(edit(crop, text), crop, 2)
    lb, n = nd.label(m)
    if not n:
        raise Skip("không tách được bàn tay, tay giữ yên")
    j = 1 + int(np.argmax(nd.sum(first, lb, range(1, n + 1))))
    m = nd.binary_fill_holes(nd.binary_dilation(lb == j, iterations=px(4)))
    if (m & first).sum() / max(1, (m | first).sum()) < 0.45:
        raise Skip("hai lần tìm bàn tay không khớp, tay giữ yên")
    near = nd.binary_dilation(m, iterations=px(260))
    bare, ok = steady_edit(crop, f"Remove {sc['hand'].split(' on ')[0]} and the forearm completely. Where the hand was, draw the clothing it covered; where the forearm was, draw the background.", near)
    if not ok:
        raise Skip("không vẽ được phần sau bàn tay, tay giữ yên")
    yy, xx = np.where(m)
    q = (other[np.argmin(np.hypot(*(other - [x + side / 2, y + side / 2]).T))] - [x, y]) * S / side
    far = np.argsort(np.hypot(xx - q[0], yy - q[1]))[-max(20, len(xx) // 25):]
    pivot = [float(xx[far].mean()), float(yy[far].mean())]
    Image.fromarray((m * 255).astype("uint8")).filter(ImageFilter.GaussianBlur(1.5)).save(P("hand-mask"))
    bare.save(P("hand-bare"))
    say(id=sc["id"], step="tách xong bàn tay")
    return {"box": [x, y, side], "pivot": pivot, "turn": 1 if xx.mean() > pivot[0] else -1}


# ---------- timing ----------
def loudness(ffmpeg, path, frames, fps):
    raw = subprocess.run([ffmpeg, "-v", "error", "-i", path, "-ac", "1", "-ar", "12000", "-af", "highpass=f=150,lowpass=f=3500", "-f", "s16le", "-"],
                         capture_output=True, check=True).stdout
    a = np.frombuffer(raw[: len(raw) // 2 * 2], np.int16) / 32768
    n = 12000 // fps
    k = min(frames, len(a) // n)
    v = np.zeros(frames)
    if k:
        v[:k] = np.sqrt((a[: k * n].reshape(k, n) ** 2).mean(1))
    return v


def mouth_track(v, fps):
    """0 closed, 1 half, 2 open for every frame. Silence is always closed; no shape is shorter than about 1/15 s."""
    if not (v > 0).any():
        return [0] * len(v)
    e = nd.gaussian_filter1d(v / max(np.percentile(v[v > 0], 90), 1e-6), 0.7)
    around = nd.gaussian_filter1d(e, fps / 5)
    talking = nd.binary_closing(np.pad(e > 0.13, 4), iterations=2)[4:-4]
    want = np.where(~talking, 0, np.where(e > np.maximum(0.42, around * 1.05), 2, np.where(e > np.maximum(0.16, around * 0.62), 1, 0)))
    hold = max(2, round(fps / 12))
    out, kept = [0], 99
    for x in want[1:]:
        if x != out[-1] and kept >= hold:
            out.append(int(x)); kept = 1
        else:
            out.append(out[-1]); kept += 1
    return out


def blink_frames(n, fps, seed):
    rng = np.random.default_rng(seed)
    t, s, long = int(fps * rng.uniform(0.7, 2)), set(), max(3, round(fps / 6))
    while t < n - long:
        s.update(range(t, t + long))
        t += int(fps * rng.uniform(2.6, 4.6))
    return s


def pat_angle(t, start, fps):
    up, down = fps / 3, fps / 5
    for a in (start, start + fps * 0.58):
        if a <= t < a + up:
            return 13 * float(np.sin((t - a) / up * np.pi / 2))
        if a + up <= t < a + up + down:
            return 13 * float(1 - ((t - a - up) / down) ** 2)
    return 0.0


# ---------- putting it together ----------
class Stage:
    def __init__(self, image, folder):
        self.base = arr(Image.open(image).convert("RGB")).copy()
        J = json.load(open(os.path.join(folder, "poses.json")))
        op = lambda n: Image.open(os.path.join(folder, n + ".png"))
        self.people = []
        for k, p in enumerate(J["people"]):
            x, y, side = p["box"]
            at = np.s_[y:y + side, x:x + side]
            small = lambda im: arr(im.resize((side, side), Image.LANCZOS))
            soft = lambda m, s: nd.gaussian_filter(arr(Image.fromarray((m * 255).astype("uint8")).resize((side, side), Image.BOX)) / 255, s)[..., None]
            face, rest = op(f"{k}-face"), op(f"{k}-rest").convert("RGB")
            m = soft(nd.binary_dilation(arr(face) > 128, iterations=px(22)), 2)
            self.base[at] = self.base[at] * (1 - m) + small(rest) * m
            poses, eyes = {}, eye_line(op(f"{k}-blink").convert("RGB"), rest, face) if "blink" in p["poses"] else None
            for q, part in p["poses"].items():
                e = op(f"{k}-{q}").convert("RGB")
                c = change_mask(e, rest, face, part, eyes)
                if c is not None:
                    poses[q] = (small(e), soft(c, 1.6), float((np.abs(arr(e) - arr(rest)).mean(2) * c).sum()))
            if "half" in poses and "open" in poses and poses["half"][2] > poses["open"][2]:
                poses["half"], poses["open"] = poses["open"], poses["half"]  # the wider one is "open"
            self.people.append((at, p["speaks"], poses))
        self.hand = J["hand"]
        if self.hand:
            x, y, side = self.hand["box"]
            self.crop = Image.fromarray(self.base[y:y + side, x:x + side].clip(0, 255).astype("uint8")).resize((S, S), Image.LANCZOS)
            self.mask, self.bare = op("hand-mask").convert("L"), op("hand-bare").convert("RGB").resize((S, S))
            self.gone = arr(self.mask.filter(ImageFilter.MaxFilter(px(12) * 2 + 1)).filter(ImageFilter.GaussianBlur(5)))[..., None] / 255

    def frame(self, mouth, blinking, angle=0.0):
        f = self.base.copy()
        for k, (at, speaks, poses) in enumerate(self.people):
            for q in (["", "half", "open"][mouth] if speaks else "", "blink" if k in blinking else ""):
                if q in ("half",) and q not in poses:
                    q = ""
                if q in poses:
                    e, m, _ = poses[q]
                    f[at] = f[at] * (1 - m) + e * m
        if self.hand and angle > 0.15:
            x, y, side = self.hand["box"]
            c, turn = tuple(self.hand["pivot"]), angle * self.hand["turn"]
            b = arr(self.crop) * (1 - self.gone) + arr(self.bare) * self.gone
            h = arr(self.crop.rotate(turn, Image.BICUBIC, center=c, fillcolor=(255, 255, 255)))
            k = arr(self.mask.rotate(turn, Image.BICUBIC, center=c))[..., None] / 255
            b = Image.fromarray((b * (1 - k) + h * k).clip(0, 255).astype("uint8")).resize((side, side), Image.LANCZOS)
            w = Image.fromarray((np.maximum(self.gone, k)[..., 0] * 255).astype("uint8")).filter(ImageFilter.MaxFilter(9)).resize((side, side), Image.LANCZOS)
            w = arr(w)[..., None] / 255
            at = np.s_[y:y + side, x:x + side]
            f[at] = f[at] * (1 - w) + arr(b) * w
        return f.clip(0, 255).round().astype("uint8")


def build_clip(job, sc, folder):
    st = Stage(sc["image"], folder)
    fps = int(job.get("fps", 30))
    n = max(1, round(sc["duration"] * fps))
    v = np.zeros(n)
    if sc.get("voice") and any(p[1] for p in st.people):
        lead = round(sc.get("voiceStart", 0) * fps)
        v[lead:] = loudness(job["ffmpeg"], sc["voice"], n, fps)[: max(0, n - lead)]
    mouth = mouth_track(v, fps)
    seed = int(hashlib.sha1(str(sc["id"]).encode()).hexdigest()[:8], 16)
    blinks = [blink_frames(n, fps, seed + 17 * k) for k in range(len(st.people))]
    pat = next((i for i, x in enumerate(mouth) if x), round(fps * 0.5)) + round(fps * 0.4)
    H, W = st.base.shape[:2]
    W2, H2 = W // 2 * 2, H // 2 * 2
    p = subprocess.Popen([job["ffmpeg"], "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W2}x{H2}", "-r", str(fps), "-i", "-",
                          "-c:v", "libx264", "-preset", "fast", "-crf", "14", "-pix_fmt", "yuv420p", sc["out"]], stdin=subprocess.PIPE)
    seen = {}
    for t in range(n):
        a = pat_angle(t, pat, fps) if st.hand else 0.0
        key = (mouth[t], tuple(k for k, b in enumerate(blinks) if t in b), round(a, 1))
        if key not in seen:
            seen[key] = st.frame(key[0], key[1], a)[:H2, :W2].tobytes()
        p.stdin.write(seen[key])
    p.stdin.close()
    if p.wait():
        raise RuntimeError("ffmpeg không ghi được clip")


def main():
    job = json.load(open(sys.argv[1], encoding="utf8"))
    comfy = None
    try:
        for sc in job["scenes"]:
            try:
                spec = json.dumps([VERSION, sc["people"], sc.get("hand") or ""], sort_keys=True).encode()
                folder = os.path.join(job["cache"], hashlib.sha1(open(sc["image"], "rb").read() + spec).hexdigest()[:20])
                if not os.path.exists(os.path.join(folder, "poses.json")):
                    os.makedirs(folder, exist_ok=True)
                    comfy = comfy or start_comfy(job["comfy"])
                    say(id=sc["id"], step="đang vẽ cử động")
                    draw_poses(sc, folder)
                build_clip(job, sc, folder)
                say(id=sc["id"], ok=True)
            except Exception as e:  # one bad scene never stops the video
                say(id=sc["id"], ok=False, why=str(e)[:300])
    finally:
        if comfy:
            comfy[0].kill()


if __name__ == "__main__":
    main()
