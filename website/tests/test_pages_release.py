"""Regression tests for Pages release authorization and mainline CI selection."""
import subprocess
import unittest
from unittest.mock import patch

from scripts import verify_pages_release as release


class CheckoutTests(unittest.TestCase):
    def test_authorized_commit_must_match_checkout_and_event(self):
        head = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
        self.assertEqual(release.checked_sha(head.upper(), head), head)
        for authorized, event in [("0" * 40, head), (head, "0" * 40),
                                  (head[:12], head), ("", head), ("x" * 40, head)]:
            with self.subTest(authorized=authorized, event=event), self.assertRaises(ValueError):
                release.checked_sha(authorized, event)


class MainPushTests(unittest.TestCase):
    sha = "a" * 40

    def setUp(self):
        self.run = dict(id=21, status="completed", event="push", head_branch="main",
                        head_sha=self.sha, conclusion="success")
        self.web = dict(name="web", head_sha=self.sha, status="completed", conclusion="success")

    def verify(self, runs, jobs):
        with patch.object(release, "api", side_effect=[{"workflow_runs": runs}, {"jobs": jobs}]):
            return release.successful_run("owner/repo", "website-ci.yml", self.sha, ["web"])

    def test_completed_run_and_web_job(self):
        self.assertEqual(self.verify([self.run], [self.web]), 21)

    def test_missing_or_ineligible_push_run(self):
        with self.assertRaises(ValueError):
            self.verify([], [])
        for wrong in [dict(status="in_progress"), dict(conclusion="failure"),
                      dict(event="pull_request"), dict(head_branch="feature"),
                      dict(head_sha="b" * 40)]:
            with self.subTest(wrong=wrong), self.assertRaises(ValueError):
                self.verify([dict(self.run, **wrong)], [self.web])

    def test_required_job_must_pass_on_the_same_sha(self):
        for wrong in [dict(conclusion="skipped"), dict(head_sha="b" * 40),
                      dict(status="queued"), dict(name="acceptance / web")]:
            with self.subTest(wrong=wrong), self.assertRaises(ValueError):
                self.verify([self.run], [dict(self.web, **wrong)])

    def test_four_core_jobs_required(self):
        jobs = [dict(self.web, name=name) for name in release.CORE_JOBS]
        for subset in [jobs, jobs[:-1]]:
            with patch.object(release, "api", side_effect=[
                {"workflow_runs": [self.run]}, {"jobs": subset},
            ]):
                args = ("owner/repo", "platform-tests.yml", self.sha, release.CORE_JOBS)
                if len(subset) == 4:
                    self.assertEqual(release.successful_run(*args), 21)
                else:
                    with self.assertRaises(ValueError):
                        release.successful_run(*args)
