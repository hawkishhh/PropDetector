/*
 * analyzer.js — the detection engine. Pure functions, no DOM.
 * analyze(text) returns flagged spans, technique and emotion tallies,
 * a 0–100 manipulation score and a neutralized rewrite.
 */
(function (root) {
  "use strict";
  const { TECHNIQUES, EMOTIONS, RULES, norm } = root.PropagandaRules;

  // Compile every rule once.
  const COMPILED = RULES.map((r) => ({
    ...r,
    regex: new RegExp(`(?<![\\w])(?:${r.src})(?![\\w])`, "gi"),
  }));

  const ACRONYMS = new Set(
    ("USA US UK EU UN NATO FBI CIA NSA IRS CDC WHO GDP CEO CFO TV AI OK NASA NFL NBA MLB NHL DNA RNA COVID HIV AIDS " +
     "LGBT LGBTQ MAGA GOP DNC RNC NPR CNN BBC NYC LA DC FAQ PDF URL PM AM EST PST CST UFO ICE ATF DOJ DHS EPA FDA IMF " +
     "OPEC NGO ID PhD MD RN EMT ER ICU IQ TBD ASAP FYI ATM PIN SUV USD EUR GPS PC CPU GPU RAM USB HTML CSS API SQL IT HR " +
     "PR QA UI UX VP NY CA TX FL VA ADHD PTSD OCD UAE USSR PRC DPRK ROK IRA SEC FTC FCC FEC NIH NSF ACLU NAACP NRA SNAP " +
     "WIC NHS RCMP AFL CIO UAW II III IV VI VII VIII IX XI XII").split(/\s+/)
  );
  const STOP = new Set(
    ("a an the and or but if of to in on at by for with from as is are was were be been being it its this that these those " +
     "i you he she we they me him her us them my your his our their not no so do does did have has had will would can could " +
     "should just than then there here what which who whom when where why how all any some more most very too also into out up " +
     "about over again").split(/\s+/)
  );

  const isSentenceStart = (text, i) => {
    let j = i - 1;
    while (j >= 0 && /[\s"“”'‘’(\[*_-]/.test(text[j])) {
      if (text[j] === "\n") return true;
      j--;
    }
    return j < 0 || /[.!?:]/.test(text[j]);
  };
  const capFirst = (s) => s.replace(/[a-z]/i, (c) => c.toUpperCase());

  function applyCase(original, rep, sentenceStart) {
    if (!rep) return rep;
    const letters = original.replace(/[^A-Za-z]/g, "");
    const allCaps = letters.length > 1 && letters === letters.toUpperCase();
    if (sentenceStart) return capFirst(rep);
    if (!allCaps && /^[A-Z]/.test(original.trim())) return capFirst(rep);
    return rep;
  }

  function correctArticle(word, wasCap) {
    const w = word.toLowerCase();
    let an = /^[aeiou]/.test(w);
    if (/^(uni|use|usu|uti|ure|eu|one|once|ubi)/.test(w)) an = false;
    if (/^(hour|honest|honor|honour|heir)/.test(w)) an = true;
    const a = an ? "an" : "a";
    return wasCap ? capFirst(a) : a;
  }

  // ---------- special detectors ----------
  function findCaps(text) {
    const words = [];
    const re = /[A-Za-z][A-Za-z'’]*/g;
    let m;
    while ((m = re.exec(text))) {
      const w = m[0];
      const letters = w.replace(/['’]/g, "");
      const caps = letters.length >= 2 && letters === letters.toUpperCase();
      words.push({ start: m.index, end: m.index + w.length, w, caps, acronym: ACRONYMS.has(letters.replace(/S$/, "")) || ACRONYMS.has(letters) });
    }
    // Group consecutive caps words into runs.
    const shouted = [];
    let run = [];
    const flush = () => {
      const hasReal = run.some((x) => !x.acronym);
      for (const x of run) {
        const len = x.w.replace(/['’]/g, "").length;
        if (!x.acronym && (len >= 3 || (run.length > 1 && hasReal))) shouted.push(x);
        else if (x.acronym && run.length > 2 && hasReal) shouted.push(x);
      }
      run = [];
    };
    for (let i = 0; i < words.length; i++) {
      const x = words[i];
      if (!x.caps) { flush(); continue; }
      if (run.length) {
        const gap = text.slice(run[run.length - 1].end, x.start);
        if (/[a-z]/.test(gap) || gap.length > 4) flush();
      }
      run.push(x);
    }
    flush();
    return shouted;
  }

  function findRepetition(text) {
    const toks = [];
    const re = /[A-Za-z0-9'’]+/g;
    let m;
    while ((m = re.exec(text))) toks.push({ start: m.index, end: m.index + m[0].length, w: norm(m[0]) });
    const counts = new Map();
    for (let i = 0; i + 2 < toks.length; i++) {
      const g = [toks[i], toks[i + 1], toks[i + 2]];
      if (!g.some((t) => !STOP.has(t.w) && t.w.length >= 4)) continue;
      const key = g.map((t) => t.w).join(" ");
      if (!counts.has(key)) counts.set(key, []);
      counts.get(key).push(i);
    }
    const out = [];
    for (const [key, idxs] of counts) {
      if (idxs.length < 3) continue;
      for (const i of idxs) out.push({ start: toks[i].start, end: toks[i + 2].end, phrase: key, count: idxs.length });
    }
    return out;
  }

  // ---------- main ----------
  function analyze(text) {
    const raw = [];

    for (const rule of COMPILED) {
      rule.regex.lastIndex = 0;
      let m;
      while ((m = rule.regex.exec(text))) {
        if (!m[0]) { rule.regex.lastIndex++; continue; }
        raw.push({ start: m.index, end: m.index + m[0].length, text: m[0], tech: rule.tech, w: rule.w, emo: rule.emo, rule });
      }
    }

    const capsWords = findCaps(text);
    for (const c of capsWords)
      raw.push({ start: c.start, end: c.end, text: c.w, tech: "intensity", w: 0.5, emo: { anger: 0.6, urgency: 0.4 }, kind: "caps" });

    const punct = /[!?]{2,}/g;
    let pm;
    while ((pm = punct.exec(text))) {
      if (!pm[0].includes("!") && pm[0].length < 3) continue;
      raw.push({ start: pm.index, end: pm.index + pm[0].length, text: pm[0], tech: "intensity", w: 0.5, emo: { anger: 0.5, urgency: 0.5 }, kind: "punct" });
    }

    const scare = /(?<![A-Za-z])(["“])([A-Za-z][A-Za-z'’\-]*(?: [A-Za-z'’\-]+)?)(["”])(?![A-Za-z])/g;
    let sm;
    while ((sm = scare.exec(text))) {
      if (/(?:said|says|say|asked|asks|replied|replies|wrote|writes|yelled|shouted|answered|word|term|titled|named|nicknamed|spelled|means?)[\s,:]*$/i.test(text.slice(Math.max(0, sm.index - 20), sm.index))) continue;
      raw.push({ start: sm.index, end: sm.index + sm[0].length, text: sm[0], tech: "discrediting", w: 0.7, emo: { contempt: 0.6, distrust: 0.4 }, kind: "scare", inner: sm[2], note: "Possible scare quotes: putting a word in quotation marks to suggest it isn't real or legitimate." });
    }

    for (const r of findRepetition(text))
      raw.push({ start: r.start, end: r.end, text: text.slice(r.start, r.end), tech: "repetition", w: 0.5, emo: { belonging: 0.3 }, kind: "repeat", note: `Repeated ${r.count} times: “${r.phrase}”.` });

    // Resolve overlaps: strongest, then longest, wins. Losers ride along as "also".
    raw.sort((a, b) => b.w - a.w || (b.end - b.start) - (a.end - a.start) || a.start - b.start);
    const owner = new Int32Array(text.length).fill(-1);
    const accepted = [];
    for (const m of raw) {
      let clash = -1;
      for (let i = m.start; i < m.end; i++) if (owner[i] !== -1) { clash = owner[i]; break; }
      if (clash === -1) {
        m.also = [];
        const idx = accepted.push(m) - 1;
        for (let i = m.start; i < m.end; i++) owner[i] = idx;
      } else {
        const host = accepted[clash];
        if (host.tech !== m.tech && !host.also.some((a) => a.tech === m.tech)) host.also.push(m);
      }
    }
    accepted.sort((a, b) => a.start - b.start);

    // Rewrite suggestion for each match.
    for (const m of accepted) {
      m.rep = undefined;
      if (m.kind === "scare") m.rep = m.inner;
      else if (m.kind === "punct") m.rep = m.text.includes("?") ? "?" : ".";
      else if (m.rule) {
        const r = m.rule;
        if (typeof r.rep === "function") m.rep = r.rep(m.text);
        else if (typeof r.rep === "string") m.rep = r.rep;
        else if (r.repMap) m.rep = r.repMap[norm(m.text)];
      }
    }

    // ---------- tallies ----------
    const wordCount = (text.match(/[A-Za-z0-9'’]+/g) || []).length;
    const denom = Math.max(wordCount, 30);
    const tech = {};
    const emo = {};
    let rawScore = 0;
    const addEmo = (map, k) => { for (const e in map) emo[e] = (emo[e] || 0) + map[e] * k; };
    const addTech = (m, k) => {
      const t = (tech[m.tech] ||= { key: m.tech, count: 0, weight: 0, examples: [] });
      t.count++;
      t.weight += m.w * k;
      const ex = m.text.replace(/\s+/g, " ").trim();
      if (t.examples.length < 4 && !t.examples.some((e) => e.toLowerCase() === ex.toLowerCase())) t.examples.push(ex);
    };
    for (const m of accepted) {
      rawScore += m.w;
      addTech(m, 1);
      addEmo(m.emo, m.w);
      for (const a of m.also) {
        rawScore += a.w * 0.5;
        addTech(a, 0.5);
        addEmo(a.emo, a.w * 0.5);
      }
    }

    const density = (rawScore / denom) * 100; // weighted hits per 100 words
    const diversity = Object.keys(tech).length;
    const score = Math.round(100 * (1 - Math.exp(-(density / 18 + Math.max(0, diversity - 1) * 0.05))));

    const emoTotal = Object.values(emo).reduce((a, b) => a + b, 0);
    const emotions = Object.keys(EMOTIONS)
      .map((k) => {
        const v = emo[k] || 0;
        return {
          key: k,
          ...EMOTIONS[k],
          value: v,
          share: emoTotal ? v / emoTotal : 0,
          intensity: Math.round(100 * (1 - Math.exp(-((v / denom) * 100) / 6))),
        };
      })
      .sort((a, b) => b.value - a.value);

    const techniques = Object.values(tech)
      .map((t) => ({ ...t, ...TECHNIQUES[t.key] }))
      .sort((a, b) => b.weight - a.weight);

    return {
      text,
      wordCount,
      matches: accepted,
      techniques,
      emotions,
      score,
      verdict: verdictFor(score),
      rewrite: buildRewrite(text, accepted, capsWords),
    };
  }

  function verdictFor(score) {
    if (score < 12) return { label: "Mostly neutral", desc: "Little to no manipulative language detected." };
    if (score < 40) return { label: "Some persuasive framing", desc: "A few charged words or appeals. Common in opinion writing and advertising." };
    if (score < 60) return { label: "Heavily persuasive", desc: "Leans on emotional appeals more than evidence. Read critically." };
    if (score < 82) return { label: "Strong propaganda markers", desc: "Many manipulation techniques stacked together." };
    return { label: "Saturated with propaganda techniques", desc: "Nearly every line is built to provoke a reaction rather than inform." };
  }

  // ---------- rewrite ----------
  function buildRewrite(text, matches, capsWords) {
    const edits = [];
    for (const m of matches) {
      if (m.rep === undefined) continue;
      let { start, end } = m;
      const ss = isSentenceStart(text, start);
      let out = m.kind === "punct" || m.kind === "scare" ? m.rep : applyCase(m.text, m.rep, ss);
      if (out === "" ) {
        // Swallow the space (and a now-orphaned comma) left by a deletion.
        const prev = text.slice(0, start).replace(/[ \t]+$/, "");
        const prevChar = prev.slice(-1);
        if (text[end] === "," && (prevChar === "," || ss)) end++;
        if (/^[ \t]*(?:[.!?;:]|$)/.test(text.slice(end)) && /,[ \t]*$/.test(text.slice(0, start))) {
          // "Act now, before it's too late." -> drop the comma too
          start = text.slice(0, start).replace(/,[ \t]*$/, "").length;
        } else if (/[ \t]/.test(text[end] || "")) { while (/[ \t]/.test(text[end] || "")) end++; }
        else if (/[ \t]/.test(text[start - 1] || "") && !/[A-Za-z0-9]/.test(text[end] || "")) {
          while (start > 0 && /[ \t]/.test(text[start - 1])) start--;
        }
      }
      edits.push({ start, end, out, was: text.slice(m.start, m.end), capNext: out === "" && ss, tech: m.tech });
    }
    // Lower-case shouted words that no replacement already covers.
    for (const c of capsWords) {
      if (edits.some((e) => c.start < e.end && c.end > e.start)) continue;
      const lower = c.w.toLowerCase();
      const out = isSentenceStart(text, c.start) || c.w === "I" ? capFirst(lower) : lower;
      if (out !== c.w) edits.push({ start: c.start, end: c.end, out, was: c.w, tech: "intensity" });
    }
    edits.sort((a, b) => a.start - b.start);

    const segs = [];
    let pos = 0;
    let pendingCap = false;
    const push = (seg) => {
      if (pendingCap && seg.text) {
        seg.text = seg.text.replace(/[A-Za-z]/, (c) => c.toUpperCase());
        pendingCap = false;
      }
      segs.push(seg);
    };
    for (const e of edits) {
      if (e.start < pos) continue; // overlap safety
      if (e.start > pos) push({ text: text.slice(pos, e.start) });
      push({ text: e.out, was: e.was, changed: true, removed: e.out === "", tech: e.tech });
      if (e.capNext) pendingCap = true;
      pos = e.end;
    }
    if (pos < text.length) push({ text: text.slice(pos) });

    // Fix a/an in front of anything that changed.
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const afterRemoval = i > 0 && segs[i - 1].removed;
      if (!((s.changed && !s.removed) || afterRemoval) || !s.text) continue;
      const wm = s.text.match(/^\s*([A-Za-z]+)/);
      if (!wm) continue;
      let j = i - 1;
      while (j >= 0 && !segs[j].text) j--;
      if (j < 0) continue;
      segs[j].text = segs[j].text.replace(/\b(an?|An?)(\s+)$/, (all, art, sp) => correctArticle(wm[1], /^A/.test(art)) + sp);
    }

    const plain = segs
      .map((s) => s.text)
      .join("")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/[ \t]+([,.;:!?])/g, "$1")
      .replace(/([.!?])\s*\./g, "$1")
      .replace(/,\s*([.!?])/g, "$1")
      .replace(/^[ \t]+/gm, "");
    return { segments: segs, plain, changes: segs.filter((s) => s.changed).length };
  }

  root.PropagandaAnalyzer = { analyze };
})(typeof window !== "undefined" ? window : globalThis);
