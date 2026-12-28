import sys
from pathlib import Path
from vieneu import Vieneu

_client = None
_heard = {}

# Voices cloned from the user's own recordings. The catalog passes
# "clone:<name>" as the voice name; the reference audio lives at
# assets/voices/<name>.wav (copied into the desktop build with assets/).
CLONE_PREFIX = "clone:"
VOICES_DIR = Path(__file__).resolve().parent.parent / "assets" / "voices"

def get_client():
    global _client
    if _client is None:
        _client = Vieneu()
    return _client

def reference(client, name):
    """What the engine hears in a cloned voice's recording. Kept while the
    script is open, and heard again when the recording is replaced."""
    ref = VOICES_DIR / f"{name}.wav"
    if not ref.is_file():
        raise FileNotFoundError(f"Reference voice not found: {ref}")
    stamp = (ref.stat().st_mtime_ns, ref.stat().st_size)
    if _heard.get(name, (None,))[0] != stamp:
        # denoise=False: the reference is already Demucs-separated; VieNeu's
        # extra denoise pass audibly flattened the timbre in A/B listening.
        speaker, codes = client.encode_reference(str(ref), denoise=False)
        _heard[name] = (stamp, {"speaker_emb": speaker, "codes": codes})
    return _heard[name][1]

def read(text, voice_name, output_path, lang="vi"):
    client = get_client()
    # VieNeu-TTS samples speech tokens autoregressively (temperature=0.8
    # default) — every infer() call is an independent random draw, so two
    # scenes read back to back with the same voice preset can still land on
    # noticeably different prosody/energy ("lạc tone" — reported directly by
    # a real user hearing two adjacent lines sound like different moods).
    # Lowering temperature tightens that per-call variance toward the
    # model's most likely (average) rendering, trading a little expressive
    # range for take-to-take consistency, without touching pronunciation
    # accuracy (that's governed by the reference voice codes, not sampling).
    voice = reference(client, voice_name[len(CLONE_PREFIX):]) if voice_name.startswith(CLONE_PREFIX) else voice_name
    client.save(client.infer(text, voice=voice, temperature=0.5), output_path)

def main():
    if sys.argv[1:] == ["--serve"]:
        from voice_serve import serve
        serve(read)
        return
    if len(sys.argv) < 3:
        print("Usage: vieneu-synth.py <voice_name|clone:name> <output_wav_path>", file=sys.stderr)
        sys.exit(1)
    voice_name = sys.argv[1]
    output_path = sys.argv[2]
    # sys.stdin.read() decodes using the OS default codepage on Windows
    # (not UTF-8), which mangles Vietnamese text piped in as UTF-8 bytes —
    # same fix as supertonic-synth.py. Read raw bytes and decode explicitly.
    text = sys.stdin.buffer.read().decode("utf-8")

    read(text, voice_name, output_path)

if __name__ == "__main__":
    main()
