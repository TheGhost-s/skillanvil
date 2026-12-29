/**
 * SkillAnvil Inspector — Side Panel Controller
 * Pure async/await, zero inline handlers, persists vault & license in chrome.storage.local.
 */

const els = {
  scanTabBtn: document.getElementById('scan-tab-btn'),
  safeCopyBtn: document.getElementById('safe-copy-btn'),
  saveVaultBtn: document.getElementById('save-vault-btn'),
  gradeBox: document.getElementById('grade-box'),
  skillName: document.getElementById('skill-name'),
  verdictLine: document.getElementById('verdict-line'),
  metricScore: document.getElementById('metric-score'),
  metricTokens: document.getElementById('metric-tokens'),
  metricCost: document.getElementById('metric-cost'),
  findingCount: document.getElementById('finding-count'),
  findingsList: document.getElementById('findings-list'),
  pasteInput: document.getElementById('paste-input'),
  scanPasteBtn: document.getElementById('scan-paste-btn'),
  vaultCount: document.getElementById('vault-count'),
  vaultList: document.getElementById('vault-list'),
  clearVaultBtn: document.getElementById('clear-vault-btn'),
  licenseInput: document.getElementById('license-input'),
  activateBtn: document.getElementById('activate-btn'),
  licenseStatus: document.getElementById('license-status'),
  tierPill: document.getElementById('tier-pill')
};

let currentReport = null;

function renderReport(report) {
  if (!report) return;
  currentReport = report;
  els.safeCopyBtn.disabled = !report.rawPreview;
  els.saveVaultBtn.disabled = false;

  els.gradeBox.textContent = report.grade;
  els.gradeBox.className = `grade-box ${report.verdict.toLowerCase()}`;
  els.skillName.textContent = report.skillName || report.label;
  els.verdictLine.textContent = `Verdict: ${report.verdict} • ${report.lines} lines`;
  els.metricScore.textContent = `${report.score}/100`;
  els.metricTokens.textContent = `~${report.tokens}`;
  els.metricCost.textContent = `$${Number(report.monthlyUsdBalanced).toFixed(2)}`;
  els.findingCount.textContent = String(report.findings.length);

  els.findingsList.textContent = '';
  if (!report.findings.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'Clean scan! Zero security or token-hygiene issues detected.';
    els.findingsList.appendChild(li);
    return;
  }

  for (const f of report.findings) {
    const li = document.createElement('li');
    li.className = 'finding-item';

    const head = document.createElement('div');
    head.className = 'finding-head';

    const sev = document.createElement('span');
    sev.className = `sev ${f.severity}`;
    sev.textContent = f.severity;

    const title = document.createElement('span');
    title.textContent = `${f.id} (L${f.line}): ${f.title}`;

    const fix = document.createElement('div');
    fix.className = 'muted';
    fix.textContent = f.fix;

    head.append(sev, title);
    li.append(head, fix);
    els.findingsList.appendChild(li);
  }
}

async function loadVault() {
  const { savedSkills = [] } = await chrome.storage.local.get('savedSkills');
  els.vaultCount.textContent = String(savedSkills.length);
  els.vaultList.textContent = '';
  if (!savedSkills.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'No bookmarked skills yet.';
    els.vaultList.appendChild(li);
    return;
  }

  for (const item of savedSkills) {
    const li = document.createElement('li');
    li.className = 'vault-item';

    const info = document.createElement('span');
    info.textContent = `${item.skillName} — Grade ${item.grade} (${item.score}/100)`;

    const meta = document.createElement('span');
    meta.className = 'muted';
    meta.textContent = `~${item.tokens} tok`;

    li.append(info, meta);
    els.vaultList.appendChild(li);
  }
}

async function loadLicense() {
  const { proLicenseKey = '' } = await chrome.storage.local.get('proLicenseKey');
  if (proLicenseKey) {
    els.tierPill.textContent = 'PRO';
    els.tierPill.classList.add('pro');
    els.licenseInput.value = proLicenseKey;
    els.licenseStatus.textContent = 'Pro Vault license active locally.';
  }
}

els.scanTabBtn.addEventListener('click', async () => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return;
    const response = await chrome.tabs.sendMessage(tab.id, { type: 'EXTRACT_AND_SCAN' });
    if (response?.ok && response.result) {
      renderReport(response.result);
    } else {
      els.verdictLine.textContent = response?.reason || 'Open a SKILL.md on GitHub or paste content below.';
    }
  } catch {
    els.verdictLine.textContent = 'Tab is not a supported skill host. Paste SKILL.md content below to audit locally.';
  }
});

els.scanPasteBtn.addEventListener('click', () => {
  const text = els.pasteInput.value.trim();
  if (!text) return;
  const result = globalThis.SkillAnvilScanner.scanSkillText(text, 'pasted-SKILL.md');
  renderReport({ ...result, rawPreview: text, url: 'local-paste' });
});

els.safeCopyBtn.addEventListener('click', async () => {
  if (!currentReport?.rawPreview) return;
  const clean = globalThis.SkillAnvilScanner.sanitizeSkillText(currentReport.rawPreview);
  await navigator.clipboard.writeText(clean);
  els.safeCopyBtn.textContent = 'Copied!';
  setTimeout(() => { els.safeCopyBtn.textContent = 'Safe Copy'; }, 1500);
});

els.saveVaultBtn.addEventListener('click', async () => {
  if (!currentReport) return;
  const { savedSkills = [] } = await chrome.storage.local.get('savedSkills');
  const next = [
    {
      skillName: currentReport.skillName,
      grade: currentReport.grade,
      score: currentReport.score,
      tokens: currentReport.tokens,
      url: currentReport.url || '',
      savedAt: new Date().toISOString()
    },
    ...savedSkills.filter((s) => s.skillName !== currentReport.skillName)
  ].slice(0, 25);
  await chrome.storage.local.set({ savedSkills: next });
  await loadVault();
});

els.clearVaultBtn.addEventListener('click', async () => {
  await chrome.storage.local.set({ savedSkills: [] });
  await loadVault();
});

els.activateBtn.addEventListener('click', async () => {
  const key = els.licenseInput.value.trim().toUpperCase();
  // Format validation for Polar/Gumroad issued SkillAnvil Pro keys
  if (!/^SKAN-(?:PRO|TEAM)-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(key)) {
    els.licenseStatus.textContent = 'Invalid format. Expected SKAN-PRO-XXXX-XXXX.';
    return;
  }
  await chrome.storage.local.set({ proLicenseKey: key });
  els.tierPill.textContent = 'PRO';
  els.tierPill.classList.add('pro');
  els.licenseStatus.textContent = 'Pro license activated locally.';
});

(async function bootstrap() {
  await loadVault();
  await loadLicense();
  try {
    const res = await chrome.runtime.sendMessage({ type: 'GET_LATEST_SCAN' });
    if (res?.latestScan) renderReport(res.latestScan);
  } catch {
    // Ignore on initial cold open
  }
})();
