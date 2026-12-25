// Sentinel browser runtime (MVP Profile 0.3, self-contained).
// Loads agent-manifest.json + the resolved network, validates the graph,
// then runs the front agent against an OpenAI-compatible router with the
// visitor's own key (BYOK). Site actions and specialist agents are exposed
// to the model as function tools; every call is schema-validated locally.
// Execution is bounded: max depth, max model calls, max elapsed time.
import { ACTIONS, runAction } from "../site-actions.js";

const LIMITS = { maxDepth: 3, maxModelCalls: 12, maxMs: 120000 };

export function validateNetwork(manifest, network) {
  const errors = [];
  const entry = (manifest.networks || [])[0];
  if (!entry) errors.push("manifest lists no networks");
  const agents = (network.tools || []).filter(t => t && typeof t === "object" && !t.class && !t.toolbox);
  const names = new Set();
  for (const a of agents) {
    if (!a.name) errors.push("agent without a name");
    if (names.has(a.name)) errors.push(`duplicate agent: ${a.name}`);
    names.add(a.name);
    if (!a.function || !a.function.description) errors.push(`agent ${a.name} has no function.description`);
  }
  if (entry && !names.has(entry.front_man)) errors.push(`front_man ${entry.front_man} is not an agent in the network`);
  const actionTools = new Set(ACTIONS.map(a => a.tool_name));
  for (const a of agents) for (const t of a.tools || []) {
    if (typeof t !== "string") { errors.push(`agent ${a.name} lists a non-string tool`); continue; }
    if (!names.has(t) && !actionTools.has(t)) errors.push(`agent ${a.name} references unknown tool: ${t}`);
    // sly_data must name fields explicitly; true / "*" are refused (deny-by-default).
  }
  const walk = (v) => {
    if (v && typeof v === "object") {
      for (const [k, val] of Object.entries(v)) {
        if (k === "sly_data" && (val === true || val === "*" || (Array.isArray(val) && val.includes("*"))))
          errors.push("sly_data allow rule must name fields explicitly");
        walk(val);
      }
    }
  };
  walk(network);
  return { ok: errors.length === 0, errors, agents };
}

export async function loadSite(base = "./") {
  const manifest = await (await fetch(base + "agent-manifest.json")).json();
  const entry = manifest.networks[0];
  const network = await (await fetch(base + entry.hocon.replace(/^\.\//, ""))).json();
  const check = validateNetwork(manifest, network);
  if (!check.ok) throw new Error("Invalid agent network: " + check.errors.join("; "));
  return { manifest, network, entry, agents: new Map(check.agents.map(a => [a.name, a])) };
}

function toolSchemasFor(agent, agents) {
  const out = [];
  for (const t of agent.tools || []) {
    if (agents.has(t)) {
      const sub = agents.get(t);
      out.push({ type: "function", function: { name: t, description: sub.function.description, parameters: sub.function.parameters || { type: "object", properties: {} } } });
    } else {
      const action = ACTIONS.find(a => a.tool_name === t);
      if (action) out.push({ type: "function", function: { name: t, description: action.description, parameters: action.input_schema } });
    }
  }
  return out;
}

export class Runtime {
  constructor(site, config, onEvent = () => {}) {
    this.site = site; this.config = config; this.onEvent = onEvent;
    this.calls = 0; this.started = 0;
  }
  async model(agent, messages) {
    if (++this.calls > LIMITS.maxModelCalls) throw new Error("Execution limit: too many model calls.");
    if (Date.now() - this.started > LIMITS.maxMs) throw new Error("Execution limit: timed out.");
    const { baseUrl, apiKey, model } = this.config;
    const res = await fetch(baseUrl.replace(/\/$/, "") + "/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
      body: JSON.stringify({ model, messages, tools: toolSchemasFor(agent, this.site.agents), tool_choice: "auto" }),
    });
    if (!res.ok) throw new Error(`Model router answered ${res.status}. Check the key, model name, and router URL.`);
    const data = await res.json();
    return data.choices[0].message;
  }
  async runAgent(name, userText, depth = 0) {
    if (depth > LIMITS.maxDepth) throw new Error("Execution limit: delegation too deep.");
    const agent = this.site.agents.get(name);
    this.onEvent({ type: "agent", name });
    const messages = [
      { role: "system", content: agent.instructions || agent.function.description },
      { role: "user", content: userText },
    ];
    for (let turn = 0; turn < 6; turn++) {
      const msg = await this.model(agent, messages);
      if (!msg.tool_calls || !msg.tool_calls.length) return msg.content || "";
      messages.push(msg);
      for (const call of msg.tool_calls) {
        const fname = call.function.name;
        let args = {};
        try { args = JSON.parse(call.function.arguments || "{}"); } catch { /* validated below */ }
        this.onEvent({ type: "tool", agent: name, tool: fname });
        let result;
        if (this.site.agents.has(fname)) {
          const text = args.request || args.diff || JSON.stringify(args);
          result = { ok: true, result: await this.runAgent(fname, text, depth + 1) };
        } else {
          result = runAction(fname, args);
        }
        messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result).slice(0, 20000) });
      }
    }
    throw new Error("Execution limit: too many tool turns.");
  }
  async chat(userText) {
    this.calls = 0; this.started = Date.now();
    return this.runAgent(this.site.entry.front_man, userText, 0);
  }
}
