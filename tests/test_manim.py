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

from PySide6.QtCore import Qt  # noqa: E402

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
        p.next()  # during the animation: skip to its end and play the next one
        self.assertEqual((p.k, p.dir), (2, 1))
        self.settle()
        self.assertShows(3)
        p.back()  # at rest: plays the slide before backwards
        self.assertEqual((p.k, p.dir, p.state_text()), (2, -1, "playing backwards"))
        self.settle()
        self.assertShows(2)

    def test_turning_around(self):
        p = self.p
        p.show_at(10)
        self.settle()
        p.next()
        pump(0.15)
        p.back()  # forward -> backward from where it got to
        self.assertEqual((p.k, p.dir), (10, -1))
        self.assertGreater(p.last_t, 0)
        self.settle()
        self.assertShows(10)
        p.back()
        pump(0.1)
        p.next()  # backward -> forward again
        self.assertEqual((p.k, p.dir), (9, 1))
        self.settle()
        self.assertShows(10)
        p.back()
        pump(0.05)
        p.back()  # during a backward animation: skip to its start, reverse the one before
        self.assertEqual((p.k, p.dir, p.pos), (8, -1, 9))
        self.settle()
        self.assertShows(8)

    def test_frames_run_backwards(self):
        p = self.p
        p.show_at(6)
        self.settle()
        times = []
        p.sig.frame.connect(lambda token, img, t: times.append(t) if token == p.token and t >= 0 else None)
        p.back()
        self.settle()
        self.assertGreater(len(times), 3)
        self.assertEqual(times, sorted(times, reverse=True))
        self.assertEqual(times[-1], 0.0)

    def test_pause_black_home_end(self):
        p = self.p
        p.show_at(20)
        self.settle()
        self.assertFalse(p.toggle_pause())  # nothing playing
        p.next()
        pump(0.1)
        self.assertTrue(p.toggle_pause())
        self.assertTrue(p.screen.paused)
        pump(0.1)
        t = p.last_t
        pump(0.5)
        self.assertEqual(p.last_t, t)
        self.assertTrue(p.playing)
        self.assertIn("Paused", p.info.text())
        p.toggle_pause()
        self.settle()
        self.assertShows(21)
        p.toggle_black()
        self.assertTrue(p.screen.black)
        p.next()  # any step shows the picture again
        self.assertFalse(p.screen.black)
        self.settle()
        p.go_end()
        self.settle()
        self.assertShows(p.n)
        self.assertFalse(p.next())
        p.go_home()
        self.settle()
        self.assertShows(0)

    def test_jumps_and_ends(self):
        p = self.p
        for beat in random.Random(3).sample(p.beat_list, 3):
            p.jump_to(beat["slide"])  # plays that slide
            self.settle()
            self.assertShows(beat["slide"] + 1)
            self.assertEqual(p.beat_list[p.current_beat()]["slide"], beat["slide"])
        p.progress.seek.emit(0.5)
        self.settle()
        self.assertShows(int(0.5 * p.n) + 1)
        p.show_at(p.n)
        self.settle()
        self.assertShows(p.n)
        self.assertFalse(p.next())

    def test_preview(self):
        got = []
        self.p.preview_ready.connect(lambda i, img: got.append((i, img)))
        self.p.request_preview(5)
        end = time.monotonic() + 10
        while not got and time.monotonic() < end:
            pump(0.05)
        self.assertEqual(got[0][0], 5)
        self.assertTrue(got[0][1] == last_frame(self.p.clip(5)))

    def test_beat_dialog(self):
        p = self.p
        d = media.BeatDialog(p.beat_list, 0, "1")
        self.assertEqual(d.list.currentItem().data(Qt.ItemDataRole.UserRole), 1)  # exact number first
        d.edit.setText(p.beat_list[3]["title"][:5].lower())
        self.assertFalse(d.list.item(3).isHidden())
        d.list.setCurrentRow(3)
        d._accept()
        self.assertEqual(d.chosen, 3)
        d.deleteLater()

    def test_mashing_keys(self):
        p = self.p
        rnd = random.Random(11)
        p.show_at(100)
        for _ in range(300):
            r = rnd.random()
            if r < 0.4:
                p.next()
            elif r < 0.75:
                p.back()
            elif r < 0.82:
                p.jump_to(rnd.randrange(p.n))
            elif r < 0.88:
                p.progress.seek.emit(rnd.random())
            elif r < 0.94:
                p.toggle_pause()
            else:
                p.toggle_black()
            if rnd.random() < 0.3:
                pump(rnd.random() * 0.03)
        self.assertEqual(sum(t.name == "manim-decoder" and t.is_alive() for t in threading.enumerate()), 1)
        if p.paused:
            p.toggle_pause()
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
