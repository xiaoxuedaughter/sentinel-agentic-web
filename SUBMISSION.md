# Devpost submission draft — Open Agentic Web Challenge
Deadline: 2027-01-12 00:00 CST. Status: DRAFT — not deployed, not submitted.

## Project name
Sentinel — PR Security Agent

## Tagline
Paste a diff, get a security report — a multi-agent reviewer that runs entirely in your browser.

## Description (paste into Devpost)
Sentinel is an agentic website for pull-request security review. It publishes a portable
multi-agent network (front agent + diff analyst, secret scanner, breaking-change auditor,
and release-notes writer) as a resolved, data-only network definition that any compatible
browser runtime can load and run locally.

What makes it different: the grounded capability is deterministic and private. The five
checks — leaked-secret detection (redacted reporting), breaking-change heuristics
(removed public symbols, signature changes, destructive migrations, major dependency
bumps), code smells, diff statistics, and release-notes grouping — are ported from my
open-source mcp-git-sentinel MCP server (46 tests) and run in the visitor's browser with
no API key and no upload. A visitor's diff never leaves the tab unless they explicitly
add their own LLM key (BYOK via Otari or any OpenAI-compatible router) and ask the agents
to explain and prioritize findings; the key is sent only to their chosen router.
Private context (sly_data) is deny-by-default with named-field allow rules, and the peer
policy is closed, so code under review cannot leak to a partner site.

Other agent websites can call Sentinel by its network URL and get the same grounded
actions (website_scan_diff, website_get_sample_diff, website_get_capabilities) —
for example, a coding agent site could have its generated patch security-checked by
Sentinel before showing it to its user, without either site running a server.

Built with: static HTML/CSS/JS, Neuro SAN data model (JSON form), JSON Schema tool
inputs, OpenAI-compatible BYOK inference. No backend.

## Links to fill after hosting
- Live site URL: TODO (GitHub Pages or Netlify — decision pending)
- Network URL: <site>/sentinel
- Source repo: TODO (mcp-git-sentinel + this site)
- Otari account email (only if Otari was used): TODO — state honestly whether the demo used Otari

## Screenshot checklist (take after deploy)
1. Hero + local scanner with sample diff loaded.
2. Local scan report: CRITICAL risk, redacted fake key, signature change, next steps.
3. BYOK settings open (key field empty/placeholder — never a real key).
4. Chat: agent calling website_scan_diff (trace line) + grounded explanation.
5. Chat declining an off-topic request ("Book me a flight").
6. agent-manifest.json / sentinel.network.json in the browser (public artifacts).

## 2-minute demo video script (record yourself speaking English; no AI voice)
Rules reminder: <2 min, public on YouTube, show the project running in the browser,
you narrate personally.

- 0:00–0:15 — "Hi, I'm Xianyang. This is Sentinel, an agentic website that reviews
  pull requests for security problems — entirely in your browser."
- 0:15–0:45 — Load sample diff, run local scan. "No API key, nothing uploaded. It found
  a leaked API key — shown redacted — a breaking signature change, and debug leftovers.
  Risk: critical, and it tells me to rotate the key first."
- 0:45–1:20 — Open BYOK settings, paste key (blur/skip the actual paste on camera),
  ask "Scan the sample and tell me what to fix first." Show the tool-call trace.
  "Now the agent network runs on my own key: the front agent calls the grounded
  scan_diff action and explains only what the tool actually found."
- 1:20–1:45 — Show agent-manifest.json and sentinel.network.json. "The site publishes
  its agent network as data, so another agent website can load Sentinel and run it in
  its visitor's browser. sly_data is deny-by-default — my diff can't leak to a peer."
- 1:45–2:00 — "Sentinel: deterministic checks ported from my open-source MCP server,
  private by default, composable by design. Thanks for watching."

## Pre-submit checklist
- [ ] Choose host (GitHub Pages / Netlify), deploy, confirm HTTPS + CORS on agent files
- [ ] Run official conformance check against the live URL; fix findings
- [ ] Real-key smoke: one chat turn on Otari end-to-end
- [ ] Screenshots (above), video recorded + uploaded public to YouTube
- [ ] Fill Devpost: URL, description, screenshots, video; submit before deadline
