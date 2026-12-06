"""Write the public batch inputs to stdout as a reproducible ZIP file."""
from io import BytesIO
from pathlib import Path
import sys
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

source = Path("../piezocatalysis-lca-modeling/assets/examples/synthetic-cycles")
buffer = BytesIO()
with ZipFile(buffer, "w") as archive:
    for name in sys.argv[1:]:
        entry = ZipInfo(name)  # Fixed ZIP epoch, independent of checkout timestamps.
        entry.create_system = 3
        entry.external_attr = 0o100644 << 16
        archive.writestr(entry, (source / name).read_bytes(), compress_type=ZIP_DEFLATED)
sys.stdout.buffer.write(buffer.getvalue())
