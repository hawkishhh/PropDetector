/*
 * rules.js — the lexicon behind the propaganda filter.
 *
 * Everything the analyzer knows lives here, so you can tune it without
 * touching the engine. Each group() call adds one family of phrases:
 *
 *   group(technique, weight, emotions, terms)
 *
 *   technique  key from TECHNIQUES below
 *   weight     how strongly one hit counts toward the score (0.3 – 3)
 *   emotions   which feelings the phrase is trying to provoke, e.g. { fear: 1, anger: 0.5 }
 *   terms      list of:
 *                "plain phrase"                 flagged, left alone in the rewrite
 *                ["loaded phrase", "neutral"]   flagged and swapped in the rewrite ("" deletes it)
 *                "re:regex source"              flagged by regular expression
 *                { re: "regex", rep: "text" | fn, w: weight }   regex with rewrite / own weight
 *
 * Matching is case-insensitive and only on whole words. Spaces and hyphens in
 * plain phrases match either one ("so-called" also matches "so called"), and a
 * straight apostrophe also matches a curly one.
 */
(function (root) {
  "use strict";

  const TECHNIQUES = {
    loaded:       { label: "Loaded language",            color: "#e8590c", desc: "Words picked for emotional charge rather than accuracy. They hand you a verdict instead of a description." },
    namecalling:  { label: "Name-calling & labels",      color: "#d6336c", desc: "Insulting or stereotyping labels that attack people instead of their arguments." },
    dehumanizing: { label: "Dehumanization",             color: "#a61e4d", desc: "Describes people as animals, pests, disease or filth. Historically a step toward justifying harm against them." },
    fear:         { label: "Fear & threat appeal",       color: "#7048e8", desc: "Frames something as an imminent danger to you, your family or your way of life." },
    usvsthem:     { label: "Us vs. them",                color: "#1c7ed6", desc: "Splits the world into a virtuous in-group and a hostile out-group." },
    absolutes:    { label: "Absolutes & exaggeration",   color: "#f59f00", desc: "All-or-nothing words that overstate the case and leave no room for exceptions." },
    urgency:      { label: "Urgency & pressure to act",  color: "#e64980", desc: "Pushes you to act or share right now, before you have time to think it over." },
    bandwagon:    { label: "Bandwagon",                  color: "#0ca678", desc: "Claims everyone already believes or does this, so you should too." },
    dilemma:      { label: "False dilemma",              color: "#4263eb", desc: "Offers only two options, usually one good and one terrible, when more exist." },
    authority:    { label: "Vague authority",            color: "#748ffc", desc: "Leans on unnamed experts, studies or sources that you cannot check." },
    conspiracy:   { label: "Hidden-enemy framing",       color: "#9c6644", desc: "Suggests a secret group is hiding the truth or pulling the strings, and that only the writer sees it." },
    glittering:   { label: "Glittering generalities",    color: "#c9a227", desc: "Vague feel-good virtue words that attach positive emotion without making a concrete claim." },
    flagwaving:   { label: "Flag-waving",                color: "#1864ab", desc: "Appeals to national or group pride to justify a position." },
    cliche:       { label: "Thought-terminating cliché", color: "#868e96", desc: "Stock phrases that shut down further thought or discussion." },
    victimhood:   { label: "Grievance & victimhood",     color: "#66a80f", desc: "Casts the reader as persecuted, robbed or ignored, and channels that resentment toward a target." },
    guilt:        { label: "Guilt & shame pressure",     color: "#ae3ec9", desc: "Uses guilt, shame or moral blackmail to push you into agreeing." },
    discrediting: { label: "Discrediting & scare quotes",color: "#1098ad", desc: "Undermines a person, source or term with sneering qualifiers instead of evidence." },
    whatabout:    { label: "Whataboutism",               color: "#5f3dc4", desc: "Deflects criticism by pointing at someone else's wrongdoing instead of answering it." },
    intensity:    { label: "Shouting",                   color: "#fa5252", desc: "ALL CAPS and stacked punctuation that simulate anger and urgency." },
    repetition:   { label: "Repetition",                 color: "#20c997", desc: "The same phrase repeated to make it stick, the way slogans work." },
  };

  const EMOTIONS = {
    fear:       { label: "Fear",        color: "#7048e8", desc: "feel threatened or unsafe" },
    anger:      { label: "Anger",       color: "#e03131", desc: "feel angry or outraged" },
    disgust:    { label: "Disgust",     color: "#5c940d", desc: "feel revulsion toward a target" },
    contempt:   { label: "Contempt",    color: "#c2255c", desc: "look down on a person or group" },
    resentment: { label: "Resentment",  color: "#d9480f", desc: "feel wronged, cheated or persecuted" },
    distrust:   { label: "Distrust",    color: "#868e96", desc: "distrust institutions, media or experts" },
    urgency:    { label: "Urgency",     color: "#f08c00", desc: "feel you must act immediately" },
    guilt:      { label: "Guilt",       color: "#862e9c", desc: "feel guilty or ashamed if you don't comply" },
    pride:      { label: "Pride",       color: "#1971c2", desc: "feel proud of your group or nation" },
    belonging:  { label: "Belonging",   color: "#0c8599", desc: "feel part of an in-group" },
    hope:       { label: "Hope",        color: "#2f9e44", desc: "feel hopeful or uplifted" },
  };

  // ---------- helpers ----------
  const norm = (s) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[\s\-–—]+/g, " ").trim();
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&");
  const termSrc = (t) =>
    t.trim().split(/[\s\-]+/).map((p) => esc(p).replace(/'/g, "['’]")).join("[\\s\\-–—]+");

  function pluralize(phrase) {
    const parts = phrase.split(" ");
    let w = parts.pop();
    if (w === "person") w = "people";
    else if (/(s|x|z|ch|sh)$/i.test(w)) w += "es";
    else if (/[^aeiou]y$/i.test(w)) w = w.slice(0, -1) + "ies";
    else w += "s";
    return parts.concat(w).join(" ");
  }
  // nouns(["idiot","person"]) -> idiot→person, idiots→people
  const nouns = (...list) =>
    list.flatMap(([sing, rep, repPl, pl]) => [
      [sing, rep],
      [pl || pluralize(sing), repPl !== undefined ? repPl : rep === "" ? "" : pluralize(rep)],
    ]);

  // "Experts say" -> "some experts say", "studies prove" -> "some studies suggest"
  function softenAuthority(m) {
    let s = m
      .replace(/\bhave (shown|proven|proved)\b/i, "suggest")
      .replace(/\bhas (shown|proven|proved)\b/i, "suggests")
      .replace(/\bproves\b/i, "suggests").replace(/\bprove\b/i, "suggest")
      .replace(/\bconfirms\b/i, "suggests").replace(/\bconfirm\b/i, "suggest");
    if (!/^(some|many|a few)\b/i.test(s)) s = "some " + s.charAt(0).toLowerCase() + s.slice(1);
    return s;
  }

  const RULES = [];
  function group(tech, w, emo, terms) {
    const plain = [];
    const repMap = {};
    for (const t of terms) {
      if (typeof t === "string") {
        if (t.startsWith("re:")) RULES.push({ tech, w, emo, src: t.slice(3) });
        else plain.push(t);
      } else if (Array.isArray(t)) {
        plain.push(t[0]);
        repMap[norm(t[0])] = t[1];
      } else if (t && t.re) {
        RULES.push({ tech, w: t.w ?? w, emo, src: t.re, rep: t.rep });
      }
    }
    if (plain.length) {
      const src = [...new Set(plain)].sort((a, b) => b.length - a.length).map(termSrc).join("|");
      RULES.push({ tech, w, emo, src, repMap });
    }
  }

  // =================================================================
  // LOADED LANGUAGE
  // =================================================================
  group("loaded", 1, { anger: 1, contempt: 0.3 }, [
    ["outrageous", "objectionable"], ["outrage", "controversy"], ["outraged", "upset"], ["disgraceful", "objectionable"],
    ["disgrace", "embarrassment"], ["shameful", "objectionable"], ["betrayal", "failure"],
    ["betrayed", "failed"], ["betrays", "fails"], ["treasonous", "disloyal"], ["treason", "disloyalty"],
    ["scandalous", "controversial"], ["evil", "harmful"], ["wicked", "harmful"], ["sinister", "questionable"],
    ["nefarious", "questionable"], ["corrupt", "questionable"], ["slams", "criticizes"], ["slammed", "criticized"],
    ["blasts", "criticizes"], ["blasted", "criticized"], ["eviscerates", "criticizes"], ["eviscerated", "criticized"],
    ["destroy", "harm"], ["destroys", "harms"], ["destroyed", "harmed"], ["destroying", "harming"],
    ["obliterate", "defeat"], ["obliterated", "defeated"], ["annihilate", "defeat"], ["annihilated", "defeated"],
    ["decimate", "reduce"], ["decimated", "reduced"], ["decimating", "reducing"],
    ["humiliating", "embarrassing"], ["humiliated", "embarrassed"], ["slaughter", "killing"], ["slaughtered", "killed"],
  ]);
  group("loaded", 1, { disgust: 1, anger: 0.3 }, [
    ["disgusting", "objectionable"], ["vile", "objectionable"], ["sickening", "troubling"],
    ["revolting", "objectionable"], ["repulsive", "objectionable"], ["appalling", "troubling"],
    ["horrific", "serious"], ["horrifying", "troubling"], ["filthy", "dirty"], "degenerate", "depraved",
  ]);
  group("loaded", 1, { fear: 1 }, [
    ["catastrophe", "serious problem"], { re: "(?<!natural\\s)disasters?(?!\\s+(?:relief|recovery|response|preparedness|area|areas|zone|declaration|management|aid|fund|insurance|plan|kit))", rep: (m) => (/s$/i.test(m) ? "serious problems" : "serious problem") }, ["catastrophic", "severe"], ["disastrous", "harmful"],
    ["devastating", "severe"], ["devastated", "hurt"], ["toxic", "harmful"], ["poisonous", "harmful"],
    ["rampant", "widespread"], ["out of control", "increasing"], ["skyrocketing", "rising"],
    ["plummeting", "falling"], ["crushing", "heavy"], ["bombshell", "significant"], ["shocking", "notable"],
    ["apocalyptic", "severe"], ["apocalypse", "severe outcome"], ["armageddon", "severe outcome"],
    ["hysteria", "concern"], ["hysterical", "alarmed"],
  ]);
  group("loaded", 1, { contempt: 1 }, [
    ["insane", "extreme"], ["crazy", "extreme"], ["unhinged", "erratic"], ["deranged", "erratic"],
    ["lunacy", "poor judgment"], ["madness", "poor judgment"], ["pathetic", "weak"], ["laughable", "weak"],
  ]);
  group("loaded", 1, { distrust: 0.8, anger: 0.4 }, [
    ...nouns(["regime", "government"], ["extremist", "hardliner"],
      ["puppet", "ally", "allies"], ["stooge", "ally", "allies"], ["mob", "crowd"],
      ["horde", "large group"], ["tyrant", "leader"], ["cabal", "group"]),
    ["radical", "hardline"], ["radicals", "hardliners"], ["radical left", "left"], ["radical right", "right"],
    ["extreme left", "left"], ["extreme right", "right"], ["loony left", "left"], ["loony right", "right"],
    ["the elites", "people in power"], ["the elite", "people in power"], ["elites", "people in power"],
    ["tyranny", "overreach"], ["tyrannical", "overreaching"], ["dictator", "leader"],
    ["propaganda", "messaging"], ["hidden agenda", "goal"], ["sick agenda", "plan"], ["radical agenda", "plan"],
  ]);

  // =================================================================
  // NAME-CALLING (both political directions, plus general insults)
  // =================================================================
  group("namecalling", 2, { contempt: 1, anger: 0.5 }, [
    ...nouns(["idiot", "person"], ["moron", "person"], ["imbecile", "person"], ["clown", "person"],
      ["loser", "person"], ["snowflake", "person"], ["libtard", "opponent"], ["magat", "opponent"],
      ["bootlicker", "supporter"], ["commie", "communist"], ["traitor", "opponent"], ["shill", "advocate"],
      ["grifter", "promoter"], ["useful idiot", "supporter"], ["paid shill", "paid advocate"],
      ["nut job", "person"], ["nutjob", "person"], ["wingnut", "person"], ["moonbat", "person"],
      ["rino", "Republican"], ["cultist", "member"], ["presstitute", "journalist"], ["deplorable", "supporter"]),
    ["sheeple", "people"], ["woke mob", "activists"], ["enemy of the people", "critic"],
    ["enemies of the people", "critics"], ["brainwashed", "persuaded"],
    { re: "fascists?", w: 1.5 },
    { re: "(?:maga|woke|leftist|liberal|conservative|trump|biden|climate|covid|vaccine|anti-vax)\\s+cult", rep: (m) => m.replace(/\s+cult$/i, " movement") },
    "re:(?:a|the|this|their|that)\\s+cult(?:\\s+of)?",
    "re:(?:you|they(?:'re| are)?|these|those|bunch of|total|literal|a bunch of|like)\\s+(?:nazis?|fascists?|commies?|communists?|marxists?|traitors?)",
  ]);
  group("namecalling", 3, { contempt: 1, disgust: 1, anger: 0.5 }, [...nouns(["groomer", "opponent"])]);

  // =================================================================
  // DEHUMANIZATION
  // =================================================================
  group("dehumanizing", 3, { disgust: 1, contempt: 1, fear: 0.4 }, [
    ...nouns(["parasite", "person"], ["cockroach", "person"], ["subhuman", "person"], ["savage", "person"]),
    ["vermin", "people"], ["scum", "people"], ["infestation", "presence"], ["infested", "filled"],
    ["infesting", "filling"], ["swarm of", "group of"], ["swarms of", "groups of"],
    "re:(?:these|those|filthy|dirty|they(?:'re| are)(?: just| nothing but)?)\\s+(?:animals|rats|dogs|pigs|beasts|insects|maggots)",
    "re:(?:is|are)\\s+(?:a\\s+)?(?:cancer|disease|plague|virus|infection|tumou?r)\\s+(?:on|in|to|of|for)",
    "re:breed(?:ing)?\\s+like",
  ]);

  // =================================================================
  // FEAR & THREAT
  // =================================================================
  group("fear", 1.5, { fear: 1, urgency: 0.3 }, [
    ["under attack", "being challenged"], ["under siege", "under pressure"],
    ["existential threat", "serious risk"], ["no one is safe", "there are risks"], ["nobody is safe", "there are risks"],
    ["terrifying", "concerning"], ["nightmare", "difficult situation"], ["doomed", "at risk"],
    ["chaos", "disorder"], ["chaotic", "disorderly"], ["lawlessness", "disorder"], ["lawless", "disorderly"],
    ["dangerous", "risky"], ["invaders", "newcomers"], ["flood of", "large number of"],
    ["ticking time bomb", "growing risk"], ["powder keg", "tense situation"], ["wiped out", "greatly reduced"],
    "point of no return", "you could be next", "you're next", "lose everything", "invasion", "our way of life",
    "re:threat(?:en|ens|ening)?\\s+(?:to\\s+)?(?:our|your)\\s+(?:way of life|children|kids|famil(?:y|ies)|country|nation|freedoms?|safety|future|democracy|jobs|culture|values|homes|lives)",
    "re:end of (?:america|civilization|democracy|our country|the country|the world as we know it|western civilization|life as we know it)",
    "re:coming (?:for|after) (?:you|your|our|us)",
    "re:(?:will|want to|going to|trying to) take (?:away )?(?:your|our)",
    "re:take away (?:your|our)",
    "re:(?:your|our) (?:children|kids|daughters|sons|families) (?:are|will be) (?:in danger|at risk|next|targeted|unsafe)",
    "re:flooding (?:in|into|across|our)",
  ]);

  // =================================================================
  // US VS. THEM
  // =================================================================
  group("usvsthem", 1.5, { belonging: 1, anger: 0.3, distrust: 0.3 }, [
    ["real americans", "Americans"], ["true americans", "Americans"], ["real patriots", "supporters"],
    ["true patriots", "supporters"], ["true believers", "supporters"], ["people like us", "people"],
    ["those people", "that group"], ["the enemy within", "opponents"], ["enemies within", "opponents"],
    "us versus them", "us vs. them", "us vs them", "us against them", "not one of us",
    "not like us", "the enemy", "our side", "their side",
    "re:they (?:hate|despise|look down on|laugh at|want to destroy|want to replace|want to control|don't care about|do not care about|think you(?:'re| are)) (?:us|you|our|your|people|everything)",
    "re:the (?:left|right|liberals|conservatives|democrats|republicans|leftists|right-wingers|globalists|elites|media) (?:wants?|hates?|is trying to|are trying to|will stop at nothing|won't stop|wo not stop)",
  ]);

  // =================================================================
  // ABSOLUTES & EXAGGERATION
  // (only intensifiers get removed in the rewrite; "never"/"always" can be literal)
  // =================================================================
  group("absolutes", 0.4, { anger: 0.2, urgency: 0.1 }, [
    "always", "never", "everyone", "everybody", "no one", "nobody", "all of them", "none of them",
    "without exception", "100%", "100 percent", "unprecedented", "of all time", "in history",
    "in human history", "ever made", "the worst ever", "the biggest ever", "the greatest ever", "nothing but",
    ["totally", ""], ["completely", ""], ["absolutely", ""], ["utterly", ""], ["literally", ""],
    ["undeniably", ""], ["unquestionably", ""], ["without a doubt", ""], ["beyond any doubt", ""],
    ["every single", "every"],
  ]);

  // =================================================================
  // URGENCY / CALL TO ACTION
  // =================================================================
  group("urgency", 1.5, { urgency: 1, fear: 0.3 }, [
    ["act now", "consider acting"], ["before it's too late", ""], ["before it is too late", ""],
    ["don't wait", ""], ["time is running out", "time is limited"], ["the clock is ticking", "time is limited"],
    ["last chance", "chance"], ["now or never", "soon"], ["must be stopped", "should be opposed"],
    ["we must act now", "we should act"], ["we can't wait", "we should act soon"], ["urgent", "important"],
    ["urgently", "soon"], ["don't miss out", ""], ["limited time only", "for a limited time"],
    ["spread the word", "share if you agree"], ["fight back", "respond"], ["rise up", "speak up"],
    "every second counts", "while supplies last", ["enough is enough", ""], "stand up and fight",
    "we will not be silent", "we will not be silenced",
    "re:share (?:this|it)(?: (?:now|everywhere|far and wide|with everyone))?",
    { re: "before (?:it|this|they) (?:gets? |is |are )?(?:deleted|taken down|banned|censored|removed|delete it|take it down|ban it|censor it)", rep: "" },
    "re:take back (?:our|your|the) (?:country|nation|city|streets|future|state|government)",
    "re:only \\d+ (?:left|spots left|remaining)",
  ]);

  // =================================================================
  // BANDWAGON
  // =================================================================
  group("bandwagon", 1.5, { belonging: 1 }, [
    ["everyone knows", "some believe"], ["everybody knows", "some believe"], ["everyone agrees", "some agree"],
    ["it's common knowledge", "it's claimed"], ["it is common knowledge", "it is claimed"],
    ["most people agree", "some people agree"], ["don't be left behind", ""], ["don't get left behind", ""],
    "everyone is talking about", "everyone's talking about", ["everyone is switching", "some people are switching"], ["everyone's switching", "some people are switching"],
    "join the millions", "join the movement", "people are waking up", "the silent majority",
    "no one believes", "nobody believes", "everyone's doing it", "the whole world knows",
    "re:millions of (?:people|americans|voters|patriots|customers|users) (?:already )?(?:agree|know|are|have|love|trust|use)",
    "re:more and more (?:people|americans) (?:are|realize|know|agree)",
    "re:the (?:vast )?majority of (?:americans|people|voters) (?:agree|know|want|support)",
  ]);

  // =================================================================
  // FALSE DILEMMA
  // =================================================================
  group("dilemma", 2, { fear: 0.3, anger: 0.3, belonging: 0.4 }, [
    "with us or against us", "do or die", "only two choices", "only two options",
    "re:(?:you're|you are) (?:either )?with us or (?:you're |you are )?against us",
    "re:either (?:you|we)\\b[^.!?\\n]{1,60}?\\bor\\b",
    "re:there (?:is|are) no (?:middle ground|alternative|alternatives|other (?:way|option|choice))",
    { re: "the only (option|choice|way|solution|answer)", rep: (m) => m.replace(/^the only/i, "one") },
    "re:if you(?:'re| are) not [^.!?\\n]{1,40}?, (?:then )?you(?:'re| are)",
    "re:if you don't [^.!?\\n]{1,40}?, (?:then )?you(?:'re| are)",
    "re:it's (?:us|them) or (?:us|them)",
  ]);

  // =================================================================
  // VAGUE AUTHORITY
  // =================================================================
  group("authority", 1, {}, [
    { re: "(?:experts|scientists|doctors|economists) (?:say|agree|warn|believe|claim|have proven|have shown)", rep: softenAuthority },
    { re: "(?:studies|research) (?:show|shows|prove|proves|have shown|has shown|have proven|has proven|confirms?)", rep: softenAuthority },
    { re: "science (?:says|proves|has proven)", rep: () => "some research suggests" },
    ["it has been proven", "it has been argued"], ["it's been proven", "it's been argued"],
    ["according to experts", "according to some experts"], ["it is well known", "it is claimed"],
    ["it's well known", "it's claimed"], ["top experts", "some experts"], ["leading experts", "some experts"],
    "people are saying", "many people are saying", "a lot of people are saying", "anonymous sources",
    "re:sources (?:say|tell|claim|confirm)", "re:insiders (?:say|reveal|claim)",
  ]);

  // =================================================================
  // HIDDEN-ENEMY / CONSPIRACY FRAMING
  // =================================================================
  group("conspiracy", 2, { distrust: 1, fear: 0.4 }, [
    ["they don't want you to know", "consider"], ["what they don't want you to know", "this"],
    ["wake up", "look closely"], ["open your eyes", "look closely"],
    ["do your own research", "check multiple sources"], ["it's no coincidence", "it may be related"],
    ["it is no coincidence", "it may be related"], ["not a coincidence", "possibly related"],
    ["deep state", "government officials"], ["shadow government", "government officials"],
    ...nouns(["globalist", "internationalist"]), ["puppet masters", "influential people"],
    ["pulling the strings", "influencing events"], ["the powers that be", "those in power"],
    ["big pharma", "pharmaceutical companies"], ["big tech", "technology companies"],
    ["the official narrative", "the official account"], ["the official story", "the official account"],
    ["psyop", "campaign"], "connect the dots", "cover-up", "coverup", "secret plan", "their agenda",
    "new world order", "plandemic", "false flag", "controlled opposition", "follow the money",
    "red pilled", "redpilled", "the narrative", "they're hiding", "they are hiding",
    { re: "great replacement", w: 3 },
    "re:(?:what )?(?:they|the media|the government|the elites?|big pharma|big tech|the mainstream media)(?: are| is|'re)? (?:not telling|won't tell|will never tell|hiding from|lying to|keeping from) you",
    "re:the truth (?:they|the media) (?:don't want|are hiding|hide)",
    "re:(?:the )?(?:mainstream |corporate |legacy )?media (?:won't|will never|refuses to|doesn't want to|does not want to) (?:tell|report|show|cover)",
    "re:coincidence\\?",
  ]);

  // =================================================================
  // GLITTERING GENERALITIES
  // =================================================================
  group("glittering", 0.5, { hope: 0.6, pride: 0.4 }, [
    "freedom", "freedoms", "liberty", "family values", "traditional values", "our values", "american values",
    "the american dream", "common sense", "common-sense", "god-given", "the right side of history",
    "greatness", "great again", "real change", "a better future", "everyday americans", "everyday people",
    "re:decent (?:people|folks|americans)",
    "re:hard[\\s-]?working (?:people|families|americans|taxpayers|folks)",
  ]);

  // =================================================================
  // FLAG-WAVING
  // =================================================================
  group("flagwaving", 1, { pride: 1, belonging: 0.5 }, [
    ["un-american", "objectionable"], ["anti-american", "objectionable"], ["unpatriotic", "objectionable"],
    "patriotic", "our great nation", "our great country", "the greatest country", "the greatest nation",
    "our founders", "the founding fathers", "our flag", "our troops", "the homeland", "the motherland",
    "the fatherland", "national pride", "god bless america", "our heritage", "true patriot", "real patriot",
    "re:(?:love|loves|loving) (?:this|our|your) (?:country|nation)",
    "re:sacred (?:duty|right|honor|honour|soil)",
  ]);

  // =================================================================
  // THOUGHT-TERMINATING CLICHÉS
  // =================================================================
  group("cliche", 1, { contempt: 0.3 }, [
    ["end of story", ""], ["end of discussion", ""], ["case closed", ""], ["enough said", ""],
    ["say no more", ""], ["let that sink in", ""], ["you can't make this up", ""], ["it's that simple", ""],
    ["make no mistake", ""], "it is what it is", "that's just the way it is", "facts don't care about your feelings",
    "do the math", "the science is settled", "trust the science", "ok boomer", "cope and seethe",
    "stay woke", "boys will be boys", "think about it",
    { re: "(?<=(?:^|[.!?\\n])\\s{0,3})(?:period|full stop)[.!]", rep: "" },
  ]);

  // =================================================================
  // GRIEVANCE & VICTIMHOOD
  // =================================================================
  group("victimhood", 1.5, { resentment: 1, anger: 0.5 }, [
    ["witch hunt", "investigation"], ["witch-hunt", "investigation"], ["rigged", "unfair"],
    ["second-class citizens", "disadvantaged citizens"], ["spit in your face", "disrespect you"],
    ["stabbed in the back", "let down"], "persecuted",
    "re:(?:we|you|christians|conservatives|liberals|progressives|men|women|workers|patriots|americans|believers) (?:are|were|have been) (?:being )?(?:silenced|censored|persecuted|targeted|attacked|replaced|erased|demonized|forgotten|ignored|abandoned)",
    "re:war on (?:christmas|christians|women|men|cops|police|workers|the middle class|science|truth|faith|religion|free speech|families|farmers|guns|the poor|the rich)",
    "re:stolen from (?:you|us|the people|hardworking)",
    "re:forgotten (?:men|women|people|americans|workers)",
    "re:they (?:laugh|are laughing|sneer) at (?:you|us)",
  ]);

  // =================================================================
  // GUILT & SHAME
  // =================================================================
  group("guilt", 1.5, { guilt: 1 }, [
    "shame on you", "you should be ashamed", "how dare you", "complicit", "think of the children",
    "won't somebody think", "if you scroll past", "if you don't share",
    "re:if you (?:really |truly |actually )?(?:cared|care|loved|love) (?:about )?(?:your|this|our|the|yourself)",
    "re:blood on (?:your|their|his|her) hands",
    "re:(?:your|our) (?:children|kids|families|grandchildren|country|nation) (?:are|is) counting on you",
    "re:silence is (?:violence|complicity|consent)",
    "re:what kind of (?:person|parent|american|mother|father|christian|human)",
    "re:any (?:decent|real|true) (?:person|human|parent|american)",
    "re:real (?:men|women|christians|friends|patriots) (?:would|will|don't|do not)",
  ]);

  // =================================================================
  // DISCREDITING
  // =================================================================
  group("discrediting", 1.5, { contempt: 1, distrust: 0.5 }, [
    ["so-called", ""], ["self-proclaimed", ""], ["self-styled", ""], ["fake news", "disputed reporting"],
    ["lamestream media", "news media"], ["lamestream", "mainstream"], ["corporate media", "news media"],
    ["legacy media", "news media"], ["bought and paid for", "funded"], ["junk science", "disputed science"],
    ["supposed experts", "experts"], ["alleged experts", "experts"],
    { re: "fake (?:experts|scientists|doctors|journalists|news outlets)", rep: (m) => m.replace(/^fake\s+/i, "") },
    "a total joke", "a complete joke",
    "re:nobody takes (?:him|her|them|it|this) seriously",
  ]);

  // =================================================================
  // WHATABOUTISM
  // =================================================================
  group("whatabout", 1.5, { resentment: 0.7, anger: 0.5 }, [
    "double standard", "double standards", "the same people who", "crickets",
    "re:(?:but )?what about (?:when|the|all|their|his|her|them)",
    "re:where (?:was|were) (?:the|your|all the|their) outrage",
    "re:where were you when",
    "re:funny how (?:nobody|no one|they)",
    "re:and yet (?:nobody|no one) (?:talks|says|mentions|cares)",
    "re:(?:but|yet) when (?:they|he|she|the left|the right) (?:did|do|does) it",
  ]);

  root.PropagandaRules = { TECHNIQUES, EMOTIONS, RULES, norm };
})(typeof window !== "undefined" ? window : globalThis);
