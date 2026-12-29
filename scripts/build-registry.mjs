#!/usr/bin/env node
/**
 * Compiles canonical registry/ manifests into static GitHub Pages JSON feeds:
 *  - docs/data/bundles.json
 *  - docs/data/skills.json
 *  - docs/.well-known/skills/index.json  (Agentic discovery manifest)
 *
 * Pass --check in CI to fail if compiled artifacts are out of date.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  asciiSort,
  validateBundleManifest,
  validateSkillEntry
} from './registry-lib.mjs';

const DEFAULT_ROOT = path.resolve(import.meta.dirname, '..');

export function buildRegistry({ rootDir = DEFAULT_ROOT, checkOnly = false } = {}) {
  const registryDir = path.join(rootDir, 'registry');
  const bundlesPath = path.join(registryDir, 'bundles.json');
  const proCatalogPath = path.join(registryDir, 'pro-catalog.json');
  const communityDir = path.join(registryDir, 'community');

  const bundlesRaw = JSON.parse(fs.readFileSync(bundlesPath, 'utf8'));
  const bundleErrors = validateBundleManifest(bundlesRaw);
  if (bundleErrors.length > 0) {
    throw new Error(`Invalid registry/bundles.json:\n- ${bundleErrors.join('\n- ')}`);
  }

  const bundleMap = new Map(bundlesRaw.bundles.map((b) => [b.id, b]));
  const allSkills = [];
  const seenSlugs = new Set();
  const skillErrors = [];

  // 1. Load paid Pro catalog metadata (public preview metadata only)
  if (fs.existsSync(proCatalogPath)) {
    const proRaw = JSON.parse(fs.readFileSync(proCatalogPath, 'utf8'));
    for (const s of proRaw.skills || []) {
      const errs = validateSkillEntry(s, bundleMap);
      if (errs.length > 0) skillErrors.push(...errs);
      if (seenSlugs.has(s.slug)) skillErrors.push(`Duplicate skill slug: "${s.slug}"`);
      seenSlugs.add(s.slug);
      allSkills.push(s);
    }
  }

  // 2. Load per-file free community skills (1 file per skill -> zero PR merge conflicts)
  if (fs.existsSync(communityDir)) {
    const files = fs.readdirSync(communityDir).filter((f) => f.endsWith('.json')).sort(asciiSort);
    for (const fname of files) {
      const fullPath = path.join(communityDir, fname);
      const stat = fs.lstatSync(fullPath);
      if (stat.isSymbolicLink()) {
        skillErrors.push(`Symlink rejected in registry/community: ${fname}`);
        continue;
      }
      const entry = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      const expectedSlug = fname.replace(/\.json$/, '');
      if (entry.slug !== expectedSlug) {
        skillErrors.push(`Filename mismatch: "${fname}" must match slug "${entry.slug}"`);
      }
      if (entry.access !== 'free') {
        skillErrors.push(`Community registry entry "${fname}" must have access: "free"`);
      }
      const errs = validateSkillEntry(entry, bundleMap);
      if (errs.length > 0) skillErrors.push(...errs);
      if (seenSlugs.has(entry.slug)) skillErrors.push(`Duplicate skill slug: "${entry.slug}"`);
      seenSlugs.add(entry.slug);
      allSkills.push(entry);
    }
  }

  if (skillErrors.length > 0) {
    throw new Error(`Registry validation failed:\n- ${skillErrors.join('\n- ')}`);
  }

  // Compute accurate skill counts per bundle
  const countByBundle = new Map();
  for (const s of allSkills) {
    if (s.bundleId) {
      countByBundle.set(s.bundleId, (countByBundle.get(s.bundleId) || 0) + 1);
    }
  }

  const compiledBundles = {
    schemaVersion: bundlesRaw.schemaVersion,
    bundles: bundlesRaw.bundles.map((b) => ({
      ...b,
      skillCount: countByBundle.get(b.id) || 0
    }))
  };

  const compiledSkills = {
    schemaVersion: '1.0.0',
    totalCount: allSkills.length,
    freeCount: allSkills.filter((s) => s.access === 'free').length,
    paidCount: allSkills.filter((s) => s.access === 'paid').length,
    skills: allSkills.map((s, idx) => {
      const bundle = s.bundleId ? bundleMap.get(s.bundleId) : null;
      return {
        rank: idx + 1,
        ...s,
        checkoutUrl: bundle?.checkoutUrl || null,
        bundlePriceUsd: bundle ? bundle.priceUsd : 0,
        bundleStatus: bundle ? bundle.status : 'free'
      };
    })
  };

  // Agentic discovery manifest: docs/.well-known/skills/index.json
  const wellKnownIndex = {
    schemaVersion: '1.0.0',
    registry: 'SkillAnvil',
    homepage: 'https://theghost-s.github.io/skillanvil/',
    repository: 'https://github.com/TheGhost-s/skillanvil',
    provenanceTiers: {
      T1: 'Automated Audit',
      T2: 'Verified Maintainer',
      T3: 'Human + Script Review'
    },
    bundles: compiledBundles.bundles.map((b) => ({
      id: b.id,
      status: b.status,
      priceUsd: b.priceUsd,
      billing: b.billing,
      skillCount: b.skillCount,
      checkoutUrl: b.checkoutUrl
    })),
    skills: compiledSkills.skills.map((s) => ({
      slug: s.slug,
      access: s.access,
      bundleId: s.bundleId,
      category: s.category,
      license: s.license,
      provenanceTier: s.provenanceTier,
      capabilities: s.capabilities,
      agents: s.agents,
      description: s.summary.en.lead,
      installCommand: s.installCommand,
      source: s.source
        ? {
            repoUrl: s.source.repoUrl,
            skillPath: s.source.skillPath,
            commit_sha: s.source.commit_sha,
            sha256_tree_hash: s.source.sha256_tree_hash
          }
        : null,
      checkoutUrl: s.checkoutUrl,
      audit: {
        verdict: s.audit.verdict,
        grade: s.audit.grade,
        score: s.audit.score,
        tokens: s.audit.tokens,
        pinned_commit_sha: s.audit.pinned_commit_sha,
        sha256_tree_hash: s.audit.sha256_tree_hash,
        advisory: s.source
          ? `Automated audit advisory for pinned commit ${s.source.commit_sha.slice(0, 7)}.`
          : `Human + script review advisory for release ${bundleMap.get(s.bundleId)?.releaseVersion || '1.0.0'}.`
      }
    }))
  };

  const outputs = [
    {
      rel: 'docs/data/bundles.json',
      content: JSON.stringify(compiledBundles, null, 2) + '\n'
    },
    {
      rel: 'docs/data/skills.json',
      content: JSON.stringify(compiledSkills, null, 2) + '\n'
    },
    {
      rel: 'docs/.well-known/skills/index.json',
      content: JSON.stringify(wellKnownIndex, null, 2) + '\n'
    }
  ];

  if (checkOnly) {
    const stale = [];
    for (const out of outputs) {
      const full = path.join(rootDir, out.rel);
      if (!fs.existsSync(full) || fs.readFileSync(full, 'utf8') !== out.content) {
        stale.push(out.rel);
      }
    }
    if (stale.length > 0) {
      throw new Error(
        `Compiled registry files are out of date:\n- ${stale.join('\n- ')}\nRun "node scripts/build-registry.mjs" and commit the updated files.`
      );
    }
    return { checked: outputs.map((o) => o.rel), totalSkills: allSkills.length, totalBundles: compiledBundles.bundles.length };
  }

  for (const out of outputs) {
    const full = path.join(rootDir, out.rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, out.content, 'utf8');
  }

  // Ensure docs/.nojekyll exists so GitHub Pages serves .well-known/ directly
  const nojekyll = path.join(rootDir, 'docs', '.nojekyll');
  if (!fs.existsSync(nojekyll)) {
    fs.writeFileSync(nojekyll, '', 'utf8');
  }

  return { written: outputs.map((o) => o.rel), totalSkills: allSkills.length, totalBundles: compiledBundles.bundles.length };
}

// CLI entry point
if (import.meta.url === `file://${process.argv[1]}`) {
  const checkOnly = process.argv.includes('--check');
  try {
    const res = buildRegistry({ checkOnly });
    if (checkOnly) {
      console.log(`Registry freshness check passed (${res.totalSkills} skills, ${res.totalBundles} bundles).`);
    } else {
      console.log(`Compiled ${res.totalSkills} skills and ${res.totalBundles} bundles:`);
      for (const f of res.written) console.log(`  ✓ ${f}`);
    }
  } catch (err) {
    console.error(`ERROR: ${err.message}`);
    process.exit(1);
  }
}
