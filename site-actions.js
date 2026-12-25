// Site actions: grounded, schema-validated, read-only capabilities this site
// offers to its own agents (and, via the manifest, to visiting agent sites).
// Every action runs locally in the caller's browser. None of them writes,
// sends, or stores anything.
import { scanDiff, SAMPLE_DIFF, releaseNotesFromCommits } from "./js/sentinel-core.js";

export const ACTIONS = [
  {
    name: "scan_diff",
    tool_name: "website_scan_diff",
    effect: "read",
    description: "Run Sentinel's deterministic checks on a unified git diff: leaked secrets (redacted), breaking changes, code smells, and diff statistics. Runs entirely in the browser.",
    input_schema: {
      type: "object",
      properties: { diff: { type: "string", description: "Unified git diff text." } },
      required: ["diff"], additionalProperties: false,
    },
    handler: ({ diff }) => scanDiff(diff),
  },
  {
    name: "get_sample_diff",
    tool_name: "website_get_sample_diff",
    effect: "read",
    description: "Return a small sample diff with a fake leaked key, for trying Sentinel safely.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
    handler: () => ({ diff: SAMPLE_DIFF, note: "The key in this sample is fake." }),
  },
  {
    name: "get_capabilities",
    tool_name: "website_get_capabilities",
    effect: "read",
    description: "Describe what Sentinel checks, its privacy model, and its limits.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
    handler: () => ({
      checks: ["leaked secrets in added lines", "removed public symbols and signature changes",
        "destructive database migrations", "major dependency bumps", "debug/TODO code smells", "diff statistics"],
      privacy: "Deterministic scanning runs in the visitor's browser. The diff is sent to an LLM only if the visitor supplies their own API key and chats with the agent; sly_data is deny-by-default and no peer site is contacted.",
      limits: "Pattern-based checks only; Sentinel does not prove code correct and can miss obfuscated secrets.",
      release_notes: "Grouping helper available in the page for conventional-commit messages.",
    }),
  },
];

export function validateArgs(action, args) {
  const schema = action.input_schema;
  if (typeof args !== "object" || args === null) return "arguments must be an object";
  for (const key of schema.required || []) if (!(key in args)) return `missing required argument: ${key}`;
  for (const [key, value] of Object.entries(args)) {
    const spec = (schema.properties || {})[key];
    if (!spec) { if (schema.additionalProperties === false) return `unknown argument: ${key}`; continue; }
    if (spec.type === "string" && typeof value !== "string") return `${key} must be a string`;
  }
  return null;
}

export function runAction(toolName, args) {
  const action = ACTIONS.find(a => a.tool_name === toolName);
  if (!action) return { ok: false, error: `unknown action: ${toolName}` };
  const problem = validateArgs(action, args || {});
  if (problem) return { ok: false, error: problem };
  try { return { ok: true, result: action.handler(args || {}) }; }
  catch (e) { return { ok: false, error: String(e && e.message || e) }; }
}

export { releaseNotesFromCommits };
