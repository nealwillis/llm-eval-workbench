# LLM Eval Workbench

An interactive LLM-as-judge evaluation, cost-latency and regression workbench. It is a 100% static site ($0/month to host) that lets you inspect multi-model eval runs across commits, down to the individual case, output diff and judge rationale.

**Live demo: https://llm-eval-workbench.vercel.app**

![Case-by-case diff inspector showing a regressed case: Claude Sonnet billed 0.25 h where the rubric requires 0.3 h, next to a passing GPT-4o-mini output and both judge rationales](docs/screenshot.png)

| Overview and regression chart | Model comparison matrix |
| --- | --- |
| ![Overview: KPI cards, pass rate by commit with the CI gate line, and the selected commit's gate result](docs/overview.png) | ![Model comparison: accuracy, latency and cost matrix, tradeoff chart and failure-mode taxonomy](docs/matrix.png) |

## What is real and what is simulated

The bundled artifacts are **sample benchmark runs**, and the app says so on every screen.

| Part | Status |
| --- | --- |
| Test cases (30 legal activity items, 30 interview snippets), matters, people | Synthetic, written for this repo |
| Model outputs in `public/data/*.json` | Produced by a seeded simulator, not by API calls |
| Token prices | Illustrative list prices, set in `src/eval/suites/index.ts` |
| Judge, scores, rationales, metrics, regression gate | The real pipeline code, run over those outputs |
| Live BYOK runner and `--mode live` | Real API calls with your own key |

The simulator decides which failure a case hits as a pure function of (suite, case, model, prompt version). Reruns are byte-identical, and a case that regresses on a commit regresses for a stable reason you can open and read.

## The two suites

**Suite A, Legal Time-Entry Extraction.** A captured email, document edit or calendar event becomes a time entry `{ matter_id, hours, description }`. Scored on matter classification, 6-minute billing increment accuracy, description quality and hallucinated figures.

**Suite B, Expert Interview Claim Extraction.** A transcript snippet becomes `{ claims: [{ claim, quote }] }`. Scored on grounded claim extraction, exact quote citation accuracy and a 5-point rubric score.

Each suite has four prompt versions, one per simulated commit, run against Claude Sonnet, GPT-4o-mini and Llama-3.3-70B. In both histories the third commit is a cost optimisation that regresses quality and fails the gate, and the fourth fixes it.

## The views

- **Overview.** Pass rate, average latency, cost per 1K runs and case flips for the selected commit and model, each with its change from the previous commit. A pass-rate chart across commits with the gate threshold drawn in, and a commit-over-commit delta table.
- **Model comparison.** Accuracy vs. cost vs. p50/p95 latency for all three models on the same cases, a tradeoff chart, and the failure-mode taxonomy (wrong matter, billing increment error, missed citation, hallucinated figure, format violation and so on).
- **Case inspector.** All 30 cases, filterable by pass/fail, failure category, regressions only, or text. Clicking a row opens the prompt/input, the expected rubric, Model A and Model B outputs with differing tokens highlighted, and the judge's rationale for each. Model B can be pinned to another commit to diff a model against its earlier self.
- **Live BYOK runner.** Paste an Anthropic or OpenAI key and run one case live. The key is held in React state only. It is never written to storage and is sent only to the provider's API, straight from your browser. Reloading the tab discards it.

## How the rubric judge works

The judge is a hybrid, in `src/eval/suites/*.ts` and `src/eval/util.ts`. The same code runs in CI and in the browser.

1. **Deterministic checks** cover everything that has a right answer:
   - the matter id equals the expected matter;
   - `hours` equals the tracked minutes rounded up to the next 0.1 h;
   - every quote is an exact, contiguous span of the transcript after whitespace normalisation;
   - every figure in the output also appears in the source, which is how hallucinated amounts and dates are caught;
   - the whole response parses as one schema-valid JSON object.
2. **One LLM-judged criterion per suite** covers what needs judgement: description quality in Suite A, the 5-point rubric in Suite B. In live runs a judge model receives the source, the candidate output and the rubric, and returns `{ "score", "rationale" }`. In simulated runs a heuristic stands in for it, so the sample data needs no API calls.
3. **Scoring.** Each criterion has a weight and a `hard` flag. The case score is the weighted sum. A case passes when the score reaches the pass bar (0.80) and no hard criterion failed. A failed case is filed under the first criterion it fails in a fixed priority order, which gives the failure-mode taxonomy.

`npm run samples` asserts that every gold reference output scores 100% under the judge, so the rubric and the test data cannot drift apart unnoticed.

## Architecture

```
src/eval/              framework-free pipeline, shared by CLI and UI
  suites/legal.ts      cases, prompt versions, judge, simulator for Suite A
  suites/claims.ts     the same for Suite B
  runner.ts            simulateCase() and runCaseLive()
  providers.ts         fetch-based Anthropic / OpenAI / Groq clients, no SDKs
  metrics.ts           pass rate, p50/p95, cost per 1K, case flips, evaluateGate()
scripts/
  run-eval.ts          CI entry point: run, append to history, enforce the gate
  build-samples.ts     replays four commits to regenerate public/data/*.json
  verify.mjs           headless-browser smoke test and screenshots
public/data/*.json     the artifacts the UI loads
src/views/             Overview, Matrix, Inspector, Byok
```

The UI is a pure function of the JSON artifact. It fetches `data/<suite>.json` at runtime and computes every number client-side. There is no server, database or build-time data step, and `base: './'` in `vite.config.ts` makes `dist/` work at a domain root or under a sub-path without configuration.

## CI regression gate

`scripts/run-eval.ts` is what CI runs on a pull request:

1. Run every case against every model with the prompt version under test.
2. Judge each output and compute the metrics.
3. Read the previous artifact as the baseline, which is the last commit in the history.
4. Append this commit's runs and write `eval-artifacts/<suite>.json`.
5. Exit `1` if the gate model's pass rate is below `--threshold` (default 85%) or dropped more than `--max-drop` (default 5 points) against the baseline.

```bash
npm run eval -- --suite legal-time-entry               # latest prompt: gate passes, exit 0
npm run eval -- --suite claim-extraction --prompt v3   # the regressed prompt: gate fails, exit 1
```

```
✗ GATE FAILED — pass rate 80.0% is below the 85.0% threshold; pass rate dropped 16.7 pts vs. baseline (max 5.0)
```

[`.github/workflows/eval-ci.yml`](.github/workflows/eval-ci.yml) runs both suites as a matrix on pull requests that touch prompts, the judge or the harness. It writes a results table to the job summary, uploads the artifact, and fails the check when the gate fails. With no secrets configured it runs the simulated models. Add `ANTHROPIC_API_KEY` (and optionally `OPENAI_API_KEY`, `GROQ_API_KEY`) as repository secrets and it switches to `--mode live`, skipping any model without a key.

To publish a new run in the workbench, copy the uploaded artifact over `public/data/<suite>.json` and redeploy.

## Local setup

Requires Node 22 or newer.

```bash
git clone https://github.com/nealwillis/llm-eval-workbench.git
cd llm-eval-workbench
npm install
npm run dev          # http://localhost:5173
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server |
| `npm run build` | `tsc --noEmit`, then a production build into `dist/` |
| `npm run preview` | Serve `dist/` on http://localhost:4173 |
| `npm run typecheck` | Typecheck the app and the scripts |
| `npm run eval -- --suite <id>` | Run a suite and enforce the gate (see flags at the top of `scripts/run-eval.ts`) |
| `npm run samples` | Regenerate the bundled sample artifacts |
| `npm run verify` | Smoke-test a running preview in headless Chromium and refresh the screenshots |

`npm run verify` uses `playwright-core` with a Playwright-cached Chromium if one exists, otherwise your installed Chrome.

### Live runs from the CLI

```bash
export ANTHROPIC_API_KEY=...   # required: the gate model is Claude Sonnet
export OPENAI_API_KEY=...      # optional
export GROQ_API_KEY=...        # optional, used for Llama-3.3-70B
npm run eval -- --suite legal-time-entry --mode live
```

A full live run makes about 60 calls per model: 30 cases plus 30 judge calls. Model ids and prices live in `src/eval/suites/index.ts`.

## Deploying

`dist/` is plain static files. On Vercel, import the repo and accept the detected Vite settings, or run `vercel deploy --prod`. On GitHub Pages, publish `dist/`; the relative base path means project sites work without a `base` change.

## Adding a suite

Create `src/eval/suites/<name>.ts` exporting a `SuiteDef` (cases, prompt versions, criteria, a `judge` function and a simulator table), register it in `src/eval/suites/index.ts`, add its id to `SuiteId`, and run `npm run samples`. The UI picks it up from the artifact.

## License

MIT. See [LICENSE](LICENSE).
