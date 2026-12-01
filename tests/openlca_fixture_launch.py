"""Build commands for the vendor Jython used by synthetic openLCA fixtures."""

import base64
import json
import sys


def fixture_command(java, libraries, script, *arguments, jvm_options=()):
    command = [str(java), *jvm_options, "-cp", str(libraries / "*"), "org.python.util.jython"]
    argv = [str(script), *map(str, arguments)]
    if sys.platform != "win32" or all(arg.isascii() for arg in argv):
        return command + argv

    # The Windows Java launcher can lose characters before Jython sees argv.
    payload = base64.b64encode(json.dumps(argv, ensure_ascii=True).encode("ascii")).decode("ascii")
    program = (
        "import base64, json, os, sys; from org.python.core import Py; "
        f"argv = json.loads(base64.b64decode('{payload}')); "
        "sys.argv = [Py.fileSystemEncode(arg) for arg in argv]; "
        "sys.path.insert(0, Py.fileSystemEncode(os.path.dirname(argv[0]))); "
        "execfile(sys.argv[0], {'__name__': '__main__', '__file__': sys.argv[0]})"
    )
    return command + ["-c", program]
