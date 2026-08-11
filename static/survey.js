/* ============================================================
   Survey engine
   Tap budget: exactly one tap per question. Selecting an answer
   auto-scrolls the next unanswered question into view; answering
   the last one in a section auto-advances to the next section.
   ============================================================ */

(function () {
  const { SCALES, SECTIONS, flattenQuestions, scoreAll } = window.SURVEY;

  const STORE_KEY = 'cbv-survey-draft-v1';
  const TOTAL_SECTIONS = SECTIONS.length;

  const state = {
    answers: {},
    screen: 0, // 0..TOTAL_SECTIONS-1 = sections, 'review', 'done'
    result: null,
  };

  /* ------------------------------ helpers ------------------------------ */

  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const ICON = {
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    shield:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M6 13l6 6 6-6"/></svg>',
  };

  function buzz(ms = 8) {
    if (navigator.vibrate) try { navigator.vibrate(ms); } catch (_) {}
  }

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ answers: state.answers, screen: state.screen }));
    } catch (_) {}
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (d && typeof d === 'object') {
        state.answers = d.answers || {};
        if (typeof d.screen === 'number' && d.screen < TOTAL_SECTIONS) state.screen = d.screen;
        else if (d.screen === 'review') state.screen = 'review';
      }
    } catch (_) {}
  }

  /* All answerable questions, flattened, with their section index. */
  const ALL = [];
  SECTIONS.forEach((sec, si) => {
    flattenQuestions(sec).forEach((q) => {
      if (!q.isGroupHeader && q.type !== 'consent') ALL.push({ ...q, sectionIndex: si });
    });
  });
  const REQUIRED = ALL.filter((q) => q.required);

  const isAnswered = (q) => {
    const v = state.answers[q.id];
    if (v === undefined || v === null || v === '') return false;
    if (Array.isArray(v)) return v.length > 0;
    return true;
  };

  const answeredCount = () => REQUIRED.filter(isAnswered).length;
  const missing = () => REQUIRED.filter((q) => !isAnswered(q));

  /* --------------------------- question views --------------------------- */

  function optionButton(q, o, selected) {
    return (
      `<button class="opt" type="button" data-act="pick" data-q="${esc(q.id)}" data-v="${esc(o.v)}" ` +
      `aria-pressed="${selected}"><span class="tick">${ICON.check}</span><span>${esc(o.label)}</span></button>`
    );
  }

  function chipRow(q) {
    const scale = SCALES[q.scale];
    const cur = state.answers[q.id];
    return (
      `<div class="chips" role="group">` +
      scale
        .map(
          (s) =>
            `<button class="chip" type="button" data-act="pick" data-q="${esc(q.id)}" data-v="${s.v}" ` +
            `aria-pressed="${String(cur) === String(s.v)}" aria-label="${esc(s.label)}">` +
            `<span class="n">${s.short}</span><span class="l">${esc(s.label)}</span></button>`
        )
        .join('') +
      `</div>`
    );
  }

  function questionBody(q) {
    const v = state.answers[q.id];

    switch (q.type) {
      case 'likert':
        return chipRow(q);

      case 'single': {
        const cols = q.columns === 1 ? '' : q.options.length > 3 && q.options.every((o) => String(o.label).length <= 14) ? ' cols-2' : '';
        return `<div class="opts${cols}">${q.options.map((o) => optionButton(q, o, String(v) === String(o.v))).join('')}</div>`;
      }

      case 'multi': {
        const arr = Array.isArray(v) ? v : [];
        return (
          `<div class="opts cols-2">` +
          q.options
            .map(
              (o) =>
                `<button class="opt" type="button" data-act="toggle" data-q="${esc(q.id)}" data-v="${esc(o.v)}" ` +
                `aria-pressed="${arr.includes(o.v)}"><span class="tick">${ICON.check}</span><span>${esc(o.label)}</span></button>`
            )
            .join('') +
          `</div>`
        );
      }

      case 'number':
        return (
          `<input class="field num" type="number" inputmode="numeric" pattern="[0-9]*" ` +
          `min="${q.min}" max="${q.max}" value="${v == null ? '' : esc(v)}" placeholder="--" ` +
          `data-act="num" data-q="${esc(q.id)}" data-adv="${q.autoAdvanceAt || 0}">` +
          (q.unit ? `<div class="unit">${esc(q.unit)}</div>` : '')
        );

      case 'email':
        return (
          `<input class="field" type="email" inputmode="email" autocomplete="email" autocapitalize="off" ` +
          `spellcheck="false" value="${v == null ? '' : esc(v)}" placeholder="${esc(q.placeholder || '')}" ` +
          `data-act="text" data-q="${esc(q.id)}">`
        );

      case 'time': {
        const quick = q.quick || [];
        const isQuick = quick.includes(v);
        return (
          `<div class="opts cols-2">` +
          quick
            .map(
              (t) =>
                `<button class="opt" type="button" data-act="pick" data-q="${esc(q.id)}" data-v="${t}" ` +
                `aria-pressed="${v === t}"><span class="tick">${ICON.check}</span><span>${fmtTime(t)}</span></button>`
            )
            .join('') +
          `</div>` +
          `<div class="time-row" style="margin-top:8px">` +
          `<input class="field" type="time" value="${v && !isQuick ? esc(v) : ''}" ` +
          `data-act="text" data-q="${esc(q.id)}" aria-label="Other time">` +
          `</div>`
        );
      }

      default:
        return '';
    }
  }

  function fmtTime(t) {
    const [h, m] = t.split(':').map(Number);
    const ap = h < 12 ? 'am' : 'pm';
    const hh = h % 12 === 0 ? 12 : h % 12;
    return `${hh}:${String(m).padStart(2, '0')} ${ap}`;
  }

  function questionCard(q, n) {
    const answered = isAnswered(q);
    const label = q.header || q.text;
    return (
      `<div class="q${answered ? ' answered' : ''}" id="q-${esc(q.id)}" data-qid="${esc(q.id)}">` +
      `<div class="q-top"><div class="q-num">${answered ? ICON.check.replace('<svg', '<svg style="width:12px;height:12px"') : n}</div>` +
      `<div class="q-text">${esc(label)}${q.required ? '<span class="req">*</span>' : ''}` +
      (q.hint ? `<div class="q-hint">${esc(q.hint)}</div>` : '') +
      `</div></div>` +
      questionBody(q) +
      `</div>`
    );
  }

  /* ----------------------------- screens ------------------------------ */

  function renderConsent() {
    const sec = SECTIONS[0];
    const consentQ = sec.questions[0];
    const emailQ = sec.questions[1];
    const agreed = state.answers.consent === 'Yes';

    return (
      `<div class="hero">` +
      `<div class="mark">${ICON.shield}</div>` +
      `<h1>Cyberbullying, Mood &amp; Sleep</h1>` +
      `<p>${esc(sec.intro)}</p>` +
      `</div>` +
      `<div class="facts">` +
      `<div class="fact"><b>~8</b><span>MINUTES</span></div>` +
      `<div class="fact"><b>${REQUIRED.length}</b><span>QUESTIONS</span></div>` +
      `<div class="fact"><b>1</b><span>TAP EACH</span></div>` +
      `</div>` +
      `<div class="note"><strong>${esc(consentQ.header)}</strong><br>${esc(consentQ.text)}</div>` +
      (agreed
        ? `<div class="q answered" id="q-email" data-qid="email" style="margin-top:12px">` +
          `<div class="q-top"><div class="q-num">${ICON.check.replace('<svg', '<svg style="width:12px;height:12px"')}</div>` +
          `<div class="q-text">${esc(emailQ.header)}<span class="req">*</span>` +
          `<div class="q-hint">${esc(emailQ.hint)}</div></div></div>` +
          questionBody(emailQ) +
          `</div>`
        : '') +
      `<div class="saved-note">Your answers are saved on this device as you go.</div>`
    );
  }

  function renderSection(si) {
    const sec = SECTIONS[si];
    if (si === 0) return renderConsent();

    const items = flattenQuestions(sec);
    let n = 0;
    let html =
      `<div class="sec-head"><span class="kicker">${esc(sec.kicker || '')}</span>` +
      `<h1>${esc(sec.title)}</h1>` +
      (sec.intro ? `<p>${esc(sec.intro)}</p>` : '') +
      `</div>`;

    if (sec.scale) html += legend(sec.scale);

    for (const q of items) {
      if (q.isGroupHeader) {
        html +=
          `<div class="group-head">${esc(q.header)}` +
          (q.note ? `<span>${esc(q.note)}</span>` : '') +
          `</div>` +
          legend(q.scale);
        continue;
      }
      n += 1;
      html += questionCard(q, n);
    }
    return html;
  }

  function legend(scaleName) {
    const s = SCALES[scaleName];
    return (
      `<div class="legend">` +
      s.map((x) => `<div><b>${x.short}</b>${esc(x.label)}</div>`).join('') +
      `</div>`
    );
  }

  function renderReview() {
    const miss = missing();
    if (miss.length === 0) {
      return (
        `<div class="sec-head"><span class="kicker">Last step</span><h1>All done</h1>` +
        `<p>Every question is answered. Submit when you're ready — you can still go back and change anything.</p></div>` +
        `<div class="result-card"><h3>Summary</h3>` +
        SECTIONS.slice(1)
          .map((sec) => {
            const qs = flattenQuestions(sec).filter((q) => !q.isGroupHeader && q.required);
            return `<div class="metric"><span class="k">${esc(sec.title)}</span><span class="v">${qs.length}<span class="pill ok">complete</span></span></div>`;
          })
          .join('') +
        `</div>`
      );
    }
    return (
      `<div class="sec-head"><span class="kicker">Almost there</span><h1>${miss.length} left</h1>` +
      `<p>Tap any item below to jump straight to it.</p></div>` +
      miss
        .slice(0, 60)
        .map(
          (q) =>
            `<button class="review-item" data-act="goto" data-q="${esc(q.id)}" data-s="${q.sectionIndex}">` +
            `<span class="dot"></span><span><b>${esc(SECTIONS[q.sectionIndex].title)}</b>` +
            `<small>${esc((q.header || q.text).slice(0, 90))}</small></span></button>`
        )
        .join('') +
      (miss.length > 60 ? `<div class="saved-note">…and ${miss.length - 60} more</div>` : '')
    );
  }

  function renderDone() {
    const r = state.result || scoreAll(state.answers);
    const psqi = r.psqi;
    const pct = (x, max) => Math.max(0, Math.min(100, (x / max) * 100));

    const dassRow = (name) => {
      const d = r.dass[name];
      const cls = d.band === 'Normal' ? 'ok' : d.band === 'Mild' || d.band === 'Moderate' ? 'warn' : 'bad';
      return (
        `<div class="metric"><span class="k">${name}</span>` +
        `<span class="v">${d.score}<span class="pill ${cls}">${d.band}</span></span></div>`
      );
    };

    return (
      `<div class="hero"><div class="mark">${ICON.check}</div>` +
      `<h1>Response recorded</h1>` +
      `<p>Thank you for taking part. Below is your own summary — it is shown to you only, and is not a clinical diagnosis.</p></div>` +

      `<div class="result-card"><h3>Cyberbullying victimization</h3>` +
      `<div class="metric"><span class="k">CBV total</span><span class="v">${r.cbv.total} <span style="font-size:13px;color:var(--text-3)">/ ${r.cbv.max}</span></span></div>` +
      `<div class="bar"><i style="width:${pct(r.cbv.total - 27, 108)}%"></i></div>` +
      `<div class="metric"><span class="k">Items experienced at least rarely</span><span class="v">${r.cbv.endorsed}</span></div>` +
      `</div>` +

      `<div class="result-card"><h3>DASS-21</h3>` +
      dassRow('Depression') + dassRow('Anxiety') + dassRow('Stress') +
      `<div class="metric"><span class="k">Total</span><span class="v">${r.dass.total}</span></div></div>` +

      `<div class="result-card"><h3>Sleep quality (PSQI)</h3>` +
      `<div class="metric"><span class="k">Global score</span><span class="v">${psqi.global} <span class="pill ${psqi.poorSleeper ? 'bad' : 'ok'}">${psqi.poorSleeper ? 'Poor sleeper' : 'Good sleeper'}</span></span></div>` +
      `<div class="bar"><i style="width:${pct(psqi.global, 21)}%"></i></div>` +
      (psqi.efficiency
        ? `<div class="metric"><span class="k">Sleep efficiency</span><span class="v">${psqi.efficiency.toFixed(0)}%</span></div>`
        : '') +
      Object.entries(psqi.components)
        .map(([k, v]) => `<div class="metric"><span class="k">${esc(k)}</span><span class="v">${v == null ? '—' : v}</span></div>`)
        .join('') +
      `</div>` +

      `<div class="result-card"><h3>Internet use</h3>` +
      `<div class="metric"><span class="k">Total</span><span class="v">${r.internet.total} <span style="font-size:13px;color:var(--text-3)">/ ${r.internet.max}</span></span></div>` +
      `<div class="bar"><i style="width:${pct(r.internet.total, r.internet.max)}%"></i></div></div>` +

      `<div class="note">If any of this reflects how you are feeling and you would like support, please reach out to your college counsellor, or Tele-MANAS on <strong>14416</strong> (toll-free, 24×7, India).</div>`
    );
  }

  /* ------------------------------ chrome ------------------------------- */

  function bottomBar() {
    const s = state.screen;
    if (s === 'done') {
      return `<button class="btn btn-primary" data-act="download">Download my answers</button>`;
    }
    if (s === 'review') {
      const miss = missing().length;
      return (
        `<button class="btn btn-ghost" data-act="back" aria-label="Back">${ICON.back}</button>` +
        `<button class="btn btn-primary" data-act="submit" ${miss ? 'disabled' : ''}>` +
        (miss ? `${miss} question${miss > 1 ? 's' : ''} left` : `Submit${ICON.arrow}`) +
        `</button>`
      );
    }
    if (s === 0) {
      const agreed = state.answers.consent === 'Yes';
      const emailOk = /^\S+@\S+\.\S+$/.test(state.answers.email || '');
      if (!agreed) {
        return `<button class="btn btn-primary" data-act="agree">${esc(SECTIONS[0].questions[0].agreeLabel)}</button>`;
      }
      return `<button class="btn btn-primary" data-act="next" ${emailOk ? '' : 'disabled'}>Continue${ICON.arrow}</button>`;
    }
    const sec = SECTIONS[s];
    const secQs = flattenQuestions(sec).filter((q) => !q.isGroupHeader && q.required);
    const left = secQs.filter((q) => !isAnswered(q)).length;
    return (
      `<button class="btn btn-ghost" data-act="back" aria-label="Back">${ICON.back}</button>` +
      `<button class="btn btn-primary" data-act="next">${left ? `Skip ahead` : `Continue`}${ICON.arrow}</button>`
    );
  }

  function topbarText() {
    const s = state.screen;
    if (s === 'done') return { title: 'Complete', sub: 'Thank you' };
    if (s === 'review') return { title: 'Review', sub: `${answeredCount()} of ${REQUIRED.length} answered` };
    const sec = SECTIONS[s];
    return {
      title: sec.title,
      sub: s === 0 ? 'Consent' : `${answeredCount()} of ${REQUIRED.length} answered`,
    };
  }

  function render(scrollTop = true) {
    const screen = $('#screen');
    screen.innerHTML =
      state.screen === 'done' ? renderDone() : state.screen === 'review' ? renderReview() : renderSection(state.screen);

    const t = topbarText();
    $('#tb-title').textContent = t.title;
    $('#tb-sub').textContent = t.sub;
    $('#tb-back').hidden = state.screen === 0 || state.screen === 'done';
    $('#bottombar').innerHTML = bottomBar();
    $('#progress').style.width = `${(answeredCount() / REQUIRED.length) * 100}%`;

    if (scrollTop) window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
    updateJump();
    save();
  }

  /* --------------------------- interactions ---------------------------- */

  function nextUnansweredInSection(si, afterId) {
    const qs = flattenQuestions(SECTIONS[si]).filter((q) => !q.isGroupHeader && q.type !== 'consent');
    const start = afterId ? qs.findIndex((q) => q.id === afterId) + 1 : 0;
    for (let i = start; i < qs.length; i++) if (!isAnswered(qs[i])) return qs[i];
    // wrap: anything earlier still unanswered
    for (let i = 0; i < Math.min(start, qs.length); i++) if (!isAnswered(qs[i])) return qs[i];
    return null;
  }

  function scrollToQuestion(id, focusIt = true) {
    const el = document.getElementById(`q-${id}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (focusIt) {
      document.querySelectorAll('.q.focus').forEach((n) => n.classList.remove('focus'));
      el.classList.add('focus');
      setTimeout(() => el.classList.remove('focus'), 1400);
    }
  }

  function refreshCard(qid) {
    const el = document.getElementById(`q-${qid}`);
    const q = ALL.find((x) => x.id === qid);
    if (!el || !q) return;
    const answered = isAnswered(q);
    el.classList.toggle('answered', answered);
    el.classList.remove('missing');
    const numEl = el.querySelector('.q-num');
    if (numEl && answered && !numEl.querySelector('svg')) {
      numEl.innerHTML = ICON.check.replace('<svg', '<svg style="width:12px;height:12px"');
    }
  }

  function setAnswer(qid, value) {
    state.answers[qid] = value;
    save();
    $('#progress').style.width = `${(answeredCount() / REQUIRED.length) * 100}%`;
    $('#tb-sub').textContent = state.screen === 0 ? 'Consent' : `${answeredCount()} of ${REQUIRED.length} answered`;
  }

  function afterAnswer(qid) {
    const si = state.screen;
    if (typeof si !== 'number') return;
    const nxt = nextUnansweredInSection(si, qid);
    if (nxt) {
      setTimeout(() => scrollToQuestion(nxt.id), 120);
      updateJump();
      return;
    }
    // section finished -> move on without an extra tap
    const q = ALL.find((x) => x.id === qid);
    if (q && q.type === 'multi') { updateJump(); return; } // multi needs an explicit Continue
    toast('Section complete');
    setTimeout(() => go(si + 1), 520);
  }

  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 1600);
  }

  function updateJump() {
    const btn = $('#jump');
    if (typeof state.screen !== 'number' || state.screen === 0) { btn.classList.remove('show'); return; }
    const nxt = nextUnansweredInSection(state.screen, null);
    if (!nxt) { btn.classList.remove('show'); return; }
    const el = document.getElementById(`q-${nxt.id}`);
    if (!el) { btn.classList.remove('show'); return; }
    const r = el.getBoundingClientRect();
    const off = r.top < 80 || r.bottom > window.innerHeight - 100;
    btn.dataset.q = nxt.id;
    btn.classList.toggle('show', off);
  }

  function go(target) {
    if (typeof target === 'number' && target >= TOTAL_SECTIONS) target = 'review';
    if (typeof target === 'number' && target < 0) target = 0;
    state.screen = target;
    render();
  }

  /* ------------------------------ events ------------------------------- */

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;

    if (act === 'pick') {
      const qid = btn.dataset.q;
      let v = btn.dataset.v;
      if (/^-?\d+$/.test(v)) v = Number(v);
      buzz();
      setAnswer(qid, v);
      // repaint just this question's controls
      const card = document.getElementById(`q-${qid}`);
      card.querySelectorAll('[data-act="pick"]').forEach((b) => {
        b.setAttribute('aria-pressed', String(String(b.dataset.v) === String(v)));
      });
      const timeInput = card.querySelector('input[type="time"]');
      if (timeInput) timeInput.value = '';
      refreshCard(qid);
      afterAnswer(qid);
      return;
    }

    if (act === 'toggle') {
      const qid = btn.dataset.q;
      const q = ALL.find((x) => x.id === qid);
      const v = btn.dataset.v;
      let arr = Array.isArray(state.answers[qid]) ? state.answers[qid].slice() : [];
      if (q.exclusive && v === q.exclusive) arr = arr.includes(v) ? [] : [v];
      else {
        arr = arr.filter((x) => x !== q.exclusive);
        arr = arr.includes(v) ? arr.filter((x) => x !== v) : arr.concat(v);
      }
      buzz();
      setAnswer(qid, arr);
      document.getElementById(`q-${qid}`)
        .querySelectorAll('[data-act="toggle"]')
        .forEach((b) => b.setAttribute('aria-pressed', String(arr.includes(b.dataset.v))));
      refreshCard(qid);
      return;
    }

    if (act === 'agree') { buzz(12); setAnswer('consent', 'Yes'); render(false); return; }
    if (act === 'next') { buzz(); go(typeof state.screen === 'number' ? state.screen + 1 : 'review'); return; }
    if (act === 'back') {
      buzz();
      if (state.screen === 'review') go(TOTAL_SECTIONS - 1);
      else go(state.screen - 1);
      return;
    }
    if (act === 'goto') {
      const si = Number(btn.dataset.s);
      state.screen = si;
      render();
      setTimeout(() => scrollToQuestion(btn.dataset.q), 60);
      return;
    }
    if (act === 'jump') { scrollToQuestion(btn.dataset.q); return; }
    if (act === 'submit') { submit(); return; }
    if (act === 'download') { downloadJson(); return; }
  });

  document.addEventListener('input', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    if (act !== 'num' && act !== 'text') return;
    const qid = el.dataset.q;

    if (act === 'num') {
      const q = ALL.find((x) => x.id === qid);
      const raw = el.value.replace(/\D/g, '').slice(0, 3);
      if (el.value !== raw) el.value = raw;
      setAnswer(qid, raw === '' ? '' : Number(raw));
      refreshCard(qid);
      const adv = Number(el.dataset.adv || 0);
      if (adv && raw.length >= adv && Number(raw) >= (q.min || 0)) {
        el.blur();
        afterAnswer(qid);
      }
      return;
    }

    setAnswer(qid, el.value);
    if (el.type === 'time' && el.value) {
      const card = document.getElementById(`q-${qid}`);
      card.querySelectorAll('[data-act="pick"]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
    }
    refreshCard(qid);
    if (state.screen === 0) $('#bottombar').innerHTML = bottomBar();
  });

  document.addEventListener('change', (e) => {
    const el = e.target.closest('input[type="time"][data-act="text"]');
    if (el && el.value) afterAnswer(el.dataset.q);
  });

  let ticking = false;
  window.addEventListener(
    'scroll',
    () => {
      $('#topbar').classList.toggle('scrolled', window.scrollY > 4);
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(() => { updateJump(); ticking = false; });
      }
    },
    { passive: true }
  );

  /* ----------------------------- submission ---------------------------- */

  function payload() {
    return {
      submitted_at: new Date().toISOString(),
      answers: state.answers,
      scores: scoreAll(state.answers),
      user_agent: navigator.userAgent,
    };
  }

  async function submit() {
    const btn = $('#bottombar .btn-primary');
    if (btn) { btn.disabled = true; btn.textContent = 'Submitting…'; }
    const body = payload();
    state.result = body.scores;
    try {
      const res = await fetch('/api/survey/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      localStorage.removeItem(STORE_KEY);
      go('done');
    } catch (err) {
      // Keep the draft, still show the summary, and let them export.
      toast('Saved offline — tap Download to keep a copy');
      go('done');
    }
  }

  function downloadJson() {
    const blob = new Blob([JSON.stringify(payload(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `survey-response-${Date.now()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  /* ------------------------------- boot -------------------------------- */

  load();
  render();
  $('#jump').addEventListener('click', function () { scrollToQuestion(this.dataset.q); });
})();
