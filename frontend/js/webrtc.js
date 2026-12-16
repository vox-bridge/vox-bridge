(function () {
  const ICE_SERVERS = {
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:stun1.l.google.com:19302" },
    ],
  };

  let socket = null;
  let peerConnection = null;
  let localStream = null;
  let remoteStream = null;
  let pendingIceCandidates = [];
  let sessionId = null;
  let sessionData = null;
  let partnerInfo = null;
  let isMuted = false;
  let callEnded = false;

  let callSeconds = 0;
  let callTimerInterval = null;
  let audioContext = null;
  let localAnalyser = null;
  let remoteAnalyser = null;
  let waveformRafId = null;

  function getInitials(name = "") {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return (name.slice(0, 2) || "--").toUpperCase();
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
  }

  function startCallTimer() {
    if (callTimerInterval) return;
    callTimerInterval = setInterval(() => {
      callSeconds++;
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

  // Load Socket.io client script matching backend version & exact tab hostname
  function loadSocketIoClient() {
    return new Promise((resolve, reject) => {
      if (typeof window.io === "function") return resolve();
      const script = document.createElement("script");
      script.src = `http://${window.location.hostname}:5000/socket.io/socket.io.js`;
      script.onload = () => resolve();
      script.onerror = () =>
        reject(new Error("Could not reach Socket.io server on port 5000."));
      document.head.appendChild(script);
    });
  }

  // Web Audio waveform visualizer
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
    const pc = new RTCPeerConnection(ICE_SERVERS);
    peerConnection = pc;

    if (localStream) {
      localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
    } else if (isOfferer) {
      // Allows listen-only offerer to still receive partner audio cleanly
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

    // Store active booking so CSV/PDF exports in app.js use real session info
    localStorage.setItem(
      "voxbridge-active-booking",
      JSON.stringify({
        id: session.roomCode,
        mode: modeLabel,
        targetLang: session.targetLanguage,
        partnerName: partnerInfo ? partnerInfo.name : "Matched Partner",
        partnerCity: partnerInfo?.timezone || "UTC",
        slot: session.slotLabel,
        tz: window.currentUser.timezone || "UTC",
      })
    );
  }

  function connectSignaling() {
    socket = window.io(`http://${window.location.hostname}:5000`, {
      withCredentials: true,
    });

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
      if (peerCount >= 1) {
        setConnectionStatus("connecting", "Partner here — connecting voice...");
        setPartnerBadge("Connecting...", false);
      } else {
        setConnectionStatus("waiting", "Waiting for partner to join...");
        setPartnerBadge("Not joined", false);
      }
    });

    // Existing peer initiates the WebRTC offer when the 2nd peer arrives
    socket.on("peer-joined", async ({ name }) => {
      try {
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
      setConnectionStatus("waiting", `${name || "Partner"} left — waiting to reconnect...`);
      setPartnerBadge("Left room", false);
      const micLabel = document.getElementById("roomPartnerMicLabel");
      if (micLabel) micLabel.textContent = "Peer audio stream idle";
    });

    socket.on("call-ended", ({ byName }) => {
      finalizeCallUI(`${byName || "Your partner"} ended the call.`);
    });
  }

  function finalizeCallUI(reasonText) {
    if (callEnded) return;
    callEnded = true;
    stopCallTimer();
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
    if (liveStage) liveStage.classList.add("hidden");
    if (summaryView) summaryView.classList.remove("hidden");
    if (summaryMeta) {
      const mins = Math.floor(callSeconds / 60);
      const secs = callSeconds % 60;
      const dur = `${mins}m ${secs}s`;
      summaryMeta.textContent = `${reasonText} Duration: ${dur}. Export your recap below.`;
    }
  }

  window.toggleMute = function () {
    if (!localStream) return;
    isMuted = !isMuted;
    localStream.getAudioTracks().forEach((track) => {
      track.enabled = !isMuted;
    });
    updateLocalMicUI();
    if (socket && sessionId) {
      socket.emit("mute-status", { sessionId, muted: isMuted });
    }
  };

  window.retryMicrophone = async function () {
    const ok = await requestMicrophone();
    if (ok && peerConnection && socket && sessionId) {
      // Attach newly enabled mic tracks and renegotiate cleanly with partner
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
    if (callEnded) {
      window.location.href = "dashboard.html";
      return;
    }
    if (socket && sessionId) {
      socket.emit("end-call", { sessionId });
    }
    finalizeCallUI("Call ended cleanly.");
  };

  window.addEventListener("beforeunload", () => {
    if (localStream) localStream.getTracks().forEach((t) => t.stop());
    closePeerConnection();
    stopWaveformLoop();
    if (socket) socket.disconnect();
  });

  document.addEventListener("DOMContentLoaded", async () => {
    const params = new URLSearchParams(window.location.search);
    sessionId = params.get("sessionId");

    if (!sessionId) {
      alert("No session selected. Please join a matched call from your dashboard.");
      window.location.replace("dashboard.html");
      return;
    }

    // Ensure auth.js has verified the user before authorizing the room
    const user = window.currentUser || (await window.checkCurrentUser());
    if (!user) {
      window.location.replace("login.html");
      return;
    }

    try {
      const data = await window.apiFetch(`/sessions/${sessionId}/authorize`);
      sessionData = data.session;
      hydrateSessionUI(sessionData);

      await Promise.all([requestMicrophone(), loadSocketIoClient()]);
      startWaveformLoop();
      connectSignaling();
    } catch (err) {
      setConnectionStatus("error", "Could not open room");
      showBanner(err.message || "Authorization failed.", "error");
    }
  });
})();
