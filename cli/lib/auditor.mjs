/**
 * SkillAnvil Core Auditor
 * Audits SKILL.md files, folders, and repositories; checks broken local references;
 * produces terminal, JSON, Markdown, and SARIF 2.1.0 outputs.
 */

import fs from 'node:fs';
import path from 'node:path';
import { parseSkillContent } from './parser.mjs';
import { RULES, SEVERITY_WEIGHTS } from './rules.mjs';

export function auditContent(rawContent, options = {}) {
  const filePath = options.filePath || 'SKILL.md';
  const baseDir = options.baseDir || null;
  const parsed = parseSkillContent(rawContent, filePath);
  const findings = [];

  for (const rule of RULES) {
    const result = rule.check(parsed);
    if (result) {
      findings.push({
        id: rule.id,
        category: rule.category,
        severity: rule.severity,
        owasp: rule.owasp || null,
        title: rule.title,
        message: result.message,
        remediation: result.remediation,
        locations: result.locations || []
      });
    }
  }

  // Filesystem-level check: referenced files exist (when auditing on disk)
  if (baseDir) {
    const missingRefs = [];
    for (const ref of parsed.referencedFiles) {
      const resolved = path.resolve(baseDir, ref.path);
      if (!fs.existsSync(resolved)) {
        missingRefs.push({ line: ref.line, excerpt: ref.path });
      }
    }
    if (missingRefs.length > 0) {
      findings.push({
        id: 'SPEC-009',
        category: 'spec',
        severity: 'high',
        owasp: null,
        title: 'Broken Bundled Resource Reference',
        message: `${missingRefs.length} referenced local file(s) do not exist on disk.`,
        remediation: 'Create the missing files or remove dead references from SKILL.md.',
        locations: missingRefs
      });
    }

    // Check bundled scripts for dangerous patterns as well
    const scriptsDir = path.join(baseDir, 'scripts');
    if (fs.existsSync(scriptsDir) && fs.statSync(scriptsDir).isDirectory()) {
      for (const entry of fs.readdirSync(scriptsDir)) {
        const scriptPath = path.join(scriptsDir, entry);
        if (!fs.statSync(scriptPath).isFile()) continue;
        const scriptContent = fs.readFileSync(scriptPath, 'utf8');
        const scriptParsed = parseSkillContent(scriptContent, path.join('scripts', entry));
        for (const rule of RULES.filter((r) => r.category === 'security')) {
          const hit = rule.check(scriptParsed);
          if (hit) {
            findings.push({
              id: `${rule.id}-SCRIPT`,
              category: 'security',
              severity: rule.severity,
              owasp: rule.owasp || null,
              title: `[Bundled Script: scripts/${entry}] ${rule.title}`,
              message: hit.message,
              remediation: hit.remediation,
              locations: hit.locations.map((loc) => ({
                line: loc.line,
                excerpt: `scripts/${entry}:${loc.line} — ${loc.excerpt}`
              }))
            });
          }
        }
      }
    }
  }

  // Calculate Trust & Quality Score (0-100)
  let penalty = 0;
  let criticalCount = 0;
  let highCount = 0;
  let mediumCount = 0;
  let lowCount = 0;

  for (const f of findings) {
    penalty += SEVERITY_WEIGHTS[f.severity] ?? 0;
    if (f.severity === 'critical') criticalCount++;
    else if (f.severity === 'high') highCount++;
    else if (f.severity === 'medium') mediumCount++;
    else if (f.severity === 'low') lowCount++;
  }

  // Any critical security issue caps score at 35 max
  let score = Math.max(0, 100 - penalty);
  if (criticalCount > 0) score = Math.min(score, 35);

  const grade =
    score >= 92 ? 'A' :
    score >= 82 ? 'B' :
    score >= 70 ? 'C' :
    score >= 55 ? 'D' : 'F';

  const verdict =
    criticalCount > 0 ? 'BLOCK' :
    highCount > 0 ? 'WARN' : 'PASS';

  return {
    filePath,
    skillName: parsed.frontmatter?.name || path.basename(path.dirname(filePath)) || 'unnamed-skill',
    description: parsed.frontmatter?.description || '',
    score,
    grade,
    verdict,
    counts: { critical: criticalCount, high: highCount, medium: mediumCount, low: lowCount, total: findings.length },
    metrics: parsed.metrics,
    lineCount: parsed.lineCount,
    referencedFiles: parsed.referencedFiles,
    findings
  };
}

export function discoverSkillFiles(targetPath) {
  const abs = path.resolve(targetPath);
  if (!fs.existsSync(abs)) {
    throw new Error(`Target path does not exist: ${targetPath}`);
  }
  const stat = fs.statSync(abs);
  if (stat.isFile()) return [abs];

  const found = [];
  const IGNORE = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.venv']);

  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (IGNORE.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (
        entry.name === 'SKILL.md' ||
        entry.name === 'AGENTS.md' ||
        entry.name === 'CLAUDE.md' ||
        entry.name === 'GEMINI.md' ||
        entry.name === '.cursorrules' ||
        entry.name.endsWith('.mdc')
      ) {
        found.push(full);
      }
    }
  }

  walk(abs);
  return found.sort();
}

export function auditPath(targetPath) {
  const files = discoverSkillFiles(targetPath);
  const results = files.map((file) => {
    const content = fs.readFileSync(file, 'utf8');
    return auditContent(content, {
      filePath: file,
      baseDir: path.dirname(file)
    });
  });

  // Check cross-skill name collisions
  const byName = new Map();
  for (const r of results) {
    if (!r.filePath.endsWith('SKILL.md')) continue;
    const list = byName.get(r.skillName) || [];
    list.push(r);
    byName.set(r.skillName, list);
  }
  for (const [name, group] of byName.entries()) {
    if (group.length > 1) {
      for (const r of group) {
        r.findings.push({
          id: 'SPEC-010',
          category: 'spec',
          severity: 'high',
          owasp: null,
          title: 'Duplicate Skill Name Collision',
          message: `Skill name "${name}" is declared in ${group.length} different SKILL.md files.`,
          remediation: 'Assign unique kebab-case names to prevent agent routing collisions.',
          locations: [{ line: 2, excerpt: `name: ${name}` }]
        });
        r.counts.high++;
        r.counts.total++;
        r.score = Math.max(0, r.score - SEVERITY_WEIGHTS.high);
        r.verdict = r.verdict === 'PASS' ? 'WARN' : r.verdict;
      }
    }
  }

  const avgScore = results.length
    ? Math.round(results.reduce((sum, r) => sum + r.score, 0) / results.length)
    : 0;
  const totalTokens = results.reduce((sum, r) => sum + r.metrics.totalTokens, 0);
  const blocked = results.filter((r) => r.verdict === 'BLOCK').length;
  const warned = results.filter((r) => r.verdict === 'WARN').length;

  return {
    scannedAt: new Date().toISOString(),
    targetPath: path.resolve(targetPath),
    summary: {
      filesScanned: results.length,
      averageScore: avgScore,
      totalTokens,
      blocked,
      warned,
      passed: results.length - blocked - warned
    },
    results
  };
}

export function toSarif(report) {
  const sarifRules = RULES.map((r) => ({
    id: r.id,
    shortDescription: { text: r.title },
    properties: { category: r.category, owasp: r.owasp || undefined }
  }));

  const results = [];
  for (const fileReport of report.results) {
    const relUri = path.relative(process.cwd(), fileReport.filePath) || fileReport.filePath;
    for (const f of fileReport.findings) {
      const level =
        f.severity === 'critical' || f.severity === 'high' ? 'error' :
        f.severity === 'medium' ? 'warning' : 'note';
      results.push({
        ruleId: f.id,
        level,
        message: { text: `${f.title}: ${f.message} Remediation: ${f.remediation}` },
        locations: [
          {
            physicalLocation: {
              artifactLocation: { uri: relUri },
              region: { startLine: f.locations?.[0]?.line || 1 }
            }
          }
        ]
      });
    }
  }

  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'SkillAnvil',
            version: '1.0.0',
            informationUri: 'https://github.com/TheGhost-s/skillanvil',
            rules: sarifRules
          }
        },
        results
      }
    ]
  };
}

export function toMarkdownReport(report) {
  const lines = [
    '# SkillAnvil Audit Report',
    '',
    `- **Scanned**: ${report.summary.filesScanned} file(s)`,
    `- **Average Trust Score**: **${report.summary.averageScore}/100**`,
    `- **Combined Context Footprint**: ~${report.summary.totalTokens.toLocaleString()} tokens`,
    `- **Verdicts**: ${report.summary.passed} PASS | ${report.summary.warned} WARN | ${report.summary.blocked} BLOCK`,
    '',
    '| Skill | Verdict | Grade | Score | Tokens | Est. $/mo (Balanced) | Findings |',
    '|---|---|---:|---:|---:|---:|---:|'
  ];

  for (const r of report.results) {
    lines.push(
      `| \`${r.skillName}\` | **${r.verdict}** | ${r.grade} | ${r.score}/100 | ${r.metrics.totalTokens} | $${r.metrics.monthlyCostUsd.balanced.toFixed(2)} | ${r.counts.total} |`
    );
  }

  for (const r of report.results) {
    if (!r.findings.length) continue;
    lines.push('', `## \`${r.skillName}\` (${r.grade} — ${r.score}/100)`, '');
    for (const f of r.findings) {
      lines.push(`- **[${f.severity.toUpperCase()}] ${f.id} — ${f.title}**: ${f.message}`);
      lines.push(`  - *Fix*: ${f.remediation}`);
    }
  }

  return lines.join('\n') + '\n';
}
