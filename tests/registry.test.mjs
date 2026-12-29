import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { buildRegistry } from '../scripts/build-registry.mjs';
import { auditCommunityEntry } from '../scripts/audit-submission.mjs';
import {
  MAX_FILE_BYTES,
  inspectLocalSkillTree,
  validateBundleManifest,
  validateRemoteTreeEntries,
  validateSkillEntry
} from '../scripts/registry-lib.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

function loadBundleMap() {
  const bundlesRaw = JSON.parse(fs.readFileSync(path.join(ROOT, 'registry/bundles.json'), 'utf8'));
  assert.deepEqual(validateBundleManifest(bundlesRaw), []);
  return new Map(bundlesRaw.bundles.map((b) => [b.id, b]));
}

test('Registry build freshness check passes and generates .well-known/skills/index.json + docs/data/*', () => {
  const res = buildRegistry({ rootDir: ROOT, checkOnly: true });
  assert.ok(res.totalSkills >= 9);
  assert.ok(res.totalBundles >= 2);

  const wellKnown = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/.well-known/skills/index.json'), 'utf8'));
  assert.equal(wellKnown.registry, 'SkillAnvil');
  assert.equal(wellKnown.skills.length, res.totalSkills);

  const bundles = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/data/bundles.json'), 'utf8'));
  const secVault = bundles.bundles.find((b) => b.id === 'security-vault');
  assert.equal(secVault.status, 'live');
  assert.equal(secVault.priceUsd, 19);
  assert.equal(secVault.checkoutUrl, 'https://zaedsafy.gumroad.com/l/ixaukh');

  const designPack = bundles.bundles.find((b) => b.id === 'design-ui-polish');
  assert.equal(designPack.status, 'coming_soon');
  assert.equal(designPack.waitlistUrl, null);
});

test('Anti-TOCTOU rejects floating main refs, stale audit pins, and mismatched tree hashes', () => {
  const bundleMap = loadBundleMap();
  const valid = JSON.parse(fs.readFileSync(path.join(ROOT, 'registry/community/safe-pr-checklist.json'), 'utf8'));
  assert.deepEqual(validateSkillEntry(valid, bundleMap), []);

  // 1) Reject floating "main" commit_sha
  const floating = structuredClone(valid);
  floating.source.commit_sha = 'main';
  const floatErrs = validateSkillEntry(floating, bundleMap);
  assert.ok(floatErrs.some((e) => e.includes('Anti-TOCTOU')));

  // 2) Reject stale audit badge when commit_sha changed without re-audit
  const stale = structuredClone(valid);
  stale.source.commit_sha = 'a'.repeat(40);
  const staleErrs = validateSkillEntry(stale, bundleMap);
  assert.ok(staleErrs.some((e) => e.includes('Stale audit')));

  // 3) Reject non-OSI license on community skill
  const badLic = structuredClone(valid);
  badLic.license = 'GPL-3.0';
  const licErrs = validateSkillEntry(badLic, bundleMap);
  assert.ok(licErrs.some((e) => e.includes('OSI allowlist')));
});

test('Strict file guard rejects symlinks, binaries/archives, node_modules, and >256KB files', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skillanvil-sec-'));
  try {
    fs.writeFileSync(path.join(tmpDir, 'SKILL.md'), '---\nname: x\ndescription: test\n---\n');
    // Symlink
    fs.symlinkSync('/etc/hosts', path.join(tmpDir, 'evil-link.md'));
    // Banned extensions
    fs.writeFileSync(path.join(tmpDir, 'payload.exe'), 'MZ');
    fs.writeFileSync(path.join(tmpDir, 'archive.zip'), 'PK');
    fs.writeFileSync(path.join(tmpDir, 'compiled.pyc'), '00');
    fs.writeFileSync(path.join(tmpDir, 'doc.docx'), 'PK');
    // node_modules segment
    fs.mkdirSync(path.join(tmpDir, 'node_modules'));
    fs.writeFileSync(path.join(tmpDir, 'node_modules/a.js'), 'console.log(1)');
    // Oversized file > 256 KB
    fs.writeFileSync(path.join(tmpDir, 'huge.md'), 'A'.repeat(MAX_FILE_BYTES + 1));

    const inspected = inspectLocalSkillTree(tmpDir);
    assert.ok(inspected.errors.some((e) => e.includes('Symlink rejected')));
    assert.ok(inspected.errors.some((e) => e.includes('.exe')));
    assert.ok(inspected.errors.some((e) => e.includes('.zip')));
    assert.ok(inspected.errors.some((e) => e.includes('.pyc')));
    assert.ok(inspected.errors.some((e) => e.includes('.docx')));
    assert.ok(inspected.errors.some((e) => e.includes('node_modules')));
    assert.ok(inspected.errors.some((e) => e.includes('256 KB')));

    // Also verify remote GitHub Tree API symlink & size rejection
    const remoteCheck = validateRemoteTreeEntries(
      [
        { path: 'skills/demo/SKILL.md', type: 'blob', mode: '100644', size: 100 },
        { path: 'skills/demo/link', type: 'blob', mode: '120000', size: 10 },
        { path: 'skills/demo/bin.exe', type: 'blob', mode: '100644', size: 100 },
        { path: 'skills/demo/big.md', type: 'blob', mode: '100644', size: MAX_FILE_BYTES + 10 }
      ],
      'skills/demo'
    );
    assert.ok(remoteCheck.errors.some((e) => e.includes('Symlink')));
    assert.ok(remoteCheck.errors.some((e) => e.includes('.exe')));
    assert.ok(remoteCheck.errors.some((e) => e.includes('256 KB')));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Local submission auditor verifies safe-pr-checklist pinned hash, capabilities, and Grade A score', async () => {
  const bundleMap = loadBundleMap();
  const entry = JSON.parse(fs.readFileSync(path.join(ROOT, 'registry/community/safe-pr-checklist.json'), 'utf8'));
  const res = await auditCommunityEntry(entry, { bundleMap, localRepoRoot: ROOT, fetchRemote: false });
  assert.equal(res.ok, true, `Unexpected audit errors: ${res.errors.join('; ')}`);
  assert.equal(res.auditResult.score, 100);
  assert.equal(res.shortSha, 'd34955e');

  // Tampered tree hash fails
  const tampered = structuredClone(entry);
  tampered.source.sha256_tree_hash = '0'.repeat(64);
  tampered.audit.sha256_tree_hash = '0'.repeat(64);
  const badRes = await auditCommunityEntry(tampered, { bundleMap, localRepoRoot: ROOT, fetchRemote: false });
  assert.equal(badRes.ok, false);
  assert.ok(badRes.errors.some((e) => e.includes('tree hash mismatch')));
});
