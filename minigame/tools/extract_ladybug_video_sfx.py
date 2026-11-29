"""extract_ladybug_video_sfx.py — 从 瓢虫1.mp4 音轨提取瓢虫的两段实录音效

用法：
  python3 tools/extract_ladybug_video_sfx.py "/path/to/瓢虫1.mp4"

视频音轨结构（实测）：
  · 0.00–0.68s：玩具放地/启动的宽频沙沙声 → 瓢虫出现/爬行循环（ladybug-appear.wav）
  · 6.42–7.20s：点中瞬间的“啪”+ 金铃衰减 → 瓢虫命中（ladybug-hit.wav）

两段都做 300Hz 高通 + 16kHz 低通 + afftdn 轻降噪，去首尾静音与爆音。
产物：
  assets/sfx/ladybug-appear.wav   0.58s  峰值 0.55
  assets/sfx/ladybug-hit.wav      0.78s  峰值 0.72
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
        print("usage: extract_ladybug_video_sfx.py <video>")
        sys.exit(2)
    os.makedirs(OUT, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix="ladybug-src-", suffix=".wav")
    os.close(fd)
    x = decode(video, tmp)
    save("ladybug-appear.wav", cut(x, 0.02, 0.60, 0.55))
    save("ladybug-hit.wav", cut(x, 6.42, 7.20, 0.72))


if __name__ == "__main__":
    main()
