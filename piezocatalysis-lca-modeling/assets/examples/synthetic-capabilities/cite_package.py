"""Print the packaged CITATION.cff after checking an independently supplied ZIP digest."""
import argparse
from io import BytesIO
from pathlib import Path
import re
import sys
from zipfile import BadZipFile, ZipFile

if __name__ == '__main__':
    sys.path.insert(0, str(Path(__file__).resolve().parent))
from inspect_package import PRODUCT, pinned_bytes


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('--sha256', required=True, help='expected SHA-256 from a trusted release record')
    args = parser.parse_args()
    pin = args.sha256.lower()
    try:
        if args.archive.is_dir():
            raise ValueError('expected the original ZIP file, got a directory')
        raw = pinned_bytes(args.archive, pin)
        with ZipFile(BytesIO(raw)) as package:
            names = [n for n in package.namelist()
                     if n in ('CITATION.cff', PRODUCT + '-skill/CITATION.cff')]
            if len(names) != 1:
                raise ValueError('missing or ambiguous CITATION.cff, consult the upstream release')
            if not re.fullmatch(rb'[0-9a-f]{40}(?:[0-9a-f]{24})?', package.comment):
                raise ValueError('missing or invalid Git commit in ZIP comment')
            citation = package.read(names[0])
            if not citation.decode('utf-8').strip():
                raise ValueError('empty CITATION.cff')
    except (OSError, ValueError, BadZipFile, RuntimeError) as exc:
        parser.exit(1, f'ERROR: {exc}\n')
    print(f'Git {package.comment.decode("ascii")}  SHA-256 {pin}', file=sys.stderr)
    sys.stdout.buffer.write(citation)


if __name__ == '__main__':
    main()
