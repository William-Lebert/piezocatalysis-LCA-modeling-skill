import json
import re
import unittest
from pathlib import Path


RELEASE_VERSION = "2.8.0"
RELEASE_DATE = "2026-12-30"
REPOSITORY = "https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill"

# Keep the last assigned version DOI separate until this release has its own.
ARCHIVED_VERSION = "2.7.0"
ARCHIVED_DATE = "2026-12-25"
VERSION_DOI = "10.5281/zenodo.25625835"
CONCEPT_DOI = "10.5281/zenodo.23813629"


class ZenodoMetadataTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        root = Path(__file__).resolve().parents[1]
        cls.metadata = json.loads((root / ".zenodo.json").read_text(encoding="utf-8"))
        cls.citation = (root / "CITATION.cff").read_text(encoding="utf-8")
        cls.readme = (root / "README.md").read_text(encoding="utf-8")
        cls.changelog = (root / "CHANGELOG.md").read_text(encoding="utf-8")

    def cff_scalar(self, text, key, indent=""):
        # The repository uses single-line CFF scalars. Fail on missing or
        # repeated keys rather than select one of two conflicting values.
        matches = re.findall(rf"^{indent}{key}:[ \t]*(.*)$", text, re.MULTILINE)
        self.assertEqual(len(matches), 1, f"CITATION.cff field {key}")
        value = matches[0].strip()
        self.assertTrue(value, f"CITATION.cff field {key} is empty")
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            return value[1:-1]
        return value

    def assert_zenodo_roles(self, metadata):
        self.assertEqual(
            [(entry["name"], entry["type"]) for entry in metadata["creators"]],
            [("Pu, Xiaoyu", "ProjectLeader")],
        )
        self.assertEqual(
            [(entry["name"], entry["type"]) for entry in metadata["contributors"]],
            [("Gu, Jing", "RelatedPerson")],
        )
        self.assertNotIn("version", metadata)
        self.assertNotIn("doi", metadata)

    def citation_section(self, readme, title):
        sections = re.findall(rf"^## {re.escape(title)}[ \t]*\n(.*?)(?=^## |\Z)", readme, re.M | re.S)
        self.assertEqual(len(sections), 1, f"README section {title}")
        return sections[0]

    def assert_citations(self, citation, metadata, readme, changelog):
        for cff_key, zenodo_key in (("title", "title"), ("type", "upload_type"), ("license", "license")):
            cited = self.cff_scalar(citation, cff_key)
            deposited = metadata[zenodo_key]
            if cff_key == "license":
                cited, deposited = cited.casefold(), deposited.casefold()
            self.assertEqual(cited, deposited, cff_key)

        authors = re.findall(r"^authors:[ \t]*\n(.*?)(?=^[^\s#]|\Z)", citation, re.M | re.S)
        self.assertEqual(len(authors), 1, "CITATION.cff authors")
        self.assertEqual(len(re.findall(r"^  -[ \t]+", authors[0], re.M)), 1, "sole author")
        author = re.sub(r"^  -[ \t]", "    ", authors[0], count=1, flags=re.M)
        family = self.cff_scalar(author, "family-names", "    ")
        given = self.cff_scalar(author, "given-names", "    ")
        creator, = metadata["creators"]
        self.assertEqual(f"{family}, {given}", creator["name"], "author name")
        orcid = self.cff_scalar(author, "orcid", "    ").removeprefix("https://orcid.org/")
        self.assertEqual(orcid, creator["orcid"], "ORCID")
        self.assertEqual(orcid, "0009-0002-3687-7560", "archived ORCID")

        self.assertEqual(self.cff_scalar(citation, "version"), RELEASE_VERSION, "release version")
        self.assertEqual(self.cff_scalar(citation, "date-released"), RELEASE_DATE, "release date")
        self.assertEqual(self.cff_scalar(citation, "repository-code"), REPOSITORY, "release repository")
        self.assertNotRegex(citation, r"(?m)^doi\s*:", "unconfirmed version DOI")
        for version, date in ((RELEASE_VERSION, RELEASE_DATE), (ARCHIVED_VERSION, ARCHIVED_DATE)):
            self.assertEqual(
                re.findall(rf"^## {re.escape(version)} — (.+)$", changelog, re.M),
                [date],
                f"CHANGELOG entry for {version}",
            )

        current = self.citation_section(readme, "软件引用 / Software citation")
        self.assertIn(f"**v{RELEASE_VERSION} · {RELEASE_DATE}**", readme, "README release date")
        self.assertIn(f"(v{RELEASE_VERSION})* [Computer software]. [GitHub]({REPOSITORY})", current,
                      "README release reference")
        self.assertIn("](CITATION.cff)", current)
        self.assertNotIn("10.5281/zenodo.", current, "README unconfirmed DOI")

        archived = self.citation_section(readme, "正式归档引用 / Archived software citation")
        self.assertNotIn("](CITATION.cff)", archived)
        heading = re.escape(ARCHIVED_VERSION)
        doi_links = re.findall(r"\]\(https://doi\.org/([^)\s]+)\)", archived)
        self.assertCountEqual(doi_links, [VERSION_DOI, CONCEPT_DOI], "README DOI links")
        self.assertRegex(
            archived,
            rf"(?m)^\S[^\n]*\(v{heading}\)[^\n]*\]\(https://doi\.org/{re.escape(VERSION_DOI)}\)",
            "README archive version and version DOI must be cited together",
        )
        self.assertIn(
            f"](https://zenodo.org/badge/DOI/{CONCEPT_DOI}.svg)](https://doi.org/{CONCEPT_DOI})",
            readme,
            "concept DOI badge",
        )

    def test_creator_and_contributor_roles(self):
        self.assert_zenodo_roles(self.metadata)

    def test_archived_fields_match(self):
        self.assert_citations(self.citation, self.metadata, self.readme, self.changelog)

    def test_development_entries_can_precede_archive(self):
        historical = self.changelog.removeprefix("# Changelog\n\n")
        for newer in ("## Unreleased", "## 2.2.1 — 2026-12-04"):
            with self.subTest(heading=newer):
                changelog = f"# Changelog\n\n{newer}\n\n- Development entry.\n\n{historical}"
                self.assert_citations(self.citation, self.metadata, self.readme, changelog)

    def test_wrong_or_missing_archive_reference_is_rejected(self):
        for doi in (VERSION_DOI, CONCEPT_DOI, "10.5281/zenodo.0", ""):
            with self.subTest(doi=doi), self.assertRaisesRegex(AssertionError, "unconfirmed version DOI"):
                self.assert_citations(self.citation + f"doi: {doi}\n", self.metadata, self.readme, self.changelog)
        cases = (
            ("citation", RELEASE_VERSION, ARCHIVED_VERSION, "release version"),
            ("citation", RELEASE_DATE, ARCHIVED_DATE, "release date"),
            ("citation", REPOSITORY, "https://example.org", "release repository"),
            ("readme", RELEASE_DATE, ARCHIVED_DATE, "README release date"),
            ("readme", f"(v{RELEASE_VERSION})", f"(v{ARCHIVED_VERSION})", "README release reference"),
            ("readme", "](CITATION.cff)", f"](CITATION.cff) {VERSION_DOI}", "README unconfirmed DOI"),
            ("readme", f"(v{ARCHIVED_VERSION})", "(v1.9.1)", "README archive version"),
            ("readme", VERSION_DOI, CONCEPT_DOI, "README DOI links"),
            ("readme", VERSION_DOI, "", "README DOI links"),
            ("changelog", RELEASE_DATE, ARCHIVED_DATE, "CHANGELOG entry"),
            ("changelog", ARCHIVED_DATE, "2026-11-28", "CHANGELOG entry"),
        )
        for field, original, replacement, error in cases:
            with self.subTest(field=field, value=replacement):
                inputs = dict(citation=self.citation, readme=self.readme, changelog=self.changelog)
                self.assertIn(original, inputs[field])
                inputs[field] = inputs[field].replace(original, replacement)
                with self.assertRaisesRegex(AssertionError, error):
                    self.assert_citations(metadata=self.metadata, **inputs)

    def test_comparable_zenodo_fields_cannot_drift(self):
        for key, value, error in (
            ("title", "Different software", "title"),
            ("upload_type", "dataset", "type"),
            ("license", "apache-2.0", "license"),
        ):
            with self.subTest(field=key), self.assertRaisesRegex(AssertionError, error):
                metadata = {**self.metadata, key: value}
                self.assert_citations(self.citation, metadata, self.readme, self.changelog)

    def test_orcid_and_author_list_drift_are_rejected(self):
        wrong_orcid = self.citation.replace("0009-0002-3687-7560", "0000-0000-0000-0000")
        extra_author = self.citation.replace("license:", '  - family-names: "Gu"\nlicense:', 1)
        for citation, error in ((wrong_orcid, "ORCID"), (extra_author, "sole author")):
            with self.subTest(error=error), self.assertRaisesRegex(AssertionError, error):
                self.assert_citations(citation, self.metadata, self.readme, self.changelog)

    def test_fixed_zenodo_version_and_doi_are_rejected(self):
        for field, value in (("version", ARCHIVED_VERSION), ("doi", VERSION_DOI)):
            with self.subTest(field=field), self.assertRaises(AssertionError):
                self.assert_zenodo_roles({**self.metadata, field: value})


if __name__ == "__main__":
    unittest.main()
