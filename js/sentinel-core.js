// Sentinel deterministic core: a browser port of the mcp-git-sentinel checks.
// Pure functions, no network, no storage. Works in the browser and in Node tests.

const SECRET_PATTERNS = [
  ["AWS access key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["GitHub token", /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/],
  ["OpenAI-style API key", /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/],
  ["Slack token", /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/],
  ["Private key block", /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/],
  ["JWT", /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b/],
  ["Bearer token", /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/i],
];
const GENERIC_ASSIGN = /\b(api[_-]?key|secret|token|password|passwd|client[_-]?secret|access[_-]?key)\b\s*[:=]\s*["']([^"'\s]{8,})["']/i;
const PLACEHOLDER = /^(?:x+|\*+|changeme|example|placeholder|your[-_ ].*|test|dummy|redacted|<.*>|\$\{.*\}|process\.env.*|os\.environ.*)$/i;

const SMELLS = [
  [/(?<![.\w])print\s*\(/, "print() debug call"],
  [/\bconsole\.log\s*\(/, "console.log() debug call"],
  [/^\s*debugger\s*;?/, "debugger statement"],
  [/\bi?pdb\.set_trace\s*\(/, "pdb.set_trace() debugger call"],
  [/(?<![.\w])breakpoint\s*\(/, "breakpoint() debugger call"],
  [/^\s*except\s*:\s*(?:pass\b.*)?$/, "bare except clause"],
  [/\b(?:TODO|FIXME|XXX|HACK)\b/, "TODO/FIXME marker"],
  [/\beval\s*\(/, "eval() call"],
  [/\bexec\s*\(/, "exec() call"],
  [/\b(?:md5|sha1)\s*\(/i, "weak hash (md5/sha1)"],
  [/\bverify\s*=\s*False\b/, "TLS verification disabled"],
  [/\bshell\s*=\s*True\b/, "shell=True subprocess"],
];

export function redact(value) {
  if (!value || value.length <= 8) return "********";
  return value.slice(0, 4) + "…" + value.slice(-2) + ` (${value.length} chars)`;
}

export function parseDiff(diffText) {
  const files = [];
  let cur = null, newLine = 0, oldLine = 0;
  for (const raw of String(diffText || "").split(/\r?\n/)) {
    const m = raw.match(/^diff --git a\/(.+?) b\/(.+)$/);
    if (m) { cur = { path: m[2], oldPath: m[1], additions: 0, deletions: 0, added: [], removed: [] }; files.push(cur); continue; }
    if (!cur) { cur = { path: "(pasted text)", oldPath: "(pasted text)", additions: 0, deletions: 0, added: [], removed: [] }; files.push(cur); }
    const hunk = raw.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) { oldLine = +hunk[1]; newLine = +hunk[2]; continue; }
    if (raw.startsWith("+++") || raw.startsWith("---")) continue;
    if (raw.startsWith("+")) { cur.additions++; cur.added.push({ line: newLine++, text: raw.slice(1) }); }
    else if (raw.startsWith("-")) { cur.deletions++; cur.removed.push({ line: oldLine++, text: raw.slice(1) }); }
    else { newLine++; oldLine++; }
  }
  return files.filter(f => f.additions || f.deletions || f.path !== "(pasted text)");
}

function scanSecrets(files) {
  const out = [];
  for (const f of files) for (const { line, text } of f.added) {
    let hit = false;
    for (const [kind, re] of SECRET_PATTERNS) {
      const m = text.match(re);
      if (m) { out.push({ severity: "critical", kind, file: f.path, line, redacted: redact(m[0]), advice: "Revoke/rotate this credential now, then purge it from git history and add a secret scanner to CI." }); hit = true; break; }
    }
    if (hit) continue;
    const g = text.match(GENERIC_ASSIGN);
    if (g && !PLACEHOLDER.test(g[2])) {
      out.push({ severity: "high", kind: `Hardcoded ${g[1]}`, file: f.path, line, redacted: redact(g[2]), advice: "Move it to an environment variable or secret manager; rotate it if it was ever pushed." });
    }
  }
  return out;
}

const PY_DEF = /^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/;
const JS_DEF = /^\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)|^\s*(?:export\s+)?(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(([^)]*)\)\s*=>/;
const CLASS_DEF = /^\s*class\s+([A-Za-z_]\w*)/;
const DESTRUCTIVE = /\b(?:DROP\s+(?:TABLE|COLUMN|DATABASE)|ALTER\s+TABLE\s+\w+\s+DROP|TRUNCATE\s+TABLE)\b/i;

function symbols(lines) {
  const map = new Map();
  for (const { text } of lines) {
    let m = text.match(PY_DEF) || text.match(JS_DEF);
    if (m) { const name = m[1] || m[3]; const params = (m[2] ?? m[4] ?? "").split(",").map(s => s.trim()).filter(Boolean); map.set(name, { params, kind: "function" }); continue; }
    m = text.match(CLASS_DEF);
    if (m) map.set(m[1], { params: [], kind: "class" });
  }
  return map;
}

function scanBreaking(files) {
  const out = [];
  for (const f of files) {
    const before = symbols(f.removed), after = symbols(f.added);
    for (const [name, sym] of before) {
      if (name.startsWith("_")) continue;
      if (!after.has(name)) {
        out.push({ severity: "high", kind: `Removed public ${sym.kind}`, file: f.path, detail: name, advice: "Callers of this symbol will break. Keep a deprecated shim or document the removal in release notes." });
      } else {
        const oldP = sym.params, newP = after.get(name).params;
        const removedParams = oldP.filter(p => !newP.some(q => q.split("=")[0].trim() === p.split("=")[0].trim()));
        const addedRequired = newP.filter(p => !p.includes("=") && !oldP.some(q => q.split("=")[0].trim() === p.split("=")[0].trim()));
        if (removedParams.length || addedRequired.length) {
          out.push({ severity: "medium", kind: "Signature change", file: f.path, detail: `${name}(${oldP.join(", ")}) -> ${name}(${newP.join(", ")})`, advice: "Existing call sites may break; consider default values for new parameters." });
        }
      }
    }
    for (const { line, text } of f.added) {
      if (DESTRUCTIVE.test(text)) out.push({ severity: "high", kind: "Destructive migration", file: f.path, line, detail: text.trim().slice(0, 100), advice: "Confirm a backup/rollback plan and a two-phase (expand-contract) migration." });
    }
    // Major dependency bumps in manifests
    if (/(?:package\.json|requirements.*\.txt|pyproject\.toml)$/.test(f.path)) {
      const ver = (lines) => { const m = new Map(); for (const { text } of lines) { const d = text.match(/["']?([A-Za-z0-9_.-]+)["']?\s*[:=<>~^ ]+\s*["']?\^?~?(\d+)\.(\d+)\.(\d+)/); if (d) m.set(d[1].toLowerCase(), [+d[2], +d[3], +d[4]]); } return m; };
      const b = ver(f.removed), a = ver(f.added);
      for (const [pkg, v] of a) if (b.has(pkg) && v[0] > b.get(pkg)[0]) {
        out.push({ severity: "medium", kind: "Major dependency bump", file: f.path, detail: `${pkg} ${b.get(pkg).join(".")} -> ${v.join(".")}`, advice: "Read the upstream changelog for breaking changes before merging." });
      }
    }
  }
  return out;
}

function scanSmells(files) {
  const out = [];
  for (const f of files) for (const { line, text } of f.added) {
    for (const [re, label] of SMELLS) if (re.test(text)) { out.push({ severity: "low", kind: label, file: f.path, line, detail: text.trim().slice(0, 100) }); break; }
    if (text.length > 160) out.push({ severity: "low", kind: "Very long line", file: f.path, line, detail: `${text.length} chars` });
  }
  return out;
}

export function releaseNotesFromCommits(text) {
  const groups = { Features: [], Fixes: [], "Breaking changes": [], Other: [] };
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.replace(/^[0-9a-f]{7,40}\s+/i, "").trim();
    if (!line) continue;
    const m = line.match(/^(feat|fix|perf|refactor|docs|chore|test|build|ci)(\([^)]*\))?(!)?:\s*(.+)$/i);
    if (/^BREAKING[- ]CHANGE:/i.test(line)) groups["Breaking changes"].push(line.replace(/^BREAKING[- ]CHANGE:\s*/i, ""));
    else if (m) {
      if (m[3] === "!") groups["Breaking changes"].push(m[4]);
      else if (/^feat/i.test(m[1])) groups.Features.push(m[4]);
      else if (/^fix/i.test(m[1])) groups.Fixes.push(m[4]);
      else groups.Other.push(m[4]);
    } else groups.Other.push(line);
  }
  return Object.entries(groups).filter(([, v]) => v.length)
    .map(([k, v]) => `### ${k}\n` + v.map(x => `- ${x}`).join("\n")).join("\n\n");
}

let counter = 0;
export function scanDiff(diffText) {
  const files = parseDiff(diffText);
  const secrets = scanSecrets(files);
  const breaking = scanBreaking(files);
  const smells = scanSmells(files);
  const additions = files.reduce((s, f) => s + f.additions, 0);
  const deletions = files.reduce((s, f) => s + f.deletions, 0);
  const risk = secrets.some(s => s.severity === "critical") ? "CRITICAL"
    : secrets.length || breaking.some(b => b.severity === "high") ? "HIGH"
    : breaking.length ? "MEDIUM" : smells.length ? "LOW" : "CLEAN";
  const suggestions = [];
  if (secrets.length) suggestions.push("Rotate every leaked credential before merging — removing the line is not enough once it has been pushed.");
  if (breaking.length) suggestions.push("Add a migration note or compatibility shim for each breaking change, and bump the major version if you publish this package.");
  if (smells.length) suggestions.push("Clean up debug/TODO leftovers, or track them in an issue.");
  if (!suggestions.length) suggestions.push("No deterministic findings. Still review logic by hand — Sentinel checks patterns, not correctness.");
  return {
    report_id: `sentinel-${Date.now().toString(36)}-${++counter}`,
    risk_level: risk,
    summary: { files_changed: files.length, additions, deletions, secrets: secrets.length, breaking_changes: breaking.length, code_smells: smells.length },
    files: files.map(f => ({ path: f.path, additions: f.additions, deletions: f.deletions })),
    secrets, breaking_changes: breaking, code_smells: smells, suggestions,
    ran_locally: true,
  };
}

export const SAMPLE_DIFF = [
  "diff --git a/src/config.py b/src/config.py",
  "--- a/src/config.py",
  "+++ b/src/config.py",
  "@@ -1,4 +1,6 @@",
  " import os",
  '-API_KEY = os.environ["API_KEY"]',
  '+API_KEY = "sk-proj-FAKEFAKEFAKEFAKEFAKEFAKE1234"',
  "+print('debug config loaded')  # TODO remove",
  "diff --git a/src/api.py b/src/api.py",
  "--- a/src/api.py",
  "+++ b/src/api.py",
  "@@ -10,3 +10,3 @@",
  "-def fetch_user(user_id, include_profile=False):",
  "+def fetch_user(user_id, tenant_id):",
  "     return db.get(user_id)",
].join("\n");
