const PANEL_ID = "gpt-export-panel-root";

function injectPanel() {
  if (document.getElementById(PANEL_ID)) return;

  const host = document.createElement("div");
  host.id = PANEL_ID;
  host.style.cssText = "position:fixed;bottom:20px;right:20px;z-index:999999;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";
  document.body.appendChild(host);

  const shadow = host.attachShadow({ mode: "open" });

  shadow.innerHTML = `
<style>
  *{margin:0;padding:0;box-sizing:border-box;}

  .fab{
    width:48px;height:48px;border-radius:50%;
    background:#10a37f;border:none;color:#fff;
    font-size:20px;cursor:pointer;
    display:flex;align-items:center;justify-content:center;
    box-shadow:0 4px 20px rgba(0,0,0,0.5);
    transition:background 0.15s,transform 0.15s;
  }
  .fab:hover{background:#0e8c6b;transform:scale(1.05);}

  .panel{
    display:none;width:360px;
    background:#0d0d0d;border:1px solid #2a2a2a;
    border-radius:12px;box-shadow:0 8px 40px rgba(0,0,0,0.6);
    overflow:hidden;color:#e0e0e0;font-size:13px;
    max-height:90vh;overflow-y:auto;
  }
  .panel.open{display:block;}

  .panel-header{
    display:flex;justify-content:space-between;align-items:center;
    padding:14px 16px;background:#111;
    border-bottom:1px solid #222;
    position:sticky;top:0;z-index:1;
  }
  .panel-title{font-size:14px;font-weight:700;color:#fff;}
  .panel-close{background:none;border:none;color:#666;font-size:18px;cursor:pointer;padding:0 4px;line-height:1;}
  .panel-close:hover{color:#aaa;}

  .panel-body{padding:16px;display:flex;flex-direction:column;gap:12px;}

  /* stats strip */
  .stats-strip{
    background:#111;border-radius:8px;
    padding:10px 12px;display:flex;flex-direction:column;gap:6px;
  }
  .stats-strip-row{display:flex;justify-content:space-between;align-items:center;}
  .stats-number{font-size:20px;font-weight:700;color:#fff;font-variant-numeric:tabular-nums;}
  .stats-label{font-size:11px;color:#666;text-transform:uppercase;letter-spacing:0.4px;}
  .stats-sub{font-size:11px;color:#555;}
  .stats-badge{
    font-size:11px;font-weight:600;padding:2px 8px;border-radius:10px;
    background:#10a37f22;color:#10a37f;
  }
  .stats-pills{display:flex;gap:6px;flex-wrap:wrap;}
  .pill{font-size:11px;font-weight:600;padding:2px 8px;border-radius:10px;}
  .pill-green{background:#10a37f22;color:#10a37f;}
  .pill-amber{background:#f59e0b22;color:#f59e0b;}
  .pill-blue{background:#3b82f622;color:#3b82f6;}

  /* buttons */
  .btn-primary{
    width:100%;padding:10px 16px;border:none;border-radius:8px;
    background:#10a37f;color:#fff;font-size:14px;font-weight:600;
    cursor:pointer;transition:background 0.15s;
  }
  .btn-primary:hover{background:#0e8c6b;}
  .btn-primary:disabled{background:#1a1a1a;color:#555;cursor:not-allowed;}

  .btn-secondary{
    width:100%;padding:8px 16px;border:1px solid #333;border-radius:8px;
    background:transparent;color:#aaa;font-size:13px;font-weight:500;
    cursor:pointer;transition:all 0.15s;
  }
  .btn-secondary:hover{background:#1a1a1a;color:#fff;border-color:#555;}
  .btn-secondary:disabled{opacity:0.4;cursor:not-allowed;}

  .btn-row{display:flex;gap:8px;}
  .btn-row .btn-secondary{flex:1;}

  .link-btn{
    background:none;border:none;color:#555;font-size:11px;
    cursor:pointer;text-decoration:underline;padding:0;
    text-align:center;width:100%;
  }
  .link-btn:hover{color:#ef4444;}

  /* progress */
  .progress-bar-wrap{width:100%;height:6px;background:#1a1a1a;border-radius:3px;overflow:hidden;}
  .progress-bar-fill{height:100%;background:#10a37f;border-radius:3px;transition:width 0.4s ease;width:0%;}

  @keyframes scanning{
    0%{transform:translateX(-100%);}
    100%{transform:translateX(400%);}
  }
  .progress-bar-fill.indeterminate{
    width:25% !important;
    transition:none;
    animation:scanning 1.4s ease-in-out infinite;
  }

  .prog-row{display:flex;justify-content:space-between;align-items:center;margin-top:8px;}
  .prog-count{font-size:13px;font-weight:600;color:#ccc;}
  .prog-pct{font-size:13px;color:#666;}

  .stat-blocks{display:flex;justify-content:space-between;}
  .stat-block{display:flex;flex-direction:column;align-items:center;gap:2px;}
  .stat-block-label{font-size:10px;text-transform:uppercase;letter-spacing:0.5px;color:#555;}
  .stat-block-value{font-size:13px;font-weight:600;color:#ccc;font-variant-numeric:tabular-nums;}

  .current-item{
    font-size:12px;color:#10a37f;
    white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
    min-height:18px;
  }
  .status-text{font-size:11px;color:#666;}

  /* error */
  .error-box{
    font-size:12px;color:#ef4444;background:#1c1010;
    padding:10px 12px;border-radius:6px;border-left:3px solid #ef4444;
  }

  /* done */
  .done-card{
    text-align:center;padding:14px 12px;background:#0f1f1a;
    border-radius:8px;border:1px solid rgba(16,163,127,0.2);
  }
  .done-icon{font-size:26px;color:#10a37f;}
  .done-title{font-size:15px;font-weight:700;color:#10a37f;margin-top:4px;}
  .done-summary{font-size:11px;color:#888;margin-top:6px;line-height:1.6;}

  /* pause/stop controls */
  .ctrl-row{display:flex;gap:8px;margin-top:4px;}
  .btn-pause{
    flex:1;padding:7px 12px;border:1px solid #444;border-radius:8px;
    background:transparent;color:#ccc;font-size:12px;font-weight:600;
    cursor:pointer;transition:all 0.15s;
  }
  .btn-pause:hover{background:#222;border-color:#666;}
  .btn-pause.paused{background:#10a37f22;border-color:#10a37f88;color:#10a37f;}
  .btn-stop{
    flex:1;padding:7px 12px;border:1px solid #ef444433;border-radius:8px;
    background:transparent;color:#ef4444aa;font-size:12px;font-weight:600;
    cursor:pointer;transition:all 0.15s;
  }
  .btn-stop:hover{background:#1c1010;border-color:#ef4444;color:#ef4444;}

  /* log */
  .log-box{
    max-height:130px;overflow-y:auto;background:#111;
    border-radius:6px;padding:8px;font-family:monospace;
    font-size:10px;color:#666;line-height:1.5;
  }
  .log-box div{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
  .log-err{color:#ef4444 !important;}
  .log-warn{color:#f59e0b !important;}

  .hidden{display:none !important;}
  .divider{height:1px;background:#1a1a1a;}
</style>

<button class="fab" id="fab" title="ChatGPT Export">&#8595;</button>

<div class="panel" id="panel">
  <div class="panel-header">
    <span class="panel-title">ChatGPT Export</span>
    <button class="panel-close" id="panel-close">&times;</button>
  </div>

  <div class="panel-body">

    <!-- IDLE -->
    <div id="idle-section">
      <div class="stats-strip" id="stats-strip">
        <div class="stats-strip-row">
          <div>
            <div class="stats-number" id="stats-tracked">—</div>
            <div class="stats-label">conversations tracked</div>
          </div>
        </div>
        <div class="stats-pills">
          <span class="pill pill-green" id="pill-exported" style="display:none"></span>
          <span class="pill pill-amber" id="pill-pending" style="display:none"></span>
        </div>
        <div class="stats-sub" id="stats-last-export">Loading…</div>
      </div>

      <div style="height:10px"></div>
      <button class="btn-primary" id="export-pending-btn" style="display:none">Export Pending (<span id="pending-count">0</span>)</button>
      <div style="height:6px" id="pending-spacer" style="display:none"></div>
      <button class="btn-primary" id="export-new-btn">Scan &amp; Export New</button>
      <div style="height:6px"></div>
      <div class="btn-row">
        <button class="btn-secondary" id="export-all-btn">Re-Export All</button>
        <button class="btn-secondary" id="reset-db-btn" style="color:#ef444488;border-color:#ef444422;">Reset Tracking</button>
      </div>

      <div class="divider" style="margin-top:4px"></div>
      <p style="font-size:11px;color:#444;text-align:center;margin-top:4px;">
        Files are written directly to a folder you choose — no ZIP needed.
      </p>
    </div>

    <!-- PROGRESS -->
    <div id="status-section" class="hidden">
      <div class="progress-bar-wrap">
        <div class="progress-bar-fill" id="progress-bar"></div>
      </div>
      <div class="prog-row">
        <span class="prog-count" id="progress-count">0 / 0</span>
        <span class="prog-pct" id="progress-percent">0%</span>
      </div>
      <div class="current-item" id="current-item" style="margin:6px 0;"></div>
      <div class="stat-blocks">
        <div class="stat-block">
          <span class="stat-block-label">Elapsed</span>
          <span class="stat-block-value" id="elapsed-time">0:00</span>
        </div>
        <div class="stat-block">
          <span class="stat-block-label">Remaining</span>
          <span class="stat-block-value" id="eta-time">calculating…</span>
        </div>
        <div class="stat-block">
          <span class="stat-block-label">Files</span>
          <span class="stat-block-value" id="file-count">0</span>
        </div>
      </div>
      <p class="status-text" id="status-text" style="margin-top:6px;">Preparing…</p>
      <div class="ctrl-row">
        <button class="btn-pause" id="pause-btn">&#9646;&#9646; Pause</button>
        <button class="btn-stop" id="stop-btn">&#9632; Stop</button>
      </div>
    </div>

    <!-- ERROR -->
    <div id="error-section" class="hidden">
      <div class="error-box" id="error-text"></div>
      <div style="height:8px"></div>
      <button class="btn-primary" id="retry-btn">Try Again</button>
    </div>

    <!-- DONE -->
    <div id="done-section" class="hidden">
      <div class="done-card">
        <div class="done-icon">&#10003;</div>
        <p class="done-title">Export complete</p>
        <p class="done-summary" id="done-summary"></p>
      </div>
      <div style="height:8px"></div>
      <button class="btn-primary" id="again-btn">Scan &amp; Export New</button>
    </div>

    <!-- LOG -->
    <div class="log-box" id="log-box"></div>

  </div>
</div>
`;

  const $ = id => shadow.getElementById(id);

  const fab          = $("fab");
  const panel        = $("panel");
  const panelClose   = $("panel-close");
  const exportNewBtn = $("export-new-btn");
  const exportAllBtn = $("export-all-btn");
  const resetDbBtn   = $("reset-db-btn");
  const retryBtn     = $("retry-btn");
  const againBtn     = $("again-btn");
  const pauseBtn     = $("pause-btn");
  const stopBtn      = $("stop-btn");
  const idleSection  = $("idle-section");
  const statusSection= $("status-section");
  const errorSection = $("error-section");
  const doneSection  = $("done-section");
  const progressBar  = $("progress-bar");
  const progressCount= $("progress-count");
  const progressPct  = $("progress-percent");
  const currentItem  = $("current-item");
  const elapsedEl    = $("elapsed-time");
  const etaEl        = $("eta-time");
  const fileCountEl  = $("file-count");
  const statusText   = $("status-text");
  const errorText    = $("error-text");
  const doneSummary  = $("done-summary");
  const logBox       = $("log-box");
  const statsTracked    = $("stats-tracked");
  const statsLastExport = $("stats-last-export");
  const pillExported    = $("pill-exported");
  const pillPending     = $("pill-pending");
  const exportPendingBtn = $("export-pending-btn");
  const pendingCountEl  = $("pending-count");

  let elapsedInterval = null;
  let exportStartedAt = null;

  // --- Helpers ---

  function formatDuration(ms) {
    const s = Math.floor(ms / 1000);
    if (s < 60) return `0:${String(s).padStart(2,"0")}`;
    const m = Math.floor(s / 60), sec = s % 60;
    if (m < 60) return `${m}:${String(sec).padStart(2,"0")}`;
    return `${Math.floor(m/60)}:${String(m%60).padStart(2,"0")}:${String(sec).padStart(2,"0")}`;
  }

  function computeEta(current, total) {
    if (!exportStartedAt || current < 1) return "calculating…";
    const elapsed = Date.now() - exportStartedAt;
    const remaining = (elapsed / current) * (total - current);
    return remaining < 1000 ? "almost done" : `~${formatDuration(remaining)}`;
  }

  function startElapsed() {
    exportStartedAt = Date.now();
    clearInterval(elapsedInterval);
    elapsedInterval = setInterval(() => {
      elapsedEl.textContent = formatDuration(Date.now() - exportStartedAt);
    }, 1000);
  }

  function stopElapsed() { clearInterval(elapsedInterval); }

  function showSection(name) {
    idleSection.classList.toggle("hidden", name !== "idle");
    statusSection.classList.toggle("hidden", name !== "status");
    errorSection.classList.toggle("hidden", name !== "error");
    doneSection.classList.toggle("hidden", name !== "done");
  }

  function panelLog(text, level = "info") {
    const div = document.createElement("div");
    if (level === "error") div.className = "log-err";
    else if (level === "warn") div.className = "log-warn";
    const time = new Date().toTimeString().slice(0, 8);
    div.textContent = `[${time}] ${text}`;
    logBox.appendChild(div);
    logBox.scrollTop = logBox.scrollHeight;
    if (logBox.children.length > 300) logBox.removeChild(logBox.firstChild);
  }

  async function refreshStats() {
    const dbModule = window.__gptExportDB;
    if (!dbModule) return;
    try {
      const { total, exported, pending, lastExportAt } = await dbModule.getStats();
      statsTracked.textContent = total.toLocaleString();

      if (total > 0) {
        pillExported.textContent = `${exported.toLocaleString()} exported`;
        pillExported.style.display = "";
        if (pending > 0) {
          pillPending.textContent = `${pending.toLocaleString()} pending`;
          pillPending.style.display = "";
          exportPendingBtn.style.display = "";
          pendingCountEl.textContent = pending.toLocaleString();
        } else {
          pillPending.style.display = "none";
          exportPendingBtn.style.display = "none";
        }
      } else {
        pillExported.style.display = "none";
        pillPending.style.display = "none";
        exportPendingBtn.style.display = "none";
      }

      statsLastExport.textContent = lastExportAt
        ? `Last export: ${new Date(lastExportAt).toLocaleString()}`
        : total > 0 ? "Conversations scanned — not yet exported" : "No data yet — run a scan first";
    } catch {
      statsLastExport.textContent = "Could not load stats";
    }
  }

  // --- Folder picker + start ---

  async function startExport(mode) {
    if (!window.showDirectoryPicker) {
      errorText.textContent = "Your browser does not support the File System Access API. Use Chrome 86+.";
      showSection("error");
      return;
    }

    let dirHandle;
    try {
      dirHandle = await window.showDirectoryPicker({ mode: "readwrite", startIn: "documents" });
    } catch (e) {
      if (e.name !== "AbortError") {
        panelLog("Folder picker failed: " + e.message, "error");
      }
      return;
    }

    isPaused = false;
    pauseBtn.classList.remove("paused");
    pauseBtn.innerHTML = "&#9646;&#9646; Pause";
    pauseBtn.disabled = false;
    stopBtn.disabled = false;

    showSection("status");
    panel.classList.add("open");
    fab.classList.add("hidden");
    progressBar.style.width = "0%";
    progressCount.textContent = "—";
    progressPct.textContent = "0%";
    currentItem.textContent = "Starting…";
    elapsedEl.textContent = "0:00";
    etaEl.textContent = "calculating…";
    fileCountEl.textContent = "0";
    statusText.textContent = "Starting…";
    logBox.innerHTML = "";
    panelLog(`Export started (mode: ${mode}, folder: ${dirHandle.name})`);

    if (typeof window.__gptExportStart === "function") {
      window.__gptExportStart({ dirHandle, mode });
    } else {
      panelLog("Export engine not loaded yet. Refresh the page.", "error");
      showSection("error");
      errorText.textContent = "Export engine not ready. Refresh chatgpt.com and try again.";
    }
  }

  // --- Reset DB ---

  async function resetDB() {
    const dbModule = window.__gptExportDB;
    if (!dbModule) return;
    if (!confirm("Reset all tracking data? This will cause all conversations to be re-exported on next run.")) return;
    await dbModule.clear();
    panelLog("Tracking database cleared", "warn");
    await refreshStats();
  }

  // --- Pause / Stop ---

  let isPaused = false;

  pauseBtn.addEventListener("click", () => {
    const ctrl = window.__gptExportCtrl;
    if (!ctrl) return;
    if (isPaused) {
      ctrl.resume();
      isPaused = false;
      pauseBtn.classList.remove("paused");
      pauseBtn.innerHTML = "&#9646;&#9646; Pause";
      panelLog("Resumed");
    } else {
      ctrl.pause();
      isPaused = true;
      pauseBtn.classList.add("paused");
      pauseBtn.innerHTML = "&#9654; Resume";
      panelLog("Paused — click Resume to continue", "warn");
    }
  });

  stopBtn.addEventListener("click", () => {
    const ctrl = window.__gptExportCtrl;
    if (!ctrl) return;
    if (!confirm("Stop the export? Progress so far has been saved and you can resume with 'Export Pending'.")) return;
    ctrl.stop();
    isPaused = false;
    // Immediately reflect stopped state in the UI
    pauseBtn.classList.remove("paused");
    pauseBtn.innerHTML = "&#9646;&#9646; Pause";
    pauseBtn.disabled = true;
    stopBtn.disabled = true;
    statusText.textContent = "Stopping — finishing current item…";
    currentItem.textContent = "Stopping…";
    panelLog("Stop requested — finishing current item then stopping", "warn");
  });

  // --- Events ---

  fab.addEventListener("click", () => {
    panel.classList.add("open");
    fab.classList.add("hidden");
    refreshStats();
  });

  panelClose.addEventListener("click", () => {
    panel.classList.remove("open");
    fab.classList.remove("hidden");
  });

  exportPendingBtn.addEventListener("click", () => startExport("from_db"));
  exportNewBtn.addEventListener("click", () => startExport("new"));
  againBtn.addEventListener("click", () => startExport("new"));
  exportAllBtn.addEventListener("click", () => startExport("all"));
  retryBtn.addEventListener("click", () => { showSection("idle"); refreshStats(); });
  resetDbBtn.addEventListener("click", resetDB);

  // --- Expose API to content.js ---

  window.__gptExportPanel = {
    showSection,
    panelLog,
    startElapsed,
    stopElapsed,
    refreshStats,
    openPanel() { panel.classList.add("open"); fab.classList.add("hidden"); },
    setProgress(pct) {
      progressBar.classList.remove("indeterminate");
      progressBar.style.width = `${pct}%`;
    },
    setIndeterminate() {
      progressBar.classList.add("indeterminate");
      progressBar.style.width = "25%";
    },
    setCount(t) { progressCount.textContent = t; },
    setPercent(t) { progressPct.textContent = t; },
    setCurrentItem(t) { currentItem.textContent = t; },
    setEta(t) { etaEl.textContent = t; },
    setFileCount(n) { fileCountEl.textContent = String(n); },
    setStatusText(t) { statusText.textContent = t; },
    setError(t) {
      stopElapsed();
      errorText.textContent = t;
      showSection("error");
    },
    setDone(summary) {
      stopElapsed();
      doneSummary.textContent = summary;
      showSection("done");
      refreshStats();
    },
    setExportRunning(running) {
      pauseBtn.disabled = false;
      stopBtn.disabled = false;
      if (!running) {
        isPaused = false;
        pauseBtn.classList.remove("paused");
        pauseBtn.innerHTML = "&#9646;&#9646; Pause";
      }
    },
    computeEta,
    formatDuration,
    get exportStartedAt() { return exportStartedAt; },
  };

  // Load stats on inject
  setTimeout(refreshStats, 500);

  panelLog("Panel ready — click 'Export New & Updated' to start");
}

if (document.body) {
  injectPanel();
} else {
  document.addEventListener("DOMContentLoaded", injectPanel);
}
