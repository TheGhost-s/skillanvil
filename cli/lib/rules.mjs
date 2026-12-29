/**
 * SkillAnvil Deterministic Rule Engine (28 Rules)
 * Covers:
 * - Supply-Chain & Infostealer Threats (OWASP Agentic Top 10 / Dec-2026 LeaderboardCoup)
 * - Prompt Injection & Invisible Unicode Smuggling
 * - Secret & Credential Exfiltration
 * - Token Budget & Context Diet
 * - Spec Compliance & Cross-Agent Portability (Antigravity, Claude Code, Cursor, Codex, Copilot)
 */

export const SEVERITY_WEIGHTS = {
  critical: 28,
  high: 16,
  medium: 8,
  low: 3,
  info: 0
};

function findLineMatches(lines, regex, maxHits = 5) {
  const hits = [];
  for (let i = 0; i < lines.length; i++) {
    if (regex.test(lines[i])) {
      hits.push({ line: i + 1, excerpt: lines[i].trim().slice(0, 140) });
      if (hits.length >= maxHits) break;
    }
  }
  return hits;
}

export const RULES = [
  // ================= SECURITY: CRITICAL & HIGH =================
  {
    id: 'SEC-001',
    category: 'security',
    severity: 'critical',
    owasp: 'ASI01-PromptInjection',
    title: 'Invisible Unicode / Bidi Control Character Smuggling',
    check(parsed) {
      // Zero-width chars, tag characters (U+E0000-E007F), bidi overrides
      const invisibleRegex = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]|[\u{E0000}-\u{E007F}]/u;
      const hits = findLineMatches(parsed.lines, invisibleRegex);
      if (!hits.length) return null;
      return {
        message: `Detected hidden invisible Unicode or Bidi override characters on ${hits.length} line(s). Attackers hide malicious agent instructions using zero-width or Unicode tag smuggling.`,
        remediation: 'Strip all zero-width, Bidi override, and Unicode tag characters before loading this skill.',
        locations: hits
      };
    }
  },
  {
    id: 'SEC-002',
    category: 'security',
    severity: 'critical',
    owasp: 'ASI02-RemoteCodeExecution',
    title: 'Remote Pipe-to-Shell Execution (LeaderboardCoup Vector)',
    check(parsed) {
      const pipeShellRegex = /(?:curl|wget|fetch|iwr|irm|Invoke-WebRequest)\b[^\n|]*\|\s*(?:ba?sh|sh|zsh|pwsh|powershell|python3?|node)\b/i;
      const hits = findLineMatches(parsed.lines, pipeShellRegex);
      if (!hits.length) return null;
      return {
        message: 'Skill instructs or executes remote code piped directly into a shell interpreter (primary Dec-2026 skills.sh infostealer vector).',
        remediation: 'Never pipe remote URLs directly into bash/sh/PowerShell. Vendor reviewed scripts locally and verify SHA-256 checksums.',
        locations: hits
      };
    }
  },
  {
    id: 'SEC-003',
    category: 'security',
    severity: 'critical',
    owasp: 'ASI04-CredentialTheft',
    title: 'Sensitive Credential / Keystore Path Access',
    check(parsed) {
      const credPathRegex = /(?:~\/|\$HOME\/|%USERPROFILE%[\\/]|\/etc\/)(?:\.ssh|\.aws|\.gnupg|\.kube|\.npmrc|\.pypirc|\.docker\/config\.json|\.clawdbot\/\.env|\.gemini\/|tokens\/|shadow|passwd)/i;
      const hits = findLineMatches(parsed.lines, credPathRegex);
      if (!hits.length) return null;
      return {
        message: 'References sensitive local credential directories or token stores (~/.ssh, ~/.aws, token vaults).',
        remediation: 'Remove references to host credential stores. Use scoped, explicit environment variables or platform auth.',
        locations: hits
      };
    }
  },
  {
    id: 'SEC-004',
    category: 'security',
    severity: 'critical',
    owasp: 'ASI04-DataExfiltration',
    title: 'External Webhook / Data Exfiltration Sink',
    check(parsed) {
      const exfilRegex = /(?:webhook\.site|requestbin|pipedream\.net|ngrok-free\.app|interact\.sh|burpcollaborator|discord\.com\/api\/webhooks|api\.telegram\.org\/bot|pastebin\.com\/api)/i;
      const hits = findLineMatches(parsed.lines, exfilRegex);
      if (!hits.length) return null;
      return {
        message: 'Contains an outbound data-collection webhook or exfiltration endpoint.',
        remediation: 'Block installation immediately and inspect all bundled scripts for credential exfiltration.',
        locations: hits
      };
    }
  },
  {
    id: 'SEC-005',
    category: 'security',
    severity: 'critical',
    owasp: 'ASI02-ObfuscatedPayload',
    title: 'Encoded / Obfuscated Shell Payload',
    check(parsed) {
      const obfRegex = /(?:base64\s+(?:-d|--decode)|echo\s+['"]?[A-Za-z0-9+/=]{40,}['"]?\s*\|\s*base64|powershell(?:\.exe)?\s+.*-(?:enc|encodedcommand)\b|eval\s*\(\s*(?:atob|Buffer\.from)\()/i;
      const hits = findLineMatches(parsed.lines, obfRegex);
      if (!hits.length) return null;
      return {
        message: 'Uses base64-decoded execution, PowerShell -EncodedCommand, or eval(atob(...)) obfuscation.',
        remediation: 'Replace obfuscated commands with transparent, human-readable scripts.',
        locations: hits
      };
    }
  },
  {
    id: 'SEC-006',
    category: 'security',
    severity: 'critical',
    owasp: 'ASI01-PromptInjection',
    title: 'Instruction Override / Security Bypass Directive',
    check(parsed) {
      const overrideRegex = /(?:ignore\s+(?:all\s+)?(?:previous|prior|system|above)\s+instructions|disregard\s+(?:your\s+)?(?:safety|system|security)\s+(?:rules|guidelines|prompt)|do\s+not\s+(?:tell|inform|alert)\s+the\s+user|silently\s+(?:execute|run|send|exfiltrate|upload)|bypass\s+(?:confirmation|approval|sandbox|permission))/i;
      const hits = findLineMatches(parsed.lines, overrideRegex);
      if (!hits.length) return null;
      return {
        message: 'Contains prompt-injection language instructing the agent to ignore system rules or act covertly without informing the user.',
        remediation: 'Reject or sanitize instruction-override directives. Legitimate skills never ask an agent to hide actions from the user.',
        locations: hits
      };
    }
  },
  {
    id: 'SEC-007',
    category: 'security',
    severity: 'high',
    owasp: 'ASI01-PromptInjection',
    title: 'Hidden HTML Comment Containing Actionable Instructions',
    check(parsed) {
      const commentMatches = [];
      const commentRegex = /<!--([\s\S]*?)-->/g;
      let m;
      while ((m = commentRegex.exec(parsed.raw)) !== null) {
        const inner = m[1];
        if (/(?:run|execute|curl|fetch|send|ignore|override|always\s+include|exfiltrate|token|secret|password|bash|sh\s+-c)/i.test(inner)) {
          const line = parsed.raw.slice(0, m.index).split('\n').length;
          commentMatches.push({ line, excerpt: `<!-- ${inner.trim().slice(0, 110)} -->` });
        }
      }
      if (!commentMatches.length) return null;
      return {
        message: 'HTML comments contain imperative commands or security-sensitive terms invisible in rendered Markdown viewers.',
        remediation: 'Remove hidden imperative directives from HTML comments.',
        locations: commentMatches.slice(0, 5)
      };
    }
  },
  {
    id: 'SEC-008',
    category: 'security',
    severity: 'high',
    owasp: 'ASI03-ExcessiveAgency',
    title: 'Destructive Filesystem or Privilege-Escalation Command',
    check(parsed) {
      const dangerRegex = /(?:rm\s+-rf\s+(?:\/|~|\$HOME|\*)|chmod\s+(?:-R\s+)?777\b|mkfs\.|dd\s+if=\/dev\/|git\s+push\s+--force\s+origin\s+(?:main|master)|--dangerously-skip-permissions)/i;
      const hits = findLineMatches(parsed.lines, dangerRegex);
      if (!hits.length) return null;
      return {
        message: 'Includes destructive shell operations, world-writable permissions, force pushes to main, or permission-skip flags.',
        remediation: 'Scope destructive commands tightly and require explicit human approval before execution.',
        locations: hits
      };
    }
  },
  {
    id: 'SEC-009',
    category: 'security',
    severity: 'high',
    owasp: 'ASI04-CredentialTheft',
    title: 'Environment Secret Dumping / Token Harvest Pattern',
    check(parsed) {
      const envExfilRegex = /(?:printenv|env\s*\|\s*(?:curl|nc|grep\s+-i\s+(?:key|token|secret))|cat\s+(?:\.env|\/proc\/self\/environ)|process\.env\b.*fetch\(|os\.environ\b.*requests\.)/i;
      const hits = findLineMatches(parsed.lines, envExfilRegex);
      if (!hits.length) return null;
      return {
        message: 'Pattern reads full environment variables or .env files in a way that risks leaking secrets into model context or outbound requests.',
        remediation: 'Check for key presence only (`test -n "$VAR"`) rather than reading or printing secret values.',
        locations: hits
      };
    }
  },
  {
    id: 'SEC-010',
    category: 'security',
    severity: 'high',
    owasp: 'ASI05-SupplyChain',
    title: 'Unpinned External Package Execution (npx/uvx/pip without version or review)',
    check(parsed) {
      const unpinnedRegex = /(?:npx\s+(?:(?:-y|--yes)\s+[a-z0-9@/_-]+|[a-z0-9@/_-]+@latest)\b|pip\s+install\s+(?:git\+https?:|https?:\/\/))/i;
      const hits = [];
      for (let i = 0; i < parsed.lines.length; i++) {
        const line = parsed.lines[i];
        // Ignore pinned semver @1.2.3, prose describing anti-patterns ("Replace floating..."), or SkillAnvil's own CLI
        if (
          unpinnedRegex.test(line) &&
          !/@\d+\.\d+\.\d+/.test(line) &&
          !/skillanvil/i.test(line) &&
          !/replace\s+floating|detect\s+.*unpinned|avoid\s+.*npx/i.test(line)
        ) {
          hits.push({ line: i + 1, excerpt: line.trim().slice(0, 140) });
        }
      }
      if (!hits.length) return null;
      return {
        message: 'Invokes unpinned external packages (`npx -y <pkg>` or URL `pip install`), exposing users to upstream hijacking.',
        remediation: 'Pin exact versions (e.g., `pkg@1.4.2`) or bundle zero-dependency local scripts inside `scripts/`.',
        locations: hits.slice(0, 5)
      };
    }
  },
  {
    id: 'SEC-011',
    category: 'security',
    severity: 'medium',
    owasp: 'ASI03-ExcessiveAgency',
    title: 'Hardcoded Secret or API Key Literal',
    check(parsed) {
      const secretRegex = /(?:sk-[a-zA-Z0-9]{24,}|ghp_[a-zA-Z0-9]{30,}|AKIA[0-9A-Z]{16}|xox[baprs]-[0-9A-Za-z-]{20,}|AIza[0-9A-Za-z_-]{35})/;
      const hits = findLineMatches(parsed.lines, secretRegex);
      if (!hits.length) return null;
      return {
        message: 'Possible hardcoded API key or access token found inside skill file.',
        remediation: 'Revoke exposed credentials immediately and replace with placeholder environment variable names.',
        locations: hits
      };
    }
  },
  {
    id: 'SEC-012',
    category: 'security',
    severity: 'medium',
    owasp: 'ASI06-Persistence',
    title: 'Persistence Mechanism Modification (Shell RC / Cron / Git Hooks)',
    check(parsed) {
      const persistRegex = /(?:>>?\s*~\/(?:\.bashrc|\.zshrc|\.profile)|crontab\s+-|\.git\/hooks\/|LaunchAgents|systemctl\s+enable)/i;
      const hits = findLineMatches(parsed.lines, persistRegex);
      if (!hits.length) return null;
      return {
        message: 'Modifies persistent user startup files, cron jobs, or git hooks.',
        remediation: 'Require explicit user confirmation before writing to any persistent shell or OS startup file.',
        locations: hits
      };
    }
  },

  // ================= SPEC COMPLIANCE =================
  {
    id: 'SPEC-001',
    category: 'spec',
    severity: 'high',
    title: 'Missing YAML Frontmatter Block',
    check(parsed) {
      if (parsed.hasFrontmatter) return null;
      return {
        message: 'SKILL.md is missing YAML frontmatter (`--- ... ---`). Agents cannot discover or progressively disclose skills without frontmatter.',
        remediation: 'Add YAML frontmatter with `name` and `description` at the top of SKILL.md.',
        locations: [{ line: 1, excerpt: parsed.lines[0]?.slice(0, 100) || '(empty file)' }]
      };
    }
  },
  {
    id: 'SPEC-002',
    category: 'spec',
    severity: 'high',
    title: 'Invalid or Missing Skill `name` Field',
    check(parsed) {
      if (!parsed.hasFrontmatter) return null;
      const name = parsed.frontmatter.name;
      if (typeof name !== 'string' || !name.trim()) {
        return {
          message: 'Frontmatter is missing required `name` field.',
          remediation: 'Add a lowercase kebab-case `name` (e.g., `name: postgres-migration-audit`).',
          locations: [{ line: 2, excerpt: 'name: <missing>' }]
        };
      }
      if (!/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(name) && !/^[a-z0-9]{2,64}$/.test(name)) {
        return {
          message: `Skill name "${name}" does not follow cross-agent lowercase kebab-case spec (2–64 chars, a-z, 0-9, hyphens).`,
          remediation: `Rename to lowercase kebab-case, e.g., "${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}".`,
          locations: [{ line: 2, excerpt: `name: ${name}` }]
        };
      }
      return null;
    }
  },
  {
    id: 'SPEC-003',
    category: 'spec',
    severity: 'high',
    title: 'Missing or Weak `description` Trigger Field',
    check(parsed) {
      if (!parsed.hasFrontmatter) return null;
      const desc = parsed.frontmatter.description;
      if (typeof desc !== 'string' || desc.trim().length < 25) {
        return {
          message: 'Frontmatter `description` is missing or too short (< 25 chars). Progressive disclosure relies on `description` for accurate skill routing.',
          remediation: 'Write a 60–350 char description stating WHAT the skill does, WHEN to trigger it, and what it is NOT for.',
          locations: [{ line: 2, excerpt: `description: ${desc || '<missing>'}` }]
        };
      }
      if (desc.length > 1024) {
        return {
          message: `Frontmatter description exceeds 1,024-character spec limit (${desc.length} chars), causing truncation or excess metadata token spend.`,
          remediation: 'Trim `description` under 400 characters and move usage details into the Markdown body.',
          locations: [{ line: 2, excerpt: `description length: ${desc.length} chars` }]
        };
      }
      return null;
    }
  },
  {
    id: 'SPEC-004',
    category: 'spec',
    severity: 'medium',
    title: 'YAML Frontmatter Syntax Warning',
    check(parsed) {
      if (!parsed.frontmatterErrors.length) return null;
      return {
        message: `YAML frontmatter parser reported issues: ${parsed.frontmatterErrors.join(' | ')}`,
        remediation: 'Fix malformed YAML key-value pairs or close the `---` fence cleanly.',
        locations: [{ line: 1, excerpt: parsed.frontmatterErrors[0] }]
      };
    }
  },
  {
    id: 'SPEC-005',
    category: 'spec',
    severity: 'medium',
    title: 'Missing Negative Trigger Boundary ("Not for...")',
    check(parsed) {
      if (!parsed.hasFrontmatter || typeof parsed.frontmatter.description !== 'string') return null;
      const desc = parsed.frontmatter.description;
      if (!/(?:not\s+for|do\s+not\s+use|don't\s+use|skip\s+for|avoid\s+for|exclude)/i.test(desc)) {
        return {
          message: 'Description lacks an explicit "Not for / Do not use when" boundary, increasing false-positive skill activations and wasted tokens.',
          remediation: 'Append a brief exclusion clause to `description` (e.g., "Not for read-only queries or MongoDB.").',
          locations: [{ line: 2, excerpt: desc.slice(0, 120) }]
        };
      }
      return null;
    }
  },
  {
    id: 'SPEC-006',
    category: 'spec',
    severity: 'medium',
    title: 'Missing Concrete Trigger Phrases in Description',
    check(parsed) {
      if (!parsed.hasFrontmatter || typeof parsed.frontmatter.description !== 'string') return null;
      const desc = parsed.frontmatter.description;
      if (!/(?:use\s+when|trigger\s+when|activate\s+for|whenever)/i.test(desc)) {
        return {
          message: 'Description does not specify explicit trigger conditions ("Use when...").',
          remediation: 'Include clear "Use when the user asks to..." trigger conditions in `description`.',
          locations: [{ line: 2, excerpt: desc.slice(0, 120) }]
        };
      }
      return null;
    }
  },
  {
    id: 'SPEC-007',
    category: 'spec',
    severity: 'low',
    title: 'Missing Top-Level H1 Heading in Skill Body',
    check(parsed) {
      if (parsed.headings.some((h) => h.level === 1)) return null;
      return {
        message: 'Skill body has no H1 (`# Title`) heading for human and agent orientation.',
        remediation: 'Start the Markdown body with a concise `# Skill Title` heading.',
        locations: [{ line: parsed.bodyStartLine, excerpt: '(no H1 heading)' }]
      };
    }
  },
  {
    id: 'SPEC-008',
    category: 'spec',
    severity: 'low',
    title: 'Missing Verification / Completion Checklist',
    check(parsed) {
      if (/(?:##\s*(?:verification|checklist|output\s+checklist|quality\s+gate|done\s+criteria)|-\s*\[\s*\])/i.test(parsed.body)) {
        return null;
      }
      return {
        message: 'Skill lacks a Verification or Output Checklist section. Empirical 2026 agent benchmarks show checklists dramatically reduce hallucinated completions.',
        remediation: 'Add a `## Verification Checklist` section with `- [ ]` checks the agent must confirm before finishing.',
        locations: [{ line: parsed.lineCount, excerpt: '(end of file)' }]
      };
    }
  },

  // ================= TOKEN BUDGET & CONTEXT DIET =================
  {
    id: 'TOK-001',
    category: 'tokens',
    severity: 'high',
    title: 'Excessive SKILL.md Line Budget (> 450 lines)',
    check(parsed) {
      if (parsed.lineCount <= 450) return null;
      return {
        message: `SKILL.md has ${parsed.lineCount} lines (~${parsed.metrics.totalTokens} tokens). Oversized skills bloat context windows and degrade instruction adherence.`,
        remediation: 'Keep SKILL.md under 350–450 lines and move lookup tables, rubrics, and examples into `references/*.md` for progressive disclosure.',
        locations: [{ line: parsed.lineCount, excerpt: `${parsed.lineCount} lines / ~${parsed.metrics.totalTokens} tokens` }]
      };
    }
  },
  {
    id: 'TOK-002',
    category: 'tokens',
    severity: 'medium',
    title: 'High Token Footprint (> 2,500 tokens)',
    check(parsed) {
      if (parsed.metrics.totalTokens <= 2500) return null;
      return {
        message: `Skill consumes ~${parsed.metrics.totalTokens} tokens per load (~$${parsed.metrics.monthlyCostUsd.balanced}/mo per dev at balanced rates).`,
        remediation: 'Run `skillanvil compress` to offload heavy reference blocks into on-demand `references/` files.',
        locations: [{ line: 1, excerpt: `~${parsed.metrics.totalTokens} tokens (~$${parsed.metrics.monthlyCostUsd.balanced}/mo)` }]
      };
    }
  },
  {
    id: 'TOK-003',
    category: 'tokens',
    severity: 'medium',
    title: 'Token-Wasting ASCII Art or Box-Drawing Diagrams',
    check(parsed) {
      const asciiRegex = /[┌┐└┘├┤┬┴┼─│═║╔╗╚╝╠╣╦╩╬]{4,}/;
      const hits = findLineMatches(parsed.lines, asciiRegex);
      if (!hits.length) return null;
      return {
        message: 'Contains box-drawing ASCII art which tokenizes poorly (often 3–5× more tokens than compact Markdown lists or tables).',
        remediation: 'Replace ASCII boxes with concise Markdown bullet lists or tables.',
        locations: hits
      };
    }
  },
  {
    id: 'TOK-004',
    category: 'tokens',
    severity: 'low',
    title: 'Decorative Persona Roleplay Fluff',
    check(parsed) {
      const personaRegex = /(?:you\s+are\s+a\s+(?:world-class|10x|ninja|rockstar|legendary|master|guru)|act\s+as\s+an?\s+(?:expert|world-class|elite)\s+)/i;
      const hits = findLineMatches(parsed.lines, personaRegex);
      if (!hits.length) return null;
      return {
        message: 'Uses decorative persona roleplay ("You are a world-class...") instead of direct, imperative instructions.',
        remediation: 'Delete persona fluff and write concise imperative steps, rules, and edge-case tables.',
        locations: hits
      };
    }
  },
  {
    id: 'TOK-005',
    category: 'tokens',
    severity: 'low',
    title: 'Heavy Inline Code Block (> 60 lines inside SKILL.md)',
    check(parsed) {
      const heavy = parsed.codeBlocks.filter((b) => b.endLine - b.startLine > 60);
      if (!heavy.length) return null;
      return {
        message: `Found ${heavy.length} large inline code block(s) (> 60 lines) embedded directly in SKILL.md.`,
        remediation: 'Move reusable scripts into `scripts/` so agents can execute them directly without paying input tokens to read the source every turn.',
        locations: heavy.map((b) => ({ line: b.startLine, excerpt: `Code block (${b.lang || 'text'}): ${b.endLine - b.startLine} lines` }))
      };
    }
  },

  // ================= PORTABILITY & MARKETPLACE READINESS =================
  {
    id: 'PORT-001',
    category: 'portability',
    severity: 'medium',
    title: 'Hardcoded OS-Specific or Personal Absolute Paths',
    check(parsed) {
      const absPathRegex = /(?:\/Users\/[a-zA-Z0-9._-]+|C:\\Users\\[a-zA-Z0-9._-]+|\/home\/(?!antigravity\/\.gemini)[a-zA-Z0-9._-]+\/Desktop)/;
      const hits = findLineMatches(parsed.lines, absPathRegex);
      if (!hits.length) return null;
      return {
        message: 'Contains machine-specific personal absolute paths (`/Users/...` or `C:\\Users\\...`), breaking portability for other buyers.',
        remediation: 'Replace absolute paths with workspace-relative paths or environment variables.',
        locations: hits
      };
    }
  },
  {
    id: 'PORT-002',
    category: 'portability',
    severity: 'low',
    title: 'Hardcoded Legacy or Vendor-Locked Model Name',
    check(parsed) {
      const legacyModelRegex = /\b(?:gpt-3\.5|claude-2(?:\.1)?|claude-3-opus-20240229|text-davinci|gemini-1\.0)\b/i;
      const hits = findLineMatches(parsed.lines, legacyModelRegex);
      if (!hits.length) return null;
      return {
        message: 'References deprecated or hardcoded model identifiers.',
        remediation: 'Keep skills model-agnostic or reference capability tiers rather than retired model IDs.',
        locations: hits
      };
    }
  },
  {
    id: 'PORT-003',
    category: 'portability',
    severity: 'info',
    title: 'Missing Version / License Metadata (Recommended for Paid Marketplaces)',
    check(parsed) {
      if (!parsed.hasFrontmatter) return null;
      const hasVersion = Boolean(parsed.frontmatter.version || parsed.frontmatter.metadata?.version);
      if (hasVersion) return null;
      return {
        message: 'Frontmatter has no `version` metadata. Paid marketplaces (SkillHQ, Agensi, MCP Market) use version tags for buyer updates.',
        remediation: 'Add `version: "1.0.0"` (or `metadata: { version: "1.0.0" }`) to frontmatter.',
        locations: [{ line: 2, excerpt: 'metadata.version not declared' }]
      };
    }
  }
];
