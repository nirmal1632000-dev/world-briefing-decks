/* NotebookLM Studio front-end */

const $ = (id) => document.getElementById(id);
const api = "/api/studio";

let OUTPUTS = [];
let READING_READY = [];
let selectedJob = null;
let pollTimer = null;
let uploadedSources = [];

/* ---------------- helpers ---------------- */

function toast(message, kind = "") {
  const el = $("toast");
  el.textContent = message;
  el.className = "toast show " + kind;
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.className = "toast " + kind; }, 4200);
}

async function jsonFetch(url, options) {
  const res = await fetch(url, options);
  let body = null;
  try { body = await res.json(); } catch (_) { /* non-JSON error page */ }
  if (!res.ok) {
    throw new Error((body && (body.detail || body.message)) || `${res.status} ${res.statusText}`);
  }
  return body;
}

function post(path, payload) {
  return jsonFetch(api + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

const lines = (text) => text.split("\n").map((s) => s.trim()).filter(Boolean);

function ago(ts) {
  const s = Math.floor(Date.now() / 1000 - ts);
  if (s < 60) return s + "s ago";
  if (s < 3600) return Math.floor(s / 60) + "m ago";
  return Math.floor(s / 3600) + "h ago";
}

/* ---------------- tabs ---------------- */

document.querySelectorAll(".tab").forEach((tab) => {
  tab.onclick = () => {
    document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
    document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
    tab.classList.add("active");
    $("tab-" + tab.dataset.tab).classList.add("active");
    if (tab.dataset.tab === "jobs") loadJobs();
  };
});

/* ---------------- status ---------------- */

async function loadStatus() {
  const el = $("status");
  try {
    const s = await jsonFetch(`${api}/status?deep=true`);
    if (s.connected) {
      el.innerHTML = `<span class="pill pill-ok">connected · ${s.account || "signed in"} · ${s.notebook_count} notebooks</span>`;
    } else {
      el.innerHTML = `<span class="pill pill-err">not connected</span>`;
      toast(s.reason || "No NotebookLM session found.", "err");
    }
  } catch (e) {
    el.innerHTML = `<span class="pill pill-err">status check failed</span>`;
  }
}

/* ---------------- notebooks ---------------- */

async function loadNotebooks() {
  const list = $("notebook-list");
  list.innerHTML = '<div class="empty">Loading notebooks…</div>';
  try {
    const data = await jsonFetch(`${api}/notebooks`);
    if (!data.notebooks.length) {
      list.innerHTML = '<div class="empty">No notebooks yet. Build one in the next tab.</div>';
      return;
    }
    list.innerHTML = data.notebooks.map((nb) => `
      <div class="nb-item">
        <input type="checkbox" class="nb-check" value="${nb.id}" id="nb-${nb.id}">
        <label for="nb-${nb.id}">${escapeHtml(nb.title)}</label>
        <span class="meta">${nb.sources} src</span>
        <a class="nb-link" href="${nb.url}" target="_blank" rel="noopener">open</a>
      </div>`).join("");
    updateNbCount();
    list.querySelectorAll(".nb-check").forEach((c) => (c.onchange = updateNbCount));
  } catch (e) {
    list.innerHTML = `<div class="empty">${escapeHtml(e.message)}</div>`;
  }
}

function selectedNotebooks() {
  return [...document.querySelectorAll(".nb-check:checked")].map((c) => c.value);
}

function updateNbCount() {
  $("nb-count").textContent = `${selectedNotebooks().length} selected`;
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

$("reload-notebooks").onclick = loadNotebooks;
$("select-all-nb").onclick = () => {
  document.querySelectorAll(".nb-check").forEach((c) => (c.checked = true));
  updateNbCount();
};
$("select-none-nb").onclick = () => {
  document.querySelectorAll(".nb-check").forEach((c) => (c.checked = false));
  updateNbCount();
};

/* ---------------- outputs ---------------- */

async function loadOutputs() {
  const data = await jsonFetch(`${api}/outputs`);
  OUTPUTS = data.outputs;
  READING_READY = data.reading_ready;
  renderOutputs("output-grid", "out");
  renderOutputs("bulk-output-grid", "bulkout");
  setOutputs("out", READING_READY);
  setOutputs("bulkout", READING_READY);
}

function renderOutputs(containerId, prefix) {
  $(containerId).innerHTML = OUTPUTS.map((o) => `
    <label class="out-item">
      <input type="checkbox" class="${prefix}-check" value="${o.key}">
      ${escapeHtml(o.label)}
    </label>`).join("");
}

function getOutputs(prefix) {
  return [...document.querySelectorAll(`.${prefix}-check:checked`)].map((c) => c.value);
}

function setOutputs(prefix, keys) {
  document.querySelectorAll(`.${prefix}-check`).forEach((c) => (c.checked = keys.includes(c.value)));
}

$("preset-reading").onclick = () => setOutputs("out", READING_READY);
$("preset-all").onclick = () => setOutputs("out", OUTPUTS.map((o) => o.key));
$("preset-none").onclick = () => setOutputs("out", []);
$("bulk-preset-reading").onclick = () => setOutputs("bulkout", READING_READY);
$("bulk-preset-none").onclick = () => setOutputs("bulkout", []);

/* ---------------- option collection ---------------- */

function collectOptions() {
  return {
    slide_format: $("opt-slide-format").value,
    deck_format: $("opt-deck-format").value,
    audio_format: $("opt-audio-format").value,
    audio_length: $("opt-audio-length").value,
    quiz_difficulty: $("opt-quiz-difficulty").value,
    quiz_quantity: $("opt-quiz-quantity").value,
    language: $("opt-language").value || "en",
    gen_concurrency: parseInt($("opt-gen-concurrency").value, 10) || 3,
    instructions: $("opt-instructions").value.trim(),
  };
}

/* ---------------- uploads ---------------- */

$("pack-files").onchange = async (event) => {
  const files = [...event.target.files];
  if (!files.length) return;
  const form = new FormData();
  files.forEach((f) => form.append("files", f));
  toast(`Uploading ${files.length} file(s)…`);
  try {
    const data = await jsonFetch(`${api}/upload`, { method: "POST", body: form });
    uploadedSources = uploadedSources.concat(data.sources);
    $("uploaded-list").innerHTML = uploadedSources
      .map((s) => `<span class="chip">${escapeHtml(s.title)}</span>`).join("");
    toast(`${data.sources.length} file(s) ready`, "ok");
  } catch (e) {
    toast(e.message, "err");
  }
};

/* ---------------- run: multi-prompt ---------------- */

$("run-ask").onclick = async () => {
  const notebookIds = selectedNotebooks();
  const questions = lines($("questions").value);
  if (!notebookIds.length) return toast("Select at least one notebook.", "err");
  if (!questions.length) return toast("Enter at least one prompt.", "err");

  const btn = $("run-ask");
  btn.disabled = true;
  try {
    const res = await post("/ask", {
      notebook_ids: notebookIds,
      questions,
      save_as_notes: $("save-notes").checked,
      concurrency: parseInt($("ask-concurrency").value, 10) || 4,
    });
    toast(`Running ${questions.length * notebookIds.length} prompts…`, "ok");
    openJob(res.job_id);
  } catch (e) {
    toast(e.message, "err");
  } finally {
    btn.disabled = false;
  }
};

/* ---------------- run: study pack ---------------- */

$("run-pack").onclick = async () => {
  const title = $("pack-title").value.trim();
  const outputs = getOutputs("out");
  if (!title) return toast("Give the notebook a title.", "err");
  if (!outputs.length) return toast("Pick at least one output.", "err");

  const sources = [];
  lines($("pack-urls").value).forEach((u) => sources.push({ kind: "url", value: u }));
  uploadedSources.forEach((s) => sources.push(s));
  const raw = $("pack-text").value.trim();
  if (raw) sources.push({ kind: "text", value: raw, title: title + " — pasted text" });

  if (!sources.length) return toast("Add at least one source.", "err");

  const btn = $("run-pack");
  btn.disabled = true;
  try {
    const res = await post("/pack", {
      title,
      sources,
      outputs,
      questions: lines($("pack-questions").value),
      options: collectOptions(),
    });
    toast("Building study pack…", "ok");
    uploadedSources = [];
    $("uploaded-list").innerHTML = "";
    $("pack-files").value = "";
    openJob(res.job_id);
  } catch (e) {
    toast(e.message, "err");
  } finally {
    btn.disabled = false;
  }
};

/* ---------------- run: bulk ---------------- */

$("preview-bulk").onclick = async () => {
  try {
    const res = await post("/bulk/preview", {
      text: $("bulk-text").value,
      outputs: getOutputs("bulkout"),
    });
    if (!res.count) {
      $("bulk-preview").innerHTML = '<div class="empty">Nothing parsed.</div>';
      return;
    }
    $("bulk-preview").innerHTML = res.specs.map((s) => `
      <div class="preview-row">
        <span>${escapeHtml(s.title)}</span>
        <span class="meta">${s.sources} source(s) · ${s.outputs.length} output(s)</span>
      </div>`).join("");
  } catch (e) {
    toast(e.message, "err");
  }
};

$("run-bulk").onclick = async () => {
  const text = $("bulk-text").value.trim();
  const outputs = getOutputs("bulkout");
  if (!text) return toast("Paste some lines first.", "err");
  if (!outputs.length) return toast("Pick at least one output.", "err");

  const btn = $("run-bulk");
  btn.disabled = true;
  try {
    const res = await post("/bulk", {
      text,
      outputs,
      options: collectOptions(),
      notebook_concurrency: parseInt($("bulk-concurrency").value, 10) || 2,
    });
    toast(`Creating ${res.count} notebook(s)…`, "ok");
    openJob(res.job_id);
  } catch (e) {
    toast(e.message, "err");
  } finally {
    btn.disabled = false;
  }
};

/* ---------------- jobs ---------------- */

function openJob(jobId) {
  selectedJob = jobId;
  document.querySelector('.tab[data-tab="jobs"]').click();
  loadJobs();
}

async function loadJobs() {
  try {
    const data = await jsonFetch(`${api}/jobs`);
    const list = $("job-list");
    if (!data.jobs.length) {
      list.innerHTML = '<div class="empty">No runs yet.</div>';
      return;
    }
    list.innerHTML = data.jobs.map((j) => `
      <div class="job-row ${j.id === selectedJob ? "sel" : ""}" data-job="${j.id}">
        <div class="title">${escapeHtml(j.title)}</div>
        <div class="meta">
          <span class="state state-${j.state}">${j.state}</span>
          <span>${ago(j.created_at)}</span>
        </div>
      </div>`).join("");
    list.querySelectorAll(".job-row").forEach((row) => {
      row.onclick = () => { selectedJob = row.dataset.job; loadJobs(); loadJobDetail(); };
    });
    if (selectedJob) loadJobDetail();
  } catch (e) {
    /* keep the last good render */
  }
}

function stepIcon(state) {
  if (state === "running") return '<span class="spinner"></span>';
  if (state === "done") return '<span class="icon state-done">✓</span>';
  if (state === "error") return '<span class="icon state-error">✕</span>';
  if (state === "skipped") return '<span class="icon state-skipped">–</span>';
  return '<span class="icon state-pending">○</span>';
}

function fileLink(path) {
  const name = path.split("/").pop();
  return `<a href="${api}/file?path=${encodeURIComponent(path)}" download>${escapeHtml(name)}</a>`;
}

async function loadJobDetail() {
  if (!selectedJob) return;
  let job;
  try {
    job = await jsonFetch(`${api}/jobs/${selectedJob}`);
  } catch (e) {
    return;
  }

  const canCancel = job.state === "running" || job.state === "queued";
  let html = `
    <div class="detail-head">
      <h2>${escapeHtml(job.title)}</h2>
      <div class="row">
        <span class="state state-${job.state}">${job.state}</span>
        ${canCancel ? '<button class="mini" id="cancel-job">cancel</button>' : ""}
      </div>
    </div>`;

  if (job.steps.length) {
    html += '<div class="steps">' + job.steps.map((s) => `
      <div class="step">
        ${stepIcon(s.state)}
        <span class="name">${escapeHtml(s.name)}</span>
        <span class="detail">${escapeHtml(s.detail || "")}</span>
      </div>`).join("") + "</div>";
  }

  if (job.error) {
    html += `<div class="warn">${escapeHtml(job.error)}</div>`;
  }

  html += renderResult(job);

  if (job.log && job.log.length) {
    html += '<div class="log">' + job.log.map((l) => escapeHtml(l.message)).join("\n") + "</div>";
  }

  $("job-detail").innerHTML = html;
  const cancelBtn = $("cancel-job");
  if (cancelBtn) {
    cancelBtn.onclick = async () => {
      await post(`/jobs/${job.id}/cancel`, {});
      toast("Cancelled");
      loadJobs();
    };
  }
}

function renderResult(job) {
  const r = job.result;
  if (!r) return "";

  /* multi-prompt results */
  if (job.kind === "ask" && r.answers) {
    let html = `<div class="results"><div class="result-card">
      <h3>${r.ok}/${r.total} answered</h3>
      <div class="files">${r.file ? fileLink(r.file) : ""}</div>`;
    html += r.answers.map((a) => `
      <div class="answer-block">
        <div class="q">${escapeHtml(a.notebook_title)} — ${escapeHtml(a.question)}</div>
        <div class="a">${escapeHtml(a.answer || a.error || "")}</div>
        ${a.citations ? `<div class="cite">${a.citations} citation(s)${a.saved_note ? " · saved as note" : ""}</div>` : ""}
      </div>`).join("");
    return html + "</div></div>";
  }

  /* single study pack */
  if (job.kind === "pack") return `<div class="results">${packCard(r)}</div>`;

  /* bulk build */
  if (job.kind === "bulk" && r.notebooks) {
    return `<div class="results">
      <div class="result-card"><h3>${r.ok}/${r.total} notebooks built</h3></div>
      ${r.notebooks.map(packCard).join("")}
    </div>`;
  }
  return "";
}

function packCard(p) {
  if (!p) return "";
  if (p.status === "error") {
    return `<div class="result-card">
      <h3>${escapeHtml(p.title || "Notebook")}</h3>
      <div class="state state-error">${escapeHtml(p.error || "failed")}</div>
    </div>`;
  }
  const files = (p.outputs || [])
    .filter((o) => o.status === "done" && o.file)
    .map((o) => fileLink(o.file)).join("");
  const failed = (p.outputs || []).filter((o) => o.status === "error");

  return `<div class="result-card">
    <h3>${escapeHtml(p.title || "Notebook")}</h3>
    <div class="meta">
      <a class="nb-link" href="${p.share_url}" target="_blank" rel="noopener">open in NotebookLM</a>
      · ${p.sources} source(s) · ${p.ok}/${p.total} outputs
    </div>
    <div class="files">${files}</div>
    ${failed.length ? `<div class="cite state-error">failed: ${failed.map((f) => escapeHtml(f.output)).join(", ")}</div>` : ""}
    ${(p.answers || []).map((a) => `
      <div class="answer-block">
        <div class="q">${escapeHtml(a.question)}</div>
        <div class="a">${escapeHtml(a.answer || a.error || "")}</div>
      </div>`).join("")}
  </div>`;
}

$("reload-jobs").onclick = loadJobs;

/* poll while anything is in flight */
function startPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(async () => {
    const jobsTabOpen = document.querySelector('.tab[data-tab="jobs"]').classList.contains("active");
    if (jobsTabOpen) loadJobs();
  }, 2500);
}

/* ---------------- boot ---------------- */

(async function init() {
  await loadOutputs();
  loadStatus();
  loadNotebooks();
  loadJobs();
  startPolling();
})();
