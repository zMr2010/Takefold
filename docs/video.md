# 按选片结果剪出视频

网页负责试听和选片。想保留原视频的画面，可以在本机用 [render_video.py](../scripts/render_video.py) 把选中的片段重新编码为 MP4。需要 Python 3 和带 `ffprobe`、`libx264`、AAC 编码器的 [FFmpeg](https://ffmpeg.org/download.html) 6 或更高版本。

1. 在 Takefold 导入带声音的视频，选好每一句并试听。导出「视频剪辑清单」，保存为 `剪辑.json`。
2. 将原片和清单放在项目根目录。从这里运行以下命令，按实际文件名修改路径。
3. 打开成片核对嘴型和句间停顿。需要字幕时，配合同一版剪辑导出的 SRT 使用。

```sh
python3 scripts/render_video.py "原片.mp4" "剪辑.json" "成片.mp4"
```

清单只记录原片切点、句间停顿和台词，务必使用同一份原片。脚本只使用本地文件，不执行清单中的文本。输出要使用新文件名，并保存在支持硬链接的本地磁盘上。

支持常见的 MP4、MOV、WebM 和 MKV，取第一条视频轨和第一条音轨。音频按 48 kHz 拼接，每个剪点两侧分别做最长 5 毫秒淡出、淡入。句间停顿保留上段末帧和等长静音。画面按原片平均帧率转为恒定帧率，各段边界按成片累计时长取整到帧，避免多段拼接时逐段积累误差。可变帧率、音画起始时间不同的素材建议额外核对。输出为 H.264 和 AAC，原有字幕轨不随片导出。

## Video rough cut

Import a video with audio, audition your takes, then export the video cut list. From the repository root, run the following command with the original source and a new destination filename.

```sh
python3 scripts/render_video.py "source.mp4" "cuts.json" "rough-cut.mp4"
```

Requires Python 3 and FFmpeg 6+ with ffprobe, libx264 and AAC. Use a local volume that supports hard links. The script reads the first video and audio tracks, freezes the last frame during each silent pause and writes a new constant-frame-rate MP4. Export the matching SRT separately. Check lip sync on variable-frame-rate sources.
