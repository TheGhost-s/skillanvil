#!/usr/bin/env node
/**
 * SkillAnvil CLI — Forge, Audit, Compress, Sync & Package AI Agent Skills
 */

import fs from 'node:fs';
import path from 'node:path';
import { auditPath, toMarkdownReport, toSarif } from '../lib/auditor.mjs';
import { compressSkillFile } from '../lib/compressor.mjs';
import { packageSkills } from '../lib/packager.mjs';
import { scaffoldSkill } from '../lib/scaffolder.mjs';
import { SUPPORTED_TARGETS, syncSkills } from '../lib/syncer.mjs';

const ANSI = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m'
};

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq !== -1) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith('-')) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positional.push(arg);
    }
  }
  return { command: positional[0], args: positional.slice(1), flags };
}

function printHelp() {
  console.log(`
${ANSI.bold}SkillAnvil v1.0.0${ANSI.reset} — Security, Token-Diet, Cross-Agent Sync & Marketplace Forge for SKILL.md

${ANSI.bold}USAGE${ANSI.reset}
  skillanvil <command> [target] [options]

${ANSI.bold}COMMANDS${ANSI.reset}
  audit <path>         Audit SKILL.md / AGENTS.md / CLAUDE.md files (28+ rules + token cost)
                       Options: --json, --sarif, --md, --out <file>, --strict, --min-score <n>
  sync <skills-dir>    Compile canonical skills to Antigravity, Claude Code, Cursor, Codex, Windsurf, Copilot
                       Options: --workspace <dir>, --targets <csv>, --dry-run
  compress <file>      Strip bloat/hidden chars & split heavy sections into references/
                       Options: --split-references, --write, --json
  pack <skills-dir>    Validate & build SHA-256 verified marketplace ZIP bundles + catalog manifest
                       Options: --out <dir>, --min-score <n>
  init <skill-name>    Scaffold a Grade-A portable SKILL.md folder with references/ & scripts/
                       Options: --dir <parent-dir>

${ANSI.bold}EXAMPLES${ANSI.reset}
  skillanvil audit ./skills-pro --strict
  skillanvil audit ./skills-pro --sarif --out ./audit.sarif
  skillanvil sync ./skills-pro --targets antigravity,claude,cursor,codex
  skillanvil compress ./SKILL.md --split-references --write
  skillanvil pack ./skills-pro --out ./dist/marketplace
`);
}

function printTerminalAudit(report) {
  console.log(`\n${ANSI.bold}SkillAnvil Audit Report${ANSI.reset}  ${ANSI.dim}(${report.summary.filesScanned} file(s))${ANSI.reset}`);
  console.log(`${'─'.repeat(76)}`);
  for (const r of report.results) {
    const color =
      r.verdict === 'PASS' ? ANSI.green :
      r.verdict === 'WARN' ? ANSI.yellow : ANSI.red;
    console.log(
      `${color}${ANSI.bold}[${r.verdict.padEnd(5)}]${ANSI.reset} ` +
      `${ANSI.bold}${r.skillName.padEnd(34)}${ANSI.reset} ` +
      `Grade ${color}${r.grade}${ANSI.reset} (${String(r.score).padStart(3)}/100)  ` +
      `${ANSI.dim}~${r.metrics.totalTokens} tok ($${r.metrics.monthlyCostUsd.balanced.toFixed(2)}/mo)${ANSI.reset}`
    );
    for (const f of r.findings) {
      const fCol = f.severity === 'critical' || f.severity === 'high' ? ANSI.red : f.severity === 'medium' ? ANSI.yellow : ANSI.cyan;
      const loc = f.locations?.[0]?.line ? `:${f.locations[0].line}` : '';
      console.log(`   ${fCol}${f.severity.toUpperCase().padEnd(8)} ${f.id}${loc}${ANSI.reset} ${f.title}`);
      console.log(`     ${ANSI.dim}→ ${f.remediation}${ANSI.reset}`);
    }
  }
  console.log(`${'─'.repeat(76)}`);
  console.log(
    `Summary: ${ANSI.green}${report.summary.passed} PASS${ANSI.reset} | ` +
    `${ANSI.yellow}${report.summary.warned} WARN${ANSI.reset} | ` +
    `${ANSI.red}${report.summary.blocked} BLOCK${ANSI.reset}  ` +
    `Avg Score: ${ANSI.bold}${report.summary.averageScore}/100${ANSI.reset}  ` +
    `Total Context: ~${report.summary.totalTokens.toLocaleString()} tokens\n`
  );
}

function main() {
  const { command, args, flags } = parseArgs(process.argv.slice(2));
  if (!command || command === 'help' || flags.help || flags.h) {
    printHelp();
    process.exit(0);
  }

  try {
    if (command === 'audit') {
      const target = args[0] || '.';
      const report = auditPath(target);
      let rendered = null;
      if (flags.sarif) rendered = JSON.stringify(toSarif(report), null, 2);
      else if (flags.json) rendered = JSON.stringify(report, null, 2);
      else if (flags.md) rendered = toMarkdownReport(report);

      if (flags.out && rendered !== null) {
        fs.mkdirSync(path.dirname(path.resolve(flags.out)), { recursive: true });
        fs.writeFileSync(flags.out, rendered + '\n', 'utf8');
        console.log(`Report written to ${flags.out}`);
      } else if (rendered !== null) {
        console.log(rendered);
      } else {
        printTerminalAudit(report);
      }

      const minScore = flags['min-score'] ? Number(flags['min-score']) : 0;
      const belowGate = report.results.some((r) => r.score < minScore);
      if (report.summary.blocked > 0 || belowGate || (flags.strict && report.summary.warned > 0)) {
        process.exit(1);
      }
      return;
    }

    if (command === 'sync') {
      const sourceDir = args[0] || '.agents/skills';
      const targets = typeof flags.targets === 'string'
        ? flags.targets.split(',').map((t) => t.trim()).filter(Boolean)
        : SUPPORTED_TARGETS;
      const res = syncSkills({
        sourceDir,
        workspaceDir: typeof flags.workspace === 'string' ? flags.workspace : process.cwd(),
        targets,
        dryRun: Boolean(flags['dry-run'])
      });
      if (flags.json) {
        console.log(JSON.stringify(res, null, 2));
      } else {
        console.log(`${ANSI.green}Synced ${res.skillCount} skill(s) across ${res.targets.join(', ')}${res.dryRun ? ' (dry-run)' : ''}:${ANSI.reset}`);
        for (const a of res.actions) {
          console.log(`  [${a.target}] ${a.skill} -> ${a.outputPath}`);
        }
      }
      return;
    }

    if (command === 'compress') {
      const target = args[0];
      if (!target) throw new Error('Specify a SKILL.md file path to compress.');
      const res = compressSkillFile(target, {
        splitReferences: Boolean(flags['split-references']),
        write: Boolean(flags.write)
      });
      if (flags.json) {
        console.log(JSON.stringify(res, null, 2));
      } else {
        console.log(`\n${ANSI.bold}SkillAnvil Context Diet${ANSI.reset} — ${res.filePath}`);
        console.log(`Tokens: ${res.stats.beforeTokens} -> ${ANSI.green}${res.stats.afterTokens}${ANSI.reset} (saved ${res.stats.tokensSaved} tokens / ${res.stats.percentSaved}%, ~$${res.stats.monthlyUsdSavedPerDev}/mo per dev)`);
        for (const act of res.actions) console.log(`  • ${act}`);
        if (!flags.write) console.log(`${ANSI.dim}Dry preview only. Re-run with --write to apply changes.${ANSI.reset}\n`);
      }
      return;
    }

    if (command === 'pack') {
      const sourceDir = args[0] || './skills-pro';
      const outDir = typeof flags.out === 'string' ? flags.out : './dist/marketplace';
      const minScore = flags['min-score'] ? Number(flags['min-score']) : 85;
      const res = packageSkills({ skillsDir: sourceDir, outDir, minScore });
      if (flags.json) {
        console.log(JSON.stringify(res.catalog, null, 2));
      } else {
        console.log(`\n${ANSI.green}${ANSI.bold}Packaged ${res.catalog.packaged.length} marketplace-ready skill(s)${ANSI.reset} -> ${res.outDir}`);
        for (const p of res.catalog.packaged) {
          console.log(`  ✓ ${p.skillName.padEnd(34)} Grade ${p.grade} (${p.score}/100)  ${p.archive} (${p.archiveBytes} B)`);
        }
        if (res.catalog.bundle) {
          console.log(`  ★ Bundle: ${res.catalog.bundle.archive} (${res.catalog.bundle.bytes} B)`);
        }
        if (res.catalog.rejected.length) {
          console.log(`${ANSI.red}Rejected ${res.catalog.rejected.length} skill(s):${ANSI.reset}`);
          for (const rej of res.catalog.rejected) {
            console.log(`  ✗ ${rej.skillName}: ${rej.reason}`);
          }
          process.exit(1);
        }
        console.log(`  Manifest: ${res.manifestPath}\n`);
      }
      return;
    }

    if (command === 'init') {
      const name = args[0];
      if (!name) throw new Error('Specify a skill name, e.g., `skillanvil init stripe-webhook-audit`');
      const dir = typeof flags.dir === 'string' ? flags.dir : './skills';
      const res = scaffoldSkill(name, dir);
      console.log(`${ANSI.green}Created Grade-A skill scaffold at ${res.skillDir}${ANSI.reset}`);
      for (const f of res.files) console.log(`  + ${f}`);
      return;
    }

    throw new Error(`Unknown command "${command}". Run \`skillanvil help\`.`);
  } catch (err) {
    console.error(`${ANSI.red}Error:${ANSI.reset} ${err.message}`);
    process.exit(1);
  }
}

main();
