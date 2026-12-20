#!/usr/bin/env python3
"""
arph0nx demo audio generator (zero-budget, project-owned asset).

Generates a short monochrome-appropriate demo loop used ONLY by clearly
labelled local demo catalogue entries when Firestore is empty. The output is
procedurally synthesized here (no third-party audio, no paid APIs, no scraping)
and is licensed as an arph0nx project asset.

Usage:  python3 scripts/generate_demo_audio.py
Output: src/assets/audio/demo_loop.wav  (mono, 22050 Hz, 16-bit PCM)
"""

import math
import os
import struct
import wave

SR = 22050
BPM = 130
BEAT = 60.0 / BPM
BARS = 8
TOTAL_SEC = BEAT * 4 * BARS  # 8 bars ≈ 14.8 s
N = int(SR * TOTAL_SEC)

OUT = os.path.join(os.path.dirname(__file__), "..", "src", "assets", "audio", "demo_loop.wav")


def env(t: float, dur: float, attack: float = 0.005, release: float = 0.08) -> float:
    if t < 0 or t > dur:
        return 0.0
    if t < attack:
        return t / attack
    if t > dur - release:
        return max(0.0, (dur - t) / release)
    return 1.0


def kick(t: float) -> float:
    dur = 0.22
    if t > dur:
        return 0.0
    freq = 120.0 * math.exp(-t * 18.0) + 42.0
    # integrate phase
    phase = 2 * math.pi * (120.0 * (1 - math.exp(-t * 18.0)) / 18.0 + 42.0 * t)
    _ = freq
    return math.sin(phase) * env(t, dur, 0.002, 0.12) * 0.95


def sub(t: float, root: float) -> float:
    # sustained sub bass sine one octave down with slight saw grit
    dur = BEAT * 2
    local = t % dur
    s = math.sin(2 * math.pi * root * local)
    s += 0.25 * math.sin(2 * math.pi * root * 2 * local)
    return s * env(local, dur, 0.02, 0.25) * 0.5


def cowbell(t: float, freq: float) -> float:
    dur = 0.18
    if t > dur:
        return 0.0
    # two detuned squares -> classic cowbell-ish tone
    sq = 0.0
    for f in (freq, freq * 1.483):
        sq += math.sin(2 * math.pi * f * t) > 0 and 1.0 or -1.0
    sq *= 0.5
    # bandpass-ish shaping via simple one-pole
    return sq * env(t, dur, 0.002, 0.10) * 0.28


def hat(t: float, bright: float = 1.0) -> float:
    dur = 0.05
    if t > dur:
        return 0.0
    # cheap noise from xorshift-ish hash
    n = math.sin(t * 7853.1) * math.sin(t * 12345.7) * 43758.5453
    n -= math.floor(n)
    return (n * 2.0 - 1.0) * env(t, dur, 0.001, 0.04) * 0.16 * bright


def pad(t: float) -> float:
    # slow detuned pad chord for atmosphere
    chord = [110.0, 138.59, 164.81, 220.0]  # A minor voicing
    v = 0.0
    for i, f in enumerate(chord):
        det = 1.0 + 0.0025 * math.sin(2 * math.pi * (0.11 + 0.03 * i) * t)
        v += math.sin(2 * math.pi * f * det * t + i)
    return v / len(chord) * 0.16


# 16-step cowbell pattern (1 = hit), dark phonk-ish motif
PATTERN = [1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]
MELODY = [220.0, 0.0, 261.63, 0.0, 196.0, 0.0, 220.0, 174.61]

buf = [0.0] * N

for i in range(N):
    t = i / SR
    beat_pos = t / BEAT
    step = int(beat_pos * 4) % 16
    step_t = (t % (BEAT / 4))

    v = pad(t)

    # kick on every beat
    v += kick(t % BEAT)

    # sub bass root moves every 2 bars
    bar = int(t / (BEAT * 4))
    root = [55.0, 55.0, 49.0, 61.74, 55.0, 55.0, 43.65, 49.0][bar % 8]
    v += sub(t, root)

    # cowbell motif
    if PATTERN[step]:
        freq = MELODY[int(beat_pos) % len(MELODY)] or 220.0
        v += cowbell(step_t, freq)

    # offbeat hats
    if step % 2 == 1:
        v += hat(step_t, bright=0.9)

    # gentle tape hiss
    n = math.sin(t * 99991.0) * math.sin(t * 54321.0) * 43758.5453
    n -= math.floor(n)
    v += (n * 2.0 - 1.0) * 0.02

    # soft clip / tanh-ish limiter
    buf[i] = math.tanh(v * 1.15) * 0.82

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with wave.open(OUT, "wb") as w:
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(SR)
    frames = bytearray()
    for s in buf:
        frames += struct.pack("<h", int(max(-1.0, min(1.0, s)) * 32767))
    w.writeframes(bytes(frames))

print(f"wrote {OUT} ({os.path.getsize(OUT)} bytes, {TOTAL_SEC:.2f}s)")
