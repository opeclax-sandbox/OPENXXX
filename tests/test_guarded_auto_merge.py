"""Test the workflow's Bash step with Bash, jq, and PyYAML installed.

Run from the repository root: python3 tests/test_guarded_auto_merge.py
"""

import json
import os
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
import unittest

import yaml


WORKFLOW = (
    Path(__file__).resolve().parents[1]
    / ".github/workflows/guarded-auto-merge.yml"
)
ELIGIBLE_PR = {
    "isDraft": False,
    "baseRefName": "main",
    "headRefName": "feature/example",
    "reviewDecision": "APPROVED",
    "labels": [{"name": "release-ready"}, {"name": "automerge"}],
}
REQUIRED_CHECKS = [
    {"name": "verify", "state": "SUCCESS"},
    {"name": "local-stack", "state": "SUCCESS"},
]
VIEW = ("pr", "view", "42", "--json", "isDraft,baseRefName,headRefName,reviewDecision,labels")
CHECKS = ("pr", "checks", "42", "--json", "name,state")
MERGE = ("pr", "merge", "42", "--auto", "--squash")

# Only the commands used by the workflow have responses. Every argument is logged
# separately so quoting regressions and extra flags are visible to the tests.
FAKE_GH = r"""
printf '%s\0' "$@" >> "$GH_CALLS"
printf '\0' >> "$GH_CALLS"
case "$1 $2" in
  'pr view')   printf '%s\n' "$PR_JSON" ;;
  'pr checks') printf '%s\n' "$CHECKS_JSON" ;;
  'pr merge')  ;;
  *) exit 99 ;;
esac
if [[ "$2" == "$FAIL_COMMAND" ]]; then
  exit 7
fi
"""


class GuardedAutoMergeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        workflow = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))
        steps = workflow["jobs"]["request-auto-merge"]["steps"]
        cls.script, = (step["run"] for step in steps if "run" in step)
        cls.bash = shutil.which("bash")
        cls.jq = shutil.which("jq")
        if not cls.bash or not cls.jq:
            raise RuntimeError("These tests require bash and jq on PATH")

    def assert_workflow(
        self, expected_calls, *, pr=ELIGIBLE_PR, checks=REQUIRED_CHECKS,
        number="42", fail_command="", exit_code=0,
    ):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            bin_dir = root / "bin"
            bin_dir.mkdir()
            gh = bin_dir / "gh"
            gh.write_text(f"#!{self.bash}\n{FAKE_GH}", encoding="utf-8")
            gh.chmod(0o700)
            (bin_dir / "jq").symlink_to(self.jq)
            calls_file = root / "calls"
            calls_file.touch()
            # Limit PATH and replace the environment so the step cannot use real gh
            # credentials, shell startup files, or GitHub configuration.
            result = subprocess.run(
                [self.bash, "--noprofile", "--norc", "-eo", "pipefail", "-c", self.script],
                cwd=root,
                env={
                    "PATH": str(bin_dir),
                    "HOME": str(root),
                    "LC_ALL": "C",
                    "PR_NUMBER": number,
                    "PR_JSON": json.dumps(pr),
                    "CHECKS_JSON": json.dumps(checks),
                    "FAIL_COMMAND": fail_command,
                    "GH_CALLS": os.fspath(calls_file),
                },
                capture_output=True,
                text=True,
                timeout=3,
            )
            calls = [
                tuple(call.decode().split("\0"))
                for call in calls_file.read_bytes().split(b"\0\0")
                if call
            ]
        self.assertEqual(result.returncode, exit_code, result.stdout + result.stderr)
        self.assertEqual(calls, expected_calls, result.stdout + result.stderr)

    def test_requests_native_squash_auto_merge_for_eligible_pr(self):
        for checks in (REQUIRED_CHECKS, [
            {"name": "lint", "state": "SUCCESS"}, *reversed(REQUIRED_CHECKS),
        ]):
            with self.subTest(checks=checks):
                self.assert_workflow([VIEW, CHECKS, MERGE], checks=checks)

    def test_skips_events_without_a_pr_before_calling_github(self):
        for number in ("", "null"):
            with self.subTest(number=number):
                self.assert_workflow([], number=number)

    def test_rejects_ineligible_pr_before_querying_checks(self):
        for field, value in (
            ("isDraft", True),
            ("baseRefName", "release/main"),
            ("headRefName", "feature-example"),
            ("headRefName", "bugfix/feature/example"),
            ("reviewDecision", "REVIEW_REQUIRED"),
            ("reviewDecision", "CHANGES_REQUESTED"),
            ("reviewDecision", None),
            ("labels", []),
            ("labels", [{"name": "release-ready"}]),
            ("labels", [{"name": "automerge"}]),
            ("labels", [{"name": "release-ready"}, {"name": "automerge-later"}]),
        ):
            with self.subTest(field=field, value=value):
                self.assert_workflow([VIEW], pr={**ELIGIBLE_PR, field: value})

    def test_rejects_missing_or_unsuccessful_required_checks(self):
        for checks in (
            [],
            REQUIRED_CHECKS[:1],
            REQUIRED_CHECKS[1:],
            [REQUIRED_CHECKS[0], {"name": "local-stack-old", "state": "SUCCESS"}],
            [REQUIRED_CHECKS[0], {"name": "local-stack", "state": "PENDING"}],
            [REQUIRED_CHECKS[1], {"name": "verify", "state": "FAILURE"}],
        ):
            with self.subTest(checks=checks):
                self.assert_workflow([VIEW, CHECKS], checks=checks)

    def test_rejects_other_unsuccessful_checks_even_if_required_checks_pass(self):
        for name, state in (
            ("lint", "PENDING"),
            ("lint", "FAILURE"),
            ("lint", "SKIPPED"),
            ("verify", "CANCELLED"),
        ):
            with self.subTest(name=name, state=state):
                self.assert_workflow(
                    [VIEW, CHECKS],
                    checks=[*REQUIRED_CHECKS, {"name": name, "state": state}],
                )

    def test_stops_and_reports_github_cli_errors(self):
        for command, expected_calls in (
            ("view", [VIEW]),
            ("checks", [VIEW, CHECKS]),
            ("merge", [VIEW, CHECKS, MERGE]),
        ):
            with self.subTest(command=command):
                self.assert_workflow(expected_calls, fail_command=command, exit_code=7)


if __name__ == "__main__":
    unittest.main()
