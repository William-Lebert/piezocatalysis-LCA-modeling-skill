"""Validate every generated route/link, bilingual counterpart and the public artifact boundary."""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote,urljoin,urlsplit
import gzip
import hashlib
import json
from zipfile import ZipFile
import os
import re
import subprocess

dist = Path("dist")
base = (os.environ.get("SITE_BASE") or "/piezocatalysis-LCA-modeling-skill").rstrip("/") + "/"
origin = "https://william-lebert.github.io"
class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
        self.scripts = []
        self.anchors = []
        self.anchor_text = None
        self.lang = self.canonical = self.refresh = ""
        self.controls = []
        self.ids = set()
        self.inline = []
        self.script = False
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "a" and "href" in a:
            self.anchor_href = a["href"]
            self.anchor_text = []
        if tag in {"button","select","input","textarea","option","h1","h2","summary"}: self.controls.append((tag,a.get("type"),a.get("value") if tag=="option" else None))
        if tag == "meta" and a.get("http-equiv")=="refresh": self.refresh=a["content"]
        if tag == "html": self.lang = a["lang"]
        if "id" in a: self.ids.add(a["id"])
        if tag == "link" and a.get("rel")=="canonical": self.canonical=a["href"]
        if tag in {"a","link","script","img","astro-island"}:
            self.links.extend(a[k] for k in ("href","src","component-url","renderer-url") if a.get(k))
        if tag=="script":
            self.script=True
            if a.get("src"): self.scripts.append(a["src"])
    def handle_endtag(self,tag):
        if tag == "a" and self.anchor_text is not None:
            self.anchors.append(("".join(self.anchor_text).strip(), self.anchor_href))
            self.anchor_text = None
        if tag=="script": self.script=False
    def handle_data(self,data):
        if self.anchor_text is not None: self.anchor_text.append(data)
        if self.script:self.inline.append(data)
pages={}
for file in dist.rglob("*.html"):
    page=Page()
    page.feed(file.read_text(encoding="utf8"))
    pages[file]=page
english={p.relative_to(dist).as_posix() for p in pages if "zh" not in p.relative_to(dist).parts and p.name!="404.html"}
chinese={p.relative_to(dist/"zh").as_posix() for p in pages if "zh" in p.relative_to(dist).parts}
# Keep the existing site routes and require a bilingual detail page for every roster link.
profiles={p for p in english if p.startswith("developer/") and p!="developer/index.html"}
assert english==chinese and len(english-profiles)==17 and "data/sankey/index.html" in english and "data/target-trend/index.html" in english and "data/contributions/index.html" in english, (english,chinese)
assert "developer/xiaoyu-pu/index.html" in profiles
for prefix in ("","zh/"):
    plot_routes = ["data/contributions", "data/target-trend", "data/sankey"]
    for entry in ["workflows", "data"]:
        assert base+prefix+"data/contributions/" in pages[dist/prefix/entry/"index.html"].links
    for route in plot_routes:
        links = pages[dist/prefix/route/"index.html"].links
        for other in plot_routes:
            if other != route:
                assert base+prefix+other+"/" in links, (prefix, route, other)
    roster=pages[dist/prefix/"developer/index.html"]
    member_links=[href.removeprefix(base+prefix)+"index.html" for href in roster.links
                  if href.startswith(base+prefix+"developer/") and href!=base+prefix+"developer/"]
    assert len(member_links)==len(profiles) and set(member_links)==profiles, (prefix,member_links,profiles)
# Compare the rendered anchors with Git and the release metadata, independently of Astro.
repository = "William-Lebert/piezocatalysis-LCA-modeling-skill"
repo = f"https://github.com/{repository}"
sha = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
manual = f"{repo}/blob/{sha}/USER_MANUAL_BILINGUAL.md"
changelog = f"{repo}/blob/{sha}/CHANGELOG.md"
version_doi = re.search(r"^doi: (\S+)$", Path("../CITATION.cff").read_text(), re.M)[1]
concept_doi = re.search(r"badge/DOI/(10\.\d+/zenodo\.\d+)\.svg", Path("../README.md").read_text())[1]
historical = f"{repo}/blob/25d94f7e0dcae4d88eed6c541f4af787676e1d6e/"
build_source = f"{repo}/blob/{sha}/"
references = "piezocatalysis-lca-modeling/references/"
scripts = "piezocatalysis-lca-modeling/scripts/"
software_guides = [
    references + "backend-contract.md",
    references + "simapro-workflow.md",
    "piezocatalysis-lca-modeling/assets/examples/synthetic-brightway/README.md",
]
current_guides = {
    "learn": [references + name + ".md" for name in (
        "piezocatalysis-methodology", "evidence-and-data-quality", "cycle-lifetime",
        "calculation-and-qa", "global-sensitivity", "quick-start")],
    "workflows": [references + "task-routing.md", *software_guides, *(scripts + name + ".py" for name in (
        "real_case_intake", "evidence_chain", "domain_review", "experimental_foreground",
        "mapping_review", "mapping_coverage", "openlca_readonly", "lcia_coverage_matrix",
        "sensitivity_report", "research_delivery"))],
    "validation": ["platforms/README.md", *software_guides],
    "tools": [references + "tool-index.md"],
    "data": [references + "model-spec-schema.md"],
    "ecosystem": ["platforms/README.md"],
    "about": ["README.md"],
}
for prefix in ("", "zh/"):
    for route, paths in current_guides.items():
        links = pages[dist / prefix / route / "index.html"].links
        for path in paths:
            assert build_source + path in links, (prefix, route, path)
    assert f"{repo}/archive/{sha}.zip" in pages[dist / prefix / "workflows/index.html"].links
    validation = pages[dist / prefix / "validation/index.html"]
    assert (sha, f"{repo}/commit/{sha}") in validation.anchors, (prefix, sha)
    for label, workflow, variable in [
        ("核心 CI" if prefix else "Core CI", "platform-tests.yml", "CORE_CI_RUN_ID"),
        ("网站 CI" if prefix else "Website CI", "website-ci.yml", "WEBSITE_CI_RUN_ID"),
    ]:
        run_id = os.environ.get(variable)
        expected = (f"{repo}/actions/runs/{run_id}" if run_id else
                    f"https://api.github.com/repos/{repository}/actions/workflows/{workflow}/runs?head_sha={sha}")
        assert (label + " ↗", expected) in validation.anchors, (prefix, workflow, expected)
    evidence_label = "依据与范围 ↗" if prefix else "Evidence and scope ↗"
    evidence_links = [href for label, href in validation.anchors if label == evidence_label]
    assert evidence_links == [historical + path for path in (
        "docs/development/DEVELOPMENT_STATUS.md", scripts + "experimental_foreground.py",
        "platforms/README.md", "docs/real-case-validation-protocol.md",
        "docs/development/DEVELOPMENT_STATUS.md")], (prefix, evidence_links)
    for route in ["about", "learn", "ecosystem", "developer/xiaoyu-pu"]:
        assert manual in pages[dist / prefix / route / "index.html"].links, (prefix, route, manual)
    about = pages[dist / prefix / "about/index.html"]
    assert changelog in about.links, (prefix, changelog)
    for label, doi in [("版本 DOI" if prefix else "Version DOI", version_doi),
                       ("概念 DOI" if prefix else "Concept DOI", concept_doi)]:
        assert (f"{label} · {doi} ↗", f"https://doi.org/{doi}") in about.anchors, (prefix, doi)
for relative in english:
    assert pages[dist/relative].controls == pages[dist/'zh'/relative].controls, relative
external=set()
for file,page in pages.items():
    route=file.relative_to(dist).as_posix().removesuffix("index.html")
    url=origin+base+route
    assert page.lang==("zh-CN" if route.startswith("zh/") else "en")
    if route in {"about/developer/", "zh/about/developer/"}:
        target = base + route.replace("about/developer/", "developer/")
        assert page.refresh == "0; url=" + target and target in page.links, route
        assert page.canonical == origin + target, route
    elif file.name!="404.html":assert page.canonical==url,(url,page.canonical)
    for href in page.links:
        link=urlsplit(urljoin(url,href))
        if link.netloc!=urlsplit(origin).netloc:
            assert link.scheme=="https" and href not in page.scripts,href
            external.add(href)
            continue
        assert link.path.startswith(base),(file,href)
        target=dist/unquote(link.path.removeprefix(base))
        if target.is_dir():target=target/"index.html"
        assert target.is_file(),(file,href,target)
        if link.fragment and target in pages:assert unquote(link.fragment) in pages[target].ids,(target,link.fragment)
for href in external:
    m=re.search(r"/piezocatalysis-LCA-modeling-skill/blob/([0-9a-f]{40})/(.+)",href)
    if m:subprocess.run(["git","cat-file","-e",m[1]+":"+unquote(m[2]).split("#")[0]],check=True)
batch_zip = dist / "examples/synthetic-batch.zip"
source = Path("../piezocatalysis-lca-modeling/assets/examples/synthetic-cycles")
cases = json.loads((source / "batch.json").read_bytes())["cases"]
expected = {"batch.json", *(case["input"] for case in cases)}
with ZipFile(batch_zip) as archive:
    assert len(expected) == 4 and sorted(archive.namelist()) == sorted(expected)
    for name in expected:
        assert archive.read(name) == (source / name).read_bytes() == (batch_zip.parent / name).read_bytes(), name
    for case in cases:
        assert hashlib.sha256(archive.read(case["input"])).hexdigest() == case["sha256"], case["id"]
sample_csv = dist / "single-run-example.csv"
assert sample_csv.read_bytes() == Path("public/single-run-example.csv").read_bytes()
# Publish only these reviewed synthetic openLCA exports.
workbooks = {
    "n17-polar.xlsx": "86b7472c5826fc98ea92512b10831fce200909261e5f090e5ffb17d854163fed",
    "n17-upstream.xlsx": "a2a95ca51153f71679c7f6abb09338f8221db034b011c35313c4c9302db94f43",
    "n17-openlca.xlsx": "3ad2db5e9a52d548667cba8f11ed634dff5cd36bad3e63ce042b2f062e27c32f",
    "n17-45mg.xlsx": "afce5417189ded0618802f62680b1cac5a32f745982f0cc9d5e7db0f1c94293c",
    "n17-180mg.xlsx": "a49093334c0323a362289e278158bc99618d88d985555ad8796f9a5920d20a25",
}
for name, digest in workbooks.items():
    assert hashlib.sha256((dist / name).read_bytes()).hexdigest() == digest, name
for file in dist.rglob("*"):
    if not file.is_file() or file == batch_zip or file.relative_to(dist).as_posix() in workbooks:continue
    assert file == sample_csv or file.suffix in {".html",".css",".js",".json",".svg",".txt"},file
    content=file.read_bytes()
    assert not re.search(rb'/(?:Users|home)/[\w.-]+/|[A-Z]:\\\\Users\\\\|BEGIN (?:RSA |EC )?PRIVATE KEY',content),file
home=pages[dist/"index.html"]
size=sum(len(gzip.compress((dist/urlsplit(x).path.removeprefix(base)).read_bytes())) for x in home.scripts)+sum(len(gzip.compress(x.encode())) for x in home.inline if x.strip())
assert size<=150*1024,size
print(f"{len(pages)} HTML pages, {len(english)} language pairs, {len(external)} external destinations; homepage initial JS gzip {size} bytes.")
if os.environ.get("PRINT_EXTERNAL"): print("\n".join(sorted(external)))
