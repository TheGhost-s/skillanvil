# Chrome Web Store Listing — SkillAnvil Inspector — Agent Skill Security & Token Scanner

> Last Updated: 2026-12-28

## Store Listing

**Extension Name** [REQUIRED]
SkillAnvil Inspector — Agent Skill Security & Token Scanner

**Short Description** [REQUIRED]
Audit SKILL.md, AGENTS.md, CLAUDE.md, and .cursorrules on GitHub for prompt injection, hidden Unicode, and token bloat before installing.

**Detailed Description** [REQUIRED]
Inspect any AI coding agent skill file on GitHub or skill directories in one second before you copy or install it.

Key Features
Instant Trust Grade (A–F): Automatically checks SKILL.md, AGENTS.md, CLAUDE.md, GEMINI.md, and .cursorrules files as you browse for hidden zero-width characters, prompt injection directives, credential-harvesting paths, external webhooks, and destructive shell commands.
Live Token Cost Estimator: Estimates how many tokens a skill consumes per turn and projects monthly API/subscription context cost before you add it to your project.
One-Click Safe Copy: Copies a clean version of the skill to your clipboard with invisible Unicode control characters and hidden HTML comments removed automatically.
Side Panel Inspector & Local Vault: Review line-by-line security findings, paste any local skill file for an instant offline check, and bookmark verified Grade-A skills in your local browser vault.

How to Use It
1. Visit any SKILL.md, AGENTS.md, CLAUDE.md, or .cursorrules file on GitHub, skills.sh, MCP Market, or Agensi.
2. See the floating Trust Grade badge right on the page with score, token count, and estimated monthly cost.
3. Click Inspect (or click the SkillAnvil toolbar icon) to open the side panel, view exact findings, use Safe Copy, or bookmark the skill.

Privacy First
All analysis happens 100% inside your browser on your own device. SkillAnvil never sends your code, browsed pages, or clipboard contents to any external server.

Support & Feedback
Report bugs, request rules, or explore the open-source CLI at https://github.com/TheGhost-s/skillanvil

**Category** [REQUIRED]
Developer Tools

**Single Purpose** [REQUIRED]
Scans AI agent skill and instruction files on supported code and skill websites locally to display security findings, token costs, and sanitized clipboard copies.

**Primary Language** [REQUIRED]
English

## Graphics & Assets

| Asset | Dimensions | Status | Filename |
|-------|-----------|--------|----------|
| Store Icon [REQUIRED] | 128×128 PNG | ✅ Ready | `icons/icon-128.png` |
| Screenshot 1 [REQUIRED] | 1280×800 | 🟡 Needs capture on live Chrome | `store-assets/screenshot-1-github.png` |
| Screenshot 2 [RECOMMENDED] | 1280×800 | 🟡 Needs capture on live Chrome | `store-assets/screenshot-2-sidepanel.png` |
| Small Promo Tile [RECOMMENDED] | 440×280 | ✅ Ready (in `docs/assets/`) | `docs/assets/promo-tile.png` |

### Screenshot Notes
Screenshot 1: GitHub blob view of a SKILL.md file showing the floating SkillAnvil Grade badge and Safe Copy button.
Screenshot 2: Side panel open beside GitHub showing a detected critical prompt-injection finding and token cost estimate.

## Permissions Justification

| Permission | Type | Justification |
|------------|------|---------------|
| `sidePanel` | permissions | Displays the SkillAnvil Inspector side panel when the user clicks the extension toolbar icon or the Inspect button on a supported page so they can review line-by-line audit findings and manage their local bookmark vault. |
| `storage` | permissions | Stores the user's locally bookmarked skills, last tab audit result, and optional Pro license key strictly on-device. |
| `tabs` | permissions | Identifies the currently active tab when the user clicks "Scan Active Tab" inside the side panel so the extension can request a local audit of the visible skill file and update the toolbar badge for that tab. |
| `https://github.com/*` | host_permissions | Reads the displayed SKILL.md, AGENTS.md, CLAUDE.md, GEMINI.md, or .cursorrules text on GitHub file pages to run local security and token checks and show the inline trust badge. |
| `https://raw.githubusercontent.com/*` | host_permissions | Audits raw plain-text skill files opened directly on GitHub raw URLs. |
| `https://skills.sh/*` | host_permissions | Audits public skill listings on skills.sh locally before installation. |
| `https://mcpmarket.com/*` | host_permissions | Audits public skill listings on MCP Market locally before installation. |
| `https://www.agensi.io/*` | host_permissions | Audits public skill listings on Agensi locally before installation. |
| `https://agentskills.io/*` | host_permissions | Audits reference skill specifications hosted on agentskills.io. |

## Privacy & Data Use

### Data Collection

**Does the extension collect user data?** No

### Data Use Certification
- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

## Privacy Policy

**Privacy Policy URL** [REQUIRED]
https://theghost-s.github.io/skillanvil/privacy.html

## Distribution

**Visibility**: Public
**Regions**: All regions

## Developer Info

**Publisher Name** [REQUIRED]
AL | Sharif (@TheGhost-s)

**Contact Email** [REQUIRED]
support@skillanvil.dev (replace with your active developer dashboard email before submission)

**Support URL / Email** [RECOMMENDED]
https://github.com/TheGhost-s/skillanvil/issues

**Homepage URL** [RECOMMENDED]
https://theghost-s.github.io/skillanvil/

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 1.0.0 | 2026-12-28 | Initial Manifest V3 release: GitHub & skill directory trust badge, side panel inspector, token cost estimator, Safe Copy sanitizer, and local skill vault. | Draft |

## Review Notes

### Known Issues / Limitations
- Only scans text already visible in the active supported page; does not fetch private GitHub repositories or require GitHub OAuth.
- Pro license activation validates key format locally and requires no third-party telemetry.
