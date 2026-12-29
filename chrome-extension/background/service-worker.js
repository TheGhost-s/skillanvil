/**
 * SkillAnvil Inspector — MV3 Service Worker
 * Strictly stateless (all state stored in chrome.storage.session / chrome.storage.local).
 */

async function configureSidePanel() {
  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  } catch (err) {
    console.error('Failed to configure side panel behavior:', err);
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  await configureSidePanel();
});

chrome.runtime.onStartup.addListener(async () => {
  await configureSidePanel();
});

configureSidePanel();

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      if (message?.type === 'SKILL_SCAN_RESULT') {
        const tabId = sender.tab?.id;
        const payload = {
          ...message.payload,
          tabId: tabId || null,
          url: sender.tab?.url || message.payload?.url || '',
          scannedAt: new Date().toISOString()
        };

        await chrome.storage.session.set({ latestScan: payload });

        if (tabId) {
          const badgeText = payload.verdict === 'BLOCK'
            ? '!'
            : payload.grade;
          const badgeColor = payload.verdict === 'BLOCK'
            ? '#DC2626'
            : payload.verdict === 'WARN'
              ? '#D97706'
              : '#059669';

          await chrome.action.setBadgeText({ tabId, text: badgeText });
          await chrome.action.setBadgeBackgroundColor({ tabId, color: badgeColor });
        }
        sendResponse({ ok: true });
        return;
      }

      if (message?.type === 'OPEN_SIDE_PANEL') {
        const windowId = sender.tab?.windowId;
        if (windowId) {
          await chrome.sidePanel.open({ windowId });
        }
        sendResponse({ ok: true });
        return;
      }

      if (message?.type === 'GET_LATEST_SCAN') {
        const { latestScan = null } = await chrome.storage.session.get('latestScan');
        sendResponse({ ok: true, latestScan });
        return;
      }

      sendResponse({ ok: false, error: 'Unknown message type' });
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || 'Service worker error' });
    }
  })();
  return true;
});
