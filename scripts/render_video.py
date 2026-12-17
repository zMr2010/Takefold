#!/usr/bin/env python3
"""Apply a Takefold cut list to the original local video using FFmpeg."""

import argparse
from fractions import Fraction
import json
import math
import os
from pathlib import Path
import subprocess
import tempfile

RATE = 48_000
LOCAL = ["-protocol_whitelist", "file", "-format_whitelist", "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm"]


def probe(path):
    data = subprocess.check_output([
        "ffprobe", "-v", "error", *LOCAL, "-show_streams", "-show_format", "-of", "json", str(path)
    ])
    info = json.loads(data)
    video = next((s for s in info["streams"] if s["codec_type"] == "video"
                  and not s.get("disposition", {}).get("attached_pic")), None)
    audio = next((s for s in info["streams"] if s["codec_type"] == "audio"), None)
    if not video or not audio:
        raise ValueError("请选择同时包含画面和声音的原视频。")
    try:
        fps = Fraction(video["avg_frame_rate"]).limit_denominator(1001)
    except (ValueError, ZeroDivisionError, KeyError):
        fps = Fraction(0)
    duration = min(float(s.get("duration", info["format"].get("duration", 0))) for s in (video, audio))
    if not 1 <= fps <= 120 or not math.isfinite(duration) or duration <= 0:
        raise ValueError("无法确定时长或帧率，请先转成常规帧率的 MP4。")
    return video["index"], audio["index"], fps, duration


def cuts(data, duration):
    if not isinstance(data, dict) or type(data.get("version")) is not int or data["version"] != 1:
        raise ValueError("需要 Takefold 导出的第 1 版剪辑 JSON。")
    gap, entries = data.get("gapMs"), data.get("clips")
    if type(gap) is not int or not 0 <= gap <= 2000:
        raise ValueError("句间停顿应为 0 至 2000 毫秒的整数。")
    if not isinstance(entries, list) or not 1 <= len(entries) <= 2000:
        raise ValueError("请保留 1 至 2000 段录音。")
    spans = []
    for i, item in enumerate(entries, 1):
        times = [item.get(k) if isinstance(item, dict) else None for k in ("start", "end")]
        # Some browser decoders retain the last partial AAC packet.
        if not all(type(t) in (float, int) and 0 <= t <= duration + .05 for t in times):
            raise ValueError(f"第 {i} 段时间无效或超出原片，请确认使用了同一份视频。")
        start, end = (int(t * RATE + .5) for t in times)
        if end <= start or (spans and start < spans[-1][1]):
            raise ValueError(f"第 {i} 段时间为空、逆序或重叠。")
        spans.append((start, end))
    return spans, gap * (RATE // 1000)


def graph(spans, gap, video, audio, fps):
    n = len(spans)

    def labels(prefix):
        return "".join(f"[{prefix}{i}]" for i in range(n))

    chains = [
        f"[0:{video}]fps={fps}:start_time=0,tpad=stop_mode=clone:stop=8,split={n}" + labels("v"),
        f"[0:{audio}]aresample={RATE}:first_pts=0,apad=pad_len=2400,asplit={n}" + labels("a")
    ]
    # Round absolute output boundaries, never individual clip/gap lengths.
    # Concatenating audio and video separately avoids padding audio to whole video frames.
    samples = frames = 0
    for i, (start, end) in enumerate(spans):
        length = end - start
        pause = gap if i + 1 < n else 0
        samples += length + pause
        count = round(samples * fps / RATE) - frames
        if count < 1:
            raise ValueError(f"第 {i+1} 段不足一帧，请延长片段。")
        first = round(start * fps / RATE)
        used = min(count, max(1, round(end * fps / RATE) - first))
        v = f"[v{i}]trim=start_frame={first}:end_frame={first+used},setpts=PTS-STARTPTS"
        if used < count:
            v += f",tpad=stop_mode=clone:stop={count-used}"
        chains.append(v + f"[vc{i}]")
        frames += count

        a = f"[a{i}]atrim=start_sample={start}:end_sample={end},asetpts=PTS-STARTPTS"
        fade = min(RATE // 200, length // 2)
        if fade:
            a += f",afade=t=in:ns={fade},afade=t=out:ss={length-fade}:ns={fade}"
        if pause:
            a += f",apad=pad_len={pause}"
        chains.append(a + f"[ac{i}]")
    chains.append(labels("vc") + f"concat=n={n}:v=1:a=0,settb=expr=1/({fps}),setpts=N,"
                  "pad=ceil(iw/2)*2:ceil(ih/2)*2[v]")
    chains.append(labels("ac") + f"concat=n={n}:v=0:a=1,asetpts=N/SR/TB[a]")
    return ";\n".join(chains)


def render(source, edit, output):
    if output.suffix.lower() != ".mp4" or os.path.lexists(output):
        raise ValueError("请指定一个尚不存在的 MP4 文件，已有文件不会被覆盖。")
    if not source.is_file() or not edit.is_file():
        raise ValueError("请选择本机原视频和剪辑 JSON 文件。")
    video, audio, fps, duration = probe(source.resolve())
    spans, gap = cuts(json.loads(edit.read_text(encoding="utf-8-sig")), duration)
    with tempfile.TemporaryDirectory(dir=output.parent.resolve()) as folder:
        script = Path(folder) / "filters.txt"
        result = Path(folder) / "cut.mp4"
        script.write_text(graph(spans, gap, video, audio, fps), encoding="ascii")
        # Keep long edit lists out of argv. FFmpeg 6 uses the older file option.
        options = subprocess.check_output(["ffmpeg", "-hide_banner", "-h", "long"])
        graph_arg = "-filter_complex_script" if b"-filter_complex_script" in options else "-/filter_complex"
        subprocess.run([
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-xerror", "-stats", "-nostdin", "-n",
            *LOCAL, "-i", str(source.resolve()), "-filter_complex_threads", "1",
            graph_arg, str(script), "-map", "[v]", "-map", "[a]",
            "-map_metadata", "-1", "-map_chapters", "-1",
            "-r", str(fps), "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(result)
        ], check=True)
        os.link(result, output)  # Publish only a complete file. Never replace an existing path.


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("source", "edit", "output"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    try:
        render(args.source, args.edit, args.output)
    except subprocess.CalledProcessError as error:
        parser.exit(1, f"{error.cmd[0]} 失败，请检查原片和 FFmpeg 版本。\n")
    except (OSError, ValueError) as error:
        parser.exit(1, f"无法导出视频，{error}\n")
    print(f"已导出 {args.output}")
