import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from tests.helpers import ROOT, app

app()
from prep.main import single_instance_lock  # noqa: E402


class SingleInstance(unittest.TestCase):
    def test_second_lock_is_refused_until_released(self):
        path = Path(tempfile.mkdtemp()) / "app.lock"
        first = single_instance_lock(path)
        self.assertIsNotNone(first)
        self.assertIsNone(single_instance_lock(path))
        first.unlock()
        again = single_instance_lock(path)
        self.assertIsNotNone(again)
        again.unlock()

    def test_lock_of_a_dead_process_is_taken_over(self):
        path = Path(tempfile.mkdtemp()) / "app.lock"
        # another process takes the lock and dies without releasing it
        code = ("import sys, os; sys.path.insert(0, sys.argv[1]);"
                "from PySide6.QtCore import QCoreApplication; a = QCoreApplication([]);"
                "from prep.main import single_instance_lock; l = single_instance_lock(sys.argv[2]);"
                "assert l is not None; os._exit(0)")
        env = dict(os.environ)
        subprocess.run([sys.executable, "-c", code, str(ROOT), str(path)], check=True, env=env, timeout=60)
        self.assertTrue(path.exists(), "the dead process left its lock file behind")
        lock = single_instance_lock(path)
        self.assertIsNotNone(lock)
        lock.unlock()


if __name__ == "__main__":
    unittest.main()
