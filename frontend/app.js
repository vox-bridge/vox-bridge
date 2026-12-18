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
    document.documentElement.style.backgroundColor = isDark ? "#07080b" : "#fafafa";
    document.documentElement.style.colorScheme = theme;

    const icon = document.getElementById("themeToggleIcon");
    if (icon) {
      icon.textContent = isDark ? "light_mode" : "dark_mode";
    }

    document.querySelectorAll("img[data-brand-logo]").forEach((img) => {
      if (img.dataset.dualLogo === "true") return;
      const desiredSrc = isDark ? "assets/logo-dark.png" : "assets/logo-light.png";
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

  // Apply saved theme immediately
  applyThemeUI(getSavedTheme());

  // =========================================================
  // SCROLL REVEAL OBSERVER
  // =========================================================
  function initScrollReveals() {
    const elements = Array.from(document.querySelectorAll(".reveal-on-scroll"));
    if (!elements.length) return;

    if (!document.getElementById("vbRevealFallbackStyle")) {
      const style = document.createElement("style");
      style.id = "vbRevealFallbackStyle";
      style.textContent = `
        .reveal-on-scroll.vb-revealed {
          opacity: 1;
          transform: translate3d(0, 0, 0);
        }
      `;
      document.head.appendChild(style);
    }

    const revealElement = (el) => {
      if (el.dataset.vbRevealed === "true") return;
      el.dataset.vbRevealed = "true";
      el.classList.add(
        "is-visible",
        "visible",
        "revealed",
        "active",
        "vb-revealed"
      );
      setTimeout(() => {
        el.classList.remove(
          "reveal-on-scroll",
          "reveal-delay-1",
          "reveal-delay-2"
        );
      }, 1200);
    };

    const prefersReduced =
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced || typeof IntersectionObserver !== "function") {
      elements.forEach(revealElement);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            revealElement(entry.target);
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.05, rootMargin: "0px 0px -20px 0px" }
    );

    requestAnimationFrame(() => {
      elements.forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight * 1.05 && rect.bottom >= 0) {
          revealElement(el);
        } else {
          observer.observe(el);
        }
      });
    });
  }

  // =========================================================
  // MATCHER MODE TOGGLE (used on dashboard.html)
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
  // GET STARTED NAVIGATION (No legacy mock modal)
  // =========================================================
  window.handleGetStarted = function () {
    window.location.href = "dashboard.html";
  };

  // Guarded fallback (never overrides js/matcher.js on dashboard.html)
  if (typeof window.handleMatcherSubmit !== "function") {
    window.handleMatcherSubmit = function (event) {
      if (event && typeof event.preventDefault === "function") {
        event.preventDefault();
      }
      window.location.href = "dashboard.html";
    };
  }

  // =========================================================
  // INTERACTIVE TIME ZONE CALCULATOR (index.html)
  // =========================================================
  const TZ_CITIES = {
    "Europe/Berlin": {
      label: "Berlin",
      abbr: "CET",
      offset: 1,
      cardId: "tzCardBerlin",
      timeId: "convertedBerlinTime",
      mapTimeId: "mapTimeBerlin",
      pinDotId: "pinDotBerlin",
      pinRadarId: "pinRadarBerlin",
      pinBadgeId: "pinBadgeBerlin",
    },
    "America/New_York": {
      label: "New York",
      abbr: "EST",
      offset: -5,
      cardId: "tzCardNyc",
      timeId: "convertedNycTime",
      mapTimeId: "mapTimeNyc",
      pinDotId: "pinDotNyc",
      pinRadarId: "pinRadarNyc",
      pinBadgeId: "pinBadgeNyc",
    },
    "America/Sao_Paulo": {
      label: "São Paulo",
      abbr: "BRT",
      offset: -3,
      cardId: "tzCardSaoPaulo",
      timeId: "convertedSaoPauloTime",
      mapTimeId: "mapTimeSp",
      pinDotId: "pinDotSp",
      pinRadarId: "pinRadarSp",
      pinBadgeId: null,
    },
    "Asia/Tokyo": {
      label: "Tokyo",
      abbr: "JST",
      offset: 9,
      cardId: "tzCardTokyo",
      timeId: "convertedTokyoTime",
      mapTimeId: "mapTimeTokyo",
      pinDotId: "pinDotTokyo",
      pinRadarId: "pinRadarTokyo",
      pinBadgeId: "pinBadgeTokyo",
    },
  };

  let currentBaseTz = "Europe/Berlin";

  function normalizeHour(hour) {
    return ((Math.round(hour) % 24) + 24) % 24;
  }

  function formatHour12(hour) {
    const h = normalizeHour(hour);
    const suffix = h >= 12 ? "PM" : "AM";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${String(h12).padStart(2, "0")}:00 ${suffix}`;
  }

  function formatHour24(hour) {
    return `${String(normalizeHour(hour)).padStart(2, "0")}:00`;
  }

  window.updateTimeCalculator = function (rawHour) {
    const slider = document.getElementById("timeSlider");
    const baseHour = Number.isFinite(Number(rawHour))
      ? Number(rawHour)
      : slider
      ? Number(slider.value)
      : 15;
    const base = TZ_CITIES[currentBaseTz] || TZ_CITIES["Europe/Berlin"];

    const displayEl = document.getElementById("displaySelectedTime");
    if (displayEl) {
      displayEl.textContent = `${formatHour24(baseHour)} (${formatHour12(baseHour)} ${base.abbr})`;
    }

    const utcHour = baseHour - base.offset;
    let awakeCount = 0;

    Object.values(TZ_CITIES).forEach((city) => {
      const localHour = normalizeHour(utcHour + city.offset);
      const formatted = formatHour12(localHour);
      if (localHour >= 8 && localHour <= 22) awakeCount++;

      const listEl = document.getElementById(city.timeId);
      if (listEl) listEl.textContent = formatted;

      const mapEl = document.getElementById(city.mapTimeId);
      if (mapEl) mapEl.textContent = formatted;
    });

    const badge = document.getElementById("convenienceScoreBadge");
    const count = document.getElementById("activeDuoCount");
    if (badge && count) {
      if (awakeCount >= 4) {
        badge.textContent = "Peak Overlap";
        count.textContent = "64 Speakers";
      } else if (awakeCount === 3) {
        badge.textContent = "Good Overlap";
        count.textContent = "48 Speakers";
      } else if (awakeCount === 2) {
        badge.textContent = "Fair Overlap";
        count.textContent = "29 Speakers";
      } else {
        badge.textContent = "Quiet Hours";
        count.textContent = "14 Speakers";
      }
    }
  };

  window.setTimezoneBase = function (tzKey) {
    if (!TZ_CITIES[tzKey]) return;
    currentBaseTz = tzKey;

    Object.entries(TZ_CITIES).forEach(([key, city]) => {
      const isBase = key === tzKey;

      const card = document.getElementById(city.cardId);
      const timeSpan = document.getElementById(city.timeId);
      if (card) {
        card.className = isBase
          ? "flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-primary-container/10 border border-primary-container/40 text-xs transition-all"
          : "flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-theme text-xs transition-all";
      }
      if (timeSpan) {
        timeSpan.className = isBase
          ? "font-display font-bold text-primary"
          : "font-display font-bold text-on-surface";
      }

      const dot = document.getElementById(city.pinDotId);
      const radar = document.getElementById(city.pinRadarId);
      if (dot) {
        dot.className = isBase
          ? "relative block w-4 h-4 rounded-full bg-blue-600 border-2 border-white shadow-lg"
          : "relative block w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-white shadow-md";
      }
      if (radar) {
        radar.className = isBase
          ? "map-pin-radar absolute inset-0 rounded-full bg-blue-500/60"
          : "map-pin-radar absolute inset-0 rounded-full bg-emerald-500/50";
      }

      if (city.pinBadgeId) {
        const pinBadge = document.getElementById(city.pinBadgeId);
        if (pinBadge) {
          pinBadge.className = isBase
            ? "absolute top-full left-1/2 -translate-x-1/2 mt-1.5 px-2.5 py-1 rounded-lg bg-primary-container text-white shadow-md text-center whitespace-nowrap"
            : "absolute top-full left-1/2 -translate-x-1/2 mt-1.5 px-2.5 py-1 rounded-lg bg-surface-container/95 backdrop-blur-md border border-theme shadow-md text-center whitespace-nowrap";
          pinBadge.innerHTML = isBase
            ? `<div class="text-[10px] font-bold leading-tight">${city.label} (You)</div><div id="${city.mapTimeId}" class="text-[10px] font-mono font-bold leading-tight"></div>`
            : `<div class="text-[10px] font-bold text-on-surface leading-tight">${city.label}</div><div id="${city.mapTimeId}" class="text-[10px] font-mono font-bold text-emerald-500 leading-tight"></div>`;
        }
      }
    });

    window.updateTimeCalculator();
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

  // =========================================================
  // DOM INITIALIZATION
  // =========================================================
  document.addEventListener("DOMContentLoaded", () => {
    applyThemeUI(getSavedTheme());
    initScrollReveals();

    if (document.getElementById("timeSlider")) {
      window.setTimezoneBase(currentBaseTz);
    }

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
