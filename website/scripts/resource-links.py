"""Check only the external URLs explicitly listed in the public resource directory."""
import concurrent.futures
import datetime
import json
from pathlib import Path
import subprocess

site = Path(__file__).resolve().parents[1]
items = json.loads((site/"src/content/resources.json").read_text(encoding="utf8"))
urls = sorted({r[k] for r in items for k in ("url","docs","github") if r[k]})
def observe(url):
    cmd = ["curl","--silent","--show-error","--location","--max-time","18","--output",
           "/dev/null","--write-out","%{http_code}",url]
    r = subprocess.run(cmd,capture_output=True,text=True)
    return url, int(r.stdout) if r.returncode==0 and r.stdout.isdigit() else 0
with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
    evidence = dict(pool.map(observe, urls))
date = datetime.datetime.now(datetime.timezone.utc).date().isoformat()
print(json.dumps({"checked":date,"http":evidence},indent=2))
