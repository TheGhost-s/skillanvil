#!/usr/bin/env node
/**
 * Strict, isolated community skill submission auditor (zero untrusted code execution).
 *
 * Verifies:
 *  - Schema + OSI SPDX license allowlist
 *  - Anti-TOCTOU 40-char commit_sha & 64-char sha256_tree_hash pinning
 *  - Zero symlinks, zero banned binaries/archives/node_modules, zero files > 256 KB
 *  - Deterministic static skillanvil audit (score >= 85, zero BLOCK findings)
 *  - Deterministic capability cross-check (prevents false promptOnly claims)
 *
 * Supports:
 *  - Local verification (--local-root <repoRoot>) for self-hosted examples & unit tests
 *  - Pinned GitHub REST API + raw.githubusercontent.com verification for external PRs
 */
import fs from 'node:fs';
import path from 'node:path';
import { auditContent } from '../cli/lib/auditor.mjs';
import {
  ALLOWED_OSI_LICENSES,
  GITHUB_REPO_URL_RE,
  MAX_FILE_BYTES,
  MIN_COMMUNITY_SCORE,
  computeTreeHash,
  deriveCapabilities,
  inspectLocalSkillTree,
  sha256Buffer,
  validateBundleManifest,
  validateRemoteTreeEntries,
  validateSkillEntry
} from './registry-lib.mjs';

const DEFAULT_ROOT = path.resolve(import.meta.dirname, '..');

async function fetchJsonStrict(url, headers = {}) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'api.github.com') {
    throw new Error(`Blocked disallowed API host: ${parsed.hostname}`);
  }
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'SkillAnvil-Registry-Auditor/1.0',
      Accept: 'application/vnd.github+json',
      ...headers
    }
  });
  if (!res.ok) {
    throw new Error(`GitHub API ${res.status} for ${url}`);
  }
  return res.json();
}

async function fetchRawBlobStrict(url) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'raw.githubusercontent.com') {
    throw new Error(`Blocked disallowed raw host: ${parsed.hostname}`);
  }
  const res = await fetch(url, {
    headers: { 'User-Agent': 'SkillAnvil-Registry-Auditor/1.0' }
  });
  if (!res.ok) {
    throw new Error(`Raw fetch ${res.status} for ${url}`);
  }
  const ab = await res.arrayBuffer();
  const buf = Buffer.from(ab);
  if (buf.length > MAX_FILE_BYTES) {
    throw new Error(`Downloaded blob exceeds 256 KB limit (${buf.length} bytes): ${url}`);
  }
  return buf;
}

function checkCapabilitiesConsistency(declared, derived) {
  const errors = [];
  if (derived.hasScripts && !declared.hasScripts) {
    errors.push('Capabilities mismatch: skill directory contains scripts but capabilities.hasScripts is false');
  }
  if (derived.usesMcp && !declared.usesMcp) {
    errors.push('Capabilities mismatch: SKILL.md references MCP config/servers but capabilities.usesMcp is false');
  }
  if (derived.networkAccess && !declared.networkAccess) {
    errors.push('Capabilities mismatch: SKILL.md invokes network tools/APIs but capabilities.networkAccess is false');
  }
  if (declared.promptOnly && !derived.promptOnly) {
    errors.push('Capabilities mismatch: declared promptOnly: true, but scripts/MCP/network capabilities were detected');
  }
  return errors;
}

export async function auditCommunityEntry(entry, { bundleMap, localRepoRoot = null, fetchRemote = true, githubToken = null } = {}) {
  const errors = validateSkillEntry(entry, bundleMap);
  if (errors.length > 0) {
    return { slug: entry?.slug || '<unknown>', ok: false, errors, auditResult: null };
  }

  const src = entry.source;
  const repoMatch = src.repoUrl.match(GITHUB_REPO_URL_RE);
  const owner = repoMatch[1];
  const repo = repoMatch[2];
  const isSelfRepo = `${owner}/${repo}`.toLowerCase() === 'theghost-s/skillanvil';

  let treeHash = null;
  let skillMdContent = null;
  let derivedCapabilities = null;

  // Prefer local directory check when explicitly requested or auditing self-hosted example locally
  const candidateLocalDir = localRepoRoot ? path.join(localRepoRoot, src.skillDir) : null;
  if (candidateLocalDir && (!fetchRemote || (isSelfRepo && fs.existsSync(candidateLocalDir)))) {
    const inspected = inspectLocalSkillTree(candidateLocalDir);
    if (inspected.errors.length > 0) {
      return { slug: entry.slug, ok: false, errors: inspected.errors, auditResult: null };
    }
    treeHash = inspected.treeHash;
    skillMdContent = inspected.skillMdContent;
    derivedCapabilities = inspected.derivedCapabilities;
  } else {
    // Strictly pinned GitHub REST API tree + raw pinned commit blob verification
    const authHeaders = githubToken ? { Authorization: `Bearer ${githubToken}` } : {};

    // 1. Verify upstream SPDX license via GitHub API
    try {
      const licData = await fetchJsonStrict(`https://api.github.com/repos/${owner}/${repo}/license`, authHeaders);
      const spdx = licData?.license?.spdx_id;
      if (spdx && spdx !== 'NOASSERTION' && !ALLOWED_OSI_LICENSES.has(spdx)) {
        errors.push(`Upstream repository license "${spdx}" is not in the OSI allowlist`);
      }
    } catch (err) {
      errors.push(`Failed to verify upstream repository license: ${err.message}`);
    }

    // 2. Inspect immutable pinned commit tree (never floating branches)
    let treeData;
    try {
      treeData = await fetchJsonStrict(
        `https://api.github.com/repos/${owner}/${repo}/git/trees/${src.commit_sha}?recursive=1`,
        authHeaders
      );
    } catch (err) {
      return { slug: entry.slug, ok: false, errors: [...errors, `Unable to fetch pinned commit ${src.commit_sha}: ${err.message}`], auditResult: null };
    }

    const validatedTree = validateRemoteTreeEntries(treeData.tree || [], src.skillDir);
    if (validatedTree.errors.length > 0) {
      return { slug: entry.slug, ok: false, errors: [...errors, ...validatedTree.errors], auditResult: null };
    }

    // 3. Fetch pinned blobs & compute deterministic sha256_tree_hash
    const hashedFiles = [];
    for (const blob of validatedTree.matchedBlobs) {
      const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${src.commit_sha}/${blob.repoPath}`;
      const buf = await fetchRawBlobStrict(rawUrl);
      hashedFiles.push({ rel: blob.rel, bytes: buf.length, sha256: sha256Buffer(buf) });
      if (blob.rel === 'SKILL.md') {
        skillMdContent = buf.toString('utf8');
      }
    }

    treeHash = computeTreeHash(hashedFiles);
    derivedCapabilities = deriveCapabilities(hashedFiles.map((f) => f.rel), skillMdContent || '');
  }

  // 4. Anti-TOCTOU cryptographic tree hash verification
  if (treeHash !== src.sha256_tree_hash) {
    errors.push(
      `Anti-TOCTOU tree hash mismatch for ${entry.slug}@${src.commit_sha.slice(0, 7)}: declared ${src.sha256_tree_hash}, computed ${treeHash}`
    );
  }

  // 5. Cross-check declared capabilities against static analysis
  errors.push(...checkCapabilitiesConsistency(entry.capabilities, derivedCapabilities));

  // 6. Run deterministic static skillanvil auditor (zero code execution)
  const auditResult = auditContent(skillMdContent || '', { filePath: src.skillPath });
  if (auditResult.verdict === 'BLOCK' || auditResult.score < MIN_COMMUNITY_SCORE) {
    errors.push(
      `Static audit failed gate: verdict=${auditResult.verdict}, score=${auditResult.score}/100 (minimum ${MIN_COMMUNITY_SCORE})`
    );
  }
  if (auditResult.score !== entry.audit.score || auditResult.grade !== entry.audit.grade) {
    errors.push(
      `Declared audit badge (${entry.audit.grade} ${entry.audit.score}/100) does not match live computed audit (${auditResult.grade} ${auditResult.score}/100)`
    );
  }

  return {
    slug: entry.slug,
    ok: errors.length === 0,
    errors,
    auditResult,
    shortSha: src.commit_sha.slice(0, 7),
    treeHash,
    license: entry.license,
    provenanceTier: entry.provenanceTier
  };
}

function formatSummaryMarkdown(results) {
  const lines = [
    '## SkillAnvil Registry Submission Audit',
    '',
    '| Skill | License | Tier | Pinned Commit | Score | Status |',
    '|---|---|---|---|---|---|'
  ];
  for (const r of results) {
    const scoreStr = r.auditResult ? `${r.auditResult.grade} (${r.auditResult.score}/100)` : 'N/A';
    const sha = r.shortSha ? `\`${r.shortSha}\`` : '—';
    const status = r.ok ? 'PASS' : 'FAIL';
    lines.push(`| \`${r.slug}\` | \`${r.license || '—'}\` | \`${r.provenanceTier || '—'}\` | ${sha} | ${scoreStr} | **${status}** |`);
  }
  const failed = results.filter((r) => !r.ok);
  if (failed.length > 0) {
    lines.push('', '### Validation Errors');
    for (const f of failed) {
      for (const e of f.errors) lines.push(`- **${f.slug}**: ${e}`);
    }
  } else {
    lines.push('', '> Automated audit advisory verified against immutable pinned commit SHA and SHA-256 tree hash.');
  }
  return lines.join('\n') + '\n';
}

// CLI entry point
if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  let rootDir = DEFAULT_ROOT;
  let summaryFile = null;
  let offlineLocal = false;
  const targets = [];

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--local') offlineLocal = true;
    else if (args[i] === '--root' && args[i + 1]) rootDir = path.resolve(args[++i]);
    else if (args[i] === '--summary-file' && args[i + 1]) summaryFile = args[++i];
    else targets.push(args[i]);
  }

  const bundlesRaw = JSON.parse(fs.readFileSync(path.join(rootDir, 'registry/bundles.json'), 'utf8'));
  const bundleErrors = validateBundleManifest(bundlesRaw);
  if (bundleErrors.length > 0) {
    console.error(`Bundle manifest error:\n- ${bundleErrors.join('\n- ')}`);
    process.exit(1);
  }
  const bundleMap = new Map(bundlesRaw.bundles.map((b) => [b.id, b]));

  const communityDir = path.join(rootDir, 'registry/community');
  const files = targets.length > 0
    ? targets.map((t) => path.resolve(rootDir, t))
    : fs.readdirSync(communityDir).filter((f) => f.endsWith('.json')).sort().map((f) => path.join(communityDir, f));

  const results = [];
  for (const file of files) {
    const entry = JSON.parse(fs.readFileSync(file, 'utf8'));
    const res = await auditCommunityEntry(entry, {
      bundleMap,
      localRepoRoot: rootDir,
      fetchRemote: !offlineLocal,
      githubToken: process.env.GITHUB_TOKEN || null
    });
    results.push(res);
  }

  const md = formatSummaryMarkdown(results);
  console.log(md);

  if (summaryFile) {
    fs.appendFileSync(summaryFile, md, 'utf8');
  }

  if (results.some((r) => !r.ok)) {
    process.exit(1);
  }
}
