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
        self.lang = self.canonical = self.refresh = ""
        self.controls = []
        self.ids = set()
        self.inline = []
        self.script = False
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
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
        if tag=="script": self.script=False
    def handle_data(self,data):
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
assert english==chinese and len(english-profiles)==14, (english,chinese)
assert "developer/xiaoyu-pu/index.html" in profiles
for prefix in ("","zh/"):
    roster=pages[dist/prefix/"developer/index.html"]
    member_links=[href.removeprefix(base+prefix)+"index.html" for href in roster.links
                  if href.startswith(base+prefix+"developer/") and href!=base+prefix+"developer/"]
    assert len(member_links)==len(profiles) and set(member_links)==profiles, (prefix,member_links,profiles)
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
for file in dist.rglob("*"):
    if not file.is_file() or file == batch_zip:continue
    assert file.suffix in {".html",".css",".js",".json",".svg",".txt"},file
    content=file.read_bytes()
    assert not re.search(rb'/(?:Users|home)/[\w.-]+/|[A-Z]:\\\\Users\\\\|BEGIN (?:RSA |EC )?PRIVATE KEY',content),file
home=pages[dist/"index.html"]
size=sum(len(gzip.compress((dist/urlsplit(x).path.removeprefix(base)).read_bytes())) for x in home.scripts)+sum(len(gzip.compress(x.encode())) for x in home.inline if x.strip())
assert size<=150*1024,size
print(f"{len(pages)} HTML pages, {len(english)} language pairs, {len(external)} external destinations; homepage initial JS gzip {size} bytes.")
if os.environ.get("PRINT_EXTERNAL"): print("\n".join(sorted(external)))
