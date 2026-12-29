/**
 * SkillAnvil Marketplace Packager
 * Validates skills against audit gates, generates SHA-256 integrity checksums,
 * builds marketplace metadata manifests (Agensi, SkillHQ, MCP Market, Polar.sh, Gumroad),
 * and produces clean distribution ZIP archives using Python's built-in zipfile or zip CLI.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { auditContent } from './auditor.mjs';

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function listFilesRecursive(rootDir, baseDir = rootDir) {
  const out = [];
  for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
    if (['.git', 'node_modules', '.DS_Store'].includes(entry.name)) continue;
    const full = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listFilesRecursive(full, baseDir));
    } else {
      out.push({
        absolutePath: full,
        relativePath: path.relative(baseDir, full).replace(/\\/g, '/')
      });
    }
  }
  return out.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
}

function createZipArchive(sourceDir, outZipPath) {
  fs.mkdirSync(path.dirname(outZipPath), { recursive: true });
  if (fs.existsSync(outZipPath)) fs.unlinkSync(outZipPath);

  // Use python3 stdlib zipfile (always available on Linux/macOS devboxes, deterministic ordering)
  const pyScript = [
    'import os, sys, zipfile',
    'src, dst = sys.argv[1], sys.argv[2]',
    'with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as zf:',
    '  for root, dirs, files in os.walk(src):',
    '    dirs[:] = sorted([d for d in dirs if d not in (".git", "node_modules", "__pycache__")])',
    '    for f in sorted(files):',
    '      if f in (".DS_Store", "CHROMEWEBSTORE.md"):',
    '        continue',
    '      full = os.path.join(root, f)',
    '      rel = os.path.relpath(full, src)',
    '      zf.write(full, rel)'
  ].join('\n');

  execFileSync('python3', ['-c', pyScript, sourceDir, outZipPath], { stdio: 'pipe' });
}

export function packageSkills({
  skillsDir,
  outDir = './dist/marketplace',
  minScore = 85
}) {
  const absSkillsDir = path.resolve(skillsDir);
  const absOutDir = path.resolve(outDir);
  fs.mkdirSync(absOutDir, { recursive: true });

  const entries = fs.readdirSync(absSkillsDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(absSkillsDir, e.name, 'SKILL.md')))
    .sort((a, b) => a.name.localeCompare(b.name));

  const packaged = [];
  const rejected = [];

  for (const entry of entries) {
    const dirPath = path.join(absSkillsDir, entry.name);
    const skillMdPath = path.join(dirPath, 'SKILL.md');
    const raw = fs.readFileSync(skillMdPath, 'utf8');
    const audit = auditContent(raw, { filePath: skillMdPath, baseDir: dirPath });

    if (audit.verdict === 'BLOCK' || audit.score < minScore) {
      rejected.push({
        skillName: audit.skillName,
        score: audit.score,
        verdict: audit.verdict,
        reason: audit.verdict === 'BLOCK'
          ? 'Critical security findings detected.'
          : `Score ${audit.score} is below minimum gate (${minScore}).`
      });
      continue;
    }

    const files = listFilesRecursive(dirPath).map((f) => ({
      path: f.relativePath,
      bytes: fs.statSync(f.absolutePath).size,
      sha256: sha256File(f.absolutePath)
    }));

    const zipName = `${audit.skillName}-v1.0.0.zip`;
    const zipPath = path.join(absOutDir, zipName);
    createZipArchive(dirPath, zipPath);

    packaged.push({
      skillName: audit.skillName,
      description: audit.description,
      grade: audit.grade,
      score: audit.score,
      tokens: audit.metrics.totalTokens,
      archive: zipName,
      archiveSha256: sha256File(zipPath),
      archiveBytes: fs.statSync(zipPath).size,
      compatibleAgents: ['Antigravity', 'Claude Code', 'Cursor', 'OpenAI Codex', 'Windsurf', 'GitHub Copilot'],
      marketplaces: ['Polar.sh', 'Gumroad', 'SkillHQ', 'Agensi', 'MCP Market'],
      files
    });
  }

  // Also create the combined Pro Vault Bundle ZIP
  const bundleZipName = 'skillanvil-pro-vault-v1.0.0.zip';
  const bundleZipPath = path.join(absOutDir, bundleZipName);
  if (packaged.length > 0) {
    createZipArchive(absSkillsDir, bundleZipPath);
  }

  const catalog = {
    schema: 'https://skillanvil.dev/schemas/marketplace-catalog-v1.json',
    generatedAt: new Date().toISOString(),
    generator: 'SkillAnvil 1.0.0',
    minScoreGate: minScore,
    bundle: packaged.length > 0 ? {
      archive: bundleZipName,
      sha256: sha256File(bundleZipPath),
      bytes: fs.statSync(bundleZipPath).size,
      skillCount: packaged.length
    } : null,
    packaged,
    rejected
  };

  const manifestPath = path.join(absOutDir, 'catalog-manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(catalog, null, 2) + '\n', 'utf8');

  return {
    outDir: absOutDir,
    manifestPath,
    catalog
  };
}
