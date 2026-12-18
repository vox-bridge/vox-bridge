(function () {
  function setSelectMatch(selectId, value) {
    const el = document.getElementById(selectId);
    if (!el || !value) return;
    const match = Array.from(el.options).find(
      (opt) => opt.value === value || opt.value.includes(value) || value.includes(opt.value)
    );
    if (match) el.value = match.value;
  }

  function showSaveStatus(message, isError = false) {
    const statusEl = document.getElementById("accountSaveStatus");
    if (!statusEl) return;
    statusEl.textContent = message;
    statusEl.className = isError
      ? "text-xs font-medium text-red-500"
      : "text-xs font-medium text-emerald-600 dark:text-emerald-400";
    statusEl.classList.remove("hidden");
  }

  async function loadAccountSettings() {
    try {
      const { user } = await window.apiFetch("/profile");
      if (!user) return;

      window.currentUser = { ...(window.currentUser || {}), ...user };
      if (typeof window.hydrateUserUI === "function") {
        window.hydrateUserUI(window.currentUser);
      }

      const nameInput = document.getElementById("accountFullName");
      if (nameInput) nameInput.value = user.name || "";

      setSelectMatch("accountTimezone", user.timezone);
      setSelectMatch("accountKnownLang", user.knownLanguage);
      setSelectMatch("accountTargetLang", user.targetLanguage);
      const level = document.getElementById("accountTargetLevel"); if (level) level.value = user.targetLevel || "B1";
      const higher = document.getElementById("accountAllowHigher"); if (higher) higher.checked = user.allowHigherLevel === true;
      const lower = document.getElementById("accountAllowLower"); if (lower) lower.checked = user.allowLowerLevel === true;

      const whisperToggle = document.getElementById("prefWhisperEnabled");
      if (whisperToggle) whisperToggle.checked = user.whisperEnabled !== false;

      const recapToggle = document.getElementById("prefAutoRecapEnabled");
      if (recapToggle) recapToggle.checked = user.autoRecapEnabled !== false;
    } catch (err) {
      showSaveStatus(err.message || "Could not load saved settings.", true);
    }
  }

  window.saveAccountSettings = async function () {
    const btn = document.getElementById("accountSaveBtn");
    const name = document.getElementById("accountFullName")?.value.trim();
    const timezone = document.getElementById("accountTimezone")?.value;
    const knownLanguage = document.getElementById("accountKnownLang")?.value;
    const targetLanguage = document.getElementById("accountTargetLang")?.value;
    const whisperEnabled = Boolean(document.getElementById("prefWhisperEnabled")?.checked);
    const autoRecapEnabled = Boolean(document.getElementById("prefAutoRecapEnabled")?.checked);
    const targetLevel = document.getElementById("accountTargetLevel")?.value || "B1";
    const allowHigherLevel = Boolean(document.getElementById("accountAllowHigher")?.checked);
    const allowLowerLevel = Boolean(document.getElementById("accountAllowLower")?.checked);

    if (!name) {
      showSaveStatus("Full name cannot be empty.", true);
      return;
    }

    try {
      if (btn) {
        btn.disabled = true;
        btn.textContent = "Saving...";
      }

      const { user } = await window.apiFetch("/profile", {
        method: "PATCH",
        body: JSON.stringify({
          name,
          timezone,
          knownLanguage,
          targetLanguage,
          whisperEnabled,
          autoRecapEnabled,
          targetLevel, allowHigherLevel, allowLowerLevel,
        }),
      });

      window.currentUser = { ...(window.currentUser || {}), ...user };
      if (typeof window.hydrateUserUI === "function") {
        window.hydrateUserUI(window.currentUser);
      }
      showSaveStatus("All changes saved to your account.");
    } catch (err) {
      showSaveStatus(err.message || "Failed to save changes.", true);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Save Changes";
      }
    }
  };

  document.addEventListener("DOMContentLoaded", async () => {
    const user = window.currentUser || (await window.checkCurrentUser());
    if (!user) return;
    await loadAccountSettings();
  });
})();
