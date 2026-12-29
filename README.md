<p align="center">
  <img src="docs/assets/icon-128.png" alt="SkillAnvil Logo" width="76" height="76">
</p>

<h1 align="center">SkillAnvil</h1>

<p align="center">
  <strong>Audit, compress, sync, and package AI Agent Skills (<code>SKILL.md</code>) across 6 coding agents.</strong>
</p>

<p align="center">
  <a href="https://theghost-s.github.io/skillanvil/"><strong>Live In-Browser Scanner</strong></a> ·
  <a href="https://zaedsafy.gumroad.com/l/ixaukh"><strong>8 Pro Skills Vault ($19)</strong></a> ·
  <a href="chrome-extension/CHROMEWEBSTORE.md"><strong>Chrome Extension (MV3)</strong></a>
</p>

<p align="center">
  <img alt="Node >=20" src="https://img.shields.io/badge/node-%3E%3D20-15171a?style=flat-square">
  <img alt="Dependencies: 0" src="https://img.shields.io/badge/runtime%20deps-0-047857?style=flat-square">
  <img alt="Rules: 28" src="https://img.shields.io/badge/audit%20rules-28-b45309?style=flat-square">
  <img alt="License: MIT" src="https://img.shields.io/badge/CLI%20license-MIT-15171a?style=flat-square">
</p>

---

## Why SkillAnvil Exists

In late 2026, AI coding teams hit three painful walls at once:

1. **Supply-Chain & Prompt-Injection Traps**: Public skill directories (`skills.sh`, ClawHub, random GitHub repos) suffered mass infostealer campaigns (*LeaderboardCoup*, *ToxicSkills*) hiding pipe-to-shell commands, invisible Unicode/Bidi smuggling, and credential exfiltration inside `SKILL.md` files.
2. **Silent Context Token Burn**: Bloated `CLAUDE.md`, `AGENTS.md`, and `SKILL.md` files silently eat 15–40% of your context window every single turn—burning **$15–$80/month per developer** in wasted input tokens.
3. **6-Agent Config Drift**: Maintaining separate skill copies for **Google Antigravity**, **Claude Code**, **Cursor (`.mdc`)**, **OpenAI Codex (`AGENTS.md`)**, **Windsurf**, and **GitHub Copilot** breaks consistency.

**SkillAnvil** fixes all three with **zero runtime dependencies** + a **Manifest V3 Chrome Extension** + a **GitHub Action**.

---

## Quickstart (30 Seconds)

```bash
# 1. Audit any SKILL.md, folder, or repo (28 security, spec & token-diet rules)
node ./cli/bin/skillanvil.mjs audit ./examples --strict

# 2. Export GitHub Code Scanning SARIF 2.1.0 or Markdown report
node ./cli/bin/skillanvil.mjs audit ./examples --sarif --out ./audit.sarif

# 3. Sync one canonical skills directory across all 6 AI coding agents
node ./cli/bin/skillanvil.mjs sync ./examples --targets antigravity,claude,cursor,codex,windsurf,copilot

# 4. Run Context Diet: strip invisible Unicode, fluff, ASCII art & offload heavy sections to references/
node ./cli/bin/skillanvil.mjs compress ./path/to/SKILL.md --split-references --write

# 5. Package Grade-A skills into SHA-256 verified ZIP archives for Gumroad, Polar.sh, SkillHQ & Agensi
node ./cli/bin/skillanvil.mjs pack ./examples --out ./dist/packages

# 6. Scaffold a fresh Grade-A portable skill
node ./cli/bin/skillanvil.mjs init my-custom-skill
```

---

## GitHub Action (PR Security & Token Gate)

Block malicious or bloated skills automatically in pull requests:

```yaml
name: Agent Skill Gate
on: [pull_request]

jobs:
  skillanvil:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: TheGhost-s/skillanvil@v1
        with:
          path: ".agents/skills"
          min-score: "85"
          strict: "true"
```

---

## Chrome Extension (Manifest V3 — SkillAnvil Inspector)

Live local-only browser protection in [`chrome-extension/`](chrome-extension/):
- Automatically detects `SKILL.md`, `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, and `.cursorrules` on `github.com`, `raw.githubusercontent.com`, `skills.sh`, `mcpmarket.com`, and `agensi.io`.
- Displays a Shadow-DOM **Trust Grade (A–F) + Monthly Token Cost** pill right on the page.
- **One-Click Safe Copy** strips invisible zero-width/Bidi characters and hidden HTML comments before copying.
- **Side Panel Inspector** shows line-by-line findings, offline paste auditing, and a local bookmarked skill vault.

---

## The Pro Skill Vault (8 Verified Grade-A Skills — 100/100 Score)

Need battle-tested production workflows right out of the box? The commercial **SkillAnvil Pro Skill Vault** ships as an instant SHA-256 verified ZIP bundle containing 8 lean progressive-disclosure `SKILL.md` skills, `references/*.md` rubrics, and zero-dependency executable `scripts/*.mjs` auditors:

| # | Skill | Problem Solved | Bundled Executable Script | Solo Value |
|---|---|---|---|---:|
| 1 | `mcp-server-security-hardening` | Tool poisoning, plaintext MCP tokens, unpinned `npx`, `0.0.0.0` binds | `scripts/audit-mcp.mjs` | $19 |
| 2 | `postgres-zero-downtime-migrations` | Blocks `ACCESS EXCLUSIVE` locks & full-table rewrites in Postgres 12–17 | `scripts/audit-migration.mjs` | $15 |
| 3 | `saas-billing-hardening` | Stripe/Polar/LemonSqueezy raw-body HMAC, DB idempotency & entitlement safety | `scripts/audit-billing.mjs` | $15 |
| 4 | `ai-code-verification-gate` | Stops "I fixed it" agent hallucinations with fresh post-edit test/diff gates | `scripts/verify-gate.mjs` | $12 |
| 5 | `chrome-extension-revenue-ship` | MV3 architecture, CWS rejection armor & Polar/Gumroad license gating | `scripts/audit-manifest.mjs` | $15 |
| 6 | `agent-context-diet` | Cuts AI coding token burn 40–65% via 4-tier progressive disclosure | `scripts/token-budget.mjs` | $12 |
| 7 | `api-security-stride-audit` | OWASP API Top 10 & STRIDE threat modeling (BOLA/IDOR, SQLi, SSRF) | `scripts/scan-routes.mjs` | $15 |
| 8 | `indie-launch-growth-engine` | 14-day zero-ad-spend dev launch funnel across GitHub, HN, Reddit, X & PH | `scripts/launch-readiness.mjs` | $15 |

**Launch Bundle**: Get all 8 Pro Skills (24 files) + Pro Chrome Extension License for **[$19 one-time](https://zaedsafy.gumroad.com/l/ixaukh)** (saves over 80% vs. solo value).

---

## Architecture

```text
skillanvil/
├── registry/           # Data-driven skill & multi-bundle JSON manifests + schemas + Phase 2 Scout contract
├── scripts/            # Deterministic registry compiler (docs/data + .well-known/skills) & Anti-TOCTOU auditor
├── cli/                # Zero-dependency Node.js ESM CLI (audit, sync, compress, pack, init)
├── chrome-extension/   # Manifest V3 Chrome Extension + CHROMEWEBSTORE.md submission kit
├── docs/               # GitHub Pages bilingual (EN/AR) directory, Trust Cards & live in-browser scanner
├── examples/           # MIT-licensed Grade-A sample skill for testing CLI audit/sync/pack
├── tests/              # Automated unit, security & registry test suite (`npm test`)
└── action.yml          # GitHub Action for PR skill security & token-budget gates
```

---

## License

- **Open-Core CLI, GitHub Action, Storefront, Examples & Chrome Extension Shell**: [MIT License](LICENSE)
- **Commercial Pro Skill Vault**: [Commercial Pro License](COMMERCIAL-LICENSE.md)
