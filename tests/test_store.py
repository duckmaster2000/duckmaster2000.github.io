import json
import tempfile
import unittest
from pathlib import Path

from tests.helpers import app, fresh

app()
from prep import store, template  # noqa: E402


class Addresses(unittest.TestCase):
    def test_safe_url(self):
        self.assertEqual(store.safe_url("example.org/a"), "https://example.org/a")
        self.assertEqual(store.safe_url("  http://x.io  "), "http://x.io")
        for bad in ["", "   ", None, 5, "javascript:alert(1)", "file:///etc/passwd", "nodots", "http://", "ftp://x.org"]:
            self.assertIsNone(store.safe_url(bad), bad)

    def test_host_of(self):
        self.assertEqual(store.host_of("https://www.kaggle.com/learn"), "kaggle.com")
        self.assertEqual(store.host_of("not a url"), "")

    def test_youtube(self):
        cases = {
            "https://www.youtube.com/watch?v=aircAruvnKk": ("aircAruvnKk", 0),
            "youtu.be/aircAruvnKk?t=90": ("aircAruvnKk", 90),
            "https://youtube.com/watch?v=aircAruvnKk&t=1m5s": ("aircAruvnKk", 65),
            "https://m.youtube.com/shorts/aircAruvnKk": ("aircAruvnKk", 0),
            "https://www.youtube-nocookie.com/embed/aircAruvnKk?start=30": ("aircAruvnKk", 30),
        }
        for url, (vid, start) in cases.items():
            self.assertEqual(store.youtube_info(url), {"id": vid, "start": start}, url)
        for bad in ["https://example.com/watch?v=aircAruvnKk", "https://youtube.com/watch?v=short", "", None]:
            self.assertIsNone(store.youtube_info(bad), bad)
        self.assertEqual(store.youtube_watch_url("youtu.be/aircAruvnKk?t=90"),
                         "https://www.youtube.com/watch?v=aircAruvnKk&t=90s")

    def test_manim_folder(self):
        self.assertEqual(store.manim_folder("manim/linear_regression/manifest.json"), "manim/linear_regression")
        self.assertEqual(store.manim_folder("manim/x/"), "manim/x")
        self.assertIsNone(store.manim_folder("  "))


class Normalize(unittest.TestCase):
    def test_template_keeps_everything(self):
        ws = store.from_template()
        raw_items = sum(len(f.get("items", [])) for f in template.TEMPLATE["folders"])
        self.assertEqual(sum(len(f["items"]) for f in ws["folders"]), raw_items, "a template item was dropped")
        self.assertEqual(len(ws["materials"]), len(template.TEMPLATE["materials"]), "a template link was dropped")
        self.assertEqual(ws["templateVersion"], store.template_version())

    def test_junk_is_cleaned(self):
        ws = store.normalize({
            "name": 5, "templateVersion": float("inf"),
            "folders": [7, {"name": "", "items": [1, {"type": "nope"}, {"type": "slide", "body": 3},
                                                 {"type": "youtube", "url": "bad"}, {"type": "link", "url": "x.org"}]}],
            "materials": [{"url": "bad"}, {"url": "a.org", "category": ""}],
        })
        self.assertEqual(ws["name"], "USAAIO Prep")
        self.assertEqual(ws["templateVersion"], 1)
        self.assertEqual(len(ws["folders"]), 1)
        self.assertEqual(ws["folders"][0]["name"], "Untitled folder")
        self.assertEqual([i["type"] for i in ws["folders"][0]["items"]], ["slide", "link"])
        self.assertEqual(ws["folders"][0]["items"][0]["body"], "")
        self.assertEqual(ws["materials"], [{"id": ws["materials"][0]["id"], "title": "a.org", "url": "https://a.org",
                                            "category": "General", "note": ""}])

    def test_duplicate_ids_are_replaced(self):
        ws = store.normalize({"folders": [{"id": "a", "items": [{"id": "a", "type": "slide"}, {"id": "a", "type": "slide"}]}]})
        ids = [ws["folders"][0]["id"]] + [i["id"] for i in ws["folders"][0]["items"]]
        self.assertEqual(len(set(ids)), 3)


class LoadSave(unittest.TestCase):
    def setUp(self):
        fresh()

    def test_first_run_writes_template(self):
        ws = store.load()
        self.assertTrue(store.workspace_file().exists())
        self.assertEqual(ws, store.load())

    def test_unreadable_files_are_kept(self):
        for i, raw in enumerate([b"{bad", b"\xff\xfe\x80", b"{\"templateVersion\": Infinity, \"folders\": []}"]):
            store.workspace_file().write_bytes(raw)
            ws = store.load()
            self.assertIsInstance(ws["folders"], list)
        kept = sorted(p.read_bytes() for p in store.data_dir().glob("workspace.unreadable-*.json"))
        self.assertEqual(kept, sorted([b"{bad", b"\xff\xfe\x80"]))  # Infinity parses, and is just cleaned

    def test_template_upgrade_once(self):
        old = store.from_template()
        old["templateVersion"] = 1
        old["folders"] = [f for f in old["folders"] if f["name"] != "Manim slideshows"]
        store.save(old)
        ws = store.load()
        self.assertTrue(any(f["name"] == "Manim slideshows" for f in ws["folders"]))
        ws["folders"] = [f for f in ws["folders"] if f["name"] != "Manim slideshows"]
        store.save(ws)
        self.assertFalse(any(f["name"] == "Manim slideshows" for f in store.load()["folders"]))

    def test_export_import_round_trip(self):
        ws = store.load()
        ws["name"] = "Round trip"
        path = Path(tempfile.mkdtemp()) / "w.json"
        store.export_to(ws, path)
        self.assertEqual(json.loads(path.read_text())["app"], "usaaio-prep")
        self.assertEqual(store.import_from(path), ws)

    def test_import_rejects(self):
        path = Path(tempfile.mkdtemp()) / "b.json"
        for raw in [b"[]", b"{}", b"{\"workspace\": {}}", b"\xff", b"nope"]:
            path.write_bytes(raw)
            with self.assertRaises(ValueError, msg=raw):
                store.import_from(path)
        with self.assertRaises(ValueError):
            store.import_from(path.with_name("missing.json"))


class Manifest(unittest.TestCase):
    def make(self, data):
        d = Path(tempfile.mkdtemp())
        (d / "manifest.json").write_text(data if isinstance(data, str) else json.dumps(data))
        return str(d)

    def test_rejects(self):
        for data in [{"slides": [], "variants": {"a": {}}}, "{oops", [1], {"slides": [{}], "variants": ["x"]},
                     {"slides": [{}], "variants": {"a": "x"}}]:
            with self.assertRaises(ValueError, msg=data):
                store.load_manifest(self.make(data))
        with self.assertRaises(ValueError):
            store.load_manifest(tempfile.mkdtemp())

    def test_cleans(self):
        m, _ = store.load_manifest(self.make({"slides": [1, {}], "variants": {"a": "x", "b": {"dir": "c"}},
                                               "beats": [3, {"slide": "1"}, {"slide": 5}, {"slide": True}, {"slide": 1}]}))
        self.assertEqual(m["slides"], [{}, {}])
        self.assertEqual(list(m["variants"]), ["b"])
        self.assertEqual(m["beats"], [{"slide": 1}])


if __name__ == "__main__":
    unittest.main()
