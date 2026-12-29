---
name: safe-pr-checklist
description: Audits a pull request diff for accidental secrets, debug leftovers, missing tests, and oversized changes before opening or merging. Use when reviewing a branch diff or preparing a PR. Not for architecture design docs or release changelog writing.
version: "1.0.0"
---

# Safe PR Checklist

## When to Run

Trigger before pushing a feature branch or marking a pull request ready for review. Skip for pure typo fixes in non-code documentation.

## Workflow

1. Inspect the branch diff against `main` (`git diff --stat main...HEAD`) and list modified files.
2. Check every changed file against [`references/checklist.md`](references/checklist.md) for hardcoded credentials, stray debug logging, and unguarded error paths.
3. Run the repository's existing test command and record exact exit codes.
4. Report concrete findings with `file:line` references, or state clearly that all checks passed.

## Verification

```bash
git diff --check main...HEAD
npm test
```

## Output Format

- **Status**: `READY` or `NEEDS_FIX`
- **Blockers**: Bullet list of `file:line` defects (empty if none)
- **Checks Run**: Exact commands executed with pass/fail counts
