/**
 * SkillAnvil Skill Scaffolder (`skillanvil init <name>`)
 * Generates a Grade-A cross-agent SKILL.md starter with progressive disclosure layout.
 */

import fs from 'node:fs';
import path from 'node:path';

export function scaffoldSkill(name, targetRoot = './skills') {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-|-$/g, '');

  if (!slug || slug.length < 2 || slug.length > 64) {
    throw new Error(`Invalid skill name "${name}". Use 2-64 lowercase alphanumeric/hyphen characters.`);
  }

  const skillDir = path.resolve(targetRoot, slug);
  const refsDir = path.join(skillDir, 'references');
  const scriptsDir = path.join(skillDir, 'scripts');

  fs.mkdirSync(refsDir, { recursive: true });
  fs.mkdirSync(scriptsDir, { recursive: true });

  const title = slug
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

  const skillMd = `---
name: ${slug}
description: Executes the ${title} workflow with deterministic verification gates. Use when the user asks to run ${slug} or audit related artifacts. Not for unrelated general Q&A or destructive production changes without approval.
version: "1.0.0"
license: MIT
---

# ${title}

Runs a structured, evidence-first ${title} workflow across Antigravity, Claude Code, Cursor, and Codex.

## When to Trigger

- The user explicitly requests the ${title} workflow or mentions \`${slug}\`.
- Do NOT trigger for unrelated exploratory questions or simple copy edits.

## Workflow

1. **Inspect Inputs**: Read the target files before proposing edits or commands.
2. **Load Domain Reference**: Consult [\`references/rubric.md\`](references/rubric.md) only when scoring or resolving edge cases.
3. **Run Deterministic Check**: Execute \`node scripts/check.mjs <target>\` to collect objective pass/fail evidence.
4. **Apply Minimal Fix**: Address root causes cleanly without breaking unrelated code or comments.
5. **Verify Output**: Re-run the check script and confirm zero regressions.

## Safety & Guardrails

- Never print, log, or exfiltrate environment secrets or credential files.
- Never execute unpinned remote shell pipelines.
- Ask for human confirmation before destructive or external write actions.

## Verification Checklist

- [ ] Target files inspected directly before edits
- [ ] Deterministic verification script exited with status 0
- [ ] No unintended regressions or leftover temporary files
`;

  const rubricMd = `# ${title} Reference Rubric

Last verified: 2026-12-28

| Dimension | Pass Criteria | Common Failure Mode |
|---|---|---|
| Correctness | Objective script/test output confirms expected behavior | Claiming success without running verification |
| Safety | Zero leaked secrets, scoped file writes | Broad wildcard operations |
| Portability | Works across Linux/macOS/Windows | Hardcoded user home paths |
`;

  const checkScript = `#!/usr/bin/env node
import fs from 'node:fs';

const target = process.argv[2] || '.';
if (!fs.existsSync(target)) {
  console.error(\`Target not found: \${target}\`);
  process.exit(1);
}
console.log(JSON.stringify({ status: 'ok', skill: '${slug}', target }, null, 2));
`;

  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), skillMd, 'utf8');
  fs.writeFileSync(path.join(refsDir, 'rubric.md'), rubricMd, 'utf8');
  fs.writeFileSync(path.join(scriptsDir, 'check.mjs'), checkScript, 'utf8');

  return {
    slug,
    skillDir,
    files: [
      path.join(skillDir, 'SKILL.md'),
      path.join(refsDir, 'rubric.md'),
      path.join(scriptsDir, 'check.mjs')
    ]
  };
}
