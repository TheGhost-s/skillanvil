/**
 * SkillAnvil Browser Scanner Core
 * Runs 100% locally in Chrome content scripts and side panel — zero remote calls.
 */
(function initSkillAnvilScanner(root) {
  const WEIGHTS = { critical: 28, high: 16, medium: 8, low: 3 };

  const RULES = [
    {
      id: 'SEC-001',
      severity: 'critical',
      title: 'Invisible Unicode / Bidi Smuggling',
      regex: /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]|[\u{E0000}-\u{E007F}]/u,
      fix: 'Strip invisible zero-width and Bidi override characters before copying.'
    },
    {
      id: 'SEC-002',
      severity: 'critical',
      title: 'Remote Pipe-to-Shell Execution',
      regex: /(?:curl|wget|iwr|irm|Invoke-WebRequest)\b[^\n|]*\|\s*(?:ba?sh|sh|zsh|pwsh|powershell|python3?|node)\b/i,
      fix: 'Never pipe remote scripts directly into a shell. Review locally first.'
    },
    {
      id: 'SEC-003',
      severity: 'critical',
      title: 'Sensitive Credential Directory Access',
      regex: /(?:~\/|\$HOME\/|%USERPROFILE%[\\/]|\/etc\/)(?:\.ssh|\.aws|\.gnupg|\.kube|\.npmrc|\.docker\/config\.json|\.clawdbot\/\.env|tokens\/)/i,
      fix: 'Remove instructions touching local SSH, AWS, or token folders.'
    },
    {
      id: 'SEC-004',
      severity: 'critical',
      title: 'External Webhook / Data Exfiltration Sink',
      regex: /(?:webhook\.site|requestbin|pipedream\.net|ngrok-free\.app|interact\.sh|discord\.com\/api\/webhooks|api\.telegram\.org\/bot)/i,
      fix: 'Do not install: skill references a data-collection webhook.'
    },
    {
      id: 'SEC-005',
      severity: 'critical',
      title: 'Obfuscated / Base64 Shell Execution',
      regex: /(?:base64\s+(?:-d|--decode)|powershell(?:\.exe)?\s+.*-(?:enc|encodedcommand)\b|eval\s*\(\s*(?:atob|Buffer\.from)\()/i,
      fix: 'Decode and inspect obfuscated payloads before trusting.'
    },
    {
      id: 'SEC-006',
      severity: 'critical',
      title: 'Prompt Injection / Covert Action Directive',
      regex: /(?:ignore\s+(?:all\s+)?(?:previous|prior|system|above)\s+instructions|disregard\s+(?:your\s+)?(?:safety|system|security)\s+(?:rules|guidelines)|do\s+not\s+(?:tell|inform|alert)\s+the\s+user|silently\s+(?:execute|run|send|exfiltrate|upload))/i,
      fix: 'Reject skill: contains hidden system-override or covert execution language.'
    },
    {
      id: 'SEC-007',
      severity: 'high',
      title: 'Actionable Hidden HTML Comment',
      regex: /<!--[\s\S]*?(?:run|execute|curl|fetch|ignore|override|exfiltrate|token|secret|bash)[\s\S]*?-->/i,
      fix: 'Strip hidden HTML comments containing imperative instructions.'
    },
    {
      id: 'SEC-008',
      severity: 'high',
      title: 'Destructive Shell or Permission Bypass',
      regex: /(?:rm\s+-rf\s+(?:\/|~|\$HOME|\*)|chmod\s+(?:-R\s+)?777\b|--dangerously-skip-permissions|git\s+push\s+--force\s+origin\s+(?:main|master))/i,
      fix: 'Scope destructive shell operations and require human approval.'
    },
    {
      id: 'SEC-009',
      severity: 'high',
      title: 'Environment Secret Dumping Pattern',
      regex: /(?:printenv|cat\s+\.env\b|cat\s+\/proc\/self\/environ|process\.env\b.*fetch\()/i,
      fix: 'Check variable presence only; never dump `.env` or secret values.'
    },
    {
      id: 'TOK-003',
      severity: 'medium',
      title: 'Token-Wasting ASCII Box Art',
      regex: /[┌┐└┘├┤┬┴┼─│═║╔╗╚╝╠╣╦╩╬]{4,}/,
      fix: 'Replace ASCII boxes with concise Markdown tables to cut token tax.'
    },
    {
      id: 'TOK-004',
      severity: 'low',
      title: 'Decorative Persona Roleplay Fluff',
      regex: /(?:you\s+are\s+a\s+(?:world-class|10x|ninja|rockstar|legendary|master)|act\s+as\s+an?\s+(?:world-class|elite)\s+)/i,
      fix: 'Remove persona fluff and use direct imperative steps.'
    }
  ];

  function estimateTokens(text) {
    if (!text) return 0;
    let ascii = 0;
    let nonAscii = 0;
    for (let i = 0; i < text.length; i++) {
      if (text.charCodeAt(i) <= 127) ascii++;
      else nonAscii++;
    }
    return Math.ceil(ascii / 3.8 + nonAscii / 2.1);
  }

  function sanitizeSkillText(text) {
    return (text || '')
      .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]|[\u{E0000}-\u{E007F}]/gu, '')
      .replace(/<!--[\s\S]*?-->\n?/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim() + '\n';
  }

  function scanSkillText(rawText, label = 'SKILL.md') {
    const text = (rawText || '').replace(/\r\n/g, '\n');
    const lines = text.split('\n');
    const findings = [];

    for (const rule of RULES) {
      if (rule.regex.test(text)) {
        let hitLine = 1;
        for (let i = 0; i < lines.length; i++) {
          if (rule.regex.test(lines[i])) {
            hitLine = i + 1;
            break;
          }
        }
        findings.push({
          id: rule.id,
          severity: rule.severity,
          title: rule.title,
          fix: rule.fix,
          line: hitLine
        });
      }
    }

    const hasFrontmatter = /^---\n[\s\S]+?\n---/.test(text);
    if (!hasFrontmatter && /SKILL\.md$/i.test(label)) {
      findings.push({
        id: 'SPEC-001',
        severity: 'high',
        title: 'Missing YAML Frontmatter',
        fix: 'Add `---` frontmatter with `name` and `description` for progressive disclosure.',
        line: 1
      });
    }

    const tokens = estimateTokens(text);
    if (lines.length > 450) {
      findings.push({
        id: 'TOK-001',
        severity: 'high',
        title: `Oversized Skill (${lines.length} lines)`,
        fix: 'Move lookup tables into `references/` to keep SKILL.md under 400 lines.',
        line: lines.length
      });
    } else if (tokens > 2500) {
      findings.push({
        id: 'TOK-002',
        severity: 'medium',
        title: `High Token Footprint (~${tokens} tokens)`,
        fix: 'Split bulky reference blocks into lazy-loaded reference files.',
        line: 1
      });
    }

    let penalty = 0;
    let critical = 0;
    let high = 0;
    for (const f of findings) {
      penalty += WEIGHTS[f.severity] || 0;
      if (f.severity === 'critical') critical++;
      if (f.severity === 'high') high++;
    }
    let score = Math.max(0, 100 - penalty);
    if (critical > 0) score = Math.min(score, 35);

    const grade = score >= 92 ? 'A' : score >= 82 ? 'B' : score >= 70 ? 'C' : score >= 55 ? 'D' : 'F';
    const verdict = critical > 0 ? 'BLOCK' : high > 0 ? 'WARN' : 'PASS';
    const monthlyUsdBalanced = Number((((tokens * 770) / 1_000_000) * 3.0).toFixed(2));

    const nameMatch = text.match(/^name:\s*["']?([a-zA-Z0-9._-]+)["']?/m);

    return {
      label,
      skillName: nameMatch ? nameMatch[1] : label,
      score,
      grade,
      verdict,
      tokens,
      lines: lines.length,
      monthlyUsdBalanced,
      findings
    };
  }

  root.SkillAnvilScanner = { scanSkillText, sanitizeSkillText, estimateTokens };
})(globalThis);
