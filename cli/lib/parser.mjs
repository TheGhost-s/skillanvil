/**
 * SkillAnvil SKILL.md & Agent Config Parser
 * Zero-dependency YAML frontmatter, Markdown structure, and token estimator.
 */

export function parseSkillContent(rawContent, filePath = 'SKILL.md') {
  const normalized = rawContent.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');

  let frontmatterRaw = null;
  let frontmatter = {};
  let frontmatterStartLine = 0;
  let frontmatterEndLine = 0;
  let body = normalized;
  let bodyStartLine = 1;
  let hasFrontmatter = false;
  const frontmatterErrors = [];

  if (lines[0]?.trim() === '---') {
    let endIdx = -1;
    for (let i = 1; i < lines.length; i++) {
      if (lines[i].trim() === '---') {
        endIdx = i;
        break;
      }
    }
    if (endIdx > 0) {
      hasFrontmatter = true;
      frontmatterStartLine = 1;
      frontmatterEndLine = endIdx + 1;
      frontmatterRaw = lines.slice(1, endIdx).join('\n');
      body = lines.slice(endIdx + 1).join('\n');
      bodyStartLine = endIdx + 2;
      const parsed = parseSimpleYaml(frontmatterRaw);
      frontmatter = parsed.data;
      frontmatterErrors.push(...parsed.errors);
    } else {
      frontmatterErrors.push('Unclosed YAML frontmatter fence (missing closing ---).');
    }
  }

  // Extract markdown headings, code blocks, links, and local references
  const headings = [];
  const codeBlocks = [];
  const referencedFiles = [];
  let inCodeBlock = false;
  let currentBlock = null;

  const bodyLines = body.split('\n');
  for (let i = 0; i < bodyLines.length; i++) {
    const line = bodyLines[i];
    const lineNum = bodyStartLine + i;

    const fenceMatch = line.match(/^(`{3,}|~{3,})(.*)$/);
    if (fenceMatch) {
      if (!inCodeBlock) {
        inCodeBlock = true;
        currentBlock = {
          fence: fenceMatch[1],
          lang: fenceMatch[2].trim().toLowerCase(),
          startLine: lineNum,
          endLine: lineNum,
          content: []
        };
      } else if (line.startsWith(currentBlock.fence[0].repeat(currentBlock.fence.length))) {
        currentBlock.endLine = lineNum;
        codeBlocks.push({
          ...currentBlock,
          code: currentBlock.content.join('\n')
        });
        inCodeBlock = false;
        currentBlock = null;
      } else {
        currentBlock.content.push(line);
      }
      continue;
    }

    if (inCodeBlock) {
      currentBlock.content.push(line);
      continue;
    }

    const headingMatch = line.match(/^(#{1,6})\s+(.+?)\s*$/);
    if (headingMatch) {
      headings.push({
        level: headingMatch[1].length,
        text: headingMatch[2],
        line: lineNum
      });
    }

    // Detect relative markdown links & backticked reference/script paths
    const linkRegex = /\[[^\]]+\]\(([^)]+)\)/g;
    let m;
    while ((m = linkRegex.exec(line)) !== null) {
      const target = m[1].trim().split('#')[0].split('?')[0];
      if (target && !/^(https?:|mailto:|tel:|#)/i.test(target)) {
        referencedFiles.push({ path: target, line: lineNum });
      }
    }

    const refPathRegex = /`((?:references|scripts|assets|docs)\/[a-zA-Z0-9._/-]+)`/g;
    while ((m = refPathRegex.exec(line)) !== null) {
      referencedFiles.push({ path: m[1], line: lineNum });
    }
  }

  // Deduplicate referenced files
  const seenRefs = new Set();
  const uniqueRefs = [];
  for (const ref of referencedFiles) {
    const clean = ref.path.replace(/^\.\//, '');
    if (!seenRefs.has(clean)) {
      seenRefs.add(clean);
      uniqueRefs.push({ path: clean, line: ref.line });
    }
  }

  const metrics = estimateMetrics(normalized, frontmatterRaw || '', body);

  return {
    filePath,
    raw: normalized,
    lines,
    lineCount: lines.length,
    hasFrontmatter,
    frontmatter,
    frontmatterRaw,
    frontmatterStartLine,
    frontmatterEndLine,
    frontmatterErrors,
    body,
    bodyStartLine,
    headings,
    codeBlocks,
    referencedFiles: uniqueRefs,
    metrics
  };
}

function parseSimpleYaml(yamlText) {
  const data = {};
  const errors = [];
  const lines = yamlText.split('\n');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith('#')) {
      i++;
      continue;
    }

    const keyMatch = line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
    if (!keyMatch) {
      if (!/^\s+/.test(line)) {
        errors.push(`Invalid YAML frontmatter syntax at line ${i + 2}: "${line.trim()}"`);
      }
      i++;
      continue;
    }

    const key = keyMatch[1];
    const rest = keyMatch[2].trim();

    // Multiline block scalar (| or > or |- or >-)
    if (/^[|>][-+]?$/.test(rest)) {
      const blockLines = [];
      i++;
      while (i < lines.length && (/^\s+/.test(lines[i]) || lines[i].trim() === '')) {
        blockLines.push(lines[i].replace(/^\s{2,4}/, ''));
        i++;
      }
      data[key] = blockLines.join(rest.startsWith('>') ? ' ' : '\n').trim();
      continue;
    }

    // Nested list or object
    if (rest === '') {
      const items = [];
      const nestedObj = {};
      let isList = false;
      let isObj = false;
      i++;
      while (i < lines.length && (/^\s+/.test(lines[i]) || lines[i].trim() === '')) {
        const trimmed = lines[i].trim();
        if (!trimmed || trimmed.startsWith('#')) {
          i++;
          continue;
        }
        if (trimmed.startsWith('- ')) {
          isList = true;
          items.push(stripQuotes(trimmed.slice(2).trim()));
        } else {
          const nestedMatch = trimmed.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
          if (nestedMatch) {
            isObj = true;
            nestedObj[nestedMatch[1]] = parseScalar(nestedMatch[2].trim());
          }
        }
        i++;
      }
      if (isList) data[key] = items;
      else if (isObj) data[key] = nestedObj;
      else data[key] = '';
      continue;
    }

    // Inline array [a, b]
    if (rest.startsWith('[') && rest.endsWith(']')) {
      const inner = rest.slice(1, -1).trim();
      data[key] = inner
        ? inner.split(',').map((item) => stripQuotes(item.trim())).filter(Boolean)
        : [];
      i++;
      continue;
    }

    data[key] = parseScalar(rest);
    i++;
  }

  return { data, errors };
}

function parseScalar(val) {
  if (val === 'true') return true;
  if (val === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(val)) return Number(val);
  return stripQuotes(val);
}

function stripQuotes(str) {
  if (
    (str.startsWith('"') && str.endsWith('"')) ||
    (str.startsWith("'") && str.endsWith("'"))
  ) {
    return str.slice(1, -1);
  }
  return str;
}

export function estimateTokens(text) {
  if (!text) return 0;
  // Accurate BPE heuristic for mixed English/Arabic/Code Markdown:
  // ~3.7 chars per token for code/markdown, ~2.2 chars for Arabic/non-ASCII
  let asciiChars = 0;
  let nonAsciiChars = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) <= 127) asciiChars++;
    else nonAsciiChars++;
  }
  return Math.ceil(asciiChars / 3.8 + nonAsciiChars / 2.1);
}

export function estimateMetrics(fullText, frontmatterText, bodyText) {
  const totalTokens = estimateTokens(fullText);
  const metadataTokens = estimateTokens(frontmatterText);
  const bodyTokens = estimateTokens(bodyText);
  const wordCount = fullText.trim() ? fullText.trim().split(/\s+/).length : 0;

  // Monthly cost estimate for an active developer (35 turns/day * 22 workdays = 770 loads/month)
  // Using late-2026 blended input token rates ($/1M input tokens):
  // Frontier Reasoning ($5/1M), Balanced Workhorse ($3/1M), Fast Model ($0.60/1M)
  const monthlyLoads = 770;
  const monthlyTokens = totalTokens * monthlyLoads;
  const monthlyCostUsd = {
    frontier: Number(((monthlyTokens / 1_000_000) * 5.0).toFixed(2)),
    balanced: Number(((monthlyTokens / 1_000_000) * 3.0).toFixed(2)),
    fast: Number(((monthlyTokens / 1_000_000) * 0.6).toFixed(2))
  };

  return {
    chars: fullText.length,
    words: wordCount,
    totalTokens,
    metadataTokens,
    bodyTokens,
    monthlyLoads,
    monthlyCostUsd
  };
}
