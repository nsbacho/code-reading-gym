# Exercise format (draft 6)

Code snippets and their questions live in JSON files in `content/java/`. The app shows them, and `tools/check.mjs` proves their answers by running the Java. `content/java/level-2.json` is the reference example.

The app asks one question at a time. Snippets take turns in sets of eight, in file order. A set's first round asks each snippet's first question, the next round its second, and so on. A set that hasn't been seen yet comes before the second round of an earlier one. Add new snippets at the end of the file, eight at a time, so that the rounds in saved progress stay the same. After the feedback, the learner can choose one more question about the same code, "Go deeper".

## One snippet

| Field | What it holds |
| --- | --- |
| `id` | A short name that never changes, because saved progress uses it |
| `status` | `draft` or `ready` |
| `level` | 1 to 5 |
| `title` | Shown above the code. It must not give away an answer |
| `topics` | AP CSA topic numbers, such as `4.5` |
| `trap` | The one misreading the snippet is built around. Never shown |
| `intro` (optional) | What the code is meant to do, or a precondition |
| `code` | The code, as a list of lines |
| `usage` (optional) | Code that uses it, shown below `code`, as a list of lines |
| `takeaway` | One sentence to remember |
| `questions` | Two or more questions, in the order of the rounds |
| `followUp` | Different code that sets the same trap, with one `question`. It comes back the day after a miss, or as a review a week after a correct answer |
| `proofs` (optional) | Claims made in the feedback, checked by running them. Never shown |

## One question

| Field | What it holds |
| --- | --- |
| `id` | A short name that never changes. It can't be `follow-up` |
| `type` | `output-prediction`, `code-tracing`, `references`, `algorithm-recognition`, `summarizing`, `logical-error`, `edge-cases` or `comparing-solutions` |
| `change` (optional) | Pairs of old and new text that change the code for this question. Each old text must appear exactly once |
| `intro` (optional) | Replaces the snippet's `intro` |
| `prompt` | The question. Put code in backticks |
| `input` (optional) | A Java expression shown below the prompt, such as a call |
| `answer` | One of the kinds below |
| `explanation` | Needed for every kind except `explain` |
| `picture` (optional) | A plain-text diagram shown after answering |
| `deeper` | One more question about the same code, with its own `prompt`, `answer` and so on |

| Answer `kind` | Fields | Marked by |
| --- | --- | --- |
| `value` | `expected` or `throws`, and `commonWrong`, a list of `why` with `text` or `error: true` | The app |
| `output` | `expected` and `commonWrong`, a list of `text` and `why`. Spacing must match | The app |
| `trace` | `columns`, `rows` and `commonWrong`, a list of `rows` and `why` | The app |
| `explain` | `model`, `lookFor` and `slips`, a list of `says` and `why` | The learner or an AI |

- A capital first letter where the key has a lowercase one still counts as correct, with a note, because iPad handwriting can add it. If capitals are the point of a question, list the capitalized answer in `commonWrong`.
- `canError: true` shows an Error button beside a `value` answer. Use it on some questions whose answer isn't an error too, so that the button doesn't give the answer away.
- `throws` is the exact Java exception name.
- `code: true` gives an `explain` answer a box for writing code. Use it when the answer is, or could be, Java.
- `lookFor` holds yes-or-no questions the learner asks about their own answer. "Yes" always means the answer is good.
- `slips` holds likely misreadings. Give a counterexample wherever there is one.
- A trace needs exactly one `// checkpoint` line, placed where a row should be recorded.

## How answers are proved

- A `value` answer prints its `input` after the `usage` code. To print something else, give the question a `check` with a `run` statement.
- An `output` answer is compared with what the code prints.
- For "suppose this line changed" questions, `check.replace` works like `change`, but the learner doesn't see it.
- `proofs` work the same way: a `claim`, an optional `replace` and `run`, and the `expected` output. Set `useUsage` to true to include the `usage` code.

The checker can't judge written answers, wording or level. A person has to do that.

## Writing rules

- Ask for one specific thing. If a prompt says "and", it is probably two questions.
- Say what form the answer takes when it isn't obvious, such as "in one sentence".
- Put every piece of code in backticks, in feedback too: expressions, arrays, strings and keywords such as `` `if` ``. The app shows them in purple.
- Write method names with parentheses, such as `` `first()` ``. The checker reports the ones it can find.
- When a question changes an operator, write out the whole comparison, because the code may hold the same operator elsewhere.
- When parts of the code swap places, say whether each condition moves together with its block.
- Keep the code to about 20 lines of at most 44 characters, so that it fits on a phone without scrolling sideways.
- Build the snippet around one trap. Choose inputs for which the misreading gives a different answer from the correct one.
- Make each question need a fresh reading. If memory of the last round is enough to answer it, change the code.
- Don't let an earlier question's feedback give away a later one.
- Stay within AP CSA. No `long`, `char` or `float`, no `++x`, no `++` inside an index, no inheritance, only rectangular 2D arrays, and no writing recursion.

## The archive

`content/archive/` holds exercises from the first version of the app, in the older draft 5 format. The app uses them only to show answers saved back then. Correct their wording if it is wrong or unclear, but never change their ids, code or answer kinds, and never remove them.
