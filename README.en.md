# Takefold

Compare repeated takes of a spoken line, listen to the cut in context and export the audio with retimed captions. The editor runs offline in a single HTML file.

[Download Takefold.html](https://github.com/zMr2010/Takefold/raw/refs/heads/main/Takefold.html) · [中文](README.md) · [Video guide](docs/video.md) · [Contribute](CONTRIBUTING.md)

Open the downloaded file in desktop Chrome and select **EN** in the header. If your browser displays source, save it as an HTML file first. No sign-in, server or API key is needed.

## Try it in 30 seconds

The [synthetic Mandarin sample](assets/README.md) opens on a line recorded three times. Press **1**, **2** and **3** to hear the different readings. Press **Enter** to pick the one you last auditioned, then **C** to hear it between the surrounding lines. Use **↑ / ↓** to navigate and **Space** to play the cut.

The 41.69-second sample has 11 takes across 7 lines. With the included subtitles, keeping the last take of each line and adding a 180 ms pause produces a 24.49-second cut.

## Edit a recording

1. Drop in a single recording or a video with audio. For text grouping, include a UTF-8 SRT or WebVTT file with one cue per take. Only audio inside those cues is kept. Use sequential, non-overlapping cues.
2. Without captions, split on pauses or import one clip and split manually in **Trim**. The editor does not transcribe speech. Experimental voice grouping compares the sound and rhythm of nearby clips. On the sample with a 420 ms threshold, it found 8 groups instead of 7. Select the fast reading of line 2 and choose **Group with next** to correct it.
3. Check the selected takes. Grouping picks the last one by default and keeps the alternatives. **Ungroup** restores individual lines. **Trim** lets you edit text and fine-tune the cut. Use the pause control to set the silence between lines.
4. Export a 48 kHz, 16-bit WAV and a retimed SRT. Only selected lines with text appear in the SRT. For an MP4, apply the exported JSON to the source using the [optional FFmpeg script](docs/video.md).

**Save an editable project before closing.** A `.takefold` file includes the entire source recording and all alternate takes. Keep it private. Only the language preference is stored in the browser. The page makes no network requests and does not autosave.

The current limits are 30 minutes, 512 MB, mono or stereo, and 2,000 takes. Audio is decoded in memory. Codec support depends on the browser. Short audio files work best on memory-constrained devices.

[Report a problem](https://github.com/zMr2010/Takefold/issues) with anonymized timestamps and expected groups. Please leave out private recordings and project files.

[MIT License](LICENSE)
