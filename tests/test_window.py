import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tests.helpers import LECTURE, Answers, DialogDriver, StrayWindows, app, fresh, pump

app()
from PySide6.QtCore import QSettings, Qt  # noqa: E402
from PySide6.QtTest import QTest  # noqa: E402
from PySide6.QtWidgets import QMenu, QMessageBox  # noqa: E402

from prep import dialogs, store  # noqa: E402
from prep import window as winmod  # noqa: E402

CANCEL = QMessageBox.StandardButton.Cancel


def pick_type(dialog, key):
    next(b for b in dialog.types.buttons() if b.property("key") == key).setChecked(True)


class WindowTest(unittest.TestCase):
    def setUp(self):
        fresh()
        self.dialogs = DialogDriver()
        self.answers = Answers()
        for target, name, value in ((dialogs.Sheet, "exec", lambda d: self.dialogs(d)),
                                    (winmod.QMessageBox, "question", self.answers)):
            p = mock.patch.object(target, name, value)
            p.start()
            self.addCleanup(p.stop)
        self.w = self.open()

    def tearDown(self):
        self.w.close()
        self.w.deleteLater()
        pump(0.05)

    def open(self):
        w = winmod.Window()
        w.show()
        pump()
        return w

    def reopen(self):
        self.w.close()
        self.w = self.open()

    def ids(self):
        return [it["id"] for it, _ in self.w.entries()]


class Modes(WindowTest):
    def test_presenter_hides_editing(self):
        w = self.w
        self.assertEqual(w.mode, "presenter")
        self.assertFalse(w.lessons_dev.isVisible() or w.workspace_btn.isVisible() or w.edit_btn.isVisible())
        w.tree.itemDoubleClicked.emit(w.tree.topLevelItem(0).child(0), 0)
        self.assertEqual(self.dialogs.seen, [])
        w.set_mode("developer")
        pump()
        self.assertTrue(w.lessons_dev.isVisible() and w.workspace_btn.isVisible() and w.edit_btn.isVisible())
        w.tree.itemDoubleClicked.emit(w.tree.topLevelItem(0).child(0), 0)
        self.assertEqual(self.dialogs.seen, ["ItemDialog"])

    def test_context_menu_only_in_developer(self):
        menus = []

        class FakeMenu(QMenu):
            def exec(self, *a, **k):
                menus.append([x.text() for x in self.actions() if x.text()])

        with mock.patch.object(winmod, "QMenu", FakeMenu):
            pos = self.w.tree.visualItemRect(self.w.tree.topLevelItem(0).child(0)).center()
            self.w._tree_menu(pos)
            self.assertEqual(menus, [])
            self.w.set_mode("developer")
            self.w._tree_menu(pos)
            self.assertEqual(menus[-1], ["Edit…", "Delete", "Move up", "Move down"])

    def test_ui_state_survives_restart(self):
        w = self.w
        w.set_mode("developer")
        target = self.ids()[5]
        w.select(target)
        w.switch_tab(1)
        w.tree.topLevelItem(2).setExpanded(False)
        self.reopen()
        self.assertEqual((self.w.mode, self.w.selected, self.w.pages.currentIndex()), ("developer", target, 1))
        self.assertFalse(self.w.tree.topLevelItem(2).isExpanded())
        self.assertTrue(self.w.tree.topLevelItem(0).isExpanded())

    def test_window_size_and_divider_survive_restart(self):
        self.w.resize(1000, 700)
        self.w.splitter.setSizes([360, 600])
        pump()
        sizes = self.w.splitter.sizes()
        self.reopen()
        self.assertEqual(self.w.size().toTuple(), (1000, 700))
        self.assertEqual(self.w.splitter.sizes(), sizes)

    def test_closing_in_full_screen_reopens_normally(self):
        self.w.resize(1100, 720)
        pump()
        self.w.toggle_present()
        pump()
        self.reopen()
        self.assertFalse(self.w.isFullScreen() or self.w.presenting)
        self.assertEqual(self.w.size().toTuple(), (1100, 720))
        self.assertTrue(self.w.header.isVisible())

    def test_bad_settings_fall_back(self):
        s = QSettings()
        s.setValue("tab", "junk")
        s.setValue("mode", 3)
        s.setValue("collapsed", self.w.ws["folders"][1]["id"])  # a lone string, as some backends return
        s.setValue("geometry", "not bytes")
        s.setValue("splitter", 12)
        self.reopen()
        self.assertEqual((self.w.pages.currentIndex(), self.w.mode), (0, "presenter"))
        self.assertFalse(self.w.tree.topLevelItem(1).isExpanded())


class NoStrayWindows(WindowTest):
    def test_viewing_items_and_building_dialogs_opens_no_extra_windows(self):
        self.w.set_mode("developer")
        with StrayWindows() as seen:
            for item_id in self.ids():
                self.w.select(item_id)
                pump(0.05)
            item = self.w.find_item(self.ids()[0])[2]
            for d in (dialogs.ItemDialog(self.w.ws, self.w), dialogs.ItemDialog(self.w.ws, self.w, item),
                      dialogs.FolderDialog(self.w, "x", editing=True), dialogs.MaterialDialog(self.w.ws, self.w),
                      winmod.WorkspaceDialog(self.w)):
                d.deleteLater()
            pump()
        self.assertEqual(seen.shown, [])
        self.assertIs(app().activeWindow() or self.w, self.w)


class ImageDownloads(WindowTest):
    def test_late_image_for_a_closed_item_is_dropped(self):
        from PySide6.QtCore import QObject

        from prep import media
        got = []
        replies = []

        class FakeReply(QObject):
            from PySide6.QtCore import Signal
            finished = Signal()

            def error(self):
                return media.QNetworkReply.NetworkError.NoError

            def readAll(self):
                from PySide6.QtCore import QBuffer, QByteArray, QIODevice
                data = QByteArray()
                buf = QBuffer(data)
                buf.open(QIODevice.OpenModeFlag.WriteOnly)
                media.QImage(4, 4, media.QImage.Format.Format_RGB888).save(buf, "PNG")
                return data

        class FakeNet:
            def get(self, request):
                replies.append(FakeReply())
                return replies[-1]

        with mock.patch.object(media, "_net", FakeNet()), mock.patch.dict(media._images, clear=True):
            owner = QObject()
            media.fetch_image("https://example.org/a.png", got.append, owner)
            import shiboken6
            shiboken6.delete(owner)  # the item was closed before the image arrived
            replies[0].finished.emit()
            self.assertEqual(got, [])
            owner2 = QObject()
            media.fetch_image("https://example.org/a.png", got.append, owner2)  # now from memory
            self.assertEqual(len(got), 1)
            self.assertEqual(len(replies), 1, "a cached image is not downloaded again")


class RecordingPreview(WindowTest):
    @unittest.skipUnless(LECTURE.exists(), "manim/linear_regression is not on this computer")
    def test_first_frame_loads_in_the_background(self):
        import shiboken6

        from prep import media
        clip = str(LECTURE / "clips" / "720p" / "010.mp4")
        with mock.patch.dict(media._images, clear=True):
            card = media.PreviewCard("Play", media.QUrl.fromLocalFile(clip), local_video=clip)
            self.assertIsNone(card.image, "not decoded on the UI thread")
            for _ in range(100):
                pump(0.05)
                if card.image is not None:
                    break
            self.assertEqual(card.image, media.first_frame(clip))
            again = media.PreviewCard("Play", media.QUrl.fromLocalFile(clip), local_video=clip)
            self.assertIsNotNone(again.image, "second time it comes from memory")
            media._images.clear()
            gone = media.PreviewCard("Play", media.QUrl.fromLocalFile(clip), local_video=clip)
            shiboken6.delete(gone)  # closed before the frame arrived: must not raise
            pump(1.0)
            self.assertTrue(media._images, "the frame was still cached")

    def test_missing_file_is_ignored(self):
        from prep import media
        card = media.PreviewCard("Play", media.QUrl(), local_video="/no/such/video.mp4")
        pump(0.2)
        self.assertIsNone(card.image)


class SaveFailures(WindowTest):
    def test_warns_once_recovers_and_guards_quit(self):
        warnings = []
        boom = OSError(28, "No space left on device")
        with mock.patch.object(winmod.QMessageBox, "warning", lambda *a, **k: warnings.append(a[2])), \
                mock.patch.object(store, "save", side_effect=boom):
            self.w.set_mode("developer")
            self.w.move_item(self.ids()[0], 1)
            self.w.move_item(self.ids()[0], 1)
            self.assertEqual(len(warnings), 1, "one warning, not one per change")
            self.assertIn("No space left", warnings[0])
            self.assertEqual(self.w.toast_label.text(), "Still couldn't save.")
            self.answers.queue.append(CANCEL)
            self.w.close()
            self.assertTrue(self.w.isVisible(), "Cancel keeps the window open")
            self.assertIn("will be lost", self.answers.asked[-1])
        self.w.move_item(self.ids()[0], 1)  # saving works again
        self.assertFalse(self.w.save_failed)
        self.assertEqual(self.w.toast_label.text(), "Saved again.")
        self.assertEqual(store.load(), self.w.ws, "the changes made while failing were written")


class Shortcuts(WindowTest):
    def setUp(self):
        super().setUp()
        self.w.activateWindow()
        QTest.qWaitForWindowActive(self.w, 2000)
        pump()

    def key(self, k, mod=Qt.KeyboardModifier.NoModifier):
        QTest.keyClick(self.w, k, mod)
        pump()

    def test_navigation_keys(self):
        ids = self.ids()
        self.key(Qt.Key.Key_Right)
        self.assertEqual(self.w.selected, ids[1])
        self.key(Qt.Key.Key_PageDown)
        self.assertEqual(self.w.selected, ids[2])
        self.w.select(ids[1])
        self.key(Qt.Key.Key_Space)
        self.assertEqual(self.w.selected, ids[2])
        self.key(Qt.Key.Key_Left)
        self.key(Qt.Key.Key_PageUp)
        self.key(Qt.Key.Key_Left)  # already first
        self.assertEqual(self.w.selected, ids[0])

    def test_mode_and_full_screen(self):
        self.key(Qt.Key.Key_E, Qt.KeyboardModifier.ControlModifier)
        self.assertEqual(self.w.mode, "developer")
        self.key(Qt.Key.Key_F)
        self.assertTrue(self.w.presenting and not self.w.header.isVisible() and not self.w.tree.isVisible())
        self.key(Qt.Key.Key_Escape)
        self.assertTrue(not self.w.presenting and self.w.header.isVisible())

    @unittest.skipUnless(LECTURE.exists(), "manim/linear_regression is not on this computer")
    def test_keys_keep_working_in_a_slideshow(self):
        ids = self.ids()
        manim = next(i for i, x in enumerate(ids) if self.w.find_item(x)[2]["type"] == "manim")
        self.w.select(ids[manim - 1])
        self.key(Qt.Key.Key_Right)
        self.assertIsNotNone(self.w.player)
        self.assertIs(app().activeWindow(), self.w)
        self.key(Qt.Key.Key_Left)  # slideshow at its first step: goes to the previous item
        self.assertEqual(self.w.selected, ids[manim - 1])

    def test_tab_keys(self):
        self.key(Qt.Key.Key_2, Qt.KeyboardModifier.ControlModifier)
        self.assertEqual(self.w.pages.currentIndex(), 1)
        self.key(Qt.Key.Key_1, Qt.KeyboardModifier.ControlModifier)
        self.assertEqual(self.w.pages.currentIndex(), 0)

    def test_leaving_full_screen_from_outside_restores_the_window(self):
        self.key(Qt.Key.Key_F)
        self.assertTrue(self.w.presenting)
        self.w.showNormal()  # as the macOS green button or the window manager would
        pump()
        self.assertFalse(self.w.presenting)
        self.assertTrue(self.w.header.isVisible() and self.w.tree.isVisible())
        self.assertEqual(self.w.full_btn.text(), "Full screen")
        self.key(Qt.Key.Key_F)  # and F still works afterwards
        self.assertTrue(self.w.presenting and self.w.isFullScreen())
        self.key(Qt.Key.Key_Escape)

    def test_ignored_on_study_materials(self):
        self.w.switch_tab(1)
        before = self.w.selected
        self.key(Qt.Key.Key_Right)
        self.key(Qt.Key.Key_F)
        self.assertEqual(self.w.selected, before)
        self.assertFalse(self.w.presenting)


class Items(WindowTest):
    def setUp(self):
        super().setUp()
        self.w.set_mode("developer")

    def add(self, fill):
        n = len(self.ids())
        self.dialogs.queue.append(fill)
        self.w.edit_item(None)
        pump()
        return len(self.ids()) - n

    def test_add_each_type(self):
        def slide(d):
            d.title.setText("A slide")
            d.slide_body.setPlainText("Text with **bold**\n\n- one")
            d.folder.setCurrentIndex(d.folder.findData(dialogs.NEW_FOLDER))
            d.new_folder.setText("Mine")

        self.assertEqual(self.add(slide), 1)
        self.assertEqual(self.w.ws["folders"][-1]["name"], "Mine")
        self.assertEqual(store.load(), self.w.ws, "saved to disk")

        def yt(d):
            pick_type(d, "youtube"); d.title.setText("Video"); d.youtube.setText("youtu.be/aircAruvnKk")
        def video(d):
            pick_type(d, "video"); d.title.setText("Clip"); d.video_path.setText("manim/linear_regression/clips/720p/000.mp4")
        def link(d):
            pick_type(d, "link"); d.title.setText("Site"); d.link.setText("example.org")
        for fill, kind in ((yt, "youtube"), (link, "link")) + (((video, "video"),) if LECTURE.exists() else ()):
            self.assertEqual(self.add(fill), 1, kind)
            self.assertEqual(self.w.find_item(self.w.selected)[2]["type"], kind)

    @unittest.skipUnless(LECTURE.exists(), "manim/linear_regression is not on this computer")
    def test_add_manim(self):
        def fill(d):
            pick_type(d, "manim"); d.title.setText("LR"); d.manim.setText(str(LECTURE))
        self.assertEqual(self.add(fill), 1)
        pump(0.5)
        self.assertIsNotNone(self.w.player)

    def test_invalid_input_is_refused(self):
        def no_title(d):
            d.title.setText("")
        def bad_yt(d):
            pick_type(d, "youtube"); d.title.setText("x"); d.youtube.setText("https://example.com/v")
        def missing_file(d):
            pick_type(d, "video"); d.title.setText("x"); d.video_path.setText("/no/such/file.mp4")
        def bad_link(d):
            pick_type(d, "link"); d.title.setText("x"); d.link.setText("not a link")
        def bad_manim(d):
            pick_type(d, "manim"); d.title.setText("x"); d.manim.setText("prep")
        def new_folder_unnamed(d):
            d.title.setText("x"); d.folder.setCurrentIndex(d.folder.findData(dialogs.NEW_FOLDER))
        for fill in (no_title, bad_yt, missing_file, bad_link, bad_manim, new_folder_unnamed):
            self.assertEqual(self.add(fill), 0, fill.__name__)

    def test_edit_moves_between_folders(self):
        item_id = self.ids()[0]
        last_folder = self.w.ws["folders"][-1]["id"]

        def fill(d):
            self.assertEqual(d.title.text(), self.w.find_item(item_id)[2]["title"])
            d.title.setText("Renamed")
            d.folder.setCurrentIndex(d.folder.findData(last_folder))
        self.dialogs.queue.append(fill)
        self.w.edit_item(item_id)
        folder, index, item = self.w.find_item(item_id)
        self.assertEqual((folder["id"], index, item["title"]), (last_folder, len(folder["items"]) - 1, "Renamed"))

    def test_move_items_across_folders(self):
        folders = self.w.ws["folders"]
        last_of_first = folders[0]["items"][-1]["id"]
        order = self.ids()
        self.w.move_item(last_of_first, 1)  # into the next folder, at the top
        self.assertEqual(self.ids(), order)
        self.assertEqual(self.w.find_item(last_of_first)[0], folders[1])
        self.w.move_item(last_of_first, -1)
        self.assertEqual(self.w.find_item(last_of_first)[0], folders[0])
        first = self.ids()[0]
        before = json.dumps(self.w.ws)
        self.w.move_item(first, -1)
        self.assertEqual(json.dumps(self.w.ws), before, "moving the first item up does nothing")

    def test_delete_item(self):
        item_id = self.w.selected
        self.answers.queue.append(CANCEL)
        self.w.delete_item(item_id)
        self.assertIsNotNone(self.w.find_item(item_id))
        self.dialogs.queue.append(lambda d: "delete")
        self.w.edit_item(item_id)
        self.assertIsNone(self.w.find_item(item_id))
        self.assertTrue(self.w.find_item(self.w.selected))

    def test_delete_everything(self):
        for item_id in self.ids():
            self.w.delete_item(item_id)
        self.assertEqual((self.ids(), self.w.selected, self.w.player), ([], "", None))
        self.assertFalse(self.w.next_btn.isEnabled())


class Folders(WindowTest):
    def setUp(self):
        super().setUp()
        self.w.set_mode("developer")

    def test_new_rename_move_delete(self):
        w = self.w
        self.dialogs.queue.append(lambda d: d.name.setText("New one"))
        w.new_folder()
        fid = w.ws["folders"][-1]["id"]
        self.assertEqual(w.ws["folders"][-1]["name"], "New one")
        self.dialogs.queue.append(lambda d: d.name.setText("   "))  # refused
        w.edit_folder(fid)
        self.dialogs.queue.append(lambda d: d.name.setText("Renamed"))
        w.edit_folder(fid)
        self.assertEqual(w.find_folder(fid)["name"], "Renamed")
        w._reselect_folder(fid)
        w.move_selected(-1)
        self.assertEqual(w.ws["folders"][-2]["id"], fid)
        self.assertEqual(w._selected_node(), ("folder", fid))
        self.dialogs.queue.append(lambda d: "delete")
        w.edit_folder(fid)
        self.assertIsNone(w.find_folder(fid))

    def test_delete_folder_with_items_asks(self):
        w = self.w
        folder = w.ws["folders"][2]
        self.answers.queue.append(CANCEL)
        self.dialogs.queue.append(lambda d: "delete")
        w.edit_folder(folder["id"])
        self.assertIsNotNone(w.find_folder(folder["id"]))
        self.assertIn(f"{len(folder['items'])} items", self.answers.asked[-1])
        w.select(folder["items"][0]["id"])
        self.dialogs.queue.append(lambda d: "delete")
        w.edit_folder(folder["id"])
        self.assertIsNone(w.find_folder(folder["id"]))
        self.assertTrue(w.find_item(w.selected), "selection moves to an item that still exists")

    def test_folder_arrows(self):
        w = self.w
        w._reselect_folder(w.ws["folders"][0]["id"])
        self.assertFalse(w.up_btn.isEnabled())
        self.assertTrue(w.down_btn.isEnabled())
        w._reselect_folder(w.ws["folders"][-1]["id"])
        self.assertTrue(w.up_btn.isEnabled())
        self.assertFalse(w.down_btn.isEnabled())


class Materials(WindowTest):
    def setUp(self):
        super().setUp()
        self.w.set_mode("developer")
        self.mats = self.w.ws["materials"]

    def index(self, mid):
        return next(i for i, m in enumerate(self.w.ws["materials"]) if m["id"] == mid)

    def test_add_edit_move_delete(self):
        n = len(self.mats)

        def add(d):
            d.url.setText("arxiv.org/abs/1706.03762"); d.title.setText(""); d.category.setCurrentText("Papers")
        self.dialogs.queue.append(add)
        self.w.edit_material(None)
        m = self.w.ws["materials"][-1]
        self.assertEqual((len(self.w.ws["materials"]), m["title"], m["url"], m["category"]),
                         (n + 1, "arxiv.org", "https://arxiv.org/abs/1706.03762", "Papers"))
        first_cat = self.w.ws["materials"][0]["category"]
        self.dialogs.queue.append(lambda d: d.category.setCurrentText(first_cat))
        self.w.edit_material(m["id"])
        i = self.index(m["id"])
        self.assertEqual(i, max(j for j, x in enumerate(self.w.ws["materials"]) if x["category"] == first_cat),
                         "goes to the end of its new category")
        self.w.move_material(m["id"], -1)
        self.assertEqual(self.index(m["id"]), i - 1)  # the first category has several links
        self.dialogs.queue.append(lambda d: d.url.setText("not a url"))
        self.w.edit_material(m["id"])
        self.assertEqual(self.w.ws["materials"][self.index(m["id"])]["url"], "https://arxiv.org/abs/1706.03762")
        self.answers.queue.append(CANCEL)
        self.dialogs.queue.append(lambda d: "delete")
        self.w.edit_material(m["id"])
        self.assertEqual(len(self.w.ws["materials"]), n + 1)
        self.dialogs.queue.append(lambda d: "delete")
        self.w.edit_material(m["id"])
        self.assertEqual(len(self.w.ws["materials"]), n)
        self.assertEqual(store.load()["materials"], self.w.ws["materials"])

    def test_move_stays_within_category(self):
        cats = [m["category"] for m in self.w.ws["materials"]]
        last_of_first_cat = max(i for i, c in enumerate(cats) if c == cats[0])
        mid = self.w.ws["materials"][last_of_first_cat]["id"]
        before = [m["id"] for m in self.w.ws["materials"]]
        self.w.move_material(mid, 1)  # next row belongs to another category
        self.assertEqual([m["id"] for m in self.w.ws["materials"]], before)


class WorkspaceActions(WindowTest):
    def setUp(self):
        super().setUp()
        self.w.set_mode("developer")
        self.tmp = Path(tempfile.mkdtemp())

    def dialog(self):
        return winmod.WorkspaceDialog(self.w)

    def test_rename(self):
        d = self.dialog()
        d.name.setText("  ")
        d.save_name()
        self.assertTrue(d.error.text())
        d.name.setText("Caleb's prep")
        d.save_name()
        self.assertEqual((self.w.ws["name"], self.w.brand.text()), ("Caleb's prep", "Caleb's prep"))

    def test_export_import_reset(self):
        self.w.ws["name"] = "Exported"
        path = self.tmp / "w.json"
        with mock.patch.object(winmod.QFileDialog, "getSaveFileName", lambda *a, **k: (str(path), "")):
            self.dialog().export()
        self.assertEqual(json.loads(path.read_text())["workspace"]["name"], "Exported")
        self.dialog().reset()
        self.assertEqual(self.w.ws["name"], store.from_template()["name"])
        with mock.patch.object(winmod.QFileDialog, "getOpenFileName", lambda *a, **k: (str(path), "")):
            self.answers.queue.append(CANCEL)
            self.dialog().import_()
            self.assertNotEqual(self.w.ws["name"], "Exported")
            self.dialog().import_()
        self.assertEqual(self.w.ws["name"], "Exported")
        self.assertEqual(store.load(), self.w.ws)

    def test_bad_import_shows_error(self):
        bad = self.tmp / "bad.json"
        bad.write_text("{\"x\": 1}")
        before = json.dumps(self.w.ws)
        d = self.dialog()
        with mock.patch.object(winmod.QFileDialog, "getOpenFileName", lambda *a, **k: (str(bad), "")):
            d.import_()
        self.assertEqual(d.error.text(), "That file isn't an exported workspace.")
        self.assertEqual(json.dumps(self.w.ws), before)

    def test_reset_cancel(self):
        before = json.dumps(self.w.ws)
        self.answers.queue.append(CANCEL)
        self.dialog().reset()
        self.assertEqual(json.dumps(self.w.ws), before)


if __name__ == "__main__":
    unittest.main()
