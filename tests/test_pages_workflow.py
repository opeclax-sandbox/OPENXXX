"""Offline GitHub Pages workflow contract checks (requires PyYAML)."""

from pathlib import Path
import re
import unittest

import yaml


ROOT = Path(__file__).resolve().parents[1]


class WorkflowLoader(yaml.SafeLoader):
    """Use YAML 1.2 boolean spellings so GitHub's 'on' stays a string."""

    yaml_implicit_resolvers = {
        initial: [
            (tag, pattern) for tag, pattern in resolvers
            if tag != "tag:yaml.org,2002:bool"
        ]
        for initial, resolvers in yaml.SafeLoader.yaml_implicit_resolvers.items()
    }


WorkflowLoader.add_implicit_resolver(
    "tag:yaml.org,2002:bool",
    re.compile(r"^(?:true|True|TRUE|false|False|FALSE)$"),
    list("tTfF"),
)


class PagesWorkflowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        workflow = ROOT / ".github" / "workflows" / "deploy-pages.yml"
        cls.workflow = yaml.load(workflow.read_text(encoding="utf-8"), Loader=WorkflowLoader)

    def find_action(self, action):
        matches = [
            (job_id, index, step)
            for job_id, job in self.workflow["jobs"].items()
            for index, step in enumerate(job.get("steps", []))
            if step.get("uses", "").split("@", 1)[0].lower() == action
        ]
        self.assertEqual(len(matches), 1, f"Expected one invocation of {action}")
        return matches[0]

    def test_only_pushes_to_main_and_manual_dispatch_can_trigger_deploys(self):
        triggers = self.workflow["on"]
        self.assertEqual(set(triggers), {"push", "workflow_dispatch"})
        push = triggers["push"]
        self.assertEqual(push["branches"], ["main"])
        self.assertNotIn("tags", push)

    def test_packages_the_root_homepage_after_checkout_and_pages_configuration(self):
        upload_job, upload_index, upload = self.find_action("actions/upload-pages-artifact")
        checkout_job, checkout_index, _ = self.find_action("actions/checkout")
        configure_job, configure_index, _ = self.find_action("actions/configure-pages")

        self.assertEqual(checkout_job, upload_job)
        self.assertEqual(configure_job, upload_job)
        self.assertLess(checkout_index, configure_index)
        self.assertLess(configure_index, upload_index)

        artifact_path = Path(upload["with"]["path"])
        self.assertFalse(artifact_path.is_absolute())
        self.assertEqual((ROOT / artifact_path).resolve(), ROOT)
        self.assertTrue((ROOT / artifact_path / "index.html").is_file())

    def test_deploy_waits_for_the_artifact_and_exposes_the_deployed_url(self):
        upload_job, _, upload = self.find_action("actions/upload-pages-artifact")
        deploy_job, _, deploy = self.find_action("actions/deploy-pages")
        job = self.workflow["jobs"][deploy_job]
        needs = job["needs"]
        self.assertIn(upload_job, [needs] if isinstance(needs, str) else needs)
        self.assertEqual(
            upload.get("with", {}).get("name", "github-pages"),
            deploy.get("with", {}).get("artifact_name", "github-pages"),
        )
        self.assertEqual(job["environment"]["name"], "github-pages")
        self.assertRegex(
            job["environment"]["url"],
            r"^\$\{\{\s*steps\." + re.escape(deploy["id"]) + r"\.outputs\.page_url\s*\}\}$",
        )

    def test_checkout_and_deploy_have_the_required_permissions(self):
        checkout_job, _, _ = self.find_action("actions/checkout")
        deploy_job, _, _ = self.find_action("actions/deploy-pages")
        permissions = self.workflow.get("permissions", {})
        jobs = self.workflow["jobs"]

        self.assertEqual(jobs[checkout_job].get("permissions", permissions)["contents"], "read")
        deploy_permissions = jobs[deploy_job].get("permissions", permissions)
        self.assertEqual(deploy_permissions["pages"], "write")
        self.assertEqual(deploy_permissions["id-token"], "write")

    def test_new_runs_cancel_obsolete_deployments(self):
        concurrency = self.workflow["concurrency"]
        self.assertTrue(concurrency["group"].strip())
        self.assertNotIn("${{", concurrency["group"], "Deployments should share one fixed group")
        self.assertIs(concurrency["cancel-in-progress"], True)


if __name__ == "__main__":
    unittest.main()
