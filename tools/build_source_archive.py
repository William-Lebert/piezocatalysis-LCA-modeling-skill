#!/usr/bin/env python3
"""Build and audit a source or installable Skill ZIP from a committed Git snapshot."""

import argparse
import ast
import ctypes
import errno
import hashlib
from io import BytesIO
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unicodedata
import zipfile


ROOT = Path(__file__).resolve().parents[1]
SKILL = "piezocatalysis-lca-modeling"
PREFIX = SKILL + "-skill/"
ZIP_NAME = PREFIX.rstrip("/") + "-source.zip"
MANIFEST_NAME = "source-manifest.sha256.json"
CAPABILITIES = "assets/capabilities.json"
REGISTRY = "scripts/cli_operations.py"
CITATION_TOOL = f"{SKILL}/assets/examples/synthetic-capabilities/cite_package.py"
GUARD_DIR = f"{SKILL}/scripts/openlca_guard/"
GUARD_JAR = GUARD_DIR + "localhost-agent.jar"
ROOT_FILES = {
    ".gitattributes", ".gitignore", ".zenodo.json", "AGENTS.md", "CHANGELOG.md",
    "CITATION.cff", "LICENSE", "NOTICE.md", "README.md", "USER_MANUAL_BILINGUAL.md",
    "ACCESSIBILITY.md", "CODE_OF_CONDUCT.md", "CONTRIBUTING.md", "SECURITY.md",
}
REQUIRED = {
    "LICENSE", "NOTICE.md", "CITATION.cff", "README.md", f"{SKILL}/SKILL.md",
    f"{SKILL}/agents/openai.yaml", f"{SKILL}/scripts/openlca_local_launch.py", GUARD_JAR,
}
SOURCE_PATHS = (
    r"\.github/workflows/[^/]+\.yml",
    r"\.github/pull_request_template\.md",
    r"\.github/ISSUE_TEMPLATE/(?:bug_report|accessibility)\.md",
    r"docs/(?:development/)?[^/]+\.(?:md|txt)",
    r"platforms/(?:[^/]+/)?README\.md",
    r"tests/(?:fixtures/)?[^/]+\.py",
    r"tools/build_source_archive\.py",
    rf"{SKILL}/(?:SKILL\.md|agents/openai\.yaml)",
    rf"{SKILL}/references/[^/]+\.md",
    rf"{SKILL}/scripts/(?:openlca_guard/)?[^/]+\.py",
    rf"{SKILL}/scripts/openlca_guard/(?:README\.md|[^/]+\.java|localhost-agent\.jar)",
    re.escape(f"{SKILL}/{CAPABILITIES}"),
    rf"{SKILL}/assets/templates/[^/]+\.template\.(?:csv|json|md)",
    rf"{SKILL}/assets/examples/synthetic-[a-z0-9-]+/(?:[^/]+\.(?:csv|json|md|py)|requirements[^/]*\.txt)",
)
PRIVATE_SEGMENTS = {
    "__pycache__", "cache", "caches", "credentials", "databases", "outputs",
    "private", "raw-data", "secrets", "workspace",
}
WINDOWS_DEVICE = re.compile(r"(?:aux|con|nul|prn|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)", re.I)
PRIVATE_PATH = re.compile(r"(?<![\w./\\-])(?:/Users/|/home/|[a-z]:[\\/]+Users[\\/]+)[\w.-]+[\\/]", re.I)


def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), *args], stderr=subprocess.PIPE)


def check_path(path):
    parts = path.split("/")
    for index, part in enumerate(parts):
        hidden = part.startswith(".") and part not in ROOT_FILES and not (index == 0 and part == ".github")
        if (not part or hidden or part.endswith((" ", ".")) or part.casefold() in PRIVATE_SEGMENTS
                or any(char in '<>:"\\|?*' or ord(char) < 32 or ord(char) == 127 for char in part)
                or WINDOWS_DEVICE.match(part)):
            raise ValueError(f"non-distributable or non-portable path: {path!r}")
    if path not in ROOT_FILES and not any(re.fullmatch(pattern, path) for pattern in SOURCE_PATHS):
        raise ValueError(f"path is outside the public source layout: {path!r}")


def source_tree(repo, commit):
    tree = {}
    portable_paths = {}
    for entry in git(repo, "ls-tree", "-rz", "--full-tree", commit).split(b"\0"):
        if not entry:
            continue
        header, name = entry.split(b"\t", 1)
        mode, kind, oid = header.decode("ascii").split()
        path = name.decode("utf-8")
        # The independently versioned static site has its own build and distribution.
        if path.startswith("website/"):
            continue
        check_path(path)
        if kind != "blob" or mode not in ("100644", "100755"):
            raise ValueError(f"only regular source files are allowed: {path!r}")
        parts = path.split("/")
        for end in range(1, len(parts) + 1):
            prefix = "/".join(parts[:end])
            normalized = unicodedata.normalize("NFC", prefix.casefold())
            if portable_paths.setdefault(normalized, prefix) != prefix:
                raise ValueError(f"portable path collision: {path!r}")
        tree[path] = oid
    if missing := REQUIRED - tree.keys():
        raise ValueError("required source files missing: " + ", ".join(sorted(missing)))
    return tree


def check_guard(content, source, classes):
    expected = re.findall(rb"^GUARD_HASH = '([0-9a-f]{64})'$", source, re.MULTILINE)
    if expected != [hashlib.sha256(content).hexdigest().encode("ascii")]:
        raise ValueError("guard JAR SHA-256 does not match the launcher")
    with zipfile.ZipFile(BytesIO(content)) as archive:
        members = archive.namelist()
        if (len(set(members)) != len(members) or "META-INF/MANIFEST.MF" not in members
                or any(f"{name}.class" not in members for name in classes)
                or any(not member.endswith(".class") or member[:-6].split("$", 1)[0] not in classes
                       for member in members if member != "META-INF/MANIFEST.MF")):
            raise ValueError("guard JAR contains unexpected members")


def capability_bytes(skill):
    """Read only the literal registry. Never execute a script from the selected Git ref."""
    statements = ast.parse((skill / REGISTRY).read_bytes()).body
    if (len(statements) != 1 or not isinstance(statements[0], ast.Assign)
            or [getattr(t, "id", None) for t in statements[0].targets] != ["CAPABILITIES"]):
        raise ValueError("expected a single literal CAPABILITIES registry")
    data = ast.literal_eval(statements[0].value)
    if data["product"] != SKILL or data["entrypoint"] != "scripts/piezolca.py":
        raise ValueError("unexpected CLI identity or entrypoint")
    operations = data["operations"]
    if not operations or len({op["id"] for op in operations}) != len(operations):
        raise ValueError("missing or duplicate operation")
    examples = {path for op in operations for path in op["examples"]}
    for name in [data["entrypoint"], data["verification_example"], *sorted(examples)]:
        check_path(f"{SKILL}/{name}")
        if not (skill / name).is_file():
            raise ValueError(f"missing capability resource: {name}")
    return (json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode("utf-8")


def check_capabilities(skill):
    # Historical snapshots predate the registry and have no declaration.
    cli = skill / "scripts/piezolca.py"
    if not (skill / REGISTRY).exists() and not (skill / CAPABILITIES).exists():
        if not cli.exists() or b"from cli_operations import" not in cli.read_bytes():
            return
    if (skill / CAPABILITIES).read_bytes() != capability_bytes(skill):
        raise ValueError("stale capabilities.json, regenerate it from the CLI registry")


def write_capabilities(skill):
    data = capability_bytes(skill)
    target = skill / CAPABILITIES
    with tempfile.TemporaryDirectory(dir=target.parent) as temporary:
        path = Path(temporary) / target.name
        path.write_bytes(data)
        path.replace(target)


def check_archive(path, tree, git_format, unpacked, prefix=PREFIX):
    checksums = {}
    with zipfile.ZipFile(path) as archive:
        classes = {Path(name).stem for name in tree if name.startswith(GUARD_DIR) and name.endswith(".java")}
        for member in archive.infolist():
            if member.is_dir():
                continue
            name = member.filename.removeprefix(prefix)
            if not member.filename.startswith(prefix) or name not in tree or name in checksums:
                raise ValueError(f"unexpected or duplicate ZIP member: {member.filename!r}")
            content = archive.read(member)
            header = f"blob {len(content)}\0".encode("ascii")
            blob = hashlib.new(git_format, header)
            blob.update(content)
            if blob.hexdigest() != tree[name]:
                raise ValueError(f"ZIP bytes differ from Git: {name!r}")
            if name == GUARD_JAR:
                launcher = archive.read(prefix + f"{SKILL}/scripts/openlca_local_launch.py")
                check_guard(content, launcher, classes)
            else:
                text = content.decode("utf-8")
                if "\0" in text:
                    raise ValueError(f"binary data in a source file: {name!r}")
                if PRIVATE_PATH.search(text):
                    raise ValueError(f"local user path in a source file: {name!r}")
            destination = unpacked / name
            destination.parent.mkdir(parents=True, exist_ok=True)
            destination.write_bytes(content)
            checksums[name] = hashlib.sha256(content).hexdigest()
    if checksums.keys() != tree.keys():
        raise ValueError("ZIP is missing committed files: " + ", ".join(sorted(tree.keys() - checksums.keys())))
    check_capabilities(unpacked / SKILL)
    return checksums


def scan_secrets(unpacked, isolated):
    # Use the supplied scanner's default rules and a clean ignore path.
    environment = {key: value for key, value in os.environ.items() if not key.startswith("GITLEAKS_")}
    result = subprocess.run(
        ["gitleaks", "dir", "--redact=100", "--no-color", "--no-banner", "--ignore-gitleaks-allow",
         "--gitleaks-ignore-path", str(isolated), str(unpacked)],
        env=environment, capture_output=True, check=False,
    )
    if result.returncode:
        raise ValueError(f"Gitleaks failed or reported a potential credential (exit {result.returncode})")


def publish_package(package, output):
    """Move a completed directory into place without replacing an existing path."""
    if os.name == "nt":
        package.rename(output)
        return

    # POSIX rename can replace an empty destination directory.
    source, destination = os.fsencode(package), os.fsencode(output)
    libc = ctypes.CDLL(None, use_errno=True)
    try:
        if sys.platform == "darwin":
            rename_excl = ctypes.c_uint(0x00000004)
            result = libc.renamex_np(source, destination, rename_excl)
        elif sys.platform == "linux":
            at_fdcwd, rename_noreplace = -100, ctypes.c_uint(1)
            result = libc.renameat2(at_fdcwd, source, at_fdcwd, destination, rename_noreplace)
        else:
            raise OSError(errno.ENOTSUP, "exclusive directory rename unavailable", output)
    except AttributeError as exc:
        raise OSError(errno.ENOTSUP, "exclusive directory rename unavailable", output) from exc
    if result != 0:
        error = ctypes.get_errno()
        raise OSError(error, os.strerror(error), output)


def build(repo, ref, output, *, skill_only=False):
    commit = git(repo, "rev-parse", "--verify", "--end-of-options", ref + "^{commit}").decode("ascii").strip()
    tree = source_tree(repo, commit)
    prefix, zip_name, manifest_name = PREFIX, ZIP_NAME, MANIFEST_NAME
    if skill_only:
        notices = {"LICENSE", "NOTICE.md"}
        # Older snapshots predate the citation reader. Preserve their installation ZIP layout.
        if CITATION_TOOL in tree:
            notices.add("CITATION.cff")
        tree = {k: v for k, v in tree.items() if k.startswith(SKILL + "/") or k in notices}
        prefix, zip_name, manifest_name = "", SKILL + ".zip", "skill-manifest.sha256.json"
    git_format = git(repo, "rev-parse", "--show-object-format").decode("ascii").strip()
    if os.path.lexists(output):
        raise FileExistsError("output directory already exists")
    with tempfile.TemporaryDirectory(prefix="piezolca-source-", dir=output.parent) as directory:
        stage = Path(directory)
        package = stage / "package"
        package.mkdir()
        archive = package / zip_name
        # Archive text bytes consistently even when the local Git setup prefers CRLF.
        # Preserve the historical archive invocation for pre-website commits.
        roots = sorted({name.split("/", 1)[0] for name in tree})
        paths = ["--", *roots] if skill_only or git(repo, "ls-tree", commit, "website") else []
        git(repo, "-c", "core.autocrlf=false", "-c", "core.eol=lf",
            "archive", "--format=zip", "-6", f"--prefix={prefix}", f"--output={archive}", commit, *paths)
        checksums = check_archive(archive, tree, git_format, stage / "source", prefix)
        scan_secrets(stage / "source", stage)
        manifest = {
            "commit": commit,
            "archive": zip_name,
            "archive_sha256": hashlib.sha256(archive.read_bytes()).hexdigest(),
            "files": checksums,
        }
        with (package / manifest_name).open("x", encoding="utf-8", newline="\n") as stream:
            json.dump(manifest, stream, ensure_ascii=False, indent=2, sort_keys=True)
            stream.write("\n")
        try:
            publish_package(package, output)
        except FileExistsError as exc:
            raise FileExistsError("output directory already exists") from exc
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ref", help="committed Git ref to package (default HEAD)")
    parser.add_argument("--skill", action="store_true", help="package the installable Skill with notices and available citation metadata")
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--output", type=Path, help="new output directory with an existing parent")
    action.add_argument("--write-capabilities", action="store_true", help="regenerate the working tree declaration")
    args = parser.parse_args()
    try:
        if args.write_capabilities:
            if args.skill or args.ref is not None:
                parser.error("--write-capabilities uses the working tree, not an archive or ref")
            write_capabilities(ROOT / SKILL)
            return 0
        ref = args.ref if args.ref is not None else "HEAD"
        manifest = build(ROOT, ref, args.output.absolute(), skill_only=args.skill)
    except subprocess.CalledProcessError as exc:
        print(f"ERROR: Git failed while preparing the source archive (exit {exc.returncode})", file=sys.stderr)
        return 1
    except (OSError, ValueError, TypeError, KeyError, SyntaxError, zipfile.BadZipFile) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    print(f"PASS: {len(manifest['files'])} audited source files, SHA-256 {manifest['archive_sha256']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
