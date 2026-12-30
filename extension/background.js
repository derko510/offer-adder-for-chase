// Toolbar button: open the panel on the current Chase tab, or open Chase if this isn't one.
const CHASE = "https://secure.chase.com/web/auth/dashboard#/dashboard/overview";

chrome.action.onClicked.addListener(async (tab) => {
  try {
    await chrome.tabs.sendMessage(tab.id, { type: "open-panel" });
  } catch {
    await chrome.tabs.create({ url: CHASE });
  }
});
