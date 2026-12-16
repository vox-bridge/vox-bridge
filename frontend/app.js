(function () {
  const THEME_STORAGE_KEY = "voxbridge-theme";

  const ACTIVE_MODE_CLASSES =
    "py-2.5 px-3 rounded-xl text-xs font-semibold bg-primary-container text-white flex items-center justify-center gap-1.5 shadow-sm cursor-pointer";
  const INACTIVE_MODE_CLASSES =
    "py-2.5 px-3 rounded-xl text-xs font-semibold bg-surface-container-high text-on-surface-variant hover:text-on-surface flex items-center justify-center gap-1.5 cursor-pointer";

  // =========================================================
  // THEME MANAGEMENT (Light / Dark Mode + Brand Logo Sync)
  // =========================================================
  function getSavedTheme() {
    try {
      const saved =
        localStorage.getItem(THEME_STORAGE_KEY) ||
        localStorage.getItem("theme");
      if (saved === "dark" || saved === "light") return saved;
    } catch {
      // Ignore storage access errors
    }
    return "light";
  }

  function applyThemeUI(theme) {
    const isDark = theme === "dark";
    document.documentElement.classList.toggle("dark", isDark);
    document.documentElement.setAttribute("data-theme", theme);

    const icon = document.getElementById("themeToggleIcon");
    if (icon) {
      icon.textContent = isDark ? "light_mode" : "dark_mode";
    }

    document.querySelectorAll("img[data-brand-logo]").forEach((img) => {
      const desiredSrc = isDark
        ? "assets/logo-dark.png"
        : "assets/logo-light.png";
      if (!img.dataset.logoErrorBound) {
        img.dataset.logoErrorBound = "true";
        img.addEventListener("error", () => {
          if (img.getAttribute("src") !== "assets/logo-light.png") {
            img.setAttribute("src", "assets/logo-light.png");
          }
        });
      }
      if (img.getAttribute("src") !== desiredSrc) {
        img.setAttribute("src", desiredSrc);
      }
    });
  }

  window.toggleTheme = function () {
    const isCurrentlyDark = document.documentElement.classList.contains("dark");
    const nextTheme = isCurrentlyDark ? "light" : "dark";
    try {
      localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
    } catch {
      // Ignore storage access errors
    }
    applyThemeUI(nextTheme);
  };

  // Apply saved theme immediately to avoid a flash of the wrong theme
  applyThemeUI(getSavedTheme());

  // =========================================================
  // MATCHER MODE TOGGLE (Native <-> Learner vs Same Language)
  // =========================================================
  window.selectModalType = function (mode, prefix) {
    const safeMode = mode === "peer" ? "peer" : "exchange";
    const resolvedPrefix =
      prefix || (document.getElementById("dashModeInput") ? "dash" : "modal");

    const modeInput = document.getElementById(`${resolvedPrefix}ModeInput`);
    const btnExchange = document.getElementById(`${resolvedPrefix}BtnExchange`);
    const btnPeer = document.getElementById(`${resolvedPrefix}BtnPeer`);
    const dualGroup = document.getElementById(`${resolvedPrefix}DualLangGroup`);
    const singleGroup = document.getElementById(
      `${resolvedPrefix}SingleLangGroup`
    );

    if (modeInput) modeInput.value = safeMode;

    if (btnExchange && btnPeer) {
      btnExchange.className =
        safeMode === "exchange" ? ACTIVE_MODE_CLASSES : INACTIVE_MODE_CLASSES;
      btnPeer.className =
        safeMode === "peer" ? ACTIVE_MODE_CLASSES : INACTIVE_MODE_CLASSES;
    }

    if (dualGroup && singleGroup) {
      dualGroup.classList.toggle("hidden", safeMode === "peer");
      singleGroup.classList.toggle("hidden", safeMode !== "peer");
    }
  };

  // =========================================================
  // LIGHTWEIGHT TOAST HELPER
  // =========================================================
  window.showToast = function (message, type = "info") {
    let container = document.getElementById("vbToastContainer");
    if (!container) {
      container = document.createElement("div");
      container.id = "vbToastContainer";
      container.className =
        "fixed bottom-5 right-5 z-[100] flex flex-col gap-2 max-w-sm pointer-events-none";
      document.body.appendChild(container);
    }

    const toast = document.createElement("div");
    const toneClass =
      type === "error"
        ? "bg-red-600 text-white border-red-700"
        : type === "success"
        ? "bg-emerald-600 text-white border-emerald-700"
        : "bg-surface-container text-on-surface border-theme";

    toast.className = `pointer-events-auto rounded-xl border px-4 py-3 text-xs font-semibold shadow-lg transition-opacity duration-200 ${toneClass}`;
    toast.textContent = String(message || "");
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = "0";
      setTimeout(() => toast.remove(), 220);
    }, 3200);
  };

  // Re-sync icons and logos once the DOM is ready
  document.addEventListener("DOMContentLoaded", () => {
    applyThemeUI(getSavedTheme());

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        const mobileMenu = document.getElementById("mobileNavMenu");
        if (mobileMenu && !mobileMenu.classList.contains("hidden")) {
          mobileMenu.classList.add("hidden");
        }
      }
    });
  });
})();
