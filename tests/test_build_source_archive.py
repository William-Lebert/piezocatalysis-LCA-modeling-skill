"""Exercise archive boundaries using local, fictional Git snapshots."""
import errno
import hashlib
from io import BytesIO
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
import build_source_archive as builder


@unittest.skipUnless(shutil.which("git"), "Git is needed for source-archive tests")
class SourceArchiveTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.repo = self.root / "repository"
        self.repo.mkdir()
        self.git("init", "-q")
        for filename in builder.REQUIRED:
            self.write(filename, (ROOT / filename).read_bytes())
        for source in (ROOT / builder.GUARD_DIR).glob("*.java"):
            self.write(source.relative_to(ROOT), source.read_bytes())
        self.write("README.md", b"Fictional source archive fixture.\n")
        self.write(f"{builder.SKILL}/assets/examples/synthetic-test/case.json", b"{}\n")
        self.commit()

    def git(self, *args):
        return subprocess.check_output(
            ["git", "-C", str(self.repo), "-c", "user.name=Fictional builder",
             "-c", "user.email=builder@example.invalid", "-c", "core.autocrlf=false", *args],
            stderr=subprocess.PIPE,
        )

    def write(self, name, content):
        path = self.repo / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)

    def commit(self):
        self.git("add", "-f", ".")
        self.git("commit", "-q", "-m", "Archive fixture")

    @unittest.skipUnless(shutil.which("gitleaks"), "Gitleaks is needed for the archive smoke test")
    def test_two_builds_match_and_use_only_the_commit(self):
        self.write(".env", b"untracked settings\n")
        self.write("raw-data/private.csv", b"untracked observations\n")
        self.write("tests/__pycache__/test.pyc", b"untracked cache\n")
        self.write("derby.log", b"untracked diagnostic\n")
        self.write("README.md", b"uncommitted change\n")
        first, second = self.root / "one", self.root / "two"
        manifest = builder.build(self.repo, "HEAD", first)
        self.assertEqual(builder.build(self.repo, "HEAD", second), manifest)
        self.assertNotIn(builder.MANIFEST_NAME, manifest["files"])
        self.assertNotIn(".env", manifest["files"])
        self.assertNotIn("derby.log", manifest["files"])
        for filename in (builder.ZIP_NAME, builder.MANIFEST_NAME):
            self.assertEqual((first / filename).read_bytes(), (second / filename).read_bytes())
        archived = first / manifest["archive"]
        self.assertEqual(hashlib.sha256(archived.read_bytes()).hexdigest(), manifest["archive_sha256"])
        self.assertEqual(json.loads((first / builder.MANIFEST_NAME).read_bytes()), manifest)
        with zipfile.ZipFile(archived) as source:
            self.assertEqual(source.read(builder.PREFIX + "README.md"), b"Fictional source archive fixture.\n")
        with self.assertRaisesRegex(FileExistsError, "already exists"):
            builder.build(self.repo, "HEAD", first)

    def install_registry(self):
        path = f"{builder.SKILL}/{builder.CAPABILITIES}"
        data = json.loads((ROOT / path).read_bytes())
        resources = {name for op in data["operations"] for name in op["examples"]}
        for name in {builder.REGISTRY, data["entrypoint"], data["verification_example"], *resources}:
            src = f"{builder.SKILL}/{name}"
            self.write(src, (ROOT / src).read_bytes())
        self.write(path, (ROOT / path).read_bytes())
        self.write(builder.CITATION_TOOL, (ROOT / builder.CITATION_TOOL).read_bytes())
        self.commit()
        return self.repo / path

    def test_skill_archive_uses_audited_commit_and_preserves_license_notices(self):
        declaration = self.install_registry()
        declaration.write_text("uncommitted", encoding="utf-8")
        self.write(f"{builder.SKILL}/assets/local.json", b"not tracked")
        with patch.object(builder, "scan_secrets") as scan:
            source = builder.build(self.repo, "HEAD", self.root / "source")
            install = builder.build(self.repo, "HEAD", self.root / "skill", skill_only=True)
        self.assertEqual(scan.call_count, 2)
        self.assertEqual(install["commit"], source["commit"])
        expected = {p: d for p, d in source["files"].items()
                    if p.startswith(builder.SKILL + "/") or p in {"LICENSE", "NOTICE.md", "CITATION.cff"}}
        self.assertEqual(install["files"], expected)
        self.assertNotIn(f"{builder.SKILL}/assets/local.json", expected)
        with zipfile.ZipFile(self.root / "skill" / install["archive"]) as archive:
            self.assertEqual(archive.read(f"{builder.SKILL}/{builder.CAPABILITIES}"),
                             (ROOT / builder.SKILL / builder.CAPABILITIES).read_bytes())
            self.assertEqual({p for p in archive.namelist() if not p.endswith("/")}, set(expected))

    def cite(self, archive, pin, success=True):
        helper = ROOT / builder.CITATION_TOOL
        run = subprocess.run(
            [sys.executable, "-I", "-B", "-S", str(helper), str(archive), "--sha256", pin],
            cwd=self.root, capture_output=True,
        )
        if success:
            self.assertEqual(run.returncode, 0, run.stderr)
            self.assertEqual(run.stdout, (ROOT / "CITATION.cff").read_bytes())
            self.assertIn(pin.lower().encode(), run.stderr)
            self.assertIn(self.git("rev-parse", "HEAD").strip(), run.stderr)
        else:
            self.assertEqual(run.returncode, 1, run.stderr)
            self.assertEqual(run.stdout, b"")
            self.assertNotIn(b"Traceback", run.stderr)
        return run.stderr

    def test_citation_uses_committed_metadata_and_an_independent_pin(self):
        self.install_registry()
        self.write("CITATION.cff", b"uncommitted author\n")
        for skill_only in (False, True):
            with self.subTest(skill_only=skill_only), patch.object(builder, "scan_secrets"):
                out = self.root / ("install" if skill_only else "source")
                manifest = builder.build(self.repo, "HEAD", out, skill_only=skill_only)
                archive = out / manifest["archive"]
                original = archive.read_bytes()
                pin = manifest["archive_sha256"]
                self.cite(archive, pin)
                archive.write_bytes(original + b"changed")
                self.assertIn(b"digest mismatch", self.cite(archive, pin, False))
                archive.write_bytes(original)
                self.cite(archive, pin)
                self.assertEqual(archive.read_bytes(), original)

    def test_citation_requires_zip_and_ignores_extracted_edits(self):
        self.install_registry()
        for skill_only in (False, True):
            with self.subTest(skill_only=skill_only), patch.object(builder, "scan_secrets"):
                out = self.root / ("install" if skill_only else "source")
                manifest = builder.build(self.repo, "HEAD", out, skill_only=skill_only)
                archive = out / manifest["archive"]
                pin = manifest["archive_sha256"]
                with zipfile.ZipFile(archive) as package:
                    package.extractall(out)
                directory = out if skill_only else out / builder.PREFIX
                (directory / "CITATION.cff").write_bytes(b"edited citation")
                self.assertIn(b"original ZIP", self.cite(directory, pin, False))
                self.cite(archive, pin.upper())

    def test_legacy_skill_layout_remains_citation_free(self):
        self.install_registry()
        (self.repo / builder.CITATION_TOOL).unlink()
        self.commit()
        out = self.root / "legacy"
        with patch.object(builder, "scan_secrets"):
            manifest = builder.build(self.repo, "HEAD", out, skill_only=True)
        self.assertNotIn("CITATION.cff", manifest["files"])
        self.assertIn(b"CITATION.cff", self.cite(out / manifest["archive"], manifest["archive_sha256"], False))

    def test_ambiguous_citation_or_missing_commit_is_rejected(self):
        path = self.root / "mixed.zip"
        for reason in ("two roots", "no commit"):
            with self.subTest(reason=reason):
                with zipfile.ZipFile(path, "w") as z:
                    z.writestr("CITATION.cff", b"first")
                    if reason == "two roots":
                        z.comment = b"1" * 40
                        z.writestr(builder.PREFIX + "CITATION.cff", b"second")
                self.cite(path, hashlib.sha256(path.read_bytes()).hexdigest(), False)

    def test_changed_declaration_or_missing_example_cannot_be_packaged(self):
        declaration = self.install_registry()
        raw = declaration.read_bytes()
        for problem in ("removed operation", "wrong format", "missing declaration", "missing example"):
            with self.subTest(problem=problem):
                data = json.loads(raw)
                if problem == "missing declaration":
                    declaration.unlink()
                elif problem == "missing example":
                    declaration.write_bytes(raw)
                    (self.repo / builder.SKILL / data["operations"][-1]["examples"][0]).unlink()
                else:
                    if problem == "removed operation":
                        data["operations"].pop()
                    else:
                        data["operations"][0]["output"] = "piezolca.doctor/99"
                    declaration.write_bytes((json.dumps(data, indent=2) + "\n").encode())
                self.commit()
                output = self.root / "package"
                for skill in (False, True):
                    with self.assertRaises((ValueError, FileNotFoundError)):
                        builder.build(self.repo, "HEAD", output, skill_only=skill)
                    self.assertFalse(output.exists())

    def test_capabilities_is_the_only_additional_asset_path(self):
        builder.check_path(f"{builder.SKILL}/assets/capabilities.json")
        for suffix in ("capabilities2.json", "capabilities.json.bak", "private.json", "capabilities/json"):
            with self.assertRaises(ValueError):
                builder.check_path(f"{builder.SKILL}/assets/{suffix}")

    def test_website_tree_is_excluded_from_core_package(self):
        self.write("website/package.json", b"{}")
        self.write("website/dist/index.html", b"site build")
        self.commit()
        with patch.object(builder, "scan_secrets"):
            manifest = builder.build(self.repo, "HEAD", self.root / "package")
        self.assertFalse(any(name.startswith("website/") for name in manifest["files"]))

    def test_forced_tracked_database_is_refused(self):
        self.write(f"{builder.SKILL}/assets/examples/synthetic-test/source.zolca", b"fictional\n")
        self.commit()
        output = self.root / "result"
        with self.assertRaisesRegex(ValueError, "outside the public source layout"):
            builder.build(self.repo, "HEAD", output)
        self.assertFalse(output.exists())

    def test_incomplete_manifest_leaves_the_output_path_reusable(self):
        output = self.root / "result"

        def fail_after_manifest_starts(_manifest, stream, **_options):
            stream.write("{")
            raise OSError(errno.ENOSPC, "simulated manifest write failure")

        with patch.object(builder, "scan_secrets"):
            with patch.object(builder.json, "dump", side_effect=fail_after_manifest_starts):
                with self.assertRaisesRegex(OSError, "simulated manifest write failure"):
                    builder.build(self.repo, "HEAD", output)
            self.assertEqual(set(self.root.iterdir()), {self.repo})
            manifest = builder.build(self.repo, "HEAD", output)
        self.assertEqual(json.loads((output / builder.MANIFEST_NAME).read_bytes()), manifest)
        self.assertEqual({p.name for p in output.iterdir()}, {builder.ZIP_NAME, builder.MANIFEST_NAME})

    def test_empty_output_created_immediately_before_publication_is_preserved(self):
        output = self.root / "result"
        publish = builder.publish_package

        def reserve_output_before_rename(staged, target):
            target.mkdir()
            publish(staged, target)

        with patch.object(builder, "scan_secrets"), patch.object(
            builder, "publish_package", side_effect=reserve_output_before_rename
        ):
            with self.assertRaisesRegex(FileExistsError, "output directory already exists"):
                builder.build(self.repo, "HEAD", output)
        self.assertEqual(list(output.iterdir()), [])

    def test_export_ignore_cannot_silently_remove_a_tracked_file(self):
        self.git("config", "core.autocrlf", "true")
        self.git("config", "core.eol", "crlf")
        self.write(".gitattributes", b"NOTICE.md export-ignore\n")
        self.commit()
        output = self.root / "result"
        with self.assertRaisesRegex(ValueError, "ZIP is missing committed files: NOTICE.md"):
            builder.build(self.repo, "HEAD", output)
        self.assertFalse(output.exists())

    def test_binary_disguised_as_csv_is_refused(self):
        self.write(f"{builder.SKILL}/assets/examples/synthetic-test/data.csv", b"hidden\0database")
        self.commit()
        with self.assertRaisesRegex(ValueError, "binary data in a source file"):
            builder.build(self.repo, "HEAD", self.root / "result")

    def test_machine_specific_home_path_is_refused(self):
        self.write("README.md", ("/" + "Users" + "/fictional/experiment\n").encode("utf-8"))
        self.commit()
        with self.assertRaisesRegex(ValueError, "local user path"):
            builder.build(self.repo, "HEAD", self.root / "result")

    def test_source_symlink_is_refused(self):
        path = self.repo / "docs" / "link.md"
        path.parent.mkdir()
        try:
            path.symlink_to("../README.md")
        except OSError:
            self.skipTest("file symlink creation is unavailable")
        self.commit()
        with self.assertRaisesRegex(ValueError, "only regular source files"):
            builder.build(self.repo, "HEAD", self.root / "result")

    @unittest.skipUnless(shutil.which("gitleaks"), "Gitleaks is needed for the detection test")
    def test_scanner_refuses_a_fictional_credential_in_committed_text(self):
        fake_key = "AK" + "IA" + "RX4V7T2HEZBDENQC"
        self.write("README.md", f'AWS_ACCESS_KEY_ID="{fake_key}"\n'.encode("utf-8"))
        self.commit()
        output = self.root / "result"
        with self.assertRaisesRegex(ValueError, "Gitleaks") as error:
            builder.build(self.repo, "HEAD", output)
        self.assertNotIn(fake_key, str(error.exception))
        self.assertFalse(output.exists())


class ArchivePolicyTests(unittest.TestCase):
    def test_private_and_nonportable_paths(self):
        for name in ("docs/private/results.md", "tools/secret.py", "docs/.env.txt",
                     "tests/__pycache__/cached.py", "docs/CON.md", "docs/../report.md",
                     "docs/another\\drive.md", f"{builder.SKILL}/assets/examples/real-case/data.csv"):
            with self.subTest(name=name), self.assertRaises(ValueError):
                builder.check_path(name)

    def test_guard_rejects_embedded_payload_even_with_matching_archive_hash(self):
        buffer = BytesIO()
        with zipfile.ZipFile(buffer, "w") as archive:
            archive.writestr("META-INF/MANIFEST.MF", "")
            archive.writestr("LocalhostAgent.class", b"fictional")
            archive.writestr("embedded/database.csv", b"fictional")
        binary = buffer.getvalue()
        digest = hashlib.sha256(binary).hexdigest()
        launcher = f"GUARD_HASH = '{digest}'\n".encode("ascii")
        with self.assertRaisesRegex(ValueError, "unexpected members"):
            builder.check_guard(binary, launcher, {"LocalhostAgent"})


if __name__ == "__main__":
    unittest.main()
