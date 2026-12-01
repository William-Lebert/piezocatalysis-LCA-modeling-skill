import ast
import base64
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from openlca_fixture_launch import fixture_command


class FixtureLaunchTests(unittest.TestCase):
    def test_windows_preserves_unicode_across_the_launcher_argument_boundary(self):
        java, libs = Path("java.exe"), Path("Vendor App") / "libs"
        script = Path("合成") / "café.py"
        args = ("e\u0301", "a 'quoted' argument", "", r"C:\合成\sample.csv")
        with patch("openlca_fixture_launch.sys.platform", "win32"):
            command = fixture_command(java, libs, script, *args, jvm_options=("-Xmx1400M",))

        self.assertEqual(command[:-2], [str(java), "-Xmx1400M", "-cp", str(libs / "*"),
                                        "org.python.util.jython"])
        self.assertEqual(command[-2], "-c")
        self.assertTrue(command[-1].isascii())
        assignment = next(node for node in ast.parse(command[-1]).body if isinstance(node, ast.Assign))
        payload = assignment.value.args[0].args[0].value
        self.assertEqual(json.loads(base64.b64decode(payload)), [str(script), *args])

    def test_direct_command_for_ascii_windows_and_unicode_macos(self):
        java, libs, script = Path("java"), Path("libs"), Path("fixture.py")
        for platform, argument in (("win32", "directory with spaces"), ("darwin", "合成 Café")):
            with self.subTest(platform=platform), patch("openlca_fixture_launch.sys.platform", platform):
                command = fixture_command(java, libs, script, argument)
                self.assertEqual(command, [str(java), "-cp", str(libs / "*"),
                                           "org.python.util.jython", str(script), argument])
