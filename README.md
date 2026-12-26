# Sentinel — PR Security Agent (agentic website)

Sentinel turns the open-source **mcp-git-sentinel** pull-request checks into an
[Open Agentic Web](https://cognizant-agenticweb.devpost.com) site: a static page that
publishes a portable multi-agent network other agent sites can load and run in the
caller's browser (MVP Profile 0.3).

**Try it:** paste a unified git diff → instant local report (leaked secrets, breaking
changes, code smells). No API key, no upload. Optionally add your own LLM key (BYOK,
e.g. Otari) and chat with the agent network for explanation and prioritization.

## Agent network

`sentinel_frontman` routes to four specialists — `diff_analyst`, `secret_scanner`,
`breaking_change_auditor`, `release_notes_writer` — and to three grounded, read-only
site actions: `website_scan_diff`, `website_get_sample_diff`, `website_get_capabilities`.
Every agent declares JSON-Schema inputs; `sly_data` is deny-by-default with named-field
allow rules only (`report_id`), so a visitor's diff never flows to a peer site.
`peer_policy` is closed; Sentinel calls no partners.

## Files

| File | Purpose |
| --- | --- |
| `index.html`, `styles.css`, `js/app.js` | Page: local scanner + BYOK chat |
| `agent-manifest.json` | Published index: network, front agent, router, peer policy, actions |
| `sentinel.network.json` | Resolved, data-only network definition (Neuro SAN data model, JSON form) |
| `links.json` | Peer-link map (empty: no partners) |
| `site-actions.js` | Schema-validated grounded actions |
| `js/sentinel-core.js` | Deterministic checks, ported from mcp-git-sentinel (46-test Python original) |
| `js/runtime.js` | Browser runtime: load → validate → bounded agent loop over an OpenAI-compatible router |
| `_headers` | Netlify CORS headers for the public agent files |
| `tests/core.test.mjs` | Node tests (`node --test tests/core.test.mjs`) |

## Privacy model

- Deterministic scanning is pure local computation; the diff is not transmitted.
  In BYOK chat the pasted diff is sent to the visitor-chosen router only if the
  visitor explicitly ticks "Include my pasted diff" (off by default); example
  buttons never include it.
- BYOK: the key lives in page memory (localStorage only on explicit opt-in), is sent
  only to the visitor-chosen router, and never appears in prompts, manifests, or peer requests.
- Secrets found in a diff are reported as a fixed `********` plus length only —
  no characters of the value are echoed, and the full value never enters the report.

## Run / deploy

Any static HTTPS host. Locally: `python3 -m http.server 8080` (chat needs a key whose
router allows browser CORS; the local scanner works offline).
On Netlify, `_headers` sets `Access-Control-Allow-Origin: *` on the three public agent
files so other agent sites can fetch them; GitHub Pages serves that header by default.
The network URL for peer callers is `<site-folder>/sentinel`.

## Limits

Pattern-based heuristics: Sentinel can miss obfuscated secrets and does not prove code
correct. Specialist delegation and tool turns are bounded (depth 3, 12 model calls, 120 s).
