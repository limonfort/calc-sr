# Calculus SR

Anki-style spaced repetition for Stewart's *Calculus: Early Transcendentals* (8e), Chapters 1–5.3.
Gemini writes a new set of exercises every time you study a section. You type your answers; nothing gets graded by buttons.

## Install

**macOS** (Apple Silicon or Intel): paste this into Terminal:

```bash
curl -fsSL https://raw.githubusercontent.com/limonfort/calc-sr/main/install.sh | bash
```

You can also download the `.dmg` from [Releases](https://github.com/limonfort/calc-sr/releases/latest). The app isn't signed with an Apple Developer ID, so the first time you open it from a DMG, macOS blocks it. Go to System Settings → Privacy & Security → Open Anyway. The install command above avoids that.

**Windows**: download [Calculus-SR-Setup.exe](https://github.com/limonfort/calc-sr/releases/latest/download/Calculus-SR-Setup.exe). SmartScreen may warn about an unknown publisher; click More info → Run anyway.

**Updates are automatic.** On launch the app checks the latest release, downloads it in the background and restarts into it. It never restarts during a study session. The version is shown in the bottom-right corner.

On first launch it asks for a Gemini API key (free from aistudio.google.com/apikey). The key is encrypted with the system keychain.
Progress is saved in `~/Library/Application Support/Calculus SR/data.json` (macOS) or `%APPDATA%\Calculus SR\data.json` (Windows), so updates don't touch it.

## Develop / release

```bash
npm start            # run from source
npm run dist:mac     # local macOS build into dist/
```

Releases are cut by pushing a tag. Bump `version` in package.json, commit, then `git tag -a vX.Y.Z -m "release notes"` and `git push --follow-tags`.
GitHub Actions builds the macOS (arm64 + x64) and Windows installers and publishes the release, using the tag message as the release notes.
Versioning: patch for fixes, minor for new features, major for big overhauls.

## How it works

- **Statuses**: Not assessed → Need to learn / Weak / Learned. You can set them yourself (⚙ on a row, or Set Status in the overview).
- **Marking a section Learned** schedules its first review for tomorrow. After that, Anki's SM-2:
  - every answer right, no hints → Good (interval × ease: 1 → 3 → 8 → 20 days…)
  - every answer right but you used a hint → Hard (interval × 1.2, ease −15%)
  - any wrong answer → Again: the section drops to **Weak**, comes back tomorrow, ease −20%
- **Wrong answers** get a short note on what went wrong, filed under the topic you missed. You see them on the section page, and the next generated set targets them. A topic clears once you get it right in a later session.
- **Practice** on a section that isn't due doesn't change the schedule, but mistakes still count.

## Answer checking

Your answer is compared to the key numerically, so equivalent forms count (`1/x` = `x^{-1}`, `+C` is handled, lists can be in any order).
Before you see an exercise, its answer key is checked numerically (derivatives, antiderivatives, limits, definite integrals). Exercises whose key fails are thrown out.
If the checker can't decide, Gemini decides. If the checker is wrong, press **I was right**.

Typing: `/` fraction, `^` power, `sqrt`, `pi`, `oo` (∞), `DNE`. The functions `sin`, `ln` and so on format themselves as you type.

## Files

- `src/prompts.js`: the generation and grading prompts and their JSON schemas
- `src/syllabus.js`: sections and topics; topics are the units weak spots are tracked by
- `src/srs.js`: scheduling
- `src/check.js`: answer checking and answer-key verification
