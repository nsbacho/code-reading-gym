# Code Reading Gym

An offline web app for practicing reading Java, for AP Computer Science A and beyond. You read a short piece of code, answer one question about it, and get feedback aimed at likely misreadings. The same code comes back in later rounds with a different question, sometimes with a small change. Anything you miss comes back on a later day with different code.

Progress stays on your device. There are no accounts, and nothing you type is sent anywhere.

**`content/` contains the answers.** Don't read it if you want to solve the exercises fresh.

## Run it

You need Node 22 or later, and JDK 17 or later to check exercises.

```sh
npm install
npm run dev            # open the app while working on it
npm run build          # build the app into dist/
```

## Check it

```sh
npm run check          # run every exercise's answers in Java
npm test               # marking and progress rules
npm run test:checker   # the exercise checker itself
npm run test:app       # the app in a browser, at iPhone and iPad sizes
```

`npm run test:app` needs a browser. Run `npx playwright install chromium` once first.

## Where things are

| Path | What it holds |
| --- | --- |
| `content/java/` | The code snippets and their questions, one file per level |
| `content/archive/` | Exercises from the first version, kept so that old answers can still be read |
| `docs/exercise-format.md` | How to write a snippet and its questions |
| `tools/check.mjs` | Checks snippets and runs their answers in Java |
| `src/marking.ts` | How answers are marked |
| `src/progress.ts` | Rounds, mistakes and follow-ups |
| `src/App.tsx` | The screens |

Written answers are rated by the learner for now. They are saved in full, and each rating records who gave it, so that AI feedback can be added later.
