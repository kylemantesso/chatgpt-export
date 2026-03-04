const API_BASE = "https://chatgpt.com/backend-api";
const PAGE_SIZE = 100;
const CONVO_DELAY_MS = 1000;
const FILE_DELAY_MS = 600;
const LIST_PAGE_DELAY_MS = 200;
const MAX_RETRIES = 5;
const BASE_BACKOFF_MS = 2000;
const LOG_PREFIX = "[GPT-Export]";

let accessToken = null;
let isExporting = false;

// Pause / stop control — shared between content.js and the panel
const exportCtrl = {
  paused: false,
  stopped: false,
  pause()  { this.paused = true;  this.stopped = false; },
  resume() { this.paused = false; },
  stop()   { this.stopped = true; this.paused = false; },
  reset()  { this.paused = false; this.stopped = false; },
};

// Wait while paused; resolve false if stopped
async function checkPauseStop(label) {
  if (exportCtrl.stopped) return false;
  while (exportCtrl.paused) {
    await sleep(300);
    if (exportCtrl.stopped) return false;
  }
  return true;
}

window.__gptExportCtrl = exportCtrl;

function ui() { return window.__gptExportPanel; }
function db() { return window.__gptExportDB; }

function log(...args) {
  console.log(LOG_PREFIX, ...args);
  ui()?.panelLog(args.map(String).join(" "));
}
function logWarn(...args) {
  console.warn(LOG_PREFIX, ...args);
  ui()?.panelLog(args.map(String).join(" "), "warn");
}
function logError(...args) {
  console.error(LOG_PREFIX, ...args);
  ui()?.panelLog(args.map(String).join(" "), "error");
}

log("Content script loaded");

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
function jitter(base) { return base + Math.floor(Math.random() * base * 0.5); }

// --- Auth ---

async function getAccessToken() {
  log("Fetching access token...");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const res = await fetch("https://chatgpt.com/api/auth/session", {
      credentials: "include",
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`Session fetch failed: ${res.status}`);
    const data = await res.json();
    if (!data.accessToken) throw new Error("No access token in session — are you logged in to ChatGPT?");
    log("Access token obtained");
    return data.accessToken;
  } catch (err) {
    clearTimeout(timer);
    if (err.name === "AbortError") throw new Error("Session fetch timed out after 15 s — check your connection");
    throw err;
  }
}

function authHeaders() {
  return accessToken ? { "Authorization": `Bearer ${accessToken}` } : {};
}

// --- Fetch helpers ---

async function fetchWithRetry(url, opts = {}) {
  let lastErr;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(url, opts);
      if (res.ok) return res;

      if (res.status === 429 || res.status >= 500) {
        const retryAfter = res.headers.get("Retry-After");
        const waitMs = retryAfter
          ? parseInt(retryAfter, 10) * 1000
          : jitter(BASE_BACKOFF_MS * Math.pow(2, attempt));
        logWarn(`${res.status} — retrying in ${Math.round(waitMs / 1000)}s...`);
        await sleep(waitMs);
        lastErr = new Error(`HTTP ${res.status}`);
        continue;
      }

      if (res.status === 401 || res.status === 403) {
        log("Auth error, refreshing token...");
        accessToken = await getAccessToken();
        opts.headers = { ...opts.headers, ...authHeaders() };
        lastErr = new Error(`HTTP ${res.status}`);
        continue;
      }

      throw new Error(`HTTP ${res.status} for ${url.slice(0, 80)}`);
    } catch (err) {
      if (err.message?.startsWith("HTTP ")) throw err;
      lastErr = err;
      if (attempt < MAX_RETRIES - 1) await sleep(jitter(BASE_BACKOFF_MS * Math.pow(2, attempt)));
    }
  }
  throw lastErr;
}

async function apiFetch(path) {
  const res = await fetchWithRetry(`${API_BASE}${path}`, {
    credentials: "include",
    headers: authHeaders(),
  });
  return res.json();
}

async function apiFetchBinary(url) {
  try {
    const res = await fetchWithRetry(url, { credentials: "include", headers: authHeaders() });
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    return null;
  }
}

// --- File download (multiple fallbacks) ---

// Single-attempt fetches used by downloadFile — no retries, 10 s timeout.
const FILE_TIMEOUT_MS = 10_000;

function fileHeaders(method = "GET") {
  // Never include Content-Type on GET — some servers respond 422 to that.
  const h = { ...authHeaders() };
  if (method !== "GET") h["Content-Type"] = "application/json";
  return h;
}

async function rawBinaryFetch(label, url, method = "GET") {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FILE_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method,
      credentials: "include",
      headers: fileHeaders(method),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) { log(`  [${label}] HTTP ${res.status}`); return null; }
    const ct = res.headers.get("content-type") || "";
    // If the server returned JSON instead of binary, parse it and look for a URL
    if (ct.includes("application/json")) {
      const json = await res.json().catch(() => null);
      if (json) return { _isJson: true, data: json };
    }
    const buf = await res.arrayBuffer();
    if (buf.byteLength === 0) { log(`  [${label}] empty response`); return null; }
    return new Uint8Array(buf);
  } catch (err) {
    clearTimeout(timer);
    if (err.name !== "AbortError") log(`  [${label}] fetch error: ${err.message}`);
    return null;
  }
}

async function downloadFile(fileId, fallbackUrl) {
  // All attempts are single-shot — skip immediately on failure.

  // 1. GET /files/{id}/download — may return binary directly OR JSON with a signed URL
  const dlResult = await rawBinaryFetch("GET /download", `${API_BASE}/files/${fileId}/download`);
  if (dlResult) {
    if (dlResult instanceof Uint8Array) {
      log(`  ✓ ${fileId} via GET /download (binary)`);
      return dlResult;
    }
    if (dlResult._isJson) {
      const dlUrl = dlResult.data.download_url || dlResult.data.url;
      if (dlUrl) {
        const bytes = await rawBinaryFetch("cdn /download", dlUrl);
        if (bytes instanceof Uint8Array) { log(`  ✓ ${fileId} via /download → CDN`); return bytes; }
      }
      log(`  [GET /download] JSON keys: ${Object.keys(dlResult.data).join(", ")}`);
    }
  }

  // 2. GET /files/{id} — metadata endpoint, may expose a serving URL
  const metaResult = await rawBinaryFetch("GET /files", `${API_BASE}/files/${fileId}`);
  if (metaResult?._isJson) {
    const meta = metaResult.data;
    log(`  [GET /files] keys: ${Object.keys(meta).join(", ")}`);
    const dlUrl = meta.download_url || meta.url || meta.content_url || meta.serving_url || meta.file_url;
    if (dlUrl) {
      const bytes = await rawBinaryFetch("cdn /files", dlUrl);
      if (bytes instanceof Uint8Array) { log(`  ✓ ${fileId} via /files → CDN`); return bytes; }
    }
  }

  // 3. Fallback URL from conversation data (skip internal scheme URLs)
  if (fallbackUrl && !/^(sediment|file-service|blob):/.test(fallbackUrl)) {
    const bytes = await rawBinaryFetch("fallback", fallbackUrl);
    if (bytes instanceof Uint8Array) { log(`  ✓ ${fileId} via fallback URL`); return bytes; }
  }

  logWarn(`  ✗ ${fileId} — skipping`);
  return null;
}

// --- Conversation listing ---

async function fetchAllConversations(onProgress) {
  const items = [];
  let offset = 0;
  let total = null;

  while (true) {
    if (!await checkPauseStop()) return { items, total: total || items.length, stopped: true };

    const data = await apiFetch(`/conversations?offset=${offset}&limit=${PAGE_SIZE}&order=updated`);
    total = data.total ?? total;
    if (!data.items || data.items.length === 0) break;

    const batch = [];
    for (const item of data.items) {
      const entry = { id: item.id, title: item.title, apiUpdatedAt: item.update_time || 0 };
      items.push(entry);
      batch.push(entry);
    }

    // Persist this batch to DB so subsequent runs can skip the scan
    await db().saveDiscovered(batch).catch(() => {});

    if (onProgress) onProgress(items.length, total || items.length);

    if (data.items.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
    await sleep(jitter(LIST_PAGE_DELAY_MS));
  }

  return { items, total: total || items.length, stopped: false };
}

async function fetchConversation(id) {
  return apiFetch(`/conversation/${id}`);
}

// --- File System: write conversation directly to disk ---

async function writeConversationToDir(rootDir, folderName, markdown, fileRefs, rawJson) {
  const convDir = await rootDir.getDirectoryHandle(folderName, { create: true });

  const mdHandle = await convDir.getFileHandle("conversation.md", { create: true });
  const mdWriter = await mdHandle.createWritable();
  await mdWriter.write(markdown);
  await mdWriter.close();

  if (rawJson) {
    const jsonHandle = await convDir.getFileHandle("conversation.json", { create: true });
    const jsonWriter = await jsonHandle.createWritable();
    await jsonWriter.write(JSON.stringify(rawJson, null, 2));
    await jsonWriter.close();
  }

  if (fileRefs.length > 0) {
    const filesDir = await convDir.getDirectoryHandle("files", { create: true });
    for (const ref of fileRefs) {
      const bytes = await downloadFile(ref.fileId, ref.fallbackUrl);
      if (bytes instanceof Uint8Array) {
        log(`  Downloaded: ${ref.originalName} (${(bytes.length / 1024).toFixed(0)} KB)`);
        const fh = await filesDir.getFileHandle(sanitizeFilename(ref.originalName), { create: true });
        const fw = await fh.createWritable();
        await fw.write(bytes);
        await fw.close();
      } else {
        logWarn(`  File skipped: ${ref.originalName}`);
      }
      await sleep(jitter(FILE_DELAY_MS));
    }
  }
}

function folderNameFor(title, id) {
  const safe = sanitizeFilename(title || "Untitled");
  const shortId = id.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8);
  return `${safe} [${shortId}]`;
}

// --- Main export ---

async function runExport({ dirHandle, mode }) {
  if (isExporting) { logWarn("Export already in progress"); return; }
  isExporting = true;
  exportCtrl.reset();

  // Grab panel — if it's not ready yet, bail with a console error
  const p = ui();
  if (!p) {
    console.error(LOG_PREFIX, "Panel not ready — refresh chatgpt.com and try again");
    isExporting = false;
    return;
  }

  try {
    p.showSection("status");
    p.openPanel();
    p.setProgress(0);
    p.setCurrentItem("Authenticating…");
    p.setStatusText("Getting access token…");

    accessToken = await getAccessToken();
    log(`Auth done — starting export logic (mode: ${mode})`);

    let items;
    let skippedByDB = 0;

    if (mode === "from_db") {
      // Skip the scan entirely — use whatever is already stored in the DB
      p.setIndeterminate();
      p.setCount("Loading from database…");
      p.setPercent("");
      p.setCurrentItem("Loading unexported conversations from database…");
      p.setStatusText("Loading from local database (no scan)");

      const pending = await db().getUnexported();
      log(`DB has ${pending.length} unexported conversations — skipping scan`);

      if (pending.length === 0) {
        p.setDone("Nothing pending in the database. Run a full scan first, or use 'Export New & Updated'.");
        return;
      }

      items = pending;
    } else {
      // Phase 1: scan the API for all conversations and persist them
      log("Opening database…");
      const exportedMap = await db().loadMap();
      log(`DB ready — ${exportedMap.size} known conversations`);
      log(`DB has ${exportedMap.size} known conversations`);

      p.setIndeterminate();
      p.setCount("Scanning…");
      p.setPercent("");
      p.setCurrentItem("Scanning conversations…");
      p.setStatusText("Phase 1 — Finding all conversations");

      const { items: found, stopped: listStopped } = await fetchAllConversations((fetched) => {
        p.setCount(`${fetched.toLocaleString()} found`);
        p.setCurrentItem(`Scanning… ${fetched.toLocaleString()} conversations found`);
      });

      if (listStopped) {
        log("Stopped during listing phase");
        p.setDone(`Stopped. Found ${found.length} conversations before stopping.`);
        return;
      }

      log(`Found ${found.length} conversations total`);

      // Filter based on mode
      const filtered = found.filter(item => {
        if (mode === "all") return true;
        const rec = exportedMap.get(item.id);
        if (!rec || !rec.exportedAt) return true;
        if (item.apiUpdatedAt && rec.apiUpdatedAt && item.apiUpdatedAt > rec.apiUpdatedAt) return true;
        return false;
      });

      skippedByDB = found.length - filtered.length;
      log(`Mode: ${mode} — ${filtered.length} to export, ${skippedByDB} already up-to-date`);
      items = filtered;
    }

    const toExport = items;

    p.setProgress(0);
    p.setCount(`0 / ${toExport.length}`);
    p.setPercent("0%");
    p.setCurrentItem(
      toExport.length === 0
        ? "All conversations already up-to-date!"
        : `${toExport.length} to export (${skippedByDB} already up-to-date)`
    );
    p.setStatusText("Phase 2 — Exporting conversations & files");
    p.startElapsed();

    if (toExport.length === 0) {
      p.setDone(`All ${items.length} conversations already up-to-date. Nothing to export.`);
      return;
    }

    // Phase 2: export each
    let filesWritten = 0;
    let errorCount = 0;
    let i = 0;

    for (; i < toExport.length; i++) {
      // Check pause/stop before each conversation
      if (!await checkPauseStop()) {
        log(`Stopped at ${i}/${toExport.length}`);
        break;
      }

      const { id, title, apiUpdatedAt } = toExport[i];
      const displayTitle = title || "Untitled";
      const folderName = folderNameFor(displayTitle, id);

      log(`[${i + 1}/${toExport.length}] ${displayTitle}`);
      p.setCurrentItem(displayTitle);

      try {
        const convo = await fetchConversation(id);
        const { markdown, fileRefs } = conversationToMarkdown(convo);

        log(`  ${Object.keys(convo.mapping || {}).length} nodes, ${fileRefs.length} files`);

        for (const ref of fileRefs) {
          p.setCurrentItem(`Downloading: ${ref.originalName}`);
          if (!await checkPauseStop()) break;
        }

        await writeConversationToDir(dirHandle, folderName, markdown, fileRefs, convo);
        filesWritten += fileRefs.length;
        await db().markExported(id, displayTitle, apiUpdatedAt);
      } catch (err) {
        errorCount++;
        logError(`  Error: ${err.message}`);
      }

      const pct = Math.round(((i + 1) / toExport.length) * 100);
      p.setProgress(pct);
      p.setCount(`${i + 1} / ${toExport.length}`);
      p.setPercent(`${pct}%`);
      p.setCurrentItem(displayTitle);
      p.setFileCount(filesWritten);
      p.setEta(p.computeEta(i + 1, toExport.length));
      p.setStatusText(`Exporting (${skippedByDB} skipped · ${errorCount} errors)`);

      await sleep(jitter(CONVO_DELAY_MS));
    }

    const wasStopped = exportCtrl.stopped;
    const elapsed = p.exportStartedAt ? p.formatDuration(Date.now() - p.exportStartedAt) : "—";
    const exported = i - errorCount;
    const parts = [
      wasStopped ? `Stopped after ${exported} conversations` : `${exported} conversations exported`,
      skippedByDB > 0 ? `${skippedByDB} already up-to-date` : null,
      filesWritten > 0 ? `${filesWritten} files` : null,
      errorCount > 0 ? `${errorCount} errors` : null,
      `in ${elapsed}`,
    ].filter(Boolean);

    log(wasStopped ? "=== EXPORT STOPPED ===" : "=== EXPORT COMPLETE ===");
    p.setDone(parts.join("  ·  "));
    ui()?.refreshStats?.();
  } catch (err) {
    const msg = err?.message || String(err);
    console.error(LOG_PREFIX, "Export failed:", msg, err);
    logError("Export failed: " + msg);
    ui()?.setError?.(msg);
  } finally {
    isExporting = false;
    exportCtrl.reset();
    ui()?.setExportRunning?.(false);
  }
}

window.__gptExportStart = runExport;
log("Export function registered");
