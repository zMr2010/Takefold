# Contributing to Takefold

Feedback in English or Chinese is welcome. If a retake is grouped incorrectly, include an anonymized cue list, expected grouping, actual grouping, import settings and browser version. Replace sensitive details before posting. A recording or project file is rarely needed.

## Local checks

Use Node.js 22.18+ or 24 LTS. Clone this repository and run the following commands from its root.

```sh
npm ci
npm run check
npx playwright install chromium
npm run test:browser
```

`npm run check` type-checks the sources, runs the Node tests and builds `dist/index.html`. Open that file directly in a browser. To test against a locally installed Chrome, run `BROWSER_CHANNEL=chrome npm run test:browser` in a POSIX shell. Tests run offline after setup and write to `test-results/`.

The optional [video renderer](docs/video.md) needs Python 3, FFmpeg 6+ and ffprobe. Test with `python3 tests/render_video_test.py -v`.

## Making a change

- Keep audio on the device. Preserve the offline build and the ability to undo an edit.
- Add a small reproducible case for fixes. Prefer generated signals or short caption fixtures. Keep both language variants in sync.
- `src/captions.ts` and `src/detect.ts` turn text or sound into ordered groups. `src/edit.ts` tracks the chosen source ranges and places them at integer sample offsets. `src/audio.ts` uses those offsets to schedule playback and write the WAV. `src/Modals.tsx` handles file input and export.
- Run `npm run format`, then `npm run check`. If the app changes, refresh the tracked HTML with `npm run bundle` and test again. CI checks that the standalone file matches the sources.
- Explain what changed and how you tested it. Include a screenshot for visual changes and use synthetic data.

## 中文

欢迎用中文反馈分组错误、兼容性问题和剪辑体验。请提供浏览器版本、导入设置、脱敏时间码、实际结果和预期结果。无需提供私人素材。

使用 Node.js 22.18 以上版本。依次执行上方命令即可在本机检查代码、构建和运行浏览器测试。改动应用时请执行 `npm run bundle` 更新仓库根目录的单文件入口，并同步中英文文案。
