"""Run locally with: python3 -B -m unittest discover -s tests -p test_guarded_auto_merge.py

Requires Bash and jq. All GitHub CLI calls use a local fixture.
"""

import json
import os
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
from textwrap import dedent
import unittest


WORKFLOW = (
    Path(__file__).resolve().parents[1] / ".github/workflows/guarded-auto-merge.yml"
)
PR_NUMBER = "42"
VIEW = (
    "pr", "view", PR_NUMBER, "--json", "isDraft,baseRefName,headRefName,reviewDecision,labels"
)
CHECKS = ("pr", "checks", PR_NUMBER, "--json", "name,state")
MERGE = ("pr", "merge", PR_NUMBER, "--auto", "--squash")

# Record each call and return only the response supplied for that command.
GH_STUB = """\
import json
from pathlib import Path
import sys

args = sys.argv[1:]
with Path("calls.jsonl").open("a") as log:
    print(json.dumps(args), file=log)
if len(args) < 2 or args[0] != "pr":
    sys.exit("unexpected gh command")
replies = json.loads(Path("replies.json").read_text())
if args[1] not in replies:
    sys.exit("unexpected gh pr subcommand")
status, output = replies[args[1]]
if status == 0:
    print(json.dumps(output))
sys.exit(status)
"""


def labels(*names):
    return [{"name": name} for name in names]


def check(name, state="SUCCESS"):
    return {"name": name, "state": state}


class GuardedAutoMergeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Read the workflow's actual shell block without adding a YAML dependency.
        blocks = re.findall(
            r"^( +)run: \|\n((?:\1 +[^\n]*\n|\n)+)",
            WORKFLOW.read_text() + "\n",
            re.MULTILINE,
        )
        if len(blocks) != 1:
            raise AssertionError("Expected one literal run block in the workflow")
        cls.script = dedent(blocks[0][1])

    def run_workflow(
        self, *, number=PR_NUMBER, pr_fields=None, checks=None, fail_command=None
    ):
        pr = {
            "isDraft": False,
            "baseRefName": "main",
            "headRefName": "feature/release",
            "reviewDecision": "APPROVED",
            "labels": labels("automerge", "unrelated", "release-ready"),
        }
        pr.update(pr_fields or {})
        if checks is None:
            checks = [check("verify"), check("local-stack")]
        replies = {"view": (0, pr), "checks": (0, checks), "merge": (0, None)}
        if fail_command:
            replies[fail_command] = (17, None)

        with TemporaryDirectory() as directory:
            root = Path(directory)
            gh = root / "gh"
            gh.write_text(f"#!{sys.executable}\n{GH_STUB}")
            gh.chmod(0o700)
            (root / "replies.json").write_text(json.dumps(replies))
            log = root / "calls.jsonl"
            log.touch()
            result = subprocess.run(
                ["bash", "--noprofile", "--norc", "-c", self.script],
                cwd=root,
                env={
                    "PATH": f"{root}{os.pathsep}{os.environ.get('PATH', os.defpath)}",
                    "PR_NUMBER": number,
                },
                capture_output=True,
                text=True,
                timeout=5,
                check=False,
            )
            calls = [tuple(json.loads(line)) for line in log.read_text().splitlines()]
        return result, calls

    def assert_workflow(self, expected_calls, *, status=0, **fixtures):
        result, calls = self.run_workflow(**fixtures)
        self.assertEqual(result.returncode, status, result.stdout + result.stderr)
        self.assertEqual(calls, expected_calls)

    def test_event_without_pull_request_does_not_call_github(self):
        for number in ("", "null"):
            with self.subTest(number=number):
                self.assert_workflow([], number=number)

    def test_each_unmet_release_gate_skips_before_fetching_checks(self):
        cases = {
            "draft": {"isDraft": True},
            "other base": {"baseRefName": "develop"},
            "similar head prefix": {"headRefName": "feature-preview/release"},
            "nested feature name on other branch": {"headRefName": "fix/feature/release"},
            "review required": {"reviewDecision": "REVIEW_REQUIRED"},
            "changes requested": {"reviewDecision": "CHANGES_REQUESTED"},
            "no review decision": {"reviewDecision": None},
            "missing release label": {"labels": labels("automerge", "release-ready-later")},
            "missing auto-merge label": {"labels": labels("release-ready", "Automerge")},
            "no labels": {"labels": []},
        }
        for gate, fields in cases.items():
            with self.subTest(gate=gate):
                self.assert_workflow([VIEW], pr_fields=fields)

    def test_required_check_names_must_both_be_present(self):
        for checks in (
            [],
            [check("verify")],
            [check("local-stack")],
            [check("verify"), check("local-stack-preview")],
        ):
            with self.subTest(checks=checks):
                self.assert_workflow([VIEW, CHECKS], checks=checks)

    def test_any_unsuccessful_check_blocks_auto_merge(self):
        for name, state in (
            ("verify", "PENDING"),
            ("local-stack", "FAILURE"),
            ("optional", "FAILURE"),
            ("optional", "CANCELLED"),
            ("optional", "SKIPPED"),
            ("optional", "NEUTRAL"),
        ):
            with self.subTest(name=name, state=state):
                checks = [
                    check(item, state if item == name else "SUCCESS")
                    for item in ("verify", "local-stack", "optional")
                ]
                self.assert_workflow([VIEW, CHECKS], checks=checks)

    def test_successful_rerun_does_not_mask_an_unsuccessful_check_entry(self):
        self.assert_workflow(
            [VIEW, CHECKS],
            checks=[check("verify", "FAILURE"), check("local-stack"), check("verify")],
        )

    def test_all_gates_request_native_squash_auto_merge_once(self):
        self.assert_workflow(
            [VIEW, CHECKS, MERGE],
            checks=[check("lint"), check("local-stack"), check("verify")],
        )

    def test_cli_errors_fail_the_step_and_stop_further_calls(self):
        for command, calls in (
            ("view", [VIEW]),
            ("checks", [VIEW, CHECKS]),
            ("merge", [VIEW, CHECKS, MERGE]),
        ):
            with self.subTest(command=command):
                self.assert_workflow(calls, status=17, fail_command=command)
