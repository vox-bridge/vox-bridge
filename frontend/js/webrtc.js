(function () {
  const GOOGLE_ICE_SERVERS = [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:stun1.l.google.com:19302" },
  ];
  let iceServers = GOOGLE_ICE_SERVERS;

  let socket = null;
  let peerConnection = null;
  let localStream = null;
  let remoteStream = null;
  let pendingIceCandidates = [];
  let sessionId = null;
  let sessionData = null;
  let partnerInfo = null;
  let userProfile = null;
  let isMuted = false;
  let callEnded = false;

  let callSeconds = 0;
  let callTimerInterval = null;
  let audioContext = null;
  let localAnalyser = null;
  let remoteAnalyser = null;
  let waveformRafId = null;

  // Private AI Bridge state (never emitted over Socket.io)
  let autoWhisperEnabled = true;
  let autoRecapEnabled = true;
  let whisperInFlight = false;
  let lastAutoWhisperAt = 0;
  let recognition = null;
  let speechRestartBlocked = false;
  let pauseTimer = null;
  let latestUtterance = "";
  let lastCueUtterance = "";
  let roomClock = null;
  let roomStateTimer = null;
  let whisperCapReached = false;
  let activeSpeakingPhase = "warmup";
  let roomOpensAt = null;

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getInitials(name = "") {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return (name.slice(0, 2) || "--").toUpperCase();
  }

  function getTargetLanguage() {
    if (activeSpeakingPhase === "round2" && sessionData?.mode === "exchange") return userProfile?.knownLanguage || "English";
    if (sessionData?.mode === "peer") return sessionData.targetLanguage;
    return userProfile?.targetLanguage || sessionData?.targetLanguage || "German (Deutsch)";
  }

  function mapSpeechLang(language = "") {
    const lower = String(language).toLowerCase();
    if (lower.includes("german")) return "de-DE";
    if (lower.includes("spanish")) return "es-ES";
    if (lower.includes("french")) return "fr-FR";
    if (lower.includes("japanese")) return "ja-JP";
    return "en-US";
  }

  function showBanner(text, type = "warn", buttonLabel = null, onClick = null) {
    const banner = document.getElementById("roomBanner");
    const textEl = document.getElementById("roomBannerText");
    const btn = document.getElementById("roomBannerBtn");
    if (!banner || !textEl) return;

    textEl.textContent = text;
    if (type === "error") {
      banner.className =
        "rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs font-medium text-red-500 flex items-center justify-between gap-3";
    } else if (type === "info") {
      banner.className =
        "rounded-xl border border-primary-container/40 bg-primary-container/10 px-4 py-3 text-xs font-medium text-primary flex items-center justify-between gap-3";
    } else {
      banner.className =
        "rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs font-medium text-amber-600 dark:text-amber-400 flex items-center justify-between gap-3";
    }

    if (btn) {
      if (buttonLabel && typeof onClick === "function") {
        btn.textContent = buttonLabel;
        btn.onclick = onClick;
        btn.classList.remove("hidden");
      } else {
        btn.classList.add("hidden");
      }
    }
    banner.classList.remove("hidden");
  }

  function hideBanner() {
    const banner = document.getElementById("roomBanner");
    if (banner) banner.classList.add("hidden");
  }

  function setConnectionStatus(state, text) {
    const badge = document.getElementById("roomConnectionBadge");
    const dot = document.getElementById("roomConnectionDot");
    const label = document.getElementById("roomConnectionText");
    if (!badge || !dot || !label) return;

    label.textContent = text;
    if (state === "connected") {
      badge.className =
        "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold";
      dot.className = "w-2 h-2 rounded-full bg-emerald-500";
    } else if (state === "connecting") {
      badge.className =
        "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary-container/15 text-primary text-[11px] font-bold";
      dot.className = "w-2 h-2 rounded-full bg-primary-container animate-pulse";
    } else if (state === "error") {
      badge.className =
        "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-500/15 text-red-500 text-[11px] font-bold";
      dot.className = "w-2 h-2 rounded-full bg-red-500";
    } else {
      badge.className =
        "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[11px] font-bold";
      dot.className = "w-2 h-2 rounded-full bg-amber-500 animate-pulse";
    }
  }

  function setPartnerBadge(text, active = false) {
    const badge = document.getElementById("roomPartnerBadge");
    if (!badge) return;
    badge.textContent = text;
    badge.className = active
      ? "px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] font-semibold"
      : "px-3 py-1 rounded-full bg-surface-container-high text-on-surface-variant text-[11px] font-semibold";
  }

  function updateWhisperToggleUI() {
    const btn = document.getElementById("toggleAutoWhisperBtn");
    const icon = document.getElementById("toggleAutoWhisperIcon");
    const label = document.getElementById("toggleAutoWhisperLabel");
    const status = document.getElementById("whisperStatusText");

    if (btn && icon && label) {
      if (autoWhisperEnabled) {
        btn.className =
          "inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary-container/12 border border-primary-container/30 text-primary text-xs font-semibold cursor-pointer hover-btn shrink-0";
        icon.textContent = "hearing";
        label.textContent = "Auto-Whisper: On";
      } else {
        btn.className =
          "inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface-container-low border border-theme text-on-surface-variant text-xs font-semibold cursor-pointer hover-btn shrink-0";
        icon.textContent = "hearing_disabled";
        label.textContent = "Auto-Whisper: Off";
      }
    }

    if (status) {
      const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!autoWhisperEnabled) {
        status.textContent = "Private only — auto-pause detection off (manual hints still available).";
      } else if (!SpeechRec) {
        status.textContent = "Private only — this browser lacks Web Speech API; use Get Hint manually.";
      } else if (speechRestartBlocked) {
        status.textContent = "Private only — speech recognition paused by browser; use Get Hint manually.";
      } else if (isMuted) {
        status.textContent = "Private only — paused while your mic is muted.";
      } else {
        status.textContent = `Private only — listening in ${getTargetLanguage()} for 3s pauses.`;
      }
    }
  }

  function renderWhisperCue(cue, source = "cloudflare") {
    const list = document.getElementById("whisperCueList");
    if (!list || !cue) return;
    const empty = document.getElementById("whisperEmptyState");
    if (empty) empty.remove();

    const sourceLabel =
      source === "cloudflare"
        ? "Cloudflare AI"
        : source === "groq"
        ? "Groq AI"
        : "Built-in Hint";

    const card = document.createElement("div");
    card.className =
      "rounded-xl bg-surface-container-low border border-primary-container/25 px-4 py-3 space-y-1 animate-toast-in";
    card.innerHTML = `
      <div class="flex items-center justify-between gap-2">
        <span class="px-2 py-0.5 rounded-full bg-primary-container/15 text-primary text-[10px] font-bold uppercase">${escapeHtml(
          cue.category || "Phrase Hint"
        )}</span>
        <span class="text-[10px] font-mono text-on-surface-variant">${escapeHtml(sourceLabel)}</span>
      </div>
      <div class="text-sm font-bold text-on-surface">${escapeHtml(cue.improved || "")}</div>
      ${
        cue.notes
          ? `<div class="text-xs text-on-surface-variant">${escapeHtml(cue.notes)}</div>`
          : ""
      }
    `;
    list.prepend(card);
  }

  async function saveTranscriptSnippet(text) {
    const clean = String(text || "").trim();
    if (!clean || !sessionId || callEnded) return;
    try {
      const activeLanguage = getTargetLanguage().toLowerCase();
      const sentence = clean.toLowerCase();
      if (activeLanguage.includes("german") && /\b(the|and|is|are|what|because|with)\b/.test(sentence)) return;
      if (activeLanguage.includes("english") && /\b(und|der|die|das|ist|nicht|weil)\b/.test(sentence)) return;
      await window.apiFetch(`/sessions/${sessionId}/transcript`, {
        method: "POST",
        body: JSON.stringify({ text: clean }),
      });
    } catch {
      // Non-blocking: never interrupt the live call
    }
  }

  async function requestWhisper({ utterance = "", mode = "pause" } = {}) {
    if (!sessionId || callEnded || whisperInFlight) return;
    whisperInFlight = true;

    const btn = document.getElementById("manualWhisperBtn");
    const status = document.getElementById("whisperStatusText");
    if (mode === "manual" && btn) {
      btn.disabled = true;
      btn.textContent = "Thinking...";
    }
    if (status) {
      status.textContent = "Private AI Bridge is preparing a hint...";
    }

    try {
      const data = await window.apiFetch("/ai/whisper", {
        method: "POST",
        body: JSON.stringify({
          sessionId,
          utterance,
          mode,
          targetLanguage: getTargetLanguage(),
        }),
      });
      if (data?.cue) {
        renderWhisperCue(data.cue, data.source);
        const sessionCueCount = (sessionData?.aiCues || []).filter((c) => String(c.user) === String(window.currentUser.id || window.currentUser._id)).length + 1;
        if (sessionCueCount >= 25) disableWhisperCap();
      }
    } catch (err) {
      if (err.status === 429 || /hint limit/i.test(err.message || "")) disableWhisperCap();
      else if (mode === "manual") showBanner(err.message || "Could not fetch AI whisper hint.", "error");
    } finally {
      whisperInFlight = false;
      if (mode === "manual" && btn) {
        btn.disabled = whisperCapReached;
        btn.innerHTML = whisperCapReached ? "Hint limit reached" : `<span class="material-symbols-outlined text-[16px]">auto_awesome</span><span>Get Hint</span>`;
      }
      updateWhisperToggleUI();
    }
  }

  function disableWhisperCap() { whisperCapReached = true; autoWhisperEnabled = false; const btn = document.getElementById("manualWhisperBtn"); if (btn) { btn.disabled = true; btn.textContent = "Hint limit reached"; } const status = document.getElementById("whisperStatusText"); if (status) status.textContent = "You've reached the private hint limit for this session."; }
  async function loadIceServers() { try { const result = await window.apiFetch("/rtc/ice-servers"); if (Array.isArray(result.iceServers) && result.iceServers.length) iceServers = result.iceServers; } catch { iceServers = GOOGLE_ICE_SERVERS; } }

  function clearPauseTimer() {
    if (pauseTimer) {
      clearTimeout(pauseTimer);
      pauseTimer = null;
    }
  }

  function schedulePauseWhisper() {
    clearPauseTimer();
    if (!autoWhisperEnabled || isMuted || callEnded || !latestUtterance.trim()) return;

    pauseTimer = setTimeout(() => {
      if (callEnded || isMuted || !autoWhisperEnabled || whisperInFlight) return;
      const phrase = latestUtterance.trim();
      if (!phrase || phrase === lastCueUtterance) return;
      if (Date.now() - lastAutoWhisperAt < 12000) return;

      lastAutoWhisperAt = Date.now();
      lastCueUtterance = phrase;
      requestWhisper({ utterance: phrase, mode: "pause" });
    }, 3000);
  }

  function stopSpeechRecognition() {
    clearPauseTimer();
    if (recognition) {
      try {
        recognition.onend = null;
        recognition.stop();
      } catch {
        // ignore stop race
      }
      recognition = null;
    }
  }

  function startSpeechRecognition() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec || !autoWhisperEnabled || isMuted || callEnded || !localStream || speechRestartBlocked) {
      updateWhisperToggleUI();
      return;
    }

    stopSpeechRecognition();
    try {
      const rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = mapSpeechLang(getTargetLanguage());

      rec.onresult = (event) => {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = event.results[i][0]?.transcript || "";
          const cleanTranscript = transcript.trim();
          const target = getTargetLanguage().toLowerCase();
          const looksWrongLanguage = target.includes("german")
            ? /\b(the|and|is|are|what|because|with)\b/i.test(cleanTranscript)
            : target.includes("english")
              ? /\b(und|der|die|das|ist|nicht|weil)\b/i.test(cleanTranscript)
              : false;
          if (looksWrongLanguage) continue;
          if (event.results[i].isFinal) {
            latestUtterance = cleanTranscript;
            saveTranscriptSnippet(latestUtterance);
          } else {
            interim += transcript;
          }
        }
        if (interim.trim()) {
          latestUtterance = interim.trim();
        }
        schedulePauseWhisper();
      };

      rec.onerror = (event) => {
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          speechRestartBlocked = true;
          stopSpeechRecognition();
        }
        updateWhisperToggleUI();
      };

      rec.onend = () => {
        if (!callEnded && !isMuted && autoWhisperEnabled && localStream && !speechRestartBlocked) {
          setTimeout(() => startSpeechRecognition(), 400);
        }
      };

      rec.start();
      recognition = rec;
    } catch {
      speechRestartBlocked = true;
    }
    updateWhisperToggleUI();
  }

  function updateLocalMicUI() {
    const badge = document.getElementById("roomUserBadge");
    const status = document.getElementById("roomLocalMicStatus");
    const muteBtn = document.getElementById("toggleMuteBtn");
    const muteIcon = document.getElementById("toggleMuteIcon");
    const muteLabel = document.getElementById("toggleMuteLabel");
    const retryBtn = document.getElementById("retryMicBtn");

    if (!localStream) {
      if (badge) {
        badge.textContent = "Listen-only";
        badge.className =
          "px-3 py-1 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[11px] font-semibold";
      }
      if (status) status.textContent = "Microphone unavailable";
      if (muteBtn) muteBtn.classList.add("hidden");
      if (retryBtn) retryBtn.classList.remove("hidden");
      updateWhisperToggleUI();
      return;
    }

    if (retryBtn) retryBtn.classList.add("hidden");
    if (muteBtn) muteBtn.classList.remove("hidden");

    if (isMuted) {
      if (badge) {
        badge.textContent = "Muted";
        badge.className =
          "px-3 py-1 rounded-full bg-red-500/15 text-red-500 text-[11px] font-semibold";
      }
      if (status) status.textContent = "Microphone muted";
      if (muteIcon) muteIcon.textContent = "mic_off";
      if (muteLabel) muteLabel.textContent = "Unmute Mic";
      if (muteBtn) {
        muteBtn.className =
          "inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-red-500/10 border border-red-500/40 text-red-500 text-sm font-semibold cursor-pointer hover-btn transition-all";
      }
    } else {
      if (badge) {
        badge.textContent = "Mic Live";
        badge.className =
          "px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] font-semibold";
      }
      if (status) status.textContent = "Microphone active";
      if (muteIcon) muteIcon.textContent = "mic";
      if (muteLabel) muteLabel.textContent = "Mute Mic";
      if (muteBtn) {
        muteBtn.className =
          "inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-surface-container-low border border-theme hover:bg-surface-container-high text-on-surface text-sm font-semibold cursor-pointer hover-btn transition-all";
      }
    }
    updateWhisperToggleUI();
  }

  function startCallTimer() {
    if (callTimerInterval) return;
    callTimerInterval = setInterval(() => {
      callSeconds = Math.max(callSeconds, Math.floor((Date.now() - new Date(sessionData?.timeline?.warmupStartAt || sessionData?.utcStart || Date.now()).getTime()) / 1000));
      const mins = String(Math.floor(callSeconds / 60)).padStart(2, "0");
      const secs = String(callSeconds % 60).padStart(2, "0");
      const el = document.getElementById("roomCallTimer");
      if (el) el.textContent = `${mins}:${secs}`;
    }, 1000);
  }

  function stopCallTimer() {
    if (callTimerInterval) {
      clearInterval(callTimerInterval);
      callTimerInterval = null;
    }
  }

  function loadSocketIoClient() {
    return new Promise((resolve, reject) => {
      if (typeof window.io === "function") return resolve();
      const script = document.createElement("script");
      script.src = window.location.port === "5500" ? `http://${window.location.hostname}:5000/socket.io/socket.io.js` : "/socket.io/socket.io.js";
      script.onload = () => resolve();
      script.onerror = () =>
        reject(new Error("Could not load the Socket.io client."));
      document.head.appendChild(script);
    });
  }

  function ensureAudioContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!audioContext) {
      audioContext = new AudioCtx();
    }
    if (audioContext.state === "suspended") {
      audioContext.resume().catch(() => {});
    }
    return audioContext;
  }

  function createAnalyser(stream) {
    const ctx = ensureAudioContext();
    if (!ctx || !stream || stream.getAudioTracks().length === 0) return null;
    try {
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      return analyser;
    } catch {
      return null;
    }
  }

  function animateWaveContainer(containerId, analyser, forcedFlat = false) {
    const container = document.getElementById(containerId);
    if (!container) return 0;
    const bars = container.querySelectorAll(".wave-bar");
    if (!analyser || forcedFlat) {
      bars.forEach((bar) => {
        bar.style.height = "10px";
      });
      return 0;
    }

    const data = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(data);
    let sum = 0;
    bars.forEach((bar, i) => {
      const val = data[i % data.length] || 0;
      sum += val;
      const h = Math.max(10, Math.min(60, Math.round(10 + (val / 255) * 50)));
      bar.style.height = `${h}px`;
    });
    return sum / bars.length;
  }

  function startWaveformLoop() {
    if (waveformRafId) return;
    const tick = () => {
      const localLevel = animateWaveContainer(
        "roomUserWave",
        localAnalyser,
        !localStream || isMuted
      );
      const remoteLevel = animateWaveContainer(
        "roomPartnerWave",
        remoteAnalyser,
        !remoteStream
      );

      const userCard = document.getElementById("roomUserCard");
      const partnerCard = document.getElementById("roomPartnerCard");
      if (userCard) {
        userCard.classList.toggle("ring-2", localLevel > 18 && !isMuted);
        userCard.classList.toggle("ring-emerald-500/70", localLevel > 18 && !isMuted);
      }
      if (partnerCard) {
        partnerCard.classList.toggle("ring-2", remoteLevel > 18);
        partnerCard.classList.toggle("ring-primary-container", remoteLevel > 18);
      }

      waveformRafId = requestAnimationFrame(tick);
    };
    tick();
  }

  function stopWaveformLoop() {
    if (waveformRafId) {
      cancelAnimationFrame(waveformRafId);
      waveformRafId = null;
    }
    if (audioContext) {
      audioContext.close().catch(() => {});
      audioContext = null;
    }
    localAnalyser = null;
    remoteAnalyser = null;
  }

  async function requestMicrophone() {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error("Browser does not support microphone capture.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      localStream = stream;
      isMuted = false;
      localAnalyser = createAnalyser(stream);
      hideBanner();
      updateLocalMicUI();
      startSpeechRecognition();
      return true;
    } catch (err) {
      localStream = null;
      updateLocalMicUI();
      showBanner(
        `Microphone access unavailable (${err.message || "permission denied"}). You joined in listen-only mode — click Retry Mic to enable speaking.`,
        "warn"
      );
      return false;
    }
  }

  function closePeerConnection() {
    pendingIceCandidates = [];
    if (peerConnection) {
      peerConnection.onicecandidate = null;
      peerConnection.ontrack = null;
      peerConnection.onconnectionstatechange = null;
      peerConnection.close();
      peerConnection = null;
    }
    remoteStream = null;
    remoteAnalyser = null;
    const remoteAudio = document.getElementById("remoteAudio");
    if (remoteAudio) remoteAudio.srcObject = null;
  }

  function createPeerConnection(isOfferer = false) {
    closePeerConnection();
    const pc = new RTCPeerConnection({ iceServers, iceCandidatePoolSize: 2 });
    peerConnection = pc;

    if (localStream) {
      localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
    } else if (isOfferer) {
      pc.addTransceiver("audio", { direction: "recvonly" });
    }

    pc.onicecandidate = (event) => {
      if (event.candidate && socket && sessionId) {
        socket.emit("webrtc-ice-candidate", {
          sessionId,
          candidate: event.candidate,
        });
      }
    };

    pc.ontrack = (event) => {
      const [stream] = event.streams;
      remoteStream = stream || new MediaStream([event.track]);
      const remoteAudio = document.getElementById("remoteAudio");
      if (remoteAudio) {
        remoteAudio.srcObject = remoteStream;
        remoteAudio.play().catch(() => {
          showBanner(
            "Browser paused incoming audio autoplay.",
            "info",
            "Enable Audio",
            () => {
              remoteAudio.play().catch(() => {});
              hideBanner();
            }
          );
        });
      }
      remoteAnalyser = createAnalyser(remoteStream);
      const micLabel = document.getElementById("roomPartnerMicLabel");
      if (micLabel) micLabel.textContent = "Receiving live voice";
    };

    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      if (state === "connected") {
        setConnectionStatus("connected", "Live • Peer-to-Peer Audio");
        setPartnerBadge("Connected", true);
        startCallTimer();
      } else if (state === "connecting") {
        setConnectionStatus("connecting", "Connecting voice...");
      } else if (state === "disconnected") {
        setConnectionStatus("waiting", "Connection unstable — reconnecting...");
        setPartnerBadge("Reconnecting");
      } else if (state === "failed") {
        setConnectionStatus("error", "Audio connection failed");
        setPartnerBadge("Disconnected");
      }
    };

    return pc;
  }

  async function flushPendingIceCandidates() {
    if (!peerConnection || !peerConnection.remoteDescription) return;
    while (pendingIceCandidates.length > 0) {
      const candidate = pendingIceCandidates.shift();
      try {
        await peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        console.warn("ICE candidate error:", err);
      }
    }
  }

  function hydrateSessionUI(session) {
    const myId = String(window.currentUser.id || window.currentUser._id);
    partnerInfo = session.participants.find((p) => String(p._id) !== myId) || null;

    const modeLabel =
      session.mode === "peer" ? "Same-Language Duo" : "Tandem Exchange";

    const titleEl = document.getElementById("roomSessionTitle");
    const metaEl = document.getElementById("roomSessionMeta");
    const codeBadge = document.getElementById("roomCodeBadge");
    const partnerNameEl = document.getElementById("roomPartnerName");
    const partnerTzEl = document.getElementById("roomPartnerTimezone");
    const partnerInitEl = document.getElementById("roomPartnerInitials");

    if (titleEl) titleEl.textContent = `${session.targetLanguage} — ${modeLabel}`;
    if (metaEl) metaEl.textContent = `Scheduled slot: ${session.slotLabel}`;
    roomOpensAt = new Date(session.timeline?.warmupStartAt || new Date(session.utcStart).getTime() - 15 * 60 * 1000);
    renderSessionTimeline(session);
    if (codeBadge) codeBadge.textContent = `#${session.roomCode}`;
    if (partnerNameEl) {
      partnerNameEl.textContent = partnerInfo ? partnerInfo.name : "Matched Partner";
    }
    if (partnerTzEl) {
      partnerTzEl.textContent = partnerInfo?.timezone || "UTC";
    }
    if (partnerInitEl) {
      partnerInitEl.textContent = getInitials(partnerInfo?.name || "MP");
    }

    // Re-display any private cues already saved in this session after a refresh
    (session.aiCues || [])
      .filter((c) => !c.user || String(c.user) === myId)
      .forEach((c) => renderWhisperCue(c, "saved"));
  }

  function renderSessionTimeline(session) {
    const meta = document.getElementById("roomSessionMeta");
    const timeline = session.timeline || {};
    const starts = new Date(timeline.warmupStartAt || session.utcStart).getTime();
    const phaseSeconds = Number(timeline.phaseDurationSeconds) || 900;
    const r1 = new Date(timeline.round1StartAt || starts + phaseSeconds * 1000).getTime();
    const r2 = new Date(timeline.round2StartAt || r1 + phaseSeconds * 1000 + 10000).getTime();
    const end = new Date(timeline.endAt || r2 + phaseSeconds * 1000 + 10000).getTime();
    const showCountdown = (label, nextPhase) => {
      let remaining = 10;
      showBanner(`${label} begins in 10 seconds.`, "info");
      const countdown = setInterval(() => {
        remaining -= 1;
        if (remaining <= 0) { clearInterval(countdown); hideBanner(); activeSpeakingPhase = nextPhase; if (recognition) { stopSpeechRecognition(); startSpeechRecognition(); } }
        else showBanner(`${label} begins in ${remaining} seconds.`, "info");
      }, 1000);
    };
    const tick = () => {
      const now = Date.now();
      if (now < starts) { const left = Math.ceil((starts - now) / 1000); if (meta) meta.textContent = `Room opens in ${Math.floor(left / 60)}m ${left % 60}s`; return; }
      const leavePanel = document.getElementById("scheduledLeavePanel"); if (leavePanel) leavePanel.classList.add("hidden");
      window.apiFetch(`/sessions/${sessionId}/phase`, { method: "POST", body: "{}" }).then((state) => {
        const effectivePhase = state.phase.startsWith("countdown") ? (state.phase === "countdown1" ? "round1" : "round2") : state.phase;
        if (state.phase.startsWith("countdown") && activeSpeakingPhase !== effectivePhase) { activeSpeakingPhase = effectivePhase; showCountdown(`${state.phase === "countdown1" ? "Round 1" : "Round 2"}: ${state.topic || "Free conversation"}`, effectivePhase); }
        if (!state.phase.startsWith("countdown") && effectivePhase !== activeSpeakingPhase) {
          activeSpeakingPhase = effectivePhase;
          if (recognition) { stopSpeechRecognition(); startSpeechRecognition(); }
          if (state.phase === "complete" && !callEnded) finalizeCallUI("The speaking session is complete.");
        }
        const remaining = Math.max(0, Math.ceil((new Date(state.phaseEndsAt).getTime() - Date.now()) / 1000));
        const phaseLabel = state.phase === "warmup" ? "Warm-up" : state.phase === "round1" ? `Call • ${state.topic || "Topic 1"}` : state.phase === "round2" ? `Call • ${state.topic || "Topic 2"}` : state.phase === "goodbye" ? "Goodbye" : "Complete";
        if (meta) meta.textContent = `${phaseLabel} • ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")} • ${getTargetLanguage()}`;
      }).catch(() => { if (meta) meta.textContent = "Reconnecting to session clock…"; });
    };
    tick(); roomStateTimer = setInterval(tick, 1000);
  }

  async function loadUserPreferences() {
    try {
      const { user } = await window.apiFetch("/profile");
      if (user) {
        userProfile = user;
        autoWhisperEnabled = user.whisperEnabled !== false;
        autoRecapEnabled = user.autoRecapEnabled !== false;
      }
    } catch {
      autoWhisperEnabled = true;
      autoRecapEnabled = true;
    }
    updateWhisperToggleUI();
  }

  function connectSignaling() {
    socket = window.location.port === "5500" ? window.io(`http://${window.location.hostname}:5000`, {
      withCredentials: true,
    }) : window.io({ withCredentials: true });

    socket.on("connect", () => {
      socket.emit("join-room", { sessionId });
    });

    socket.on("connect_error", (err) => {
      setConnectionStatus("error", "Signaling connection failed");
      showBanner(err.message || "Could not connect to voice server.", "error");
    });

    socket.on("room-error", ({ message }) => {
      setConnectionStatus("error", "Room access error");
      showBanner(message || "Unable to enter this room.", "error");
    });

    socket.on("room-joined", ({ peerCount }) => {
      hideBanner();
      if (peerCount >= 1) {
        setConnectionStatus("connecting", "Partner here — connecting voice...");
        setPartnerBadge("Connecting...", false);
      } else {
        setConnectionStatus("waiting", "Waiting for partner to join...");
        setPartnerBadge("Not joined", false);
      }
    });

    socket.on("peer-joined", async ({ name }) => {
      try {
        hideBanner();
        setConnectionStatus("connecting", `${name || "Partner"} joined — connecting...`);
        setPartnerBadge("Connecting...", false);
        const pc = createPeerConnection(true);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit("webrtc-offer", { sessionId, offer });
        if (isMuted) {
          socket.emit("mute-status", { sessionId, muted: true });
        }
      } catch (err) {
        console.error("Error creating WebRTC offer:", err);
        setConnectionStatus("error", "Failed to start voice call");
      }
    });

    socket.on("webrtc-offer", async ({ offer }) => {
      try {
        const pc = createPeerConnection(false);
        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        await flushPendingIceCandidates();
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit("webrtc-answer", { sessionId, answer });
        if (isMuted) {
          socket.emit("mute-status", { sessionId, muted: true });
        }
      } catch (err) {
        console.error("Error handling WebRTC offer:", err);
        setConnectionStatus("error", "Failed to answer voice call");
      }
    });

    socket.on("webrtc-answer", async ({ answer }) => {
      try {
        if (!peerConnection) return;
        await peerConnection.setRemoteDescription(new RTCSessionDescription(answer));
        await flushPendingIceCandidates();
      } catch (err) {
        console.error("Error handling WebRTC answer:", err);
      }
    });

    socket.on("webrtc-ice-candidate", async ({ candidate }) => {
      if (!candidate) return;
      if (peerConnection && peerConnection.remoteDescription) {
        try {
          await peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
        } catch (err) {
          console.warn("Failed to add ICE candidate:", err);
        }
      } else {
        pendingIceCandidates.push(candidate);
      }
    });

    socket.on("mute-status", ({ muted }) => {
      setPartnerBadge(muted ? "Muted" : "Connected", !muted);
      const micLabel = document.getElementById("roomPartnerMicLabel");
      if (micLabel) {
        micLabel.textContent = muted ? "Partner muted their mic" : "Receiving live voice";
      }
    });

    socket.on("peer-left", ({ name }) => {
      if (callEnded) return;
      closePeerConnection();
      setConnectionStatus("waiting", `${name || "Partner"} left temporarily — you can keep the room open.`);
      setPartnerBadge(`${name || "Partner"} left`, false);
      const micLabel = document.getElementById("roomPartnerMicLabel");
      if (micLabel) micLabel.textContent = "Peer audio stream idle";
      showBanner(`${name || "Your partner"} left temporarily. This session is still active; they can rejoin from the dashboard.`, "warn");
    });

    socket.on("call-ended", ({ byName }) => {
      finalizeCallUI(`${byName || "Your partner"} ended the call.`);
    });
  }

  async function finalizeCallUI(reasonText) {
    if (callEnded) return;
    callEnded = true;
    if (roomStateTimer) { clearInterval(roomStateTimer); roomStateTimer = null; }
    stopCallTimer();
    stopSpeechRecognition();
    closePeerConnection();
    stopWaveformLoop();

    if (localStream) {
      localStream.getTracks().forEach((t) => t.stop());
      localStream = null;
    }
    if (socket) {
      socket.disconnect();
      socket = null;
    }

    const liveStage = document.getElementById("roomLiveStage");
    const summaryView = document.getElementById("roomSummaryView");
    const summaryMeta = document.getElementById("summaryMetaText");
    const summaryAiText = document.getElementById("summaryAiText");

    if (liveStage) liveStage.classList.add("hidden");
    if (summaryView) summaryView.classList.remove("hidden");

    const mins = Math.floor(callSeconds / 60);
    const secs = callSeconds % 60;
    const dur = `${mins}m ${secs}s`;
    if (summaryMeta) {
      summaryMeta.textContent = `${reasonText} Duration: ${dur}. Export your recap below.`;
    }

    if (!sessionId) return;
    try {
      if (summaryAiText) {
        summaryAiText.textContent = autoRecapEnabled
          ? "Generating your AI summary..."
          : "Saving your session recap...";
      }
      const { recap } = await window.apiFetch(`/sessions/${sessionId}/complete`, {
        method: "POST",
        body: JSON.stringify({ durationSeconds: callSeconds }),
      });
      if (summaryAiText) {
        summaryAiText.textContent =
          recap?.recapSummary ||
          `Completed ${dur} with ${recap?.cueCount || 0} saved whisper cue(s). Use .CSV or .PDF below to review your notes.`;
      }
    } catch {
      if (summaryAiText) {
        summaryAiText.textContent =
          "Call saved. Use .CSV or .PDF below to export your session notes.";
      }
    }
  }

  window.toggleMute = function () {
    if (!localStream) return;
    isMuted = !isMuted;
    localStream.getAudioTracks().forEach((track) => {
      track.enabled = !isMuted;
    });
    if (isMuted) {
      stopSpeechRecognition();
    } else {
      startSpeechRecognition();
    }
    updateLocalMicUI();
    if (socket && sessionId) {
      socket.emit("mute-status", { sessionId, muted: isMuted });
    }
  };

  window.toggleAutoWhisper = function () {
    autoWhisperEnabled = !autoWhisperEnabled;
    if (autoWhisperEnabled) {
      startSpeechRecognition();
    } else {
      stopSpeechRecognition();
    }
    updateWhisperToggleUI();
  };

  window.handleManualWhisperSubmit = async function (event) {
    event.preventDefault();
    const input = document.getElementById("manualWhisperInput");
    const text = input?.value.trim() || "";
    if (!text) return;
    input.value = "";
    await requestWhisper({ utterance: text, mode: "manual" });
  };

  window.retryMicrophone = async function () {
    speechRestartBlocked = false;
    const ok = await requestMicrophone();
    if (ok && peerConnection && socket && sessionId) {
      localStream.getTracks().forEach((t) => peerConnection.addTrack(t, localStream));
      try {
        const offer = await peerConnection.createOffer();
        await peerConnection.setLocalDescription(offer);
        socket.emit("webrtc-offer", { sessionId, offer });
      } catch (err) {
        console.warn("Renegotiation error:", err);
      }
    }
  };

  window.endLiveCall = function () {
    if (callEnded) return;
    if (!socket || !sessionId) { finalizeCallUI("You ended the call."); return; }
    socket.timeout(5000).emit("end-call", { sessionId, durationSeconds: callSeconds }, (error, result) => {
      if (error || !result?.ok) showBanner(result?.message || "Saving the call ending…", "warn");
      finalizeCallUI("You ended the call.");
    });
  };

  window.leaveLiveRoom = function () {
    if (callEnded) { window.location.href = "dashboard.html"; return; }
    if (socket) {
      socket.emit("leave-room", { sessionId });
      socket.disconnect();
      socket = null;
    }
    callEnded = true;
    if (roomStateTimer) { clearInterval(roomStateTimer); roomStateTimer = null; }
    stopCallTimer();
    stopSpeechRecognition();
    closePeerConnection();
    stopWaveformLoop();
    if (localStream) { localStream.getTracks().forEach((track) => track.stop()); localStream = null; }
    window.location.href = "dashboard.html";
  };

  window.leaveScheduledRoom = function () {
    if (roomOpensAt && Date.now() >= roomOpensAt.getTime()) return;
    stopSpeechRecognition();
    if (localStream) { localStream.getTracks().forEach((track) => track.stop()); localStream = null; }
    if (socket) { socket.disconnect(); socket = null; }
    closePeerConnection();
    stopWaveformLoop();
    window.location.href = "dashboard.html";
  };

  window.addEventListener("beforeunload", () => {
    stopSpeechRecognition();
    if (localStream) localStream.getTracks().forEach((t) => t.stop());
    closePeerConnection();
    stopWaveformLoop();
    if (socket) socket.disconnect();
  });

  document.addEventListener("DOMContentLoaded", async () => {
    const params = new URLSearchParams(window.location.search);
    sessionId = params.get("sessionId");
    window.currentRecapSessionId = sessionId;

    if (!sessionId) {
      alert("No session selected. Please join a matched call from your dashboard.");
      window.location.replace("dashboard.html");
      return;
    }

    const user = window.currentUser || (await window.checkCurrentUser());
    if (!user) {
      window.location.replace("login.html");
      return;
    }

    try {
      await loadUserPreferences();
      const data = await window.apiFetch(`/sessions/${sessionId}/authorize`);
      sessionData = data.session;
      hydrateSessionUI(sessionData);

      if (roomOpensAt && Date.now() < roomOpensAt.getTime()) {
        const leavePanel = document.getElementById("scheduledLeavePanel"); if (leavePanel) leavePanel.classList.remove("hidden");
        setConnectionStatus("waiting", "Scheduled — you can leave and return later");
        return;
      }

      await Promise.all([requestMicrophone(), loadSocketIoClient(), loadIceServers()]);
      startWaveformLoop();
      connectSignaling();
    } catch (err) {
      setConnectionStatus("error", "Could not open room");
      showBanner(err.message || "Authorization failed.", "error");
    }
  });
})();
