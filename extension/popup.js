/**
 * This script controls the extension popup UI.
 * It communicates with the background and active content scripts to manage
 * the lifecycle state of the kd-selector-heal Sandbox widget.
 */

document.addEventListener("DOMContentLoaded", () => {
  const kd_toggle = document.getElementById("kd-toggle-switch");
  const kd_statusText = document.getElementById("kd-status-text");

  /**
   * Updates the visual popup state based on whether the widget is active.
   */
  function kd_updatePopupUI(kd_isActive) {
    kd_toggle.checked = kd_isActive;
    if (kd_isActive) {
      kd_statusText.textContent = "ACTIVE";
      kd_statusText.className = "kd-status-value kd-active";
    } else {
      kd_statusText.textContent = "DISCONNECTED";
      kd_statusText.className = "kd-status-value";
    }
  }

  /**
   * Queries the active tab and requests the current widget activation status.
   */
  chrome.tabs.query({ active: true, currentWindow: true }, (kd_tabs) => {
    if (!kd_tabs || !kd_tabs[0]) return;
    const kd_activeTabId = kd_tabs[0].id;

    chrome.tabs.sendMessage(kd_activeTabId, { action: "kd_status" }, (kd_response) => {
      if (chrome.runtime.lastError) {
        /**
         * Content script might not be injected yet (e.g. if the extension was just installed
         * and the target page was not refreshed).
         */
        kd_updatePopupUI(false);
        return;
      }
      if (kd_response) {
        kd_updatePopupUI(!!kd_response.active);
      }
    });
  });

  /**
   * Listen for user checkbox state changes and dispatch corresponding commands.
   */
  kd_toggle.addEventListener("change", () => {
    const kd_shouldActivate = kd_toggle.checked;

    chrome.tabs.query({ active: true, currentWindow: true }, (kd_tabs) => {
      if (!kd_tabs || !kd_tabs[0]) return;
      const kd_activeTabId = kd_tabs[0].id;
      const kd_action = kd_shouldActivate ? "kd_init" : "kd_destroy";

      chrome.tabs.sendMessage(kd_activeTabId, { action: kd_action }, (kd_response) => {
        if (chrome.runtime.lastError) {
          alert("Please reload the page first to initialize the kd-selector-heal extension.");
          kd_toggle.checked = false;
          kd_updatePopupUI(false);
          return;
        }
        if (kd_response) {
          kd_updatePopupUI(!!kd_response.active);
        }
      });
    });
  });
});
