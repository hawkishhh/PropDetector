# Propaganda Filter

Paste any text and get:

- **Flagged phrases**, highlighted inline and color-coded by technique (hover or tap for details)
- **An emotion breakdown** of what the text is trying to make you feel (fear, anger, disgust, contempt, resentment, distrust, urgency, guilt, pride, belonging, hope)
- **An overall manipulation score** (0–100) with a short verdict
- **A neutralized rewrite** with loaded wording swapped or removed

It is a static site: plain HTML, CSS and JavaScript with no build step and no server. Everything runs in the browser, so nothing a user pastes is sent anywhere.

## Deploy on GitHub Pages

1. Create a new repository on GitHub (it can be public, or private on a paid plan).
2. Upload every file in this folder to the root of the repo (`index.html`, `styles.css`, `rules.js`, `analyzer.js`, `app.js`, `.nojekyll`, `README.md`). On the web UI: **Add file → Upload files**, drag them in, commit.
3. Go to **Settings → Pages**. Under **Build and deployment**, set **Source** to *Deploy from a branch*, pick `main` and `/ (root)`, and save.
4. After a minute the site is live at `https://<your-username>.github.io/<repo-name>/`.

Or from a terminal:

```bash
git init
git add .
git commit -m "Propaganda Filter"
git branch -M main
git remote add origin https://github.com/<you>/<repo>.git
git push -u origin main
```

Then turn on Pages as in step 3.

To run it locally, just open `index.html` in a browser.

## Files

| File | What it does |
|---|---|
| `index.html` | Page layout |
| `styles.css` | Styling (light and dark mode follow the system setting) |
| `rules.js` | **The lexicon.** All techniques, emotions, phrases, weights and rewrite substitutions |
| `analyzer.js` | Detection engine: matching, overlap resolution, scoring, emotion tallies, rewrite |
| `app.js` | Connects the engine to the page |

## How detection works

`rules.js` defines 20 techniques (loaded language, name-calling, dehumanization, fear appeal, us vs. them, absolutes, urgency, bandwagon, false dilemma, vague authority, hidden-enemy framing, glittering generalities, flag-waving, thought-terminating clichés, grievance, guilt pressure, discrediting/scare quotes, whataboutism, shouting, repetition). Each phrase or pattern has:

- a **weight** (how much it counts toward the score)
- the **emotions** it targets
- optionally a **neutral replacement** for the rewrite

The analyzer also detects ALL-CAPS shouting, stacked `!!!`/`?!`, scare quotes around a word or two, and any three-word phrase repeated three or more times.

When matches overlap, the heavier (then longer) one wins and the other is listed under "Also" in the detail panel. The score is based on weighted hits per 100 words plus a bonus for each extra distinct technique, run through a curve that caps at 100.

### Adding or tuning rules

Open `rules.js` and add to any `group(...)` call:

```js
group("fear", 1.5, { fear: 1, urgency: 0.3 }, [
  "plain phrase",                       // flagged only
  ["loaded phrase", "neutral phrase"],  // flagged and replaced in the rewrite
  ["phrase to delete", ""],             // flagged and removed in the rewrite
  "re:regex (?:source|here)",           // flagged by regular expression
  { re: "regex", rep: "replacement", w: 2 },  // regex with its own rewrite and weight
]);
```

Matching is case-insensitive and whole-word. In plain phrases, a space or hyphen matches either one, and `'` also matches a curly `’`.

The score thresholds and curve are in `analyzer.js` (`verdictFor` and the `score =` line).

## Limits

This is a wording-based heuristic, not a fact checker. It can't tell when propaganda is being quoted or criticized, it misses sarcasm, and it can't catch lies written in calm, neutral language. Some flagged words are sometimes the accurate ones. Treat its output as a prompt to read more carefully, not a verdict.
