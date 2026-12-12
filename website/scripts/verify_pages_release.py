"""Verify the Pages checkout and its main push checks before accepting a release."""
import json
import os
import re
import subprocess
from pathlib import Path


CORE_JOBS = [
    "Tests on windows-latest",
    "Tests on macos-latest",
    "Linux core tests (Python 3.11)",
    "Linux core tests (Python 3.12)",
]


def checked_sha(authorized, event_sha):
    if not re.fullmatch(r"[0-9a-fA-F]{40}", authorized):
        raise ValueError("Enter the full 40-character authorized commit SHA.")
    checkout = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    if authorized.lower() != checkout or event_sha != checkout:
        raise ValueError(f"SHA mismatch: authorized={authorized}, checkout={checkout}, event={event_sha}")
    return checkout


def api(repository, endpoint, *fields):
    args = ["gh", "api", "--method", "GET", f"repos/{repository}/actions/{endpoint}"]
    for field in fields:
        args.extend(["-f", field])
    return json.loads(subprocess.check_output(args, text=True))


def successful_run(repository, workflow, sha, required_jobs):
    runs = api(
        repository, f"workflows/{workflow}/runs",
        "branch=main", "event=push", f"head_sha={sha}", "per_page=1",
    )["workflow_runs"]
    if not runs:
        raise ValueError(f"No main push run for {workflow} at {sha}")
    run = runs[0]
    if (run["head_branch"], run["event"], run["head_sha"], run["status"], run["conclusion"]) != (
        "main", "push", sha, "completed", "success"
    ):
        raise ValueError(f"{workflow} run {run['id']} is not a successful main push at {sha}")
    jobs = api(repository, f"runs/{run['id']}/jobs", "filter=latest")["jobs"]
    passed = [
        job["name"] for job in jobs
        if job["head_sha"] == sha and job["status"] == "completed" and job["conclusion"] == "success"
    ]
    if sorted(passed) != sorted(required_jobs):
        raise ValueError(f"{workflow} run {run['id']}: required {required_jobs}, passed at {sha}: {passed}")
    return run["id"]


def main():
    sha = checked_sha(os.environ["AUTHORIZED_SHA"], os.environ["GITHUB_SHA"])
    repository = os.environ["GITHUB_REPOSITORY"]
    core = successful_run(repository, "platform-tests.yml", sha, CORE_JOBS)
    web = successful_run(repository, "website-ci.yml", sha, ["web"])
    with Path(os.environ["GITHUB_OUTPUT"]).open("a", encoding="utf-8") as output:
        print(f"core_run_id={core}", f"website_run_id={web}", sep="\n", file=output)
    print(f"Verified {sha} against main push runs: core {core}, website {web}.")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, subprocess.CalledProcessError) as exc:
        raise SystemExit(str(exc)) from exc
