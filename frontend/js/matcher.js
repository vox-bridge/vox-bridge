function zoneId(value) { const m = String(value || "").match(/([A-Za-z_]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?)/); return m?.[1] || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; }
function zonedIso(wallTime, zone) {
  const [date, time] = wallTime.split("T"); const [y, mo, d] = date.split("-").map(Number); const [h, mi] = time.split(":").map(Number);
  const target = Date.UTC(y, mo - 1, d, h, mi); let candidate = target;
  for (let i = 0; i < 3; i++) { const parts = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(candidate)); const val = Object.fromEntries(parts.map(p => [p.type, p.value])); const represented = Date.UTC(+val.year, +val.month - 1, +val.day, +val.hour, +val.minute); candidate += target - represented; }
  return new Date(candidate).toISOString();
}
function makeSlotChoices(select, timezone) {
  if (!select) return;
  const zone = zoneId(timezone); const fmt = new Intl.DateTimeFormat(undefined, { timeZone: zone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const now = new Date(); const earliest = new Date(Math.ceil((now.getTime() + 15 * 60_000) / (30 * 60_000)) * 30 * 60_000); const options = [];
  for (let day = 0; day < 8; day++) for (let mins = 6 * 60; mins <= 22 * 60; mins += 30) {
    const date = new Date(now.getTime() + day * 86400_000); const parts = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date); const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
    const wall = `${p.year}-${p.month}-${p.day}T${String(Math.floor(mins / 60)).padStart(2,"0")}:${String(mins % 60).padStart(2,"0")}`; const iso = zonedIso(wall, zone); const instant = new Date(iso);
    if (instant >= earliest && instant.getUTCMinutes() % 30 === 0) options.push({ iso, label: fmt.format(instant) });
  }
  const first = options[0]; select.replaceChildren();
  if (first) { const nowOption = new Option(`Now — ${first.label}`, first.iso); nowOption.dataset.label = first.label; select.add(nowOption); }
  options.forEach((o, i) => { const option = new Option(o.label, o.iso); option.dataset.label = o.label; select.add(option); });
}

window.handleMatcherSubmit = async function (e, prefix) {
  e.preventDefault();

  if (!window.currentUser) {
    alert("Please log in first before booking a speaking slot.");
    return;
  }

  const form = e.target;
  const p = prefix || (form?.querySelector("[id^='dash']") ? "dash" : "modal");

  const mode = document.getElementById(`${p}ModeInput`)?.value || "exchange";
  const knownLang = document.getElementById(`${p}KnownLang`)?.value || "English";
  const targetLang =
    mode === "peer"
      ? document.getElementById(`${p}SingleLang`)?.value || "German (Deutsch)"
      : document.getElementById(`${p}TargetLang`)?.value || "German (Deutsch)";
  const timezone = document.getElementById(`${p}Timezone`)?.value || "Europe/Berlin (CET)";
  const slotControl = document.getElementById(`${p}Slot`);
  const slotStartAt = slotControl?.value || "";
  const slot = slotControl?.selectedOptions?.[0]?.dataset.label || slotControl?.selectedOptions?.[0]?.textContent || "15:00";
  const targetLevel = document.getElementById(`${p}TargetLevel`)?.value || window.currentUser.targetLevel || "B1";
  const allowHigherLevel = Boolean(document.getElementById(`${p}AllowHigher`)?.checked ?? window.currentUser.allowHigherLevel);
  const allowLowerLevel = Boolean(document.getElementById(`${p}AllowLower`)?.checked ?? window.currentUser.allowLowerLevel);

  try {
    const result = await window.apiFetch("/slots", {
      method: "POST",
      body: JSON.stringify({
        mode,
        knownLanguage: knownLang,
        targetLanguage: targetLang,
        timezone,
        slot,
        slotStartAt,
        targetLevel, allowHigherLevel, allowLowerLevel,
      }),
    });

    if (typeof window.closeMatcherModal === "function") {
      window.closeMatcherModal();
    }

    if (result.matched) {
      alert(`Match found with ${result.partner.name}! Room #${result.session.roomCode} is ready.`);
      window.location.href = `room.html?sessionId=${result.session._id}`;
    } else {
      alert("Slot saved! You'll see your match on the dashboard as soon as a partner books the same time.");
      if (window.location.pathname.endsWith("dashboard.html")) {
        await window.loadDashboardMatches();
      } else {
        window.location.href = "dashboard.html";
      }
    }
  } catch (err) {
    alert(err.message);
  }
};

window.loadDashboardMatches = async function () {
  const readyCardContainer = document.getElementById("readyToJoinList");
  const matchCountBadge = document.getElementById("readyMatchCount");
  if (!readyCardContainer || !window.currentUser) return;

  try {
    const [{ sessions }, { slots }] = await Promise.all([
      window.apiFetch("/sessions/upcoming"),
      window.apiFetch("/slots/my"),
    ]);
    const profileData = await window.apiFetch("/profile").catch(() => null);
    if (profileData?.user) {
      const u = profileData.user;
      const level = document.getElementById("dashTargetLevel"); if (level && !level.dataset.userEdited) level.value = u.targetLevel || "B1";
      const higher = document.getElementById("dashAllowHigher"); if (higher && !higher.dataset.userEdited) higher.checked = u.allowHigherLevel === true;
      const lower = document.getElementById("dashAllowLower"); if (lower && !lower.dataset.userEdited) lower.checked = u.allowLowerLevel === true;
    }
    window.latestUpcomingSessionId = sessions[0]?.id || null;

    if (matchCountBadge) {
      matchCountBadge.innerText = `${sessions.length} Match${sessions.length === 1 ? "" : "es"} Ready`;
    }

    const sessionCards = sessions
      .map(
        (s) => `
        <div class="bg-surface-container border border-theme rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover-card">
          <div>
            <div class="font-semibold text-on-surface text-sm">${s.partnerName} (${s.targetLanguage})</div>
      <div class="text-xs text-on-surface-variant">${s.mode} • ${s.levelSummary || "B1 ↔ B1"} • ${s.slotLabel} • Room #${s.roomCode}</div>
          </div>
          <a href="room.html?sessionId=${s.id}" class="px-4 py-2 rounded-lg bg-primary-container hover:bg-secondary-container text-white text-xs font-semibold text-center cursor-pointer hover-btn">
            Join Call →
          </a>
        </div>`
      )
      .join("");

    const openSlotCards = slots
      .map(
        (sl) => `
        <div class="bg-surface-container border border-theme rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div class="font-semibold text-on-surface text-sm">Waiting for Partner — ${sl.targetLanguage}</div>
            <div class="text-xs text-on-surface-variant">${sl.mode === "peer" ? "Same-Language Duo" : "Tandem Exchange"} • ${sl.targetLevel || "B1"}${sl.allowHigherLevel ? " • +Higher" : ""}${sl.allowLowerLevel ? " • +Lower" : ""} • ${sl.slotLabel} (${sl.timezone})</div>
          </div>
          <button onclick="window.cancelOpenSlot('${sl._id}')" class="px-3 py-1.5 rounded-lg bg-surface-container-high text-on-surface-variant hover:text-error text-xs font-semibold cursor-pointer">
            Cancel Slot
          </button>
        </div>`
      )
      .join("");

    readyCardContainer.innerHTML =
      sessionCards + openSlotCards ||
      `<p class="text-xs text-on-surface-variant py-2">No upcoming sessions yet. Book a time slot on the left to match with a speaking partner.</p>`;
  } catch (err) {
    console.error("Dashboard hydration error:", err);
  }
};

window.cancelOpenSlot = async function (slotId) {
  await window.apiFetch(`/slots/${slotId}`, { method: "DELETE" });
  await window.loadDashboardMatches();
};

window.joinLatestActiveCall = async function () {
  if (window.latestUpcomingSessionId) {
    window.location.href = `room.html?sessionId=${window.latestUpcomingSessionId}`;
    return;
  }
  try {
    const { sessions } = await window.apiFetch("/sessions/upcoming");
    if (sessions && sessions.length > 0) {
      window.location.href = `room.html?sessionId=${sessions[0].id}`;
    } else {
      alert("No matched calls yet. Book a speaking slot first to pair with a partner.");
    }
  } catch (err) {
    alert(err.message || "Could not load your active sessions.");
  }
};

document.addEventListener("DOMContentLoaded", async () => {
  if (window.location.pathname.endsWith("dashboard.html")) {
    await window.checkCurrentUser();
    await window.loadDashboardMatches();
    const timezone = document.getElementById("dashTimezone"); const slot = document.getElementById("dashSlot");
    makeSlotChoices(slot, timezone?.value || window.currentUser?.timezone);
    timezone?.addEventListener("change", () => makeSlotChoices(slot, timezone.value));
  }
});
