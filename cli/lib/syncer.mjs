/**
 * SkillAnvil Cross-Agent Syncer
 * Write once in canonical SKILL.md format -> compile cleanly to:
 * - Antigravity (.agents/skills/<name>/)
 * - Claude Code (.claude/skills/<name>/)
 * - Cursor (.cursor/rules/<name>.mdc)
 * - OpenAI Codex (AGENTS.md progressive disclosure index)
 * - Windsurf (.windsurf/rules/<name>.md)
 * - GitHub Copilot (.github/copilot-instructions.md index)
 */

import fs from 'node:fs';
import path from 'node:path';
import { parseSkillContent } from './parser.mjs';

export const SUPPORTED_TARGETS = [
  'antigravity',
  'claude',
  'cursor',
  'codex',
  'windsurf',
  'copilot'
];

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function collectCanonicalSkills(sourceDir) {
  const abs = path.resolve(sourceDir);
  if (!fs.existsSync(abs)) {
    throw new Error(`Source directory not found: ${sourceDir}`);
  }
  const skills = [];
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const skillMdPath = path.join(abs, entry.name, 'SKILL.md');
    if (!fs.existsSync(skillMdPath)) continue;
    const raw = fs.readFileSync(skillMdPath, 'utf8');
    const parsed = parseSkillContent(raw, skillMdPath);
    skills.push({
      dirName: entry.name,
      dirPath: path.join(abs, entry.name),
      skillMdPath,
      name: parsed.frontmatter?.name || entry.name,
      description: parsed.frontmatter?.description || '',
      body: parsed.body.trim(),
      raw,
      tokens: parsed.metrics.totalTokens
    });
  }
  return skills.sort((a, b) => a.name.localeCompare(b.name));
}

export function syncSkills({
  sourceDir,
  workspaceDir = process.cwd(),
  targets = SUPPORTED_TARGETS,
  dryRun = false
}) {
  const skills = collectCanonicalSkills(sourceDir);
  const actions = [];
  const absWorkspace = path.resolve(workspaceDir);

  for (const target of targets) {
    if (!SUPPORTED_TARGETS.includes(target)) {
      throw new Error(`Unsupported target "${target}". Valid: ${SUPPORTED_TARGETS.join(', ')}`);
    }

    if (target === 'antigravity' || target === 'claude') {
      const baseFolder = target === 'antigravity'
        ? path.join(absWorkspace, '.agents', 'skills')
        : path.join(absWorkspace, '.claude', 'skills');

      for (const skill of skills) {
        const destDir = path.join(baseFolder, skill.name);
        if (path.resolve(skill.dirPath) === path.resolve(destDir)) continue;
        actions.push({ target, skill: skill.name, outputPath: destDir, type: 'dir' });
        if (!dryRun) copyDirRecursive(skill.dirPath, destDir);
      }
    }

    if (target === 'cursor') {
      const rulesDir = path.join(absWorkspace, '.cursor', 'rules');
      if (!dryRun) fs.mkdirSync(rulesDir, { recursive: true });
      for (const skill of skills) {
        const mdcPath = path.join(rulesDir, `${skill.name}.mdc`);
        const mdcContent = [
          '---',
          `description: ${JSON.stringify(skill.description)}`,
          'alwaysApply: false',
          '---',
          '',
          `<!-- Synced by SkillAnvil from ${skill.name}/SKILL.md -->`,
          '',
          skill.body,
          ''
        ].join('\n');
        actions.push({ target, skill: skill.name, outputPath: mdcPath, type: 'file' });
        if (!dryRun) fs.writeFileSync(mdcPath, mdcContent, 'utf8');
      }
    }

    if (target === 'windsurf') {
      const rulesDir = path.join(absWorkspace, '.windsurf', 'rules');
      if (!dryRun) fs.mkdirSync(rulesDir, { recursive: true });
      for (const skill of skills) {
        const mdPath = path.join(rulesDir, `${skill.name}.md`);
        const content = [
          '---',
          'trigger: model_decision',
          `description: ${JSON.stringify(skill.description)}`,
          '---',
          '',
          skill.body,
          ''
        ].join('\n');
        actions.push({ target, skill: skill.name, outputPath: mdPath, type: 'file' });
        if (!dryRun) fs.writeFileSync(mdPath, content, 'utf8');
      }
    }

    if (target === 'codex') {
      const agentsMdPath = path.join(absWorkspace, 'AGENTS.md');
      const indexRows = skills.map(
        (s) => `| \`${s.name}\` | ${s.description.replace(/\|/g, '\\|')} | \`.agents/skills/${s.name}/SKILL.md\` |`
      );
      const block = [
        '<!-- SKILLANVIL:START -->',
        '## Installed Agent Skills (Progressive Disclosure Index)',
        '',
        'Load a skill\'s `SKILL.md` only when the user task matches its trigger description.',
        '',
        '| Skill | When to Trigger | Path |',
        '|---|---|---|',
        ...indexRows,
        '<!-- SKILLANVIL:END -->'
      ].join('\n');

      actions.push({ target, skill: `${skills.length} skills`, outputPath: agentsMdPath, type: 'index' });
      if (!dryRun) {
        upsertManagedBlock(agentsMdPath, block, '# Project Agent Instructions\n\n');
      }
    }

    if (target === 'copilot') {
      const copilotPath = path.join(absWorkspace, '.github', 'copilot-instructions.md');
      const bullets = skills.map(
        (s) => `- **${s.name}** (\`.agents/skills/${s.name}/SKILL.md\`): ${s.description}`
      );
      const block = [
        '<!-- SKILLANVIL:START -->',
        '## Workspace Skills Reference',
        '',
        'Consult the relevant skill guide before executing specialized workflows:',
        '',
        ...bullets,
        '<!-- SKILLANVIL:END -->'
      ].join('\n');

      actions.push({ target, skill: `${skills.length} skills`, outputPath: copilotPath, type: 'index' });
      if (!dryRun) {
        fs.mkdirSync(path.dirname(copilotPath), { recursive: true });
        upsertManagedBlock(copilotPath, block, '# Copilot Workspace Instructions\n\n');
      }
    }
  }

  return {
    sourceDir: path.resolve(sourceDir),
    workspaceDir: absWorkspace,
    skillCount: skills.length,
    targets,
    dryRun,
    actions
  };
}

function upsertManagedBlock(filePath, block, initialHeader) {
  let current = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : initialHeader;
  const regex = /<!-- SKILLANVIL:START -->[\s\S]*?<!-- SKILLANVIL:END -->/m;
  if (regex.test(current)) {
    current = current.replace(regex, block);
  } else {
    current = current.trimEnd() + '\n\n' + block + '\n';
  }
  fs.writeFileSync(filePath, current, 'utf8');
}
