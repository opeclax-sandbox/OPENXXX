"""Offline checks for the generated CI Doctor and PR Fix workflows.

Run with: python3 -B -m unittest discover -s tests -p test_agentic_workflows.py
Requires PyYAML and Bash. Does not start agents or contact GitHub.
"""

import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest

import yaml

from test_pages_workflow import WorkflowLoader


WORKFLOWS = Path(__file__).resolve().parents[1] / ".github" / "workflows"


def load_workflow(filename):
    return yaml.load(
        (WORKFLOWS / filename).read_text(encoding="utf-8"), Loader=WorkflowLoader
    )


def step_with_env(job, variable):
    [step] = [step for step in job["steps"] if variable in step.get("env", {})]
    return step


class AgenticWorkflowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.doctor = load_workflow("ci-doctor.lock.yml")
        cls.pr_fix = load_workflow("pr-fix.lock.yml")
        cls.ci = load_workflow("ci.yml")

    def workflows(self):
        return (("CI Doctor", self.doctor), ("PR Fix", self.pr_fix))

    def assert_guard_mentions(self, job, *conditions):
        guard = " ".join(job["if"].split())
        for condition in conditions:
            self.assertIn(condition, guard)

    def output_policy(self, workflow):
        jobs = workflow["jobs"]
        agent_key = "GH_AW_SAFE_OUTPUTS_CONFIG"
        handler_key = "GH_AW_SAFE_OUTPUTS_HANDLER_CONFIG"
        advertised = json.loads(step_with_env(jobs["agent"], agent_key)["env"][agent_key])
        enforced = json.loads(
            step_with_env(jobs["safe_outputs"], handler_key)["env"][handler_key]
        )
        self.assertEqual(advertised, enforced)
        return enforced

    def test_ci_doctor_listens_for_completed_runs_from_existing_ci_branches(self):
        triggers = self.doctor["on"]
        self.assertEqual(set(triggers), {"workflow_run"})
        trigger = triggers["workflow_run"]
        self.assertEqual(trigger["workflows"], [self.ci["name"]])
        self.assertEqual(trigger["types"], ["completed"])
        self.assertCountEqual(trigger["branches"], ["main", "feature/**"])

    def test_ci_doctor_requires_failure_membership_and_same_repository(self):
        jobs = self.doctor["jobs"]
        pre_activation = jobs["pre_activation"]
        failure = "github.event.workflow_run.conclusion == 'failure'"
        self.assert_guard_mentions(pre_activation, failure)
        membership = step_with_env(pre_activation, "GH_AW_REQUIRED_ROLES")
        self.assertCountEqual(
            membership["env"]["GH_AW_REQUIRED_ROLES"].split(","),
            ["admin", "maintainer", "write"],
        )
        self.assertIn(
            f"steps.{membership['id']}.outputs.is_team_member == 'true'",
            pre_activation["outputs"]["activated"],
        )
        activation = jobs["activation"]
        self.assertEqual(activation["needs"], "pre_activation")
        self.assert_guard_mentions(
            activation,
            "needs.pre_activation.outputs.activated == 'true'",
            failure,
            "github.event.workflow_run != null",
            "github.event.workflow_run.repository != null",
            "github.event.workflow_run.repository.id == github.repository_id",
        )
        self.assertRegex(activation["if"], r"!\(*github\.event\.workflow_run\.repository\.fork")

    def test_ci_doctor_output_is_limited_to_one_diagnostic_issue(self):
        policy = self.output_policy(self.doctor)
        self.assertEqual(
            {name for name in policy if name.startswith("create_")},
            {"create_issue", "create_report_incomplete_issue"},
        )
        self.assertEqual(policy["create_issue"]["max"], 1)
        self.assertEqual(policy["create_issue"]["title_prefix"], "[CI Doctor] ")
        self.assertEqual(self.doctor["jobs"]["safe_outputs"]["permissions"], {"issues": "write"})

    def test_pr_fix_is_manual_and_requires_a_pull_request_number(self):
        triggers = self.pr_fix["on"]
        self.assertEqual(set(triggers), {"workflow_dispatch"})
        inputs = triggers["workflow_dispatch"]["inputs"]
        for name, required in (("pull_request_number", True), ("failed_run_id", False)):
            with self.subTest(input=name):
                self.assertEqual(inputs[name]["type"], "string")
                self.assertIs(inputs[name]["required"], required)

    def test_pr_fix_allows_only_one_draft_on_a_branch_covered_by_existing_ci(self):
        policy = self.output_policy(self.pr_fix)
        self.assertEqual(
            {name for name in policy if name.startswith("create_")},
            {"create_pull_request", "create_report_incomplete_issue"},
        )
        pull_request = policy["create_pull_request"]
        self.assertIs(pull_request["draft"], True)
        self.assertEqual(pull_request["max"], 1)
        self.assertEqual(pull_request["base_branch"], "feature/vod-platform-foundation")
        self.assertEqual(pull_request["allowed_base_branches"], [pull_request["base_branch"]])
        self.assertEqual(pull_request["branch_prefix"], "feature/agent-fix/")
        self.assertEqual(pull_request["allowed_branches"], ["feature/agent-fix/*"])
        self.assertIs(pull_request["preserve_branch_name"], True)
        for event in ("push", "pull_request"):
            with self.subTest(event=event):
                self.assertIn("feature/**", self.ci["on"][event]["branches"])

    def test_pr_fix_limits_patch_paths(self):
        pull_request = self.output_policy(self.pr_fix)["create_pull_request"]
        self.assertCountEqual(
            pull_request["allowed_files"],
            ["src/**", "test/**", "tests/**", "package.json", "package-lock.json",
             "tsconfig.json", "openapi/**"],
        )
        self.assertTrue(
            {"src/security/**", "src/domain/**", ".github/**", ".env*", "docs/**"}
            <= set(pull_request["excluded_files"])
        )
        self.assertIs(pull_request["exclude_lock_yml"], True)
        self.assertEqual(pull_request["protected_files_policy"], "request-review")

    def test_agent_has_no_write_permissions_and_observes_credit_limits(self):
        for name, workflow in self.workflows():
            with self.subTest(workflow=name):
                self.assertEqual(workflow["permissions"], {})
                agent = workflow["jobs"]["agent"]
                self.assertEqual(agent["needs"], "activation")
                self.assertEqual(agent["permissions"]["contents"], "read")
                self.assertNotIn("write", agent["permissions"].values())
                self.assert_guard_mentions(
                    agent,
                    "needs.activation.outputs.daily_ai_credits_exceeded != 'true'",
                    "needs.activation.outputs.daily_ai_credits_guardrail_status != 'quota_blocked'",
                )

    def test_output_processing_requires_successful_detection_and_an_agent_run(self):
        for name, workflow in self.workflows():
            with self.subTest(workflow=name):
                job = workflow["jobs"]["safe_outputs"]
                self.assertIn("detection", job["needs"])
                self.assertIn("agent", job["needs"])
                self.assert_guard_mentions(
                    job,
                    "!cancelled()",
                    "needs.agent.result != 'skipped'",
                    "needs.detection.result == 'success'",
                )

    def test_detection_runs_for_output_only_or_patch_only_but_skips_empty_runs(self):
        for name, workflow in self.workflows():
            # Execute only the local decision step; it needs no runner services.
            [step] = [
                step for step in workflow["jobs"]["detection"]["steps"]
                if step.get("id") == "detection_guard"
            ]
            output_type = "create_issue" if workflow is self.doctor else "create_pull_request"
            cases = (
                ("", "false", "false"),
                ("", "", "false"),
                (output_type, "false", "true"),
                ("", "true", "true"),
            )
            for output_types, has_patch, expected in cases:
                with self.subTest(workflow=name, outputs=output_types, patch=has_patch):
                    with TemporaryDirectory() as directory:
                        output = Path(directory) / "output"
                        result = subprocess.run(
                            ["/bin/bash", "--noprofile", "--norc", "-e", "-c", step["run"]],
                            cwd=directory,
                            env={
                                "GITHUB_OUTPUT": str(output),
                                "OUTPUT_TYPES": output_types,
                                "HAS_PATCH": has_patch,
                            },
                            capture_output=True,
                            text=True,
                            timeout=5,
                            check=False,
                        )
                        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                        self.assertEqual(
                            output.read_text(encoding="utf-8"), f"run_detection={expected}\n"
                        )
