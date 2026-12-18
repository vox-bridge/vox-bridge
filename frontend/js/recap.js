(function () {
  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function csvCell(value) {
    const str = String(value ?? "").replace(/\r?\n/g, " ");
    return `"${str.replace(/"/g, '""')}"`;
  }

  function formatDurationShort(seconds = 0) {
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    if (total < 60) return `${total}s`;
    const mins = Math.floor(total / 60);
    const secs = total % 60;
    return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  }

  function formatDate(dateVal) {
    if (!dateVal) return "";
    const d = new Date(dateVal);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }

  async function fetchRecapData(sessionId) {
    const id = sessionId || window.currentRecapSessionId;
    if (!id) {
      throw new Error("No session recap selected.");
    }
    const { recap } = await window.apiFetch(`/sessions/${id}/recap`);
    return recap;
  }

  function buildCsvContent(recap) {
    const lines = [
      ["VoxBridge Session Recap", recap.roomCode].map(csvCell).join(","),
      ["Target Language", recap.targetLanguage].map(csvCell).join(","),
      ["Level", recap.levelSummary || ""].map(csvCell).join(","),
      ["Round 1 Topic", recap.round1Topic || ""].map(csvCell).join(","),
      ["Round 2 Topic", recap.round2Topic || ""].map(csvCell).join(","),
      ["Mode", recap.mode].map(csvCell).join(","),
      ["Partner", recap.partnerName].map(csvCell).join(","),
      ["Slot", recap.slotLabel].map(csvCell).join(","),
      ["Duration", formatDurationShort(recap.durationSeconds)].map(csvCell).join(","),
      ["Summary", recap.recapSummary || "No summary generated."].map(csvCell).join(","),
      "",
      ["Private AI Whisper Cues"].map(csvCell).join(","),
      ["Category", "Original Context", "Suggested Phrase", "Notes"].map(csvCell).join(","),
    ];

    if ((recap.aiCues || []).length > 0) {
      recap.aiCues.forEach((cue) => {
        lines.push(
          [cue.category || "Phrase Hint", cue.original || "", cue.improved || "", cue.notes || ""]
            .map(csvCell)
            .join(",")
        );
      });
    } else {
      lines.push(["No cues saved", "", "", ""].map(csvCell).join(","));
    }

    lines.push("");
    lines.push(["Transcript"].map(csvCell).join(","));
    lines.push(["Round", "Speaker", "Utterance"].map(csvCell).join(","));

    if ((recap.transcript || []).length > 0) {
      recap.transcript.forEach((t) => {
        lines.push([`Round ${t.round || 1}`, t.speaker || "Speaker", t.text || ""].map(csvCell).join(","));
      });
    } else {
      lines.push(["No transcript captured", ""].map(csvCell).join(","));
    }

    // UTF-8 BOM ensures Excel renders German/French/Spanish/Japanese characters properly
    return "\uFEFF" + lines.join("\r\n");
  }

  function buildPrintableReportHtml(recap) {
    const cueRows =
      (recap.aiCues || []).length > 0
        ? recap.aiCues
            .map(
              (c) => `
              <tr>
                <td><span class="pill">${escapeHtml(c.category || "Phrase Hint")}</span></td>
                <td>${escapeHtml(c.original || "—")}</td>
                <td><strong>${escapeHtml(c.improved || "")}</strong></td>
                <td>${escapeHtml(c.notes || "")}</td>
              </tr>`
            )
            .join("")
        : `<tr><td colspan="4" class="empty">No private AI whisper cues were saved during this call.</td></tr>`;

    const transcriptRows =
      (recap.transcript || []).length > 0
        ? recap.transcript
            .map(
              (t) => `
              <div class="line">
                <span class="speaker">Round ${escapeHtml(t.round || 1)} · ${escapeHtml(t.speaker || "Speaker")}:</span>
                <span>${escapeHtml(t.text || "")}</span>
              </div>`
            )
            .join("")
        : `<p class="empty">No transcript lines were captured during this session.</p>`;

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>VoxBridge Recap — ${escapeHtml(recap.roomCode)}</title>
  <style>
    * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    @page { margin: 14mm; }
    * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    @page { margin: 14mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 36px; line-height: 1.5; }
    h1 { margin: 0 0 4px; font-size: 24px; }
    .meta { color: #475569; font-size: 13px; margin-bottom: 24px; }
    .brand { color: #2563eb; font-weight: 800; font-size: 13px; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 6px; }
    .card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px 18px; margin-bottom: 22px; }
    h2 { font-size: 15px; margin: 22px 0 10px; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { text-align: left; padding: 9px 10px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
    th { background: #f1f5f9; font-weight: 700; color: #334155; }
    .pill { display: inline-block; padding: 2px 8px; border-radius: 999px; background: #dbeafe; color: #1d4ed8; font-size: 11px; font-weight: 600; white-space: nowrap; }
    .line { font-size: 12px; padding: 5px 0; border-bottom: 1px dashed #e2e8f0; }
    .speaker { font-weight: 700; margin-right: 6px; color: #1e293b; }
    .empty { color: #64748b; font-style: italic; font-size: 12px; }
    @media print { body { margin: 18px; } }
  </style>
</head>
<body>
  <div class="brand">VoxBridge Session Recap</div>
  <h1>${escapeHtml(recap.targetLanguage)} — ${escapeHtml(recap.mode)}</h1>
  <div class="meta">Level: ${escapeHtml(recap.levelSummary || "—")} • Round 1: ${escapeHtml(recap.round1Topic || "—")} • Round 2: ${escapeHtml(recap.round2Topic || "—")}</div>
  <div class="meta">
    Room #${escapeHtml(recap.roomCode)} &bull; Partner: ${escapeHtml(recap.partnerName)} &bull;
    Duration: ${escapeHtml(formatDurationShort(recap.durationSeconds))} &bull;
    ${escapeHtml(formatDate(recap.endedAt) || recap.slotLabel)}
  </div>

  <div class="card">
    <strong>Coach Summary:</strong>
    <p style="margin: 6px 0 0; font-size: 13px;">${escapeHtml(
      recap.recapSummary || "Keep practicing regularly to build speaking confidence!"
    )}</p>
  </div>

  <h2>Private AI Whisper Cues (${(recap.aiCues || []).length})</h2>
  <table>
    <thead>
      <tr>
        <th style="width: 120px;">Type</th>
        <th style="width: 24%;">Context</th>
        <th style="width: 30%;">Suggested Phrase</th>
        <th>Notes</th>
      </tr>
    </thead>
    <tbody>${cueRows}</tbody>
  </table>

  <h2>Transcript Notes (${(recap.transcript || []).length})</h2>
  ${transcriptRows}
</body>
</html>`;
  }

  window.downloadSessionCSV = async function (sessionId) {
    try {
      const recap = await fetchRecapData(sessionId);
      const csv = buildCsvContent(recap);
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `VoxBridge_${recap.roomCode || "Recap"}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(err.message || "Could not export CSV recap.");
    }
  };

  window.downloadSessionPDF = async function (sessionId) {
    try {
      const recap = await fetchRecapData(sessionId);
      const html = buildPrintableReportHtml(recap);

      // Try popup print view first; fall back to hidden iframe if popups are blocked
      const win = window.open("", "_blank", "width=900,height=720");
      if (win) {
        win.document.open();
        win.document.write(html);
        win.document.close();
        win.focus();
        setTimeout(() => win.print(), 250);
        return;
      }

      const iframe = document.createElement("iframe");
      iframe.style.position = "fixed";
      iframe.style.right = "0";
      iframe.style.bottom = "0";
      iframe.style.width = "0";
      iframe.style.height = "0";
      iframe.style.border = "0";
      document.body.appendChild(iframe);
      iframe.contentDocument.open();
      iframe.contentDocument.write(html);
      iframe.contentDocument.close();
      setTimeout(() => {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
        setTimeout(() => document.body.removeChild(iframe), 1000);
      }, 250);
    } catch (err) {
      alert(err.message || "Could not export PDF recap.");
    }
  };

  window.loadDashboardRecaps = async function () {
    const listEl = document.getElementById("recentRecapsList");
    if (!listEl) return;

    try {
      const { recaps = [], stats = {} } = await window.apiFetch("/sessions/recaps");

      const minsEl = document.getElementById("statMinutes");
      const sessionsEl = document.getElementById("statSessions");
      const cuesEl = document.getElementById("statCues");

      if (minsEl) minsEl.textContent = `${stats.totalMinutes || 0}m`;
      if (sessionsEl) {
        const count = stats.totalSessions || 0;
        sessionsEl.textContent = count === 1 ? "1 Call" : `${count} Calls`;
      }
      if (cuesEl) cuesEl.textContent = String(stats.totalCues || 0);

      if (recaps.length === 0) {
        listEl.innerHTML = `
          <div class="bg-surface-container-low border border-dashed border-theme rounded-xl p-6 text-center text-xs text-on-surface-variant">
            No completed calls yet. Finish a live speaking call to unlock real summaries and .CSV / .PDF exports.
          </div>`;
        return;
      }

      listEl.innerHTML = recaps
        .map((r) => {
          const safeId = escapeHtml(r.id);
          const dateLabel = formatDate(r.endedAt);
          return `
            <div class="bg-surface-container-low border border-theme rounded-xl p-4 space-y-2.5 hover-card">
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div class="font-semibold text-on-surface text-sm">
                    ${escapeHtml(r.targetLanguage)} with ${escapeHtml(r.partnerName)}
                    <span class="text-xs font-normal text-on-surface-variant">(${escapeHtml(r.mode)})</span>
                  </div>
                  <div class="text-xs text-on-surface-variant mt-0.5">
                    ${escapeHtml(formatDurationShort(r.durationSeconds))} &bull;
                    ${r.cueCount} ${r.cueCount === 1 ? "cue" : "cues"} saved &bull;
                    #${escapeHtml(r.roomCode)}${dateLabel ? ` &bull; ${escapeHtml(dateLabel)}` : ""}
                  </div>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                  <button type="button" data-export-csv="${safeId}" class="px-3.5 py-2 rounded-xl bg-surface-container border border-theme hover:bg-surface-container-high text-on-surface text-xs font-semibold cursor-pointer hover-btn">
                    .CSV
                  </button>
                  <button type="button" data-export-pdf="${safeId}" class="px-3.5 py-2 rounded-xl bg-primary-container hover:bg-secondary-container text-white text-xs font-semibold cursor-pointer hover-btn">
                    .PDF
                  </button>
                </div>
              </div>
              ${
                r.recapSummary
                  ? `<p class="text-xs text-on-surface-variant border-t border-theme pt-2.5 leading-relaxed">${escapeHtml(r.recapSummary)}</p>`
                  : ""
              }
            </div>`;
        })
        .join("");

      listEl.querySelectorAll("[data-export-csv]").forEach((btn) => {
        btn.addEventListener("click", () => window.downloadSessionCSV(btn.dataset.exportCsv));
      });
      listEl.querySelectorAll("[data-export-pdf]").forEach((btn) => {
        btn.addEventListener("click", () => window.downloadSessionPDF(btn.dataset.exportPdf));
      });
    } catch (err) {
      listEl.innerHTML = `
        <div class="bg-red-500/10 border border-red-500/30 rounded-xl p-4 text-xs text-red-500">
          ${escapeHtml(err.message || "Failed to load call recaps.")}
        </div>`;
    }
  };

  document.addEventListener("DOMContentLoaded", async () => {
    if (!document.getElementById("recentRecapsList")) return;
    const user = window.currentUser || (await window.checkCurrentUser());
    if (!user) return;
    await window.loadDashboardRecaps();
  });
})();
