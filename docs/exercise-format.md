# Exercise format (draft 5)

Exercises live in JSON files in `content/java/`. The app shows them, and `tools/check.mjs` proves their answers by running the Java. The format can still change while the first exercises are being tested.

`content/java/level-2.json` is the reference example. It uses every answer kind.

## One exercise

| Field | What it holds |
| --- | --- |
| `id` | A short name that never changes, because saved progress uses it |
| `status` | `draft` or `ready` |
| `type` | One of the eight types below |
| `level` | 1 to 5 |
| `title` | Shown above the code. It must not give away an answer |
| `topics` | AP CSA topic numbers, such as `4.5` |
| `trap` | The one misreading the exercise is built around. Not shown before answering |
| `intro` (optional) | What the code is meant to do, or a precondition |
| `code` | The code, as a list of lines |
| `usage` (optional) | Client code shown below `code`, as a list of lines |
| `questions` | Two to four questions, all shown with the code and submitted together |
| `picture` (optional) | A plain-text diagram shown after answering, as a list of lines |
| `takeaway` | One sentence to remember |
| `proofs` (optional) | Claims made in the feedback, checked by running them. Never shown |
| `followUp` | Different code that sets the same trap. It has its own `code`, `questions`, and optional `intro`, `usage` and `proofs` |

The types are `output-prediction`, `code-tracing`, `references`, `algorithm-recognition`, `summarizing`, `logical-error`, `edge-cases` and `comparing-solutions`.

## One question

Each question has an `id`, a `prompt` and an `answer`. `output` and `trace` questions also need an `explanation`.

| Answer `kind` | Fields | Marked by |
| --- | --- | --- |
| `cases` | `rows`, each with an `input`, a `why`, and either `expected` or `throws` | The app |
| `output` | `expected` and `commonWrong`, a list of `text` and `why` | The app |
| `trace` | `columns`, `rows` and `commonWrong`, a list of `rows` and `why` | The app |
| `explain` | `model`, `lookFor` and `slips`, a list of `says` and `why` | The learner, and later an AI |

- `lookFor` holds yes-or-no questions the learner asks about their own answer. "Yes" always means the answer is good.
- `slips` holds likely misreadings. Give a counterexample wherever there is one.
- `throws` is the exact Java exception name.
- A trace needs exactly one `// checkpoint` line, placed where a row should be recorded.

## How answers are proved

- `cases` rows print their `input`. To set something up first, give the question a `check` with a `run` statement, and write `INPUT` where the row's input goes.
- `output` answers are compared with what the code prints.
- For "what if this line changed?" questions, `check.replace` lists pairs of old and new text. The old text must appear exactly once.
- `proofs` work the same way: a `claim`, an optional `replace` and `run`, and the `expected` output. Set `useUsage` to true to include the `usage` code.

The checker can't judge written answers, wording or level. A person has to do that.

## Writing rules

- Stay within AP CSA. No `long`, `char` or `float`, no `++x`, no `++` inside an index, no inheritance, only rectangular 2D arrays, and no writing recursion.
- Build each exercise around one trap. Choose inputs for which the misreading gives a different answer from the correct one.
- Include an empty or smallest input where the code allows one.
- When asking for output, also ask a question that checks the reasoning.
- All of an exercise's questions are on screen together, so don't let one question's wording answer another.
