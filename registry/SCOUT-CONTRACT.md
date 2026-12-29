# Phase 2 Scout Contract — Automated Skill Discovery Funnel

This document specifies how an automated daily discovery scout plugs directly into the `registry/` pipeline **without touching site code (`docs/`) and without auto-publishing**.

---

## 1. Credit-Saving Source Funnel (90 / 10 Split)

To keep operating costs near **$0/month**, discovery strictly separates GitHub sources from external web sources:

| Source Class | Share | Transport | Cost | Caching Strategy |
|---|---:|---|---:|---|
| **GitHub Repositories** (`SKILL.md`, `.agents/skills/`, `.claude/skills/`) | ~90% | **GitHub REST / GraphQL API** (`search/code`, `repos/{o}/{r}/git/trees/{sha}`) | **0 Firecrawl credits** | Persist HTTP `ETag` per query/repo; send `If-None-Match` so `304 Not Modified` responses cost **0 rate-limit points** |
| **External Blogs, Docs & Changelogs** (non-GitHub skill guides linking to repos) | ~10% | **Firecrawl `/v1/scrape`** with `formats: ["markdown"]` (`onlyMainContent: true`) | **1 credit / page** | Never crawl full domains; scrape only curated seed URLs whose `Last-Modified` / `ETag` changed |

> **Hard Budget Guardrail:** The scout enforces a per-run cap (`MAX_FIRECRAWL_PAGES_PER_DAY = 15`, `MAX_DRAFT_PRS_PER_DAY = 5`) so runaway discovery loops cannot burn credits or spam the review queue.

---

## 2. Deterministic Deduplication & Anti-TOCTOU Pipeline

Every discovered candidate passes through 5 deterministic gates **before** spending a single LLM token or opening a Draft PR:

1. **Resolve Immutable Commit SHA:** Resolve the upstream repository's default branch tip to an immutable 40-character hex `commit_sha` via GitHub Git Refs API. Floating branch names (`main`, `master`, `HEAD`) are **never** stored.
2. **Fetch Tree & Reject Unsafe Payloads:** Inspect `GET /repos/{owner}/{repo}/git/trees/{commit_sha}?recursive=1`:
   - Reject symlinks (tree mode `120000`).
   - Reject binaries, archives, and dependency trees (`.exe`, `.dll`, `.so`, `.dylib`, `.pyc`, `.pyo`, `.wasm`, `.bin`, `.zip`, `.tar`, `.gz`, `.tgz`, `.7z`, `.rar`, `.docx`, `.xlsx`, `.pdf`, `.dmg`, `.pkg`, `.apk`, `node_modules/`).
   - Reject any file exceeding **256 KB** (`262,144` bytes).
3. **Compute Deterministic `sha256_tree_hash` & Deduplicate:**
   - Hash each file's raw bytes (`sha256`), sort paths by ASCII code point (`rel:sha256` joined with `\n`), and hash that manifest to compute `sha256_tree_hash`.
   - Skip immediately if `sha256_tree_hash`, `slug`, or `(repoUrl, skillPath, commit_sha)` already exists in `registry/community/*.json` or `registry/scout-seen.json`.
4. **SPDX License Gate (Zero License Laundering):**
   - Query `GET /repos/{owner}/{repo}/license` (or detect SPDX header in skill directory).
   - Accept **only** OSI permissive licenses: `MIT`, `Apache-2.0`, `BSD-3-Clause`, `BSD-2-Clause`, `ISC`, `CC0-1.0`.
   - Drop unlicensed, `NOASSERTION`, copyleft, or proprietary skills immediately.
5. **Local Static Audit & Capability Derivation:**
   - Run `cli/lib/auditor.mjs` (`auditContent`) statically on the pinned `SKILL.md` (zero code execution).
   - Drop any candidate with `verdict === "BLOCK"` or `score < 85`.
   - Deterministically derive `capabilities` (`promptOnly`, `hasScripts`, `networkAccess`, `usesMcp`) and assign `provenanceTier: "T1"` (`Automated Audit`).

---

## 3. Strict Attribution & Originality Boundary

- **Free Community Skills (`registry/community/<slug>.json`):**
  - Always remain **`access: "free"`** forever.
  - Always preserve full upstream `author.github`, `author.repo`, `source.repoUrl`, `license`, and pinned `commit_sha`.
  - Never copy upstream skill bodies into the SkillAnvil repo—only index the verified metadata + immutable commit reference.
- **Paid Pro Bundles (`registry/pro-catalog.json` + `registry/bundles.json`):**
  - **100% original work authored by SkillAnvil.**
  - Scout candidates may **never** target `registry/pro-catalog.json` or `registry/bundles.json`.

---

## 4. Human-in-the-Loop Draft PR Flow

Only candidates that clear all 5 gates reach the LLM normalizer (generating concise bilingual `en`/`ar` summary bullets matching `registry/schemas/skill.schema.json`), which then:

1. Writes **exactly one file**: `registry/community/<slug>.json` on branch `scout/<slug>-<short_sha>`.
2. Runs `node scripts/build-registry.mjs` to update compiled `docs/data/skills.json` and `docs/.well-known/skills/index.json`.
3. Opens a **Draft PR** (`gh pr create --draft --label scout-candidate`) with full audit output, capability flags, and pinned commit link.
4. Existing `.github/workflows/registry-validate.yml` (`pull_request`, `permissions: { contents: read }`) independently re-verifies the schema, tree hash, license, file restrictions, and audit score.
5. **Human Maintainer Gate:** Nothing auto-merges or auto-publishes. You inspect the Draft PR and either mark Ready + Merge or close it.

---

## 5. Secrets & Isolation (When Activating Phase 2)

- Keep `FIRECRAWL_API_KEY` and `LLM_API_KEY` scoped strictly to the scheduled `workflow_dispatch` / `schedule` workflow (`scout-discover.yml`), never exposed to `pull_request` workflows.
- Never use `pull_request_target` anywhere in this repository.
