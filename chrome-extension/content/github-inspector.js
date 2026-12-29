/**
 * SkillAnvil Content Script
 * Automatically detects SKILL.md / AGENTS.md / CLAUDE.md / .cursorrules on GitHub and skill directories,
 * runs local deterministic security + token scan, and renders an isolated Shadow DOM trust badge.
 */
(function runGitHubSkillInspector() {
  const TARGET_FILE_RE = /(?:^|\/)(?:SKILL\.md|AGENTS\.md|CLAUDE\.md|GEMINI\.md|\.cursorrules|[^/]+\.mdc)$/i;
  let lastScannedUrl = '';

  function isTargetSkillPage() {
    const { hostname, pathname } = window.location;
    if (hostname === 'github.com' || hostname === 'raw.githubusercontent.com') {
      return TARGET_FILE_RE.test(pathname);
    }
    if (hostname === 'skills.sh' || hostname === 'mcpmarket.com' || hostname === 'www.agensi.io') {
      return pathname.length > 1;
    }
    return false;
  }

  function extractPageSkillContent() {
    if (window.location.hostname === 'raw.githubusercontent.com') {
      return document.body?.innerText || '';
    }
    // GitHub blob view (raw textarea / code table / rendered markdown article)
    const rawTextarea = document.querySelector('textarea#read-only-cursor-text-area');
    if (rawTextarea?.value) return rawTextarea.value;

    const codeLines = document.querySelectorAll('.react-code-file-contents .react-file-line');
    if (codeLines.length > 0) {
      return Array.from(codeLines).map((el) => el.textContent || '').join('\n');
    }

    const markdownBody = document.querySelector('article.markdown-body, main');
    if (markdownBody?.innerText) return markdownBody.innerText;

    return '';
  }

  function renderFloatingPill(result, rawText) {
    requestAnimationFrame(() => {
      const existing = document.getElementById('skillanvil-inspector-host');
      if (existing) existing.remove();

      const host = document.createElement('div');
      host.id = 'skillanvil-inspector-host';
      host.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:2147483640;';
      const shadow = host.attachShadow({ mode: 'open' });

      const accent = result.verdict === 'BLOCK'
        ? '#DC2626'
        : result.verdict === 'WARN'
          ? '#D97706'
          : '#059669';

      const style = document.createElement('style');
      style.textContent = `
        .pill {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 10px 14px;
          border-radius: 12px;
          background: #141619;
          color: #F5F2EB;
          border: 1px solid rgba(255,255,255,0.14);
          box-shadow: 0 12px 32px rgba(0,0,0,0.35);
          font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
          font-size: 13px;
          line-height: 1.3;
        }
        .grade {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-width: 30px;
          height: 30px;
          padding: 0 6px;
          border-radius: 8px;
          background: ${accent};
          color: #FFFFFF;
          font-weight: 700;
          font-size: 14px;
        }
        .meta { display: flex; flex-direction: column; gap: 2px; }
        .title { font-weight: 600; color: #F5F2EB; }
        .sub { font-size: 11.5px; color: #A8A29E; }
        button {
          appearance: none;
          border: 1px solid rgba(255,255,255,0.18);
          background: rgba(255,255,255,0.08);
          color: #F5F2EB;
          border-radius: 8px;
          padding: 6px 10px;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
        }
        button:hover { background: rgba(255,255,255,0.16); }
        button.primary { background: #EA8A1E; border-color: #EA8A1E; color: #141619; }
        button.primary:hover { background: #F59E0B; }
      `;

      const pill = document.createElement('div');
      pill.className = 'pill';

      const gradeBadge = document.createElement('span');
      gradeBadge.className = 'grade';
      gradeBadge.textContent = result.grade;

      const meta = document.createElement('div');
      meta.className = 'meta';

      const title = document.createElement('span');
      title.className = 'title';
      title.textContent = `SkillAnvil: ${result.verdict} (${result.score}/100)`;

      const sub = document.createElement('span');
      sub.className = 'sub';
      sub.textContent = `~${result.tokens} tok • $${result.monthlyUsdBalanced.toFixed(2)}/mo • ${result.findings.length} finding(s)`;

      meta.append(title, sub);

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.textContent = 'Safe Copy';
      copyBtn.addEventListener('click', async () => {
        const clean = globalThis.SkillAnvilScanner.sanitizeSkillText(rawText);
        await navigator.clipboard.writeText(clean);
        copyBtn.textContent = 'Copied!';
        setTimeout(() => { copyBtn.textContent = 'Safe Copy'; }, 1600);
      });

      const inspectBtn = document.createElement('button');
      inspectBtn.type = 'button';
      inspectBtn.className = 'primary';
      inspectBtn.textContent = 'Inspect';
      inspectBtn.addEventListener('click', async () => {
        try {
          await chrome.runtime.sendMessage({ type: 'OPEN_SIDE_PANEL' });
        } catch (err) {
          console.error('Could not open side panel:', err);
        }
      });

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.setAttribute('aria-label', 'Dismiss SkillAnvil badge');
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', () => host.remove());

      pill.append(gradeBadge, meta, copyBtn, inspectBtn, closeBtn);
      shadow.append(style, pill);
      document.body.appendChild(host);
    });
  }

  async function scanCurrentPage(force = false) {
    if (!isTargetSkillPage()) {
      const old = document.getElementById('skillanvil-inspector-host');
      if (old) old.remove();
      return null;
    }
    if (!force && window.location.href === lastScannedUrl) return null;

    const rawText = extractPageSkillContent();
    if (!rawText || rawText.trim().length < 20) return null;

    lastScannedUrl = window.location.href;
    const filename = window.location.pathname.split('/').pop() || 'SKILL.md';
    const result = globalThis.SkillAnvilScanner.scanSkillText(rawText, filename);

    renderFloatingPill(result, rawText);

    try {
      await chrome.runtime.sendMessage({
        type: 'SKILL_SCAN_RESULT',
        payload: { ...result, rawPreview: rawText.slice(0, 12000), url: window.location.href }
      });
    } catch {
      // Extension context may reload during dev
    }
    return result;
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    (async () => {
      if (message?.type === 'EXTRACT_AND_SCAN') {
        const rawText = extractPageSkillContent();
        const filename = window.location.pathname.split('/').pop() || 'SKILL.md';
        if (!rawText || rawText.trim().length < 10) {
          sendResponse({ ok: false, reason: 'No SKILL.md or markdown file content detected on this tab.' });
          return;
        }
        const result = globalThis.SkillAnvilScanner.scanSkillText(rawText, filename);
        renderFloatingPill(result, rawText);
        sendResponse({ ok: true, result: { ...result, rawPreview: rawText.slice(0, 12000), url: window.location.href } });
      }
    })();
    return true;
  });

  // Initial scan + SPA navigation observer (GitHub uses Turbo/SPA transitions)
  setTimeout(() => { scanCurrentPage(); }, 700);
  let lastHref = window.location.href;
  const observer = new MutationObserver(() => {
    if (window.location.href !== lastHref) {
      lastHref = window.location.href;
      setTimeout(() => { scanCurrentPage(true); }, 700);
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
})();
