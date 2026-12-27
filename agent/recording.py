"""Builds one recording of a phone call from the audio of each turn."""

import base64
import io
import wave
from array import array


def ulaw(b):
    b = ~b & 0xFF
    t = (((b & 0x0F) << 3) + 0x84) << ((b & 0x70) >> 4)
    return 0x84 - t if b & 0x80 else t - 0x84


def alaw(b):
    b ^= 0x55
    t, segment = (b & 0x0F) << 4, (b & 0x70) >> 4
    t = t + 8 if not segment else (t + 0x108) << (segment - 1)
    return t if b & 0x80 else -t


# Phone lines may use G.711, one byte per sample at 8 kHz.
g711 = {
    "audio/pcmu": [ulaw(b) for b in range(256)],
    "audio/pcma": [alaw(b) for b in range(256)],
}


def samples(audio, kind):
    """24 kHz samples from the base64 audio of one turn."""
    data = base64.b64decode(audio)
    if kind in g711:
        table = g711[kind]
        return array("h", (table[b] for b in data for _ in range(3)))
    return array("h", data[: len(data) // 2 * 2])


def build(clips):
    """A WAV file with each (ms, base64 audio, format) clip at its place in the call."""
    out = array("h")
    for ms, audio, kind in sorted(clips, key=lambda c: c[0]):
        clip, at = samples(audio, kind), max(0, ms) * 24
        out.extend(array("h", bytes(2 * max(0, at + len(clip) - len(out)))))
        there = out[at : at + len(clip)]
        if any(there):  # Both spoke at once.
            clip = array(
                "h", (max(-32768, min(32767, a + b)) for a, b in zip(there, clip))
            )
        out[at : at + len(clip)] = clip
    file = io.BytesIO()
    with wave.open(file, "wb") as w:
        w.setparams((1, 2, 24000, 0, "NONE", ""))
        w.writeframes(out.tobytes())
    return file.getvalue()
