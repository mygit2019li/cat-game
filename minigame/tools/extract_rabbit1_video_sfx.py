"""extract_rabbit1_video_sfx.py — 从 兔子1.mp4 音轨提取荧光兔子的两段实录音效

用法：
  python3 tools/extract_rabbit1_video_sfx.py "/path/to/兔子1.mp4"

视频音轨结构（实测，50ms RMS 包络）：
  · 0.16–1.78s：玩具跑动的节奏沙沙声，约 3Hz（每 0.33s 一下"咔哒"），停下即静音
                → 跑动循环（rabbit1-run.wav，取 5 个完整节拍便于无缝循环）
  · 8.92–9.75s：点中瞬间的短促"啪" + 轻微铃音衰减 → 命中（rabbit1-hit.wav）

两段都做 300Hz 高通 + 16kHz 低通 + afftdn 轻降噪，去首尾静音与爆音。
产物：
  assets/sfx/rabbit1-run.wav   1.66s  峰值 0.50
  assets/sfx/rabbit1-hit.wav   0.85s  峰值 0.72
"""
import os
import subprocess
import sys
import tempfile
import wave

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "sfx")
SR = 44100


def decode(video, tmp):
    cmd = [
        "ffmpeg", "-y", "-v", "error", "-i", video,
        "-vn", "-ac", "1", "-ar", str(SR),
        "-af", "highpass=f=300,lowpass=f=16000,afftdn=nr=12:nf=-35",
        "-c:a", "pcm_s16le", tmp,
    ]
    subprocess.run(cmd, check=True)
    with wave.open(tmp, "rb") as w:
        x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    os.unlink(tmp)
    return x


def cut(x, a, b, peak):
    y = x[int(a * SR):int(b * SR)].copy()
    # 去掉首尾 8ms 爆音，再做 10ms 淡入淡出
    fade = int(0.010 * SR)
    y[:fade] *= np.linspace(0, 1, fade, dtype=np.float32)
    y[-fade:] *= np.linspace(1, 0, fade, dtype=np.float32)
    p = float(np.max(np.abs(y))) or 1.0
    return y / p * peak


def save(name, y):
    path = os.path.join(OUT, name)
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((np.clip(y, -1, 1) * 32767).astype(np.int16).tobytes())
    print(f"{name}  {len(y)/SR:.3f}s  {os.path.getsize(path)} bytes")


def main():
    video = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else "")
    if not video or not os.path.exists(video):
        print("usage: extract_rabbit1_video_sfx.py <video>")
        sys.exit(2)
    os.makedirs(OUT, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix="rabbit1-src-", suffix=".wav")
    os.close(fd)
    x = decode(video, tmp)
    save("rabbit1-run.wav", cut(x, 0.14, 1.80, 0.50))
    save("rabbit1-hit.wav", cut(x, 8.90, 9.75, 0.72))


if __name__ == "__main__":
    main()
