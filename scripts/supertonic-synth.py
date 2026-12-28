import sys
from supertonic import TTS

_tts = None
_styles = {}

def read(text, voice_name, output_path, lang):
    global _tts
    if _tts is None:
        _tts = TTS(auto_download=True)
    if voice_name not in _styles:
        _styles[voice_name] = _tts.get_voice_style(voice_name=voice_name)
    wav, _ = _tts.synthesize(text, voice_style=_styles[voice_name], lang=lang)
    _tts.save_audio(wav, output_path)

def main():
    if sys.argv[1:] == ["--serve"]:
        from voice_serve import serve
        serve(read)
        return
    if len(sys.argv) < 3:
        print("Usage: supertonic-synth.py <voice_name> <output_wav_path>", file=sys.stderr)
        sys.exit(1)
    voice_name = sys.argv[1]
    output_path = sys.argv[2]
    lang = sys.argv[3] if len(sys.argv) > 3 else "vi"
    # sys.stdin.read() decodes using the OS default codepage on Windows
    # (not UTF-8), which mangles Vietnamese text piped in as UTF-8 bytes.
    # Read the raw bytes and decode explicitly instead.
    text = sys.stdin.buffer.read().decode("utf-8")

    read(text, voice_name, output_path, lang)

if __name__ == "__main__":
    main()
