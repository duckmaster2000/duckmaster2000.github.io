"""Presenting: the keys from Manim Teaching's player, black screen, talk time, the presenter view,
search and drag-and-drop in the lesson list."""

import time
import unittest
from unittest import mock

from tests.helpers import LECTURE, StrayWindows, app, pump
from tests.test_window import WindowTest

app()
from PySide6.QtCore import Qt  # noqa: E402
from PySide6.QtTest import QTest  # noqa: E402
from PySide6.QtWidgets import QDialog  # noqa: E402

from prep import media  # noqa: E402
from prep.presenter import PresenterView, clock_text  # noqa: E402


class Keys(WindowTest):
    def setUp(self):
        super().setUp()
        self.w.activateWindow()
        QTest.qWaitForWindowActive(self.w, 2000)
        pump()

    def key(self, k, mod=Qt.KeyboardModifier.NoModifier, widget=None):
        QTest.keyClick(widget or self.w, k, mod)
        pump()

    def manim_index(self):
        ids = self.ids()
        return ids, next(i for i, x in enumerate(ids) if self.w.find_item(x)[2]["type"] == "manim")

    def test_more_navigation_keys(self):
        ids, m = self.manim_index()
        start = m + 2  # clear of the slideshow, which would take the steps itself
        self.w.select(ids[start])
        for k in (Qt.Key.Key_Down, Qt.Key.Key_Return, Qt.Key.Key_Enter):
            self.key(k)
        self.assertEqual(self.w.selected, ids[start + 3])
        for k in (Qt.Key.Key_Up, Qt.Key.Key_Backspace):
            self.key(k)
        self.assertEqual(self.w.selected, ids[start + 1])
        self.key(Qt.Key.Key_End)
        self.assertEqual(self.w.selected, ids[-1])
        self.key(Qt.Key.Key_Home)
        self.assertEqual(self.w.selected, ids[0])

    def test_black_screen(self):
        self.key(Qt.Key.Key_B)
        self.assertTrue(self.w.black and self.w.black_cover.isVisible())
        self.assertEqual(self.w.black_cover.geometry(), self.w.centralWidget().rect())
        self.key(Qt.Key.Key_B)
        self.assertFalse(self.w.black_cover.isVisible())
        self.key(Qt.Key.Key_Period)
        self.assertTrue(self.w.black)
        self.key(Qt.Key.Key_Right)  # any step shows the picture again
        self.assertFalse(self.w.black or self.w.black_cover.isVisible())

    def test_talk_time(self):
        self.assertEqual(clock_text(0), "0:00")
        self.assertEqual(clock_text(754), "12:34")
        self.assertEqual(clock_text(3725), "1:02:05")
        self.assertIsNone(self.w.talk_start)
        self.key(Qt.Key.Key_R)  # nothing to reset yet
        self.assertIsNone(self.w.talk_start)
        self.assertTrue(self.w.talk_label.isVisible())
        self.key(Qt.Key.Key_Right)  # the first step starts the clock
        self.assertIsNotNone(self.w.talk_start)
        self.w.talk_start -= 125
        self.w._tick_clock()
        self.assertIn("Talk time 2:05", self.w.talk_label.text())
        self.key(Qt.Key.Key_R)
        self.assertLess(self.w.talk_seconds(), 1)
        self.w.set_mode("developer")
        self.assertFalse(self.w.talk_label.isVisible())

    def test_search(self):
        tree = self.w.tree
        self.key(Qt.Key.Key_Slash)
        self.assertTrue(self.w.search.hasFocus())
        QTest.keyClicks(self.w.search, "backprop")
        pump()
        shown = [n.text(0) for n in self.w._visible_items()]
        want = [it["title"] for it, _ in self.w.entries()
                if "backprop" in " ".join(str(it.get(k, "")) for k in ("title", "notes", "body", "url")).lower()]
        self.assertEqual(shown, want)
        self.assertTrue(1 < len(shown) < len(self.ids()))
        folders = {f["name"] for it, f in self.w.entries() if it["title"] in want}
        visible = [tree.topLevelItem(i) for i in range(tree.topLevelItemCount()) if not tree.topLevelItem(i).isHidden()]
        self.assertEqual(len(visible), len(folders))
        before = self.w.selected
        self.key(Qt.Key.Key_Space, widget=self.w.search)  # typing, not stepping
        self.assertEqual(self.w.selected, before)
        self.assertEqual(self.w.search.text(), "backprop ")
        self.key(Qt.Key.Key_Return, widget=self.w.search)
        self.assertEqual(self.w.find_item(self.w.selected)[2]["title"], shown[0])
        self.assertFalse(self.w.search.hasFocus())
        self.w.search.setText("neural networks")  # a folder's name shows the whole folder
        visible = [n.data(0, Qt.ItemDataRole.UserRole)[1] for n in self.w._visible_items()]
        folder = next(f for f in self.w.ws["folders"] if f["name"].lower() == "neural networks")
        self.assertTrue(all(it["id"] in visible for it in folder["items"]))
        self.w.focus_search()
        self.key(Qt.Key.Key_Escape, widget=self.w.search)
        self.assertEqual(self.w.search.text(), "")
        self.assertEqual(len(list(self.w._visible_items())), len(self.ids()))

    def test_presenter_view(self):
        ids = self.ids()
        item = self.w.find_item(ids[0])[2]
        item["notes"] = "Say hello first."
        self.w.render_viewer()
        with StrayWindows() as stray:
            self.key(Qt.Key.Key_V)
        self.assertEqual(stray.shown, ["PresenterView"])
        pv = self.w.presenter
        self.assertIsInstance(pv, PresenterView)
        self.assertEqual(pv.section.text(), item["title"])
        self.assertEqual(pv.notes.toPlainText(), "Say hello first.")
        self.assertIn(self.w.find_item(ids[1])[2]["title"], pv.next_caption.text())
        self.assertFalse(pv.progress.isVisible())
        self.assertEqual(self.w.pres_btn.text(), "Close presenter view")
        # its keys drive the main window
        pv.activateWindow()
        QTest.qWaitForWindowActive(pv, 2000)
        self.key(Qt.Key.Key_Right, widget=pv)
        self.assertEqual(self.w.selected, ids[1])
        self.assertEqual(pv.section.text(), self.w.find_item(ids[1])[2]["title"])
        self.assertEqual(pv.notes.toPlainText(), self.w.find_item(ids[1])[2].get("notes", ""))
        self.key(Qt.Key.Key_B, widget=pv)
        self.assertTrue(self.w.black)
        self.assertIn("screen is black", pv.status.text())
        self.assertEqual(pv.black_btn.text(), "Show screen")
        self.key(Qt.Key.Key_B, widget=pv)
        self.w.talk_start = time.monotonic() - 61
        pv.tick()
        self.assertEqual(pv.talk.text(), "1:01")
        self.w.select(ids[-1])
        self.assertIn("Nothing after", pv.next_caption.text())
        self.key(Qt.Key.Key_V, widget=pv)
        pump(0.1)
        self.assertIsNone(self.w.presenter)
        self.assertEqual(self.w.pres_btn.text(), "Presenter view")

    @unittest.skipUnless(LECTURE.exists(), "manim/linear_regression is not on this computer")
    def test_presenter_view_of_a_lecture(self):
        ids, m = self.manim_index()
        self.w.select(ids[m])
        self.w.toggle_presenter()
        pv, p = self.w.presenter, self.w.player
        self.assertIsNotNone(pv.now_screen)
        self.assertTrue(pv.progress.isVisible())
        self.assertIn("Slide 1 of", pv.next_caption.text())
        end = time.monotonic() + 10
        while pv.next_widget.image is None and time.monotonic() < end:
            pump(0.05)
        self.assertTrue(pv.next_widget.image == p.cache.get(0))  # the end state of slide 1
        self.key(Qt.Key.Key_Right)
        self.assertTrue(p.playing)
        self.assertIn("playing", pv.status.text())
        self.key(Qt.Key.Key_P)
        self.assertTrue(p.paused)
        self.assertEqual(pv.pause_btn.text(), "Play")
        self.key(Qt.Key.Key_K)
        self.assertFalse(p.paused)
        end = time.monotonic() + 10
        while (p.playing or p.busy()) and time.monotonic() < end:
            pump(0.05)
        pump(0.2)
        self.assertTrue(pv.now_screen.image == p.screen.image)  # mirrors the audience's picture
        self.assertIn("Slide 2 of", pv.next_caption.text())
        self.assertIsNotNone(self.w.talk_start)
        # sections: G, or a typed number, opens the section list
        chosen = []

        def fake_exec(dlg):
            chosen.append(dlg.edit.text())
            dlg.list.setCurrentRow(2)
            dlg._accept()
            return QDialog.DialogCode.Accepted
        with mock.patch.object(media.BeatDialog, "exec", fake_exec):
            self.key(Qt.Key.Key_G)
            self.key(Qt.Key.Key_3)
        self.assertEqual(chosen, ["", "3"])
        self.assertEqual(p.k, p.beat_list[2]["slide"])
        self.key(Qt.Key.Key_End)
        self.assertEqual(p.pos, p.n)
        self.key(Qt.Key.Key_Home)
        self.assertEqual(p.pos, 0)
        self.w.toggle_presenter()


class DragAndDrop(WindowTest):
    def setUp(self):
        super().setUp()
        self.w.set_mode("developer")
        self.f = self.w.ws["folders"]

    def names(self, folder):
        return [it["title"] for it in folder["items"]]

    def test_items(self):
        w, f = self.w, self.f
        nn = f[2]["items"]
        a, b, c = nn[0], nn[1], nn[2]
        self.assertTrue(w.move_node(("item", a["id"]), ("item", c["id"]), "below"))
        self.assertEqual(f[2]["items"][:3], [b, c, a])
        self.assertFalse(w.move_node(("item", b["id"]), ("item", c["id"]), "above"))  # already there
        w.move_node(("item", a["id"]), ("item", b["id"]), "above")
        self.assertEqual(f[2]["items"][:3], [a, b, c])
        w.move_node(("item", a["id"]), ("folder", f[0]["id"]), "on")  # onto a folder: at its end
        self.assertIs(f[0]["items"][-1], a)
        w.move_node(("item", a["id"]), ("folder", f[2]["id"]), "below")  # just under a folder: at its start
        self.assertIs(f[2]["items"][0], a)
        w.move_node(("item", a["id"]), ("folder", f[1]["id"]), "above")  # above a folder: end of the one before
        self.assertIs(f[0]["items"][-1], a)
        w.move_node(("item", a["id"]), None, "end")  # empty space: the end of the last folder
        self.assertIs(f[-1]["items"][-1], a)
        self.assertEqual(w.selected, a["id"])
        self.assertEqual(w.toast_label.text(), "Moved.")

    def test_into_an_empty_folder_and_folders(self):
        w, f = self.w, self.f
        f.append({"id": "empty1", "name": "Later", "items": []})
        w.render_tree()
        empty_row = w.tree.topLevelItem(len(f) - 1).child(0)
        self.assertTrue(empty_row.flags() & Qt.ItemFlag.ItemIsDropEnabled)
        it = f[0]["items"][0]
        w.move_node(("item", it["id"]), ("empty", "empty1"), "on")
        self.assertEqual(f[-1]["items"], [it])
        names = [x["name"] for x in f]
        w.move_node(("folder", f[0]["id"]), ("folder", f[2]["id"]), "below")
        self.assertEqual([x["name"] for x in f], [names[1], names[2], names[0], *names[3:]])
        w.move_node(("folder", f[2]["id"]), ("folder", f[0]["id"]), "above")
        self.assertEqual([x["name"] for x in f], names)
        self.assertFalse(w.move_node(("folder", f[0]["id"]), ("item", f[0]["items"][0]["id"]), "on"))
        w.move_node(("folder", f[0]["id"]), None, "end")
        self.assertEqual(f[-1]["name"], names[0])

    def test_only_in_developer_mode(self):
        self.assertTrue(self.w.tree.dragEnabled())
        self.w.set_mode("presenter")
        self.assertFalse(self.w.tree.dragEnabled())
        it = self.f[0]["items"][0]
        self.assertFalse(self.w.move_node(("item", it["id"]), None, "end"))

    def test_drop_signal_reaches_the_window(self):
        it = self.f[0]["items"][0]
        self.w.tree.dropped.emit(("item", it["id"]), ("folder", self.f[1]["id"]), "on")
        self.assertIs(self.f[1]["items"][-1], it)


if __name__ == "__main__":
    unittest.main()
