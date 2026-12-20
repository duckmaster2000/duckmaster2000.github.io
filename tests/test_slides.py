import unittest

from tests.helpers import app, pump

app()
from prep import media  # noqa: E402


class SlideText(unittest.TestCase):
    def test_blocks(self):
        self.assertEqual(media.slide_html("one\ntwo\n\nthree"), "<p>one<br>two</p><p>three</p>")
        self.assertEqual(media.slide_html("- a\n* b\n• c"), "<ul><li>a</li><li>b</li><li>c</li></ul>")
        self.assertEqual(media.slide_html("1. a\n2) b"), "<ol><li>a</li><li>b</li></ol>")
        self.assertEqual(media.slide_html("intro\n- a\n1. b"), "<p>intro</p><ul><li>a</li></ul><ol><li>b</li></ol>")

    def test_subheadings(self):
        self.assertEqual(media.slide_html("# Big idea\nText"), "<h2>Big idea</h2><p>Text</p>")
        self.assertEqual(media.slide_html("- a\n## Next\n- b"), "<ul><li>a</li></ul><h2>Next</h2><ul><li>b</li></ul>")
        self.assertEqual(media.slide_html("#hashtag"), "<p>#hashtag</p>", "needs a space after #")
        self.assertEqual(media.slide_html("#### four"), "<p>#### four</p>")

    def test_inline_and_escaping(self):
        self.assertEqual(media.slide_html("**bold** and `x < y`"), "<p><b>bold</b> and <code>x &lt; y</code></p>")
        self.assertEqual(media.slide_html("<script>alert(1)</script> & co"),
                         "<p>&lt;script&gt;alert(1)&lt;/script&gt; &amp; co</p>")
        self.assertEqual(media.slide_html("## <b>x</b>"), "<h2>&lt;b&gt;x&lt;/b&gt;</h2>")
        self.assertEqual(media.slide_html("2 * 3 ** 4"), "<p>2 * 3 ** 4</p>")

    def test_empty(self):
        self.assertEqual(media.slide_html(""), "")
        self.assertEqual(media.slide_html(None), "")
        self.assertEqual(media.slide_html("\r\n\r\n"), "")

    def test_long_slide_still_fits(self):
        body = "\n\n".join(f"## Part {i}\n" + "A sentence that goes on for a while. " * 6 for i in range(8))
        view = media.SlideView({"title": "Long", "body": body})
        view.resize(960, 540)
        view.show()
        pump()
        img = view.grab().toImage()  # paints without error; text shrinks to fit (down to half size)
        self.assertFalse(img.isNull())
        view.close()


if __name__ == "__main__":
    unittest.main()
