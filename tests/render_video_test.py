"""Run with python3 tests/render_video_test.py. Uses only a temporary test clip."""

from array import array
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "render_video.py"


def ffmpeg(*args):
    return subprocess.check_output(["ffmpeg", "-v", "error", "-nostdin", *args])


class VideoTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.source = self.root / "原片 (1).mp4"
        self.output = self.root / "视频.mp4"
        self.edit = self.root / "剪辑.json"
        # Each frame is a unique shade of gray. The audio has no pauses.
        ffmpeg("-f", "lavfi", "-i", "nullsrc=s=80x48:r=30000/1001:d=5,geq=lum=N+16:cb=128:cr=128",
               "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:d=5",
               "-c:v", "libx264", "-crf", "0", "-c:a", "aac", self.source)

    def run_cuts(self, spans, gap=180):
        clips = [{"start": start, "end": end, "text": "it's [v], " + chr(10) + "; $(echo test)"}
                 for start, end in spans]
        self.edit.write_text(json.dumps(dict(version=1, gapMs=gap, clips=clips)), encoding="utf-8")
        return subprocess.run([sys.executable, SCRIPT, self.source, self.edit, self.output],
                              capture_output=True)

    def test_pause_holds_last_frame_and_silences_audio(self):
        result = self.run_cuts([(0, .5), (3, 3.5)], gap=400)
        self.assertEqual(result.returncode, 0, result.stderr)
        video = ffmpeg("-i", self.output, "-vf", "scale=1:1", "-pix_fmt", "gray", "-f", "rawvideo", "-")
        self.assertEqual(len(video), 42)
        self.assertLess(max(video[14:27]) - min(video[14:27]), 4)
        self.assertGreater(video[27] - video[26], 60)
        audio = array("f", ffmpeg("-i", self.output, "-f", "f32le", "-"))
        def peak(a, b):
            return max(map(abs, audio[round(48000*a):round(48000*b)]))

        self.assertGreater(peak(.1, .4), .08)
        self.assertLess(peak(.499, .5), .05)
        self.assertLess(peak(.55, .85), .001)
        self.assertLess(peak(.9, .901), .05)
        self.assertGreater(peak(1, 1.3), .08)

    def test_without_gap(self):
        result = self.run_cuts([(.75, 1.25), (2.5, 3)], gap=0)
        self.assertEqual(result.returncode, 0, result.stderr)
        video = ffmpeg("-i", self.output, "-vf", "scale=1:1", "-pix_fmt", "gray", "-f", "rawvideo", "-")
        self.assertEqual(len(video), 30)
        self.assertGreater(video[15] - video[14], 30)

    def test_ntsc_duration_does_not_drift(self):
        count = 40
        result = self.run_cuts([(i/10, i/10 + .052) for i in range(count)])
        self.assertEqual(result.returncode, 0, result.stderr)
        info = subprocess.check_output(["ffprobe", "-v", "error", "-show_streams", "-of", "json", self.output])
        video, audio = json.loads(info)["streams"]
        target = count * .052 + (count - 1) * .18
        self.assertEqual(int(video["nb_frames"]), round(target * 30000 / 1001))
        self.assertAlmostEqual(float(audio["duration"]), target, delta=.001)

    def test_rejects_bad_cuts_and_existing_output(self):
        original = self.source.read_bytes()
        for spans in ([], [(1, 1)], [(1, 3), (2, 4)], [(-1, 2)], [(0, 1e4)], [(True, 2)]):
            with self.subTest(spans=spans):
                self.assertNotEqual(self.run_cuts(spans).returncode, 0)
                self.assertFalse(self.output.exists())
        self.output = self.source
        self.assertNotEqual(self.run_cuts([(0, 1)]).returncode, 0)
        self.assertEqual(self.source.read_bytes(), original)


if __name__ == "__main__":
    unittest.main()
