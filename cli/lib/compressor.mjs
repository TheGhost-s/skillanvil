/**
 * SkillAnvil Context Diet & Token Compressor
 * Sanitizes invisible Unicode, removes decorative persona fluff & box-drawing ASCII art,
 * compacts excessive blank whitespace, and optionally splits bulky reference sections
 * into progressive-disclosure `references/` files.
 */

import fs from 'node:fs';
import path from 'node:path';
import { estimateTokens, parseSkillContent } from './parser.mjs';

export function compressSkillContent(rawContent, options = {}) {
  const extractThresholdLines = options.extractThresholdLines ?? 45;
  const normalized = rawContent.replace(/\r\n/g, '\n');
  const beforeTokens = estimateTokens(normalized);
  const actions = [];
  const extractedReferences = [];

  let text = normalized;

  // 1. Strip invisible Unicode & Bidi control characters (security + hygiene)
  const invisibleRegex = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]|[\u{E0000}-\u{E007F}]/gu;
  const invisibleMatches = text.match(invisibleRegex);
  if (invisibleMatches?.length) {
    text = text.replace(invisibleRegex, '');
    actions.push(`Stripped ${invisibleMatches.length} invisible Unicode / Bidi character(s).`);
  }

  // 2. Remove hidden HTML comments containing imperatives
  const commentMatches = text.match(/<!--[\s\S]*?-->/g);
  if (commentMatches?.length) {
    const beforeLen = text.length;
    text = text.replace(/<!--(?![\s]*SKILLANVIL:)[\s\S]*?-->\n?/g, '');
    if (text.length < beforeLen) {
      actions.push(`Removed ${commentMatches.length} HTML comment block(s).`);
    }
  }

  // 3. Strip decorative persona intro paragraphs
  const personaLineRegex = /^.*(?:you are a (?:world-class|10x|elite|ninja|rockstar|legendary|master)|act as an? (?:world-class|elite|expert)).*\n?/gim;
  const personaHits = text.match(personaLineRegex);
  if (personaHits?.length) {
    text = text.replace(personaLineRegex, '');
    actions.push(`Removed ${personaHits.length} decorative persona roleplay line(s).`);
  }

  // 4. Strip ASCII box-drawing lines
  const asciiLineRegex = /^.*[┌┐└┘├┤┬┴┼─│═║╔╗╚╝╠╣╦╩╬]{4,}.*\n?/gm;
  const asciiHits = text.match(asciiLineRegex);
  if (asciiHits?.length) {
    text = text.replace(asciiLineRegex, '');
    actions.push(`Removed ${asciiHits.length} token-heavy ASCII box-drawing line(s).`);
  }

  // 5. Optionally split oversized ## sections (tables / examples / rubrics) into references/
  const parsed = parseSkillContent(text);
  if (options.splitReferences && parsed.lineCount > 220) {
    const frontmatterPart = parsed.hasFrontmatter
      ? `---\n${parsed.frontmatterRaw}\n---\n`
      : '';
    const sections = splitByH2(parsed.body);
    const rebuiltBody = [];

    for (const sec of sections) {
      const secLines = sec.content.split('\n').length;
      const isExtractable =
        sec.heading &&
        secLines > extractThresholdLines &&
        /(?:reference|example|matrix|table|appendix|catalog|lookup|template|checklist)/i.test(sec.heading);

      if (isExtractable) {
        const slug = sec.heading
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 40);
        const refFile = `references/${slug || 'details'}.md`;
        extractedReferences.push({
          relativePath: refFile,
          content: `# ${sec.heading}\n\n${sec.content.trim()}\n`
        });
        rebuiltBody.push(
          `## ${sec.heading}\n\nLoad [\`${refFile}\`](${refFile}) on demand when you need the full ${sec.heading.toLowerCase()} details.\n`
        );
        actions.push(`Offloaded ${secLines}-line section "${sec.heading}" to ${refFile} (progressive disclosure).`);
      } else {
        rebuiltBody.push(sec.raw);
      }
    }
    text = frontmatterPart + rebuiltBody.join('\n');
  }

  // 6. Collapse trailing spaces & excessive blank lines (>2 newlines -> 2)
  text = text
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd() + '\n';

  const afterTokens = estimateTokens(text);
  const tokensSaved = Math.max(0, beforeTokens - afterTokens);
  const percentSaved = beforeTokens > 0 ? Number(((tokensSaved / beforeTokens) * 100).toFixed(1)) : 0;
  // Balanced rate ($3/1M) across 770 loads/month per developer
  const monthlyUsdSavedPerDev = Number((((tokensSaved * 770) / 1_000_000) * 3.0).toFixed(2));

  return {
    optimized: text,
    extractedReferences,
    actions,
    stats: {
      beforeTokens,
      afterTokens,
      tokensSaved,
      percentSaved,
      monthlyUsdSavedPerDev
    }
  };
}

function splitByH2(body) {
  const lines = body.split('\n');
  const sections = [];
  let current = { heading: null, rawLines: [], contentLines: [] };

  for (const line of lines) {
    const h2 = line.match(/^##\s+(.+?)\s*$/);
    if (h2) {
      if (current.rawLines.length) {
        sections.push({
          heading: current.heading,
          raw: current.rawLines.join('\n'),
          content: current.contentLines.join('\n')
        });
      }
      current = { heading: h2[1], rawLines: [line], contentLines: [] };
    } else {
      current.rawLines.push(line);
      current.contentLines.push(line);
    }
  }
  if (current.rawLines.length) {
    sections.push({
      heading: current.heading,
      raw: current.rawLines.join('\n'),
      content: current.contentLines.join('\n')
    });
  }
  return sections;
}

export function compressSkillFile(filePath, options = {}) {
  const abs = path.resolve(filePath);
  const raw = fs.readFileSync(abs, 'utf8');
  const result = compressSkillContent(raw, {
    splitReferences: Boolean(options.splitReferences)
  });

  if (options.write) {
    const dir = path.dirname(abs);
    for (const ref of result.extractedReferences) {
      const refAbs = path.join(dir, ref.relativePath);
      fs.mkdirSync(path.dirname(refAbs), { recursive: true });
      fs.writeFileSync(refAbs, ref.content, 'utf8');
    }
    fs.writeFileSync(abs, result.optimized, 'utf8');
  }

  return { filePath: abs, ...result };
}
