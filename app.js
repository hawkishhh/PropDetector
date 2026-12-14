/* app.js — wires the analyzer to the page. */
(function () {
  "use strict";
  const { analyze } = window.PropagandaAnalyzer;
  const { TECHNIQUES, EMOTIONS } = window.PropagandaRules;
  const $ = (id) => document.getElementById(id);

  const SAMPLES = {
    rally:
      `WAKE UP!!! They don't want you to know what's really happening. The so-called "experts" in the capital are destroying everything our grandparents built, and the corrupt elites are laughing at you.\n\nReal patriots know the truth: our way of life is under attack. These parasites are flooding into our towns and the mainstream media won't tell you. Everyone knows it. Either you stand with us or you stand with them. There is no middle ground.\n\nAct now, before it's too late. Share this before they delete it! Our children are counting on you. If you really loved your country, you wouldn't stay silent. Enough is enough. Take back our country!`,
    ad:
      `This is your LAST CHANCE! Everyone is switching to GlowMax, and millions of people already agree it's the best skincare ever made. Studies show it totally transforms your skin overnight.\n\nDon't get left behind. Limited time only, act now before supplies run out!!! If you truly cared about yourself, you'd treat your skin to the best.`,
    news:
      `The city council voted 6–3 on Tuesday to approve a revised budget for the coming fiscal year. The plan increases funding for road maintenance by 4 percent and reduces spending on administrative travel.\n\nCouncil members who opposed the measure said they wanted more time to review the transit portion. A public hearing on the transit changes is scheduled for next month, according to the council's published calendar.`,
  };

  const escapeHTML = (s) =>
    s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  const input = $("input");
  let current = null;

  function updateWordCount() {
    const n = (input.value.match(/[A-Za-z0-9'’]+/g) || []).length;
    $("wordcount").textContent = `${n} word${n === 1 ? "" : "s"}`;
  }

  function scoreColor(s) {
    if (s < 12) return "#2f9e44";
    if (s < 40) return "#f08c00";
    if (s < 60) return "#e8590c";
    return "#c92a2a";
  }

  function run() {
    const text = input.value;
    if (!text.trim()) { $("results").hidden = true; return; }
    current = analyze(text);
    renderScore(current);
    renderEmotions(current);
    renderTechniques(current);
    renderHighlights(current);
    renderRewrite();
    $("results").hidden = false;
    $("detail").hidden = true;
  }

  function renderScore(r) {
    $("score").textContent = r.score;
    const fill = $("gauge-fill");
    fill.style.strokeDashoffset = String(157.08 * (1 - r.score / 100));
    fill.style.stroke = scoreColor(r.score);
    $("verdict").textContent = r.verdict.label;
    $("verdict-desc").textContent = r.verdict.desc;
    $("stat-words").textContent = r.wordCount;
    $("stat-flags").textContent = r.matches.length;
    $("stat-techs").textContent = r.techniques.length;
  }

  function renderEmotions(r) {
    const strong = r.emotions.filter((e) => e.intensity >= 10);
    const summary = $("emo-summary");
    if (!strong.length) {
      summary.textContent = "No strong emotional targeting detected.";
    } else {
      const top = strong.slice(0, 3);
      const parts = top.map((e) => `<strong style="color:${e.color}">${e.label.toLowerCase()}</strong>`);
      const list = parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] : parts[0];
      summary.innerHTML = `Mainly trying to make you feel ${list}. It wants you to ${escapeHTML(top[0].desc)}.`;
    }
    $("emo-bars").innerHTML = r.emotions
      .map((e) => {
        const pct = Math.round(e.share * 100);
        return `<li class="bar-row${e.value ? "" : " zero"}" title="${escapeHTML(e.label)}: intensity ${e.intensity}/100, ${pct}% of the emotional signal">
          <span class="name">${escapeHTML(e.label)}</span>
          <span class="bar-track"><span class="bar-fill" style="background:${e.color}" data-w="${e.intensity}"></span></span>
          <span class="pct">${pct}%</span>
        </li>`;
      })
      .join("");
    requestAnimationFrame(() =>
      document.querySelectorAll(".bar-fill").forEach((b) => (b.style.width = b.dataset.w + "%"))
    );
  }

  function renderTechniques(r) {
    $("tech-empty").hidden = r.techniques.length > 0;
    $("tech-list").innerHTML = r.techniques
      .map(
        (t) => `<li style="--c:${t.color}">
          <div class="tech-top"><span>${escapeHTML(t.label)}</span><span class="tech-count">${t.count}×</span></div>
          <div class="tech-desc">${escapeHTML(t.desc)}</div>
          <div class="tech-ex">${t.examples.map((e) => (/^["“]/.test(e) ? escapeHTML(e) : "“" + escapeHTML(e) + "”")).join(", ")}</div>
        </li>`
      )
      .join("");
  }

  function renderHighlights(r) {
    let html = "";
    let pos = 0;
    r.matches.forEach((m, i) => {
      html += escapeHTML(r.text.slice(pos, m.start));
      const t = TECHNIQUES[m.tech];
      html += `<mark class="hl" tabindex="0" data-i="${i}" style="--c:${t.color}" aria-label="${escapeHTML(t.label)}: ${escapeHTML(m.text)}">${escapeHTML(m.text)}</mark>`;
      pos = m.end;
    });
    html += escapeHTML(r.text.slice(pos));
    $("highlighted").innerHTML = html;
  }

  function showDetail(i) {
    const m = current.matches[i];
    const t = TECHNIQUES[m.tech];
    document.querySelectorAll("mark.hl.active").forEach((el) => el.classList.remove("active"));
    const el = document.querySelector(`mark.hl[data-i="${i}"]`);
    if (el) el.classList.add("active");

    const emos = { ...m.emo };
    m.also.forEach((a) => Object.keys(a.emo).forEach((k) => (emos[k] = (emos[k] || 0) + a.emo[k] * 0.5)));
    const emoChips = Object.entries(emos)
      .sort((a, b) => b[1] - a[1])
      .map(([k]) => `<span class="chip" style="--c:${EMOTIONS[k].color}">${EMOTIONS[k].label}</span>`)
      .join("");
    const also = m.also
      .map((a) => `<span class="chip" style="--c:${TECHNIQUES[a.tech].color}">${escapeHTML(TECHNIQUES[a.tech].label)}</span>`)
      .join("");
    const rep =
      m.rep === undefined ? "" : m.rep === "" ? `<p><strong>Rewrite:</strong> removed</p>` : `<p><strong>Rewrite:</strong> “${escapeHTML(m.rep)}”</p>`;

    const d = $("detail");
    d.style.setProperty("--c", t.color);
    d.innerHTML = `<h3>${escapeHTML(t.label)}</h3>
      <p><strong>Flagged:</strong> “${escapeHTML(m.text)}”</p>
      <p class="muted">${escapeHTML(m.note || t.desc)}</p>
      ${emoChips ? `<p><strong>Targets:</strong> ${emoChips}</p>` : ""}
      ${also ? `<p><strong>Also:</strong> ${also}</p>` : ""}
      ${rep}`;
    d.hidden = false;
  }

  function renderRewrite() {
    if (!current) return;
    const marked = $("show-changes").checked;
    const view = $("rewrite");
    view.classList.toggle("plain", !marked);
    view.innerHTML = current.rewrite.segments
      .map((s) => {
        if (!s.changed) return escapeHTML(s.text);
        if (s.removed) return `<del class="rm" title="Removed">${escapeHTML(s.was)}</del>`;
        return `<ins class="chg" title="Was: ${escapeHTML(s.was)}">${escapeHTML(s.text)}</ins>`;
      })
      .join("");
  }

  // ---------- events ----------
  $("analyze").addEventListener("click", run);
  input.addEventListener("input", updateWordCount);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); run(); }
  });
  $("sample").addEventListener("change", (e) => {
    const key = e.target.value;
    if (!key) return;
    input.value = SAMPLES[key];
    e.target.value = "";
    updateWordCount();
    run();
  });
  $("clear").addEventListener("click", () => {
    input.value = "";
    updateWordCount();
    $("results").hidden = true;
    input.focus();
  });
  $("show-changes").addEventListener("change", renderRewrite);
  $("copy").addEventListener("click", async () => {
    if (!current) return;
    const btn = $("copy");
    try {
      await navigator.clipboard.writeText(current.rewrite.plain);
      btn.textContent = "Copied";
    } catch {
      btn.textContent = "Copy failed";
    }
    setTimeout(() => (btn.textContent = "Copy"), 1500);
  });

  const hl = $("highlighted");
  const pick = (e) => {
    const mark = e.target.closest("mark.hl");
    if (mark) showDetail(Number(mark.dataset.i));
  };
  hl.addEventListener("mouseover", pick);
  hl.addEventListener("click", pick);
  hl.addEventListener("focusin", pick);

  updateWordCount();
})();
