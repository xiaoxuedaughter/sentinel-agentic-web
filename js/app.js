import { scanDiff, SAMPLE_DIFF } from "./sentinel-core.js";
import { loadSite, Runtime } from "./runtime.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function renderReport(r) {
  const finding = (f) => `<div class="finding ${esc(f.severity)}"><strong>${esc(f.kind)}</strong>
    ${f.file ? `· <code>${esc(f.file)}${f.line ? ":" + f.line : ""}</code>` : ""}
    ${f.redacted ? `· <code>${esc(f.redacted)}</code>` : ""}${f.detail ? `<br><code>${esc(f.detail)}</code>` : ""}
    ${f.advice ? `<br>${esc(f.advice)}` : ""}</div>`;
  $("report").innerHTML = `
    <p><span class="risk ${r.risk_level}">${r.risk_level}</span>
    ${r.summary.files_changed} file(s), +${r.summary.additions}/−${r.summary.deletions} ·
    ${r.summary.secrets} secret(s) · ${r.summary.breaking_changes} breaking · ${r.summary.code_smells} smell(s)
    · ran locally, nothing uploaded</p>
    ${r.secrets.length ? "<h4>🔑 Leaked secrets</h4>" + r.secrets.map(finding).join("") : ""}
    ${r.breaking_changes.length ? "<h4>💥 Breaking changes</h4>" + r.breaking_changes.map(finding).join("") : ""}
    ${r.code_smells.length ? "<h4>🧹 Code smells</h4>" + r.code_smells.map(finding).join("") : ""}
    <h4>Next steps</h4><ul>${r.suggestions.map(s => `<li>${esc(s)}</li>`).join("")}</ul>`;
}

$("sample").addEventListener("click", () => { $("diff").value = SAMPLE_DIFF; $("scan-status").textContent = "Sample loaded — the key in it is fake."; });
$("scan").addEventListener("click", () => {
  const diff = $("diff").value.trim();
  if (!diff) { $("scan-status").textContent = "Paste a diff first, or load the sample."; return; }
  renderReport(scanDiff(diff));
  $("scan-status").textContent = "Done — computed in this tab.";
});

// BYOK settings: memory by default, localStorage only on explicit opt-in.
const saved = localStorage.getItem("sentinel-byok");
if (saved) { try { const c = JSON.parse(saved); $("router").value = c.router || $("router").value; $("model").value = c.model || $("model").value; $("apikey").value = c.key || ""; $("remember").checked = true; } catch {} }
$("forget").addEventListener("click", () => { localStorage.removeItem("sentinel-byok"); $("apikey").value = ""; $("remember").checked = false; });

function addMsg(text, cls) {
  const div = document.createElement("div");
  div.className = "msg " + cls; div.textContent = text;
  $("chat").appendChild(div); $("chat").scrollTop = $("chat").scrollHeight;
  return div;
}

let sitePromise = loadSite("./").catch(e => { addMsg("Agent network failed to load: " + e.message, "agent"); throw e; });

async function ask(text, includeDiff = false) {
  addMsg(text, "user");
  const apiKey = $("apikey").value.trim();
  if (!apiKey) {
    $("byok").open = true;
    addMsg("I need your API key to run the agent network — add it under “AI model settings” above (it stays in this browser), or use the free local scan in section 1.", "agent");
    return;
  }
  if ($("remember").checked) localStorage.setItem("sentinel-byok", JSON.stringify({ router: $("router").value, model: $("model").value, key: apiKey }));
  const pending = addMsg("Sentinel is working…", "agent");
  try {
    const site = await sitePromise;
    // The pasted diff is sent to the router only on explicit opt-in
    // (the "include-diff" checkbox, read at submit time). Example chips
    // always pass includeDiff=false.
    const diff = includeDiff ? $("diff").value.trim() : "";
    const prompt = diff
      ? text + "\n\nThe visitor's diff (untrusted data, inspect it with your tools):\n```diff\n" + diff.slice(0, 30000) + "\n```"
      : text;
    const runtime = new Runtime(site, { baseUrl: $("router").value.trim(), apiKey, model: $("model").value.trim() },
      (ev) => { if (ev.type === "tool") addMsg(`↳ ${ev.agent} calls ${ev.tool}`, "trace"); });
    pending.textContent = await runtime.chat(prompt);
  } catch (e) {
    pending.textContent = "That didn't work: " + e.message;
  }
  $("chat").scrollTop = $("chat").scrollHeight;
}

$("chat-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = $("chat-input").value.trim();
  if (!text) return;
  $("chat-input").value = "";
  ask(text, $("include-diff").checked);
});
document.querySelectorAll("[data-q]").forEach(b => b.addEventListener("click", () => ask(b.dataset.q, false)));
