import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const MAX_FILE_BYTES = 262_144; // 256 KB hard limit per file
export const MIN_COMMUNITY_SCORE = 85;

export const ALLOWED_OSI_LICENSES = new Set([
  'MIT',
  'Apache-2.0',
  'BSD-3-Clause',
  'BSD-2-Clause',
  'ISC',
  'CC0-1.0'
]);

export const BANNED_EXTENSIONS = new Set([
  '.exe', '.dll', '.so', '.dylib', '.pyc', '.pyo', '.wasm', '.bin',
  '.zip', '.tar', '.gz', '.tgz', '.7z', '.rar', '.bz2', '.xz',
  '.docx', '.doc', '.xlsx', '.xls', '.pptx', '.pdf', '.dmg', '.pkg', '.apk', '.jar'
]);

export const BANNED_PATH_SEGMENTS = new Set([
  'node_modules',
  '.git',
  'skills-pro',
  'dist'
]);

export const SCRIPT_EXTENSIONS = new Set([
  '.mjs', '.js', '.cjs', '.ts', '.mts', '.py', '.sh', '.bash', '.zsh', '.rb', '.go', '.ps1'
]);

export const ALLOWED_CATEGORIES = new Set(['security', 'backend', 'growth', 'design', 'devops']);
export const ALLOWED_PROVENANCE_TIERS = new Set(['T1', 'T2', 'T3']);
export const ALLOWED_AGENTS = new Set(['antigravity', 'claude', 'cursor', 'codex', 'windsurf', 'copilot']);

export const HEX_40_RE = /^[0-9a-f]{40}$/;
export const HEX_64_RE = /^[0-9a-f]{64}$/;
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const GITHUB_REPO_URL_RE = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/;

export function asciiSort(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function sha256Buffer(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

export function computeTreeHash(fileEntries) {
  const sorted = [...fileEntries].sort((a, b) => asciiSort(a.rel, b.rel));
  const manifest = sorted.map((e) => `${e.rel}:${e.sha256}`).join('\n');
  return createHash('sha256').update(manifest, 'utf8').digest('hex');
}

export function checkUnsafeRelativePath(relPath) {
  const normalized = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('..') || normalized.startsWith('/')) {
    return `Unsafe relative path: "${relPath}"`;
  }
  const segments = normalized.split('/');
  for (const seg of segments) {
    if (BANNED_PATH_SEGMENTS.has(seg.toLowerCase())) {
      return `Forbidden path segment "${seg}" in "${normalized}"`;
    }
  }
  const ext = path.extname(normalized).toLowerCase();
  if (ext && BANNED_EXTENSIONS.has(ext)) {
    return `Forbidden binary/archive file extension "${ext}" in "${normalized}"`;
  }
  return null;
}

export function deriveCapabilities(relPaths, skillMdContent = '') {
  const text = String(skillMdContent || '');
  const hasScripts = relPaths.some((p) => {
    const norm = p.replace(/\\/g, '/');
    const ext = path.extname(norm).toLowerCase();
    return norm.startsWith('scripts/') || norm.includes('/scripts/') || SCRIPT_EXTENSIONS.has(ext);
  });

  const usesMcp = /\b(mcp\.json|mcp_config\.json|mcpServers|Model Context Protocol)\b/i.test(text);
  const networkAccess = /\b(curl\s+-[a-zA-Z]*|wget\s+http|fetch\(\s*['"`]https?:\/\/|axios\.(get|post|put|delete)|https?:\/\/api\.)/i.test(text);
  const promptOnly = !hasScripts && !usesMcp && !networkAccess;

  return { promptOnly, hasScripts, networkAccess, usesMcp };
}

/**
 * Inspects a local skill directory safely (no symlink traversal, rejects binaries & >256KB files).
 */
export function inspectLocalSkillTree(skillDir) {
  const errors = [];
  const entries = [];
  let skillMdContent = null;

  if (!fs.existsSync(skillDir)) {
    return { errors: [`Skill directory does not exist: ${skillDir}`], entries: [], treeHash: null, skillMdContent: null, derivedCapabilities: null };
  }

  function walk(currentDir) {
    const items = fs.readdirSync(currentDir);
    items.sort(asciiSort);
    for (const name of items) {
      const full = path.join(currentDir, name);
      const stat = fs.lstatSync(full);
      const rel = path.relative(skillDir, full).split(path.sep).join('/');

      if (stat.isSymbolicLink()) {
        errors.push(`Symlink rejected: "${rel}"`);
        continue;
      }

      const pathErr = checkUnsafeRelativePath(rel);
      if (pathErr) {
        errors.push(pathErr);
        continue;
      }

      if (stat.isDirectory()) {
        walk(full);
      } else if (stat.isFile()) {
        if (stat.size > MAX_FILE_BYTES) {
          errors.push(`File exceeds 256 KB limit (${stat.size} bytes): "${rel}"`);
          continue;
        }
        const buf = fs.readFileSync(full);
        const hash = sha256Buffer(buf);
        entries.push({ rel, bytes: stat.size, sha256: hash });
        if (rel === 'SKILL.md') {
          skillMdContent = buf.toString('utf8');
        }
      } else {
        errors.push(`Unsupported filesystem entry rejected: "${rel}"`);
      }
    }
  }

  walk(skillDir);

  if (skillMdContent === null) {
    errors.push('Missing root SKILL.md inside skill directory');
  }

  const treeHash = entries.length > 0 ? computeTreeHash(entries) : null;
  const derivedCapabilities = deriveCapabilities(entries.map((e) => e.rel), skillMdContent || '');

  return { errors, entries, treeHash, skillMdContent, derivedCapabilities };
}

/**
 * Validates raw GitHub Git Tree API items under a skillDir prefix before fetching any blob.
 */
export function validateRemoteTreeEntries(treeItems, skillDirPrefix) {
  const errors = [];
  const prefix = skillDirPrefix.replace(/^\/+|\/+$/g, '');
  const matchedBlobs = [];

  for (const item of treeItems) {
    const itemPath = String(item.path || '');
    if (itemPath !== prefix && !itemPath.startsWith(`${prefix}/`)) continue;
    const rel = itemPath === prefix ? '' : itemPath.slice(prefix.length + 1);
    if (!rel) continue;

    if (item.mode === '120000') {
      errors.push(`Symlink rejected in upstream commit tree: "${rel}"`);
      continue;
    }

    const pathErr = checkUnsafeRelativePath(rel);
    if (pathErr) {
      errors.push(pathErr);
      continue;
    }

    if (item.type === 'blob') {
      if (typeof item.size === 'number' && item.size > MAX_FILE_BYTES) {
        errors.push(`File exceeds 256 KB limit (${item.size} bytes): "${rel}"`);
        continue;
      }
      matchedBlobs.push({ rel, repoPath: itemPath, size: item.size || 0 });
    }
  }

  if (!matchedBlobs.some((b) => b.rel === 'SKILL.md')) {
    errors.push(`Missing SKILL.md under "${prefix}" at pinned commit`);
  }

  return { errors, matchedBlobs };
}

export function validateBundleManifest(manifest) {
  const errors = [];
  if (!manifest || typeof manifest !== 'object') {
    return ['bundles.json must be a JSON object'];
  }
  if (!Array.isArray(manifest.bundles) || manifest.bundles.length === 0) {
    return ['bundles.json must include a non-empty bundles array'];
  }

  const seenIds = new Set();
  for (const b of manifest.bundles) {
    if (!b.id || !SLUG_RE.test(b.id)) {
      errors.push(`Invalid bundle id: "${b.id}"`);
    } else if (seenIds.has(b.id)) {
      errors.push(`Duplicate bundle id: "${b.id}"`);
    } else {
      seenIds.add(b.id);
    }

    if (!['live', 'coming_soon', 'archived'].includes(b.status)) {
      errors.push(`Bundle "${b.id}": invalid status "${b.status}"`);
    }
    if (typeof b.priceUsd !== 'number' || b.priceUsd < 0) {
      errors.push(`Bundle "${b.id}": invalid priceUsd`);
    }
    if (b.status === 'live' && (!b.checkoutUrl || !/^https:\/\//.test(b.checkoutUrl))) {
      errors.push(`Bundle "${b.id}": live bundle requires https:// checkoutUrl`);
    }
    if (!b.name?.en || !b.name?.ar || !b.tagline?.en || !b.tagline?.ar) {
      errors.push(`Bundle "${b.id}": missing bilingual en/ar name or tagline`);
    }
  }
  return errors;
}

export function validateSkillEntry(skill, bundleMap) {
  const errors = [];
  const label = skill?.slug || '<unknown>';

  if (!skill || typeof skill !== 'object') {
    return ['Skill entry must be a JSON object'];
  }
  if (!skill.slug || !SLUG_RE.test(skill.slug)) {
    errors.push(`Skill "${label}": slug must be lowercase kebab-case`);
  }
  if (!['free', 'paid'].includes(skill.access)) {
    errors.push(`Skill "${label}": access must be "free" or "paid"`);
  }
  if (!ALLOWED_CATEGORIES.has(skill.category)) {
    errors.push(`Skill "${label}": invalid category "${skill.category}"`);
  }
  if (!ALLOWED_PROVENANCE_TIERS.has(skill.provenanceTier)) {
    errors.push(`Skill "${label}": provenanceTier must be T1, T2, or T3`);
  }

  // Capabilities object validation
  const caps = skill.capabilities;
  if (!caps || typeof caps !== 'object') {
    errors.push(`Skill "${label}": missing capabilities object`);
  } else {
    for (const k of ['promptOnly', 'hasScripts', 'networkAccess', 'usesMcp']) {
      if (typeof caps[k] !== 'boolean') {
        errors.push(`Skill "${label}": capabilities.${k} must be boolean`);
      }
    }
    if (caps.promptOnly && (caps.hasScripts || caps.usesMcp || caps.networkAccess)) {
      errors.push(`Skill "${label}": capabilities.promptOnly cannot be true when hasScripts, usesMcp, or networkAccess is true`);
    }
  }

  // Bilingual summary validation
  for (const lang of ['en', 'ar']) {
    const s = skill.summary?.[lang];
    if (!s || typeof s.tag !== 'string' || typeof s.lead !== 'string' || !Array.isArray(s.bullets) || s.bullets.length < 2) {
      errors.push(`Skill "${label}": incomplete summary.${lang} (requires tag, lead, and >= 2 bullets)`);
    }
  }

  // Files list check (block binaries/archives/private paths)
  if (!Array.isArray(skill.files) || skill.files.length === 0) {
    errors.push(`Skill "${label}": files array must be non-empty`);
  } else {
    for (const f of skill.files) {
      const pathErr = checkUnsafeRelativePath(f?.path);
      if (pathErr) errors.push(`Skill "${label}": ${pathErr}`);
    }
  }

  // Audit object validation
  const audit = skill.audit;
  if (!audit || typeof audit !== 'object') {
    errors.push(`Skill "${label}": missing audit metadata`);
  } else {
    if (!['PASS', 'WARN', 'BLOCK'].includes(audit.verdict)) {
      errors.push(`Skill "${label}": invalid audit.verdict "${audit.verdict}"`);
    }
    if (audit.verdict === 'BLOCK') {
      errors.push(`Skill "${label}": BLOCK verdict skills cannot enter the registry`);
    }
    if (typeof audit.score !== 'number' || audit.score < MIN_COMMUNITY_SCORE || audit.score > 100) {
      errors.push(`Skill "${label}": audit.score must be between ${MIN_COMMUNITY_SCORE} and 100`);
    }
    if (!HEX_64_RE.test(String(audit.sha256_tree_hash || ''))) {
      errors.push(`Skill "${label}": audit.sha256_tree_hash must be a 64-char lowercase hex SHA-256`);
    }
  }

  // Access-specific strict security boundaries
  if (skill.access === 'free') {
    if (!ALLOWED_OSI_LICENSES.has(skill.license)) {
      errors.push(`Skill "${label}": free community skill license "${skill.license}" is not in OSI allowlist (${[...ALLOWED_OSI_LICENSES].join(', ')})`);
    }
    if (skill.bundleId !== null) {
      errors.push(`Skill "${label}": free community skill must have bundleId: null`);
    }
    const src = skill.source;
    if (!src || typeof src !== 'object') {
      errors.push(`Skill "${label}": free community skill requires pinned source metadata`);
    } else {
      if (!GITHUB_REPO_URL_RE.test(String(src.repoUrl || ''))) {
        errors.push(`Skill "${label}": source.repoUrl must be a canonical https://github.com/<owner>/<repo> URL`);
      }
      if (!HEX_40_RE.test(String(src.commit_sha || ''))) {
        errors.push(`Skill "${label}": Anti-TOCTOU violation — source.commit_sha must be a pinned 40-char lowercase hex SHA (never floating "main")`);
      }
      if (!HEX_64_RE.test(String(src.sha256_tree_hash || ''))) {
        errors.push(`Skill "${label}": source.sha256_tree_hash must be a 64-char lowercase hex SHA-256`);
      }
      const dirErr = checkUnsafeRelativePath(src.skillDir);
      if (dirErr) errors.push(`Skill "${label}": ${dirErr}`);
      const pathErr = checkUnsafeRelativePath(src.skillPath);
      if (pathErr) errors.push(`Skill "${label}": ${pathErr}`);

      // Anti-TOCTOU invariant: audit badge MUST be bound to the exact pinned commit & tree hash
      if (audit && audit.pinned_commit_sha !== src.commit_sha) {
        errors.push(`Skill "${label}": Stale audit — audit.pinned_commit_sha (${audit.pinned_commit_sha}) does not match source.commit_sha (${src.commit_sha})`);
      }
      if (audit && audit.sha256_tree_hash !== src.sha256_tree_hash) {
        errors.push(`Skill "${label}": Tree hash mismatch — audit.sha256_tree_hash does not match source.sha256_tree_hash`);
      }
    }
  } else if (skill.access === 'paid') {
    if (skill.license !== 'Commercial') {
      errors.push(`Skill "${label}": paid skill must have license "Commercial"`);
    }
    if (!skill.bundleId || !bundleMap.has(skill.bundleId)) {
      errors.push(`Skill "${label}": paid skill bundleId "${skill.bundleId}" not found in registry/bundles.json`);
    }
    if (skill.source !== null && skill.source !== undefined) {
      errors.push(`Skill "${label}": paid skill must set source: null (never expose paid source links in public registry)`);
    }
  }

  return errors;
}
