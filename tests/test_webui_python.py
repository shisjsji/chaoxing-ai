"""任务子进程解释器的解析。

Linux/macOS 的虚拟环境是 bin/python，Windows 才是 Scripts/python.exe；以前
只认 .venv/Scripts/python.exe，非 Windows 用户一保存配置就会被「找不到
.venv 解释器」挡住。这里把两种平台布局和兜底路径钉住。
"""

import os
import sys
import tempfile
import unittest
from pathlib import Path

from webui import server


class ResolvePythonTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = Path(self._tmp.name)

    @staticmethod
    def _touch(path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("", encoding="utf-8")

    def test_posix_venv_layout(self):
        if os.name == "nt":
            self.skipTest("POSIX 布局")
        self.assertEqual(
            server._venv_python(self.root).relative_to(self.root),
            Path(".venv/bin/python"),
        )

    def test_windows_venv_layout(self):
        if os.name != "nt":
            self.skipTest("Windows 布局")
        self.assertEqual(
            server._venv_python(self.root).relative_to(self.root),
            Path(".venv/Scripts/python.exe"),
        )

    def test_uses_dot_venv_when_present(self):
        venv = server._venv_python(self.root)
        self._touch(venv)
        self.assertEqual(server._resolve_python(self.root), venv)

    def test_falls_back_to_current_interpreter(self):
        self.assertEqual(server._resolve_python(self.root),
                         Path(sys.executable))

    def test_module_python_exists(self):
        # 回归点：源码运行时 PYTHON 必须是真实存在的解释器，否则 /api/config
        # 和 /api/start 都会在 _validate 里被拦下
        self.assertTrue(server.PYTHON.exists(), server.PYTHON)


if __name__ == "__main__":
    unittest.main()
