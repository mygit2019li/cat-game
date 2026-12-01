"""cut_firefly_move_loop.py — 把用户提供的荧光虫音效剪成无缝循环

来源：~/Downloads/toshsnon-1_wind-remover-255638.mp3（60s 立体声，已做降噪，电平很低：峰值 0.07 / RMS -37dB，
能量几乎全在 4kHz 以上——一阵持续、均匀的高频振翅气声）。
处理：ffmpeg 解码成 22.05kHz 单声道 → 取 20.0–24.0s 这 4s（整段电平平稳，任何一段都一样）→
结尾 200ms 交叉淡化接到开头 → 归一到峰值 0.5 → assets/sfx/firefly-move.wav。
运行：python3 tools/cut_firefly_move_loop.py [源文件]
"""
import os
import subprocess
import sys
import tempfile
import wave

import numpy as np

SR = 22050
START, DUR, XFADE = 20.0, 4.0, 0.2
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "sfx", "firefly-move.wav")
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser("~/Downloads/toshsnon-1_wind-remover-255638.mp3")

tmp = tempfile.mktemp(suffix=".wav")
subprocess.check_call(["ffmpeg", "-v", "error", "-y", "-ss", str(START), "-t", str(DUR + 0.5), "-i", SRC,
                       "-ac", "1", "-ar", str(SR), tmp])
with wave.open(tmp) as w:
    x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16) / 32768.0
os.remove(tmp)
x = x[: int(DUR * SR)]

n = int(XFADE * SR)
f = np.linspace(0, 1, n)
x[-n:] = x[-n:] * (1 - f) + x[:n] * f
x = x / (np.max(np.abs(x)) + 1e-9) * 0.5

with wave.open(OUT, "wb") as w:
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((np.clip(x, -1, 1) * 32767).astype(np.int16).tobytes())
seam = abs(x[-1] - x[0]) / (np.median(np.abs(np.diff(x))) + 1e-9)
print(f"firefly-move.wav  {DUR}s  rms={np.sqrt(np.mean(x**2)):.3f}  seam/typical={seam:.2f}  {os.path.getsize(OUT)} bytes")
