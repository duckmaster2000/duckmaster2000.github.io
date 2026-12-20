import json
import random
import tempfile
import threading
import time
import unittest
from pathlib import Path

from tests.helpers import LECTURE, app, pump

app()
import av  # noqa: E402

from prep import media  # noqa: E402


def last_frame(path):
    with av.open(path) as c:
        last = None
        for f in c.decode(video=0):
            last = f
    return media.frame_to_qimage(last)


@unittest.skipUnless(LECTURE.exists(), "manim/linear_regression is not on this computer")
class Player(unittest.TestCase):
    def setUp(self):
        self.p = media.ManimPlayer({"url": str(LECTURE), "title": "LR", "type": "manim"})
        self.p.resize(640, 420)
        self.p.show()
        self.settle()

    def tearDown(self):
        self.p.stop(wait=1.0)
        self.p.close()
        self.p.deleteLater()
        pump(0.05)

    def settle(self, limit=30.0):
        end = time.monotonic() + limit
        while time.monotonic() < end:
            pump(0.05)
            if not self.p.playing and not self.p.busy():
                pump(0.1)
                return
        self.fail("player did not settle")

    def assertShows(self, pos):
        self.assertEqual(self.p.pos, pos)
        want = media.first_frame(self.p.clip(0)) if pos == 0 else last_frame(self.p.clip(pos - 1))
        self.assertTrue(self.p.screen.image == want, f"wrong frame on screen at position {pos}")

    def test_next_and_back(self):
        p = self.p
        self.assertShows(0)
        self.assertFalse(p.back())
        self.assertTrue(p.next())
        self.assertTrue(p.playing)
        self.settle()
        self.assertShows(1)
        p.next()
        pump(0.1)
        p.next()  # during the animation: jump to its end
        self.settle()
        self.assertShows(2)
        p.next()
        pump(0.1)
        p.back()  # during the animation: back to where it started
        self.settle()
        self.assertShows(2)
        p.back()
        self.settle()
        self.assertShows(1)

    def test_jumps_and_ends(self):
        p = self.p
        for beat in random.Random(3).sample(p.beat_list, 3):
            p.jump_to(beat["slide"])
            p.next()
            self.settle()
            self.assertShows(beat["slide"] + 1)
        p.progress.seek.emit(0.5)
        p.next()
        self.settle()
        self.assertShows(int(0.5 * p.n) + 1)
        p.show_at(p.n)
        self.settle()
        self.assertShows(p.n)
        self.assertFalse(p.next())

    def test_mashing_keys(self):
        p = self.p
        rnd = random.Random(11)
        p.show_at(100)
        for _ in range(200):
            r = rnd.random()
            if r < 0.45:
                p.next()
            elif r < 0.8:
                p.back()
            elif r < 0.9:
                p.jump_to(rnd.randrange(p.n))
            else:
                p.progress.seek.emit(rnd.random())
            if rnd.random() < 0.3:
                pump(rnd.random() * 0.03)
        self.assertEqual(sum(t.name == "manim-decoder" and t.is_alive() for t in threading.enumerate()), 1)
        self.settle()
        self.assertShows(p.pos)

    def test_stop_ends_thread(self):
        self.p.next()
        pump(0.1)
        self.p.stop(wait=1.0)
        self.assertFalse(self.p.decoder.alive())


class Pieces(unittest.TestCase):
    def test_cache_bounded_and_thread_safe(self):
        c = media._FrameCache(3)
        for i in range(10):
            c.put(i, media.QImage(1, 1, media.QImage.Format.Format_RGB888))
        self.assertEqual(list(c.frames), [7, 8, 9])
        c = media._FrameCache(24)
        errors = []

        def hammer(seed):
            r = random.Random(seed)
            try:
                for _ in range(2000):
                    i = r.randrange(50)
                    c.put(i, media.QImage(1, 1, media.QImage.Format.Format_RGB888)) if r.random() < 0.5 else c.get(i)
            except Exception as e:  # noqa: BLE001
                errors.append(e)
        threads = [threading.Thread(target=hammer, args=(s,)) for s in range(8)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(errors, [])
        self.assertLessEqual(len(c.frames), 24)

    def test_decoder_runs_only_newest(self):
        d = media._Decoder()
        ran = []
        gate = threading.Event()

        def job(name, stop):
            ran.append(name)
            if name == "first":
                gate.wait(1)

        d.submit(job, ("first",), threading.Event())
        time.sleep(0.05)
        for name in ("a", "b", "c"):
            d.submit(job, (name,), threading.Event())
        gate.set()
        time.sleep(0.2)
        d.close(wait=1)
        self.assertEqual(ran, ["first", "c"])
        self.assertFalse(d.alive())

    def test_missing_clips_are_reported(self):
        folder = Path(tempfile.mkdtemp())
        (folder / "manifest.json").write_text(json.dumps({"slides": [{}, {}], "variants": {"v": {"dir": "clips"}}}))
        p = media.ManimPlayer({"url": str(folder)})
        pump(0.4)
        self.assertIn("Couldn't", p.info.text())
        p.next()
        pump(0.4)
        self.assertIn("Couldn't", p.info.text())
        self.assertFalse(p.playing)
        p.stop(wait=1)


if __name__ == "__main__":
    unittest.main()
