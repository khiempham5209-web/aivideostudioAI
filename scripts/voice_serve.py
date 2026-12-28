"""Shared loop of the voice scripts: read sentences until the app closes our input.

One JSON line in per sentence ({"text", "voice", "out", "lang"}), one JSON line
back ({"ok": true} or {"error": "..."}). Whatever the engine prints goes to
stderr, so it cannot be taken for an answer.
"""
import json
import os
import sys


def serve(read):
    answers = os.fdopen(os.dup(1), "w", encoding="utf-8", newline="\n")
    os.dup2(2, 1)
    sys.stdout = sys.stderr
    for raw in sys.stdin.buffer:
        if not raw.strip():
            continue
        try:
            line = json.loads(raw.decode("utf-8"))
            read(line["text"], line["voice"], line["out"], line.get("lang") or "vi")
            answer = {"ok": True}
        except Exception as error:
            answer = {"error": f"{type(error).__name__}: {error}"[:500]}
        answers.write(json.dumps(answer) + "\n")
        answers.flush()
