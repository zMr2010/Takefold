# 城市醒来之前

《城市醒来之前》是为这个项目编写的普通话口播练习。把 `demo.mp3` 和 UTF-8 编码的 `demo.srt` 一起导入，即可用 11 条录音剪出 7 句话。第 2 句有快、慢、自然三遍，第 4、6 句各有两遍。相邻录音之间各留了约 0.6 秒空白。

语音由 [Kokoro-82M-v1.1-zh](https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh) 的 [ONNX 版本](https://huggingface.co/onnx-community/Kokoro-82M-v1.1-zh-ONNX) 在本地生成，使用内置音色 `zm_009`，没有使用个人录音。两个模型页面均标明 Apache-2.0。本目录仅分发合成的示例音频及原创字幕，随项目许可提供，不包含模型权重或音色文件。

## Sample session

Load `demo.mp3` and `demo.srt` together. The 11 Mandarin takes form 7 lines. Compare three readings of line 2 and two readings each of lines 4 and 6. This original script and synthetic narration are provided under the project license. The demo uses the built-in Kokoro voice `zm_009` and includes no model weights.
