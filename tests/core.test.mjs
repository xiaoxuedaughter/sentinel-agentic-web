import test from "node:test";
import assert from "node:assert";
import { scanDiff, SAMPLE_DIFF, releaseNotesFromCommits, redact } from "../js/sentinel-core.js";
import { runAction } from "../site-actions.js";
import { validateNetwork } from "../js/runtime.js";
import { readFileSync } from "node:fs";

test("sample diff: fake key detected, redacted, CRITICAL", () => {
  const r = scanDiff(SAMPLE_DIFF);
  assert.equal(r.risk_level, "CRITICAL");
  assert.ok(r.secrets.length >= 1);
  assert.ok(!JSON.stringify(r).includes("FAKEFAKEFAKEFAKEFAKEFAKE1234"), "full secret must not appear in report");
  assert.ok(r.breaking_changes.some(b => b.kind === "Signature change"));
  assert.ok(r.code_smells.length >= 1);
  assert.equal(r.summary.files_changed, 2);
});
test("clean diff is CLEAN", () => {
  const r = scanDiff("diff --git a/a.py b/a.py\n--- a/a.py\n+++ b/a.py\n@@ -1 +1 @@\n-x = 1\n+x = 2\n");
  assert.equal(r.risk_level, "CLEAN");
});
test("placeholder and env references are not secrets", () => {
  const r = scanDiff('diff --git a/a.py b/a.py\n+++ b/a.py\n@@ -0,0 +1,2 @@\n+api_key = "changeme"\n+token = os.environ["TOKEN"]\n');
  assert.equal(r.secrets.length, 0);
});
test("removed public function is breaking; private is not", () => {
  const r = scanDiff("diff --git a/a.py b/a.py\n--- a/a.py\n+++ b/a.py\n@@ -1,2 +1 @@\n-def public_api(x):\n-def _helper(x):\n");
  assert.equal(r.breaking_changes.length, 1);
  assert.match(r.breaking_changes[0].detail, /public_api/);
});
test("release notes grouping", () => {
  const md = releaseNotesFromCommits("feat: add scan\nfix: null crash\nfeat!: drop py38");
  assert.match(md, /### Features\n- add scan/);
  assert.match(md, /### Breaking changes\n- drop py38/);
});
test("site action validates schema", () => {
  assert.equal(runAction("website_scan_diff", {}).ok, false);
  assert.equal(runAction("website_scan_diff", { diff: SAMPLE_DIFF, extra: 1 }).ok, false);
  assert.equal(runAction("website_scan_diff", { diff: SAMPLE_DIFF }).ok, true);
  assert.equal(runAction("website_nope", {}).ok, false);
});
test("published network validates", () => {
  const manifest = JSON.parse(readFileSync(new URL("../agent-manifest.json", import.meta.url)));
  const network = JSON.parse(readFileSync(new URL("../sentinel.network.json", import.meta.url)));
  const check = validateNetwork(manifest, network);
  assert.deepEqual(check.errors, []);
  assert.equal(check.agents.length, 5);
});
test("redact echoes no characters of the secret (F1)", () => {
  assert.equal(redact("hunter2!!"), "******** (9 chars)");
  assert.equal(redact(""), "********");
  assert.equal(redact(null), "********");
  const r = scanDiff('diff --git a/a.py b/a.py\n+++ b/a.py\n@@ -0,0 +1 @@\n+password = "hunter2!!"\n');
  assert.equal(r.secrets.length, 1);
  assert.equal(r.secrets[0].redacted, "******** (9 chars)");
  assert.ok(!JSON.stringify(r).includes("hunter"));
});
test("pasted diff sent to router only on explicit opt-in (F2)", () => {
  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /id="include-diff"/);
  assert.ok(!/id="include-diff"[^>]*checked/.test(html), "opt-in must default off");
  assert.match(app, /ask\(text, \$\("include-diff"\)\.checked\)/);
  assert.match(app, /ask\(b\.dataset\.q, false\)/, "example chips never include the diff");
  assert.ok(!/diff\|scan\|review/.test(app), "no keyword-triggered diff sending");
});
