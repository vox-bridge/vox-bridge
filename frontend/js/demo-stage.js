(function () {
  const STAGE_W = 1080;
  const STAGE_H = 675;
  const EASE_CAM = "cubic-bezier(0.22, 1, 0.36, 1)";
  const EASE_CURSOR = "cubic-bezier(0.25, 1, 0.5, 1)";

  const viewport = document.getElementById("vbCamViewport");
  const stage = document.getElementById("vbCamStage");
  const cursor = document.getElementById("vbCursor");
  if (!viewport || !stage || !cursor) return;

  const prefersReduced =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const els = {
    url: document.getElementById("vbUrlText"),
    topTitle: document.getElementById("vbTopTitle"),
    topSub: document.getElementById("vbTopSub"),
    topBadgeText: document.getElementById("vbTopBadgeText"),
    navList: document.getElementById("vbNavList"),
    navPill: document.getElementById("vbNavPill"),
    navItems: Array.from(document.querySelectorAll(".vb-nav-item")),
    views: {
      dashboard: document.getElementById("vbViewDashboard"),
      room: document.getElementById("vbViewRoom"),
      recap: document.getElementById("vbViewRecap"),
    },
    btnBook: document.getElementById("vbBtnBook"),
    btnBookLabel: document.getElementById("vbBtnBookLabel"),
    matchSlot: document.getElementById("vbMatchSlot"),
    matchCount: document.getElementById("vbMatchCount"),
    btnJoin: document.getElementById("vbBtnJoin"),
    roomTimer: document.getElementById("vbRoomTimer"),
    whisperPanel:
      document.getElementById("vbWhisperPanel") ||
      document.querySelector(".vb-whisper-panel"),
    whisperState: document.getElementById("vbWhisperState"),
    whisperSlot: document.getElementById("vbWhisperSlot"),
    btnGotIt: document.getElementById("vbBtnGotIt"),
    btnEndCall: document.getElementById("vbBtnEndCall"),
    btnExportPdf: document.getElementById("vbBtnExportPdf"),
    kpiMins: document.getElementById("vbKpiMins"),
    kpiSessions: document.getElementById("vbKpiSessions"),
    kpiCues: document.getElementById("vbKpiCues"),
    toast: document.getElementById("vbToast"),
    toastText: document.getElementById("vbToastText"),
    chapters: Array.from(document.querySelectorAll(".vb-chapter-btn")),
    playToggle: document.getElementById("vbPlayToggle"),
    playIcon: document.getElementById("vbPlayIcon"),
    playLabel: document.getElementById("vbPlayLabel"),
  };

  let runId = 0;
  let isPaused = false;
  let isInView = true;
  let currentChapter = 0;
  let camState = { z: 1, fx: STAGE_W / 2, fy: STAGE_H / 2 };
  let cursorPos = { x: 540, y: 340 };
  let toastTimer = null;
  let timerInterval = null;
  let roomSeconds = 14 * 60 + 2;

  function getBaseScale() {
    return Math.min(viewport.clientWidth / STAGE_W, viewport.clientHeight / STAGE_H) || 1;
  }

  // Exact unscaled design-space coordinates relative to stage (safe mid-transition)
  function getStagePoint(el, ax = 0.5, ay = 0.5) {
    let x = 0;
    let y = 0;
    let node = el;
    while (node && node !== stage) {
      x += node.offsetLeft - node.scrollLeft + node.clientLeft;
      y += node.offsetTop - node.scrollTop + node.clientTop;
      node = node.offsetParent;
    }
    return {
      x: x + el.offsetWidth * ax,
      y: y + el.offsetHeight * ay,
    };
  }

  function applyCursorTransform(x, y, duration = 0) {
    cursorPos = { x, y };
    const invScale = prefersReduced ? 1 : Math.pow(1 / camState.z, 0.55);
    cursor.style.transition =
      duration > 0 ? `transform ${duration}ms ${EASE_CURSOR}, opacity 280ms ease` : "none";
    cursor.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${invScale.toFixed(3)})`;
  }

  function applyCamera(z, fx, fy, duration = 850) {
    const safeZ = prefersReduced ? 1 : z;
    camState = { z: safeZ, fx, fy };

    const vw = viewport.clientWidth;
    const vh = viewport.clientHeight;
    const S = getBaseScale() * safeZ;

    let tx = vw / 2 - fx * S;
    let ty = vh / 2 - fy * S;

    // Edge clamp so the stage always fills the viewport with zero dead borders
    const minTx = Math.min(0, vw - STAGE_W * S);
    const maxTx = vw >= STAGE_W * S ? (vw - STAGE_W * S) / 2 : 0;
    const minTy = Math.min(0, vh - STAGE_H * S);
    const maxTy = vh >= STAGE_H * S ? (vh - STAGE_H * S) / 2 : 0;

    tx = Math.max(minTx, Math.min(maxTx, tx));
    ty = Math.max(minTy, Math.min(maxTy, ty));

    stage.style.transition =
      duration > 0 ? `transform ${duration}ms ${EASE_CAM}` : "none";
    stage.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${S.toFixed(4)})`;
    viewport.classList.toggle("is-zoomed", safeZ > 1.08);
  }

  // Auto-caps zoom when framing wide panels so left/right text never clips
  function zoomToElement(el, zoom = 1.44, duration = 900, offsetX = 0, offsetY = 0) {
    if (!el) return;
    const w = el.offsetWidth || 1;
    const maxFitZ = (STAGE_W - 64) / w;
    const safeTargetZ = Math.min(zoom, Math.max(1, maxFitZ));
    const pt = getStagePoint(el, 0.5, 0.5);
    applyCamera(safeTargetZ, pt.x + offsetX, pt.y + offsetY, duration);
  }

  function zoomOut(duration = 860) {
    applyCamera(1, STAGE_W / 2, STAGE_H / 2, duration);
  }

  async function sleep(ms, id) {
    const step = 60;
    let elapsed = 0;
    while (elapsed < ms) {
      if (id !== runId) return false;
      if (!isPaused && isInView) {
        elapsed += step;
      }
      await new Promise((r) => setTimeout(r, step));
    }
    return id === runId;
  }

  function showToast(text, ms = 2400) {
    if (!els.toast || !els.toastText) return;
    els.toastText.textContent = text;
    els.toast.classList.add("is-visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.remove("is-visible");
    }, ms);
  }

  function moveCursorTo(el, duration = 680) {
    const pt = getStagePoint(el, 0.5, 0.5);
    cursor.style.opacity = "1";
    applyCursorTransform(pt.x, pt.y, duration);
  }

  async function clickElement(el, id) {
    el.classList.add("is-hovered");
    if (!(await sleep(170, id))) return false;

    cursor.classList.add("is-clicking");
    el.classList.add("is-pressed");

    const ripple = document.createElement("span");
    ripple.className = "vb-click-ripple";
    ripple.style.left = "50%";
    ripple.style.top = "50%";
    el.appendChild(ripple);
    void ripple.offsetWidth;
    ripple.classList.add("is-active");
    setTimeout(() => ripple.remove(), 650);

    if (!(await sleep(150, id))) return false;
    cursor.classList.remove("is-clicking");
    el.classList.remove("is-pressed", "is-hovered");
    return true;
  }

  function setActiveView(viewName) {
    Object.entries(els.views).forEach(([key, node]) => {
      node.classList.toggle("is-visible", key === viewName);
    });

    const targetNav = els.navItems.find((item) => item.dataset.nav === viewName);
    els.navItems.forEach((item) =>
      item.classList.toggle("is-active", item.dataset.nav === viewName)
    );
    if (targetNav && els.navPill) {
      els.navPill.style.transform = `translate3d(0, ${targetNav.offsetTop}px, 0)`;
      els.navPill.style.height = `${targetNav.offsetHeight}px`;
    }

    if (viewName === "dashboard") {
      els.url.textContent = "app.voxbridge.io/dashboard";
      els.topTitle.textContent = "Speaking Workspace";
      els.topSub.textContent = "UTC slot matcher & upcoming 1-on-1 calls";
      els.topBadgeText.textContent = "AI Bridge Ready";
      stopRoomTimer();
    } else if (viewName === "room") {
      els.url.textContent = "app.voxbridge.io/room?id=VB-09B93B";
      els.topTitle.textContent = "Live Voice Room";
      els.topSub.textContent = "Encrypted peer-to-peer WebRTC audio";
      els.topBadgeText.textContent = "Private AI Listening";
      startRoomTimer();
    } else {
      els.url.textContent = "app.voxbridge.io/recaps/VB-09B93B";
      els.topTitle.textContent = "Post-Call Recap";
      els.topSub.textContent = "Saved summary, cues & downloadable exports";
      els.topBadgeText.textContent = "Synced to Account";
      stopRoomTimer();
    }
  }

  function setChapterUI(idx) {
    currentChapter = idx;
    els.chapters.forEach((btn, i) => {
      btn.classList.toggle("is-active", i === idx);
      const bar = btn.querySelector(".vb-chapter-progress");
      if (bar) {
        bar.style.transition = "none";
        bar.style.transform = "scaleX(0)";
      }
    });
  }

  function animateChapterBar(idx, durationMs) {
    const btn = els.chapters[idx];
    const bar = btn?.querySelector(".vb-chapter-progress");
    if (!bar) return;
    bar.style.transition = "none";
    bar.style.transform = "scaleX(0)";
    void bar.offsetWidth;
    if (!isPaused) {
      bar.style.transition = `transform ${durationMs}ms linear`;
      bar.style.transform = "scaleX(1)";
    }
  }

  function startRoomTimer() {
    stopRoomTimer();
    timerInterval = setInterval(() => {
      if (isPaused || !isInView) return;
      roomSeconds++;
      const m = String(Math.floor(roomSeconds / 60)).padStart(2, "0");
      const s = String(roomSeconds % 60).padStart(2, "0");
      if (els.roomTimer) els.roomTimer.textContent = `${m}:${s}`;
    }, 1000);
  }

  function stopRoomTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function resetAllUI(startMatched = false) {
    els.btnBook.classList.remove("is-done", "is-hovered", "is-pressed");
    els.btnBookLabel.textContent = "Book Call & Match Partner →";
    els.matchSlot.classList.toggle("is-matched", startMatched);
    els.matchCount.textContent = startMatched ? "1 Match Ready" : "0 Matches Ready";
    els.whisperSlot.classList.remove("has-cue");
    els.whisperState.textContent = "Listening in German for 3s pauses...";
    els.btnGotIt.classList.remove("is-done");
    els.btnGotIt.textContent = "Save Cue";
    els.btnExportPdf.classList.remove("is-done");
    els.btnExportPdf.textContent = "Download .PDF";
    els.kpiMins.textContent = "142m";
    els.kpiSessions.textContent = "6 Calls";
    els.kpiCues.textContent = "29";
    roomSeconds = 14 * 60 + 2;
    if (els.roomTimer) els.roomTimer.textContent = "14:02";
  }

  async function runSequence(startIdx = 0) {
    const id = ++runId;

    while (id === runId) {
      for (let step = startIdx; step < 4; step++) {
        if (id !== runId) return;
        setChapterUI(step);

        if (step === 0) {
          // Chapter 1: Full overview -> Zoom to Book Call -> Click -> Zoom out to Match Card
          resetAllUI(false);
          setActiveView("dashboard");
          zoomOut(0);
          cursor.style.opacity = "0";
          animateChapterBar(0, 5600);

          if (!(await sleep(1050, id))) return;

          zoomToElement(els.btnBook, 1.44, 920, 0, -110);
          moveCursorTo(els.btnBook, 780);
          if (!(await sleep(980, id))) return;

          if (!(await clickElement(els.btnBook, id))) return;
          els.btnBookLabel.textContent = "Matching partner...";
          els.btnBook.classList.add("is-done");
          if (!(await sleep(420, id))) return;
          els.btnBookLabel.textContent = "Match Found ✓";

          zoomOut(860);
          cursor.style.opacity = "0";
          if (!(await sleep(450, id))) return;
          els.matchSlot.classList.add("is-matched");
          els.matchCount.textContent = "1 Match Ready";
          showToast("Matched with Lukas Weber (#VB-09B93B)!");
          if (!(await sleep(1700, id))) return;
        }

        if (step === 1) {
          // Chapter 2: Zoom to Join Call -> Click -> Zoom out & morph to Live Room
          resetAllUI(true);
          setActiveView("dashboard");
          animateChapterBar(1, 4400);

          if (!(await sleep(450, id))) return;
          zoomToElement(els.btnJoin, 1.4, 860, -160, 20);
          moveCursorTo(els.btnJoin, 700);
          if (!(await sleep(920, id))) return;

          if (!(await clickElement(els.btnJoin, id))) return;
          if (!(await sleep(220, id))) return;

          zoomOut(860);
          cursor.style.opacity = "0";
          setActiveView("room");
          if (!(await sleep(2000, id))) return;
        }

        if (step === 2) {
          // Chapter 3: Frame entire Private AI Whisper Panel with zero clipping
          setActiveView("room");
          els.whisperSlot.classList.remove("has-cue");
          els.btnGotIt.classList.remove("is-done");
          els.btnGotIt.textContent = "Save Cue";
          animateChapterBar(2, 5600);

          if (!(await sleep(500, id))) return;
          zoomToElement(els.whisperPanel, 1.18, 920, 0, -10);
          if (!(await sleep(750, id))) return;

          els.whisperState.textContent = "3s pause detected • Preparing private cue...";
          if (!(await sleep(680, id))) return;

          els.whisperSlot.classList.add("has-cue");
          els.whisperState.textContent = "Private cue delivered — only you see this.";
          moveCursorTo(els.btnGotIt, 700);
          if (!(await sleep(1050, id))) return;

          if (!(await clickElement(els.btnGotIt, id))) return;
          els.btnGotIt.classList.add("is-done");
          els.btnGotIt.textContent = "Saved ✓";
          showToast("Saved whisper cue to your recap notes");
          if (!(await sleep(550, id))) return;

          zoomOut(880);
          cursor.style.opacity = "0";
          if (!(await sleep(1350, id))) return;
        }

        if (step === 3) {
          // Chapter 4: Zoom to End Call -> Morph to Recap -> Frame full Recap & export PDF
          setActiveView("room");
          els.whisperSlot.classList.add("has-cue");
          els.btnExportPdf.classList.remove("is-done");
          els.btnExportPdf.textContent = "Download .PDF";
          animateChapterBar(3, 6200);

          if (!(await sleep(450, id))) return;
          zoomToElement(els.btnEndCall, 1.38, 850, -80, -40);
          moveCursorTo(els.btnEndCall, 680);
          if (!(await sleep(880, id))) return;

          if (!(await clickElement(els.btnEndCall, id))) return;
          if (!(await sleep(200, id))) return;

          zoomOut(850);
          cursor.style.opacity = "0";
          setActiveView("recap");
          els.kpiMins.textContent = "156m";
          els.kpiSessions.textContent = "7 Calls";
          els.kpiCues.textContent = "31";
          if (!(await sleep(1300, id))) return;

          applyCamera(1.2, 638, 390, 860);
          moveCursorTo(els.btnExportPdf, 700);
          if (!(await sleep(920, id))) return;

          if (!(await clickElement(els.btnExportPdf, id))) return;
          els.btnExportPdf.classList.add("is-done");
          els.btnExportPdf.textContent = "Exported ✓";
          showToast("VoxBridge_VB-09B93B.pdf exported!");
          if (!(await sleep(600, id))) return;

          zoomOut(880);
          cursor.style.opacity = "0";
          if (!(await sleep(1700, id))) return;
        }
      }
      startIdx = 0; // loop seamlessly back to chapter 1
    }
  }

  // Chapter pill navigation
  els.chapters.forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = parseInt(btn.dataset.chapter, 10) || 0;
      isPaused = false;
      els.playIcon.textContent = "⏸";
      els.playLabel.textContent = "Pause";
      runSequence(idx);
    });
  });

  // Play / Pause control
  if (els.playToggle) {
    els.playToggle.addEventListener("click", () => {
      isPaused = !isPaused;
      els.playIcon.textContent = isPaused ? "▶" : "⏸";
      els.playLabel.textContent = isPaused ? "Play" : "Pause";
      if (isPaused) {
        const bar = els.chapters[currentChapter]?.querySelector(".vb-chapter-progress");
        if (bar) {
          const width = bar.getBoundingClientRect().width;
          const total = bar.parentElement.getBoundingClientRect().width || 1;
          bar.style.transition = "none";
          bar.style.transform = `scaleX(${Math.min(1, width / total).toFixed(3)})`;
        }
      }
    });
  }

  // Keep camera razor-sharp on resize with zero rubber-band lag
  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(() => {
      applyCamera(camState.z, camState.fx, camState.fy, 0);
      applyCursorTransform(cursorPos.x, cursorPos.y, 0);
    });
    ro.observe(viewport);
  } else {
    window.addEventListener("resize", () => {
      applyCamera(camState.z, camState.fx, camState.fy, 0);
      applyCursorTransform(cursorPos.x, cursorPos.y, 0);
    });
  }

  // Auto-pause off-screen to keep page buttery smooth while scrolling
  if (typeof IntersectionObserver === "function") {
    const io = new IntersectionObserver(
      (entries) => {
        isInView = entries[0]?.isIntersecting !== false;
      },
      { threshold: 0.25 }
    );
    io.observe(viewport);
  }

  // Initial synchronous frame (zero flash/jump)
  setActiveView("dashboard");
  applyCamera(1, STAGE_W / 2, STAGE_H / 2, 0);
  runSequence(0);
})();
