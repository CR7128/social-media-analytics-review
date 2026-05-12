# Social Media Analytics Review

This is an unofficial student-made review tool. It is not affiliated with or endorsed by any school, course, instructor, or platform.

The site includes a public-safe Social Media Analytics review bank based on distilled course concepts and rewritten practice questions. Replace or extend `public/data/review-content.json` as the course evolves.

## What Is Included

- A review homepage with module summaries, weak-area signals, and quick entry points.
- Practice workspace with 5-question multiple-choice sets, 1-question short-answer sets, random/chapter modes, local/AI question sources, same-topic question replacement, mixed AI/local multiple-choice acceleration, and short-answer prefetching.
- Mistake book with topic distribution visualization and automatic analysis on open.
- End-of-session feedback with wrong-answer distribution, automatic analysis status, and topic-level suggestions.
- A knowledge index with searchable topics, checkpoints, and practice prompts.
- A question bank view with concept, code-explanation, scenario, metric, and short-answer questions.
- Shared message wall served by the backend, including a permanent pinned note.
- Optional server-side AI question generation, short-answer feedback, and mistake analysis.
- Local fallback content when the API is not configured or unavailable.
- A safety check script that scans for common sensitive files and API-key patterns.

AI-generated multiple-choice questions follow a 5-alternative best-answer format modeled on the course review examples. In AI mode, each 5-question multiple-choice set asks for 3 fresh AI questions and fills the rest from the local bank for faster startup. Local fallback questions may include older 4-alternative public-safe rewrites.

## Content Rules

Do not put raw lecture slides, original assignments, real quiz questions, screenshots from a course platform, school logos, instructor photos, or restricted course files in `public/`.

Use `public/data/review-content.json` only for:

- distilled knowledge points;
- short summaries written in your own words;
- rewritten or variant practice questions;
- short-answer style templates and public-safe answer rubrics, without standard-answer text;
- topic-level review suggestions.

Keep private reference material in a folder ignored by git, such as `raw-materials/`, and do not deploy that folder.

## Local Run

```bash
node server.js
```

Then open:

```text
http://localhost:3000
```

If you want optional AI question generation, search support, and mistake analysis, set environment variables on the server. Locally, copy `.env.example` to `.env` and fill in the key, or start the server with an environment variable:

```bash
DEEPSEEK_API_KEY=your_key_here node server.js
```

The frontend never receives the API key. It calls the local backend endpoints under `/api/`. If no key is configured, the site keeps working with the local question bank.

## Deployment

### Render

1. Push this repository to GitHub.
2. Create a Render Web Service from the repo.
3. Use:
   - Build command: leave blank
   - Start command: `node server.js`
4. Add environment variables in Render:
   - `HOST=0.0.0.0`
   - `DEEPSEEK_API_KEY` if AI-generated questions and mistake analysis should work
   - `DEEPSEEK_MODEL` only if you want to override the server default
5. Deploy, then open the Render URL and check the homepage, practice flow, search page, mistake book, and API-backed flows.

This repo also includes `render.yaml` for a simple Render setup.

### Other Node Hosts

Use Node 18 or newer and start the app with:

```bash
node server.js
```

The public entry is `/`. API routes include `/api/messages`, `/api/course-search`, `/api/practice-questions`, `/api/short-answer-feedback`, `/api/mistake-analysis`, `/api/explain`, `/api/generate`, and `/api/ai-status`.

The shared message wall stores runtime messages in `storage/messages.json` by default. Keep `storage/*.json` out of git. On Render, attach a persistent disk or set `MESSAGE_DATA_PATH` to a persistent location if messages need to survive service restarts and redeploys.

## Pre-Deploy Safety Check

Run:

```bash
node scripts/safety-check.js
```

Also manually confirm:

- `.env` is not committed.
- `raw-materials/`, `private-materials/`, and original course files are not deployed.
- `public/data/review-content.json` contains only distilled notes and rewritten practice.
- The visible disclaimer remains on the page.
- No school logo, teacher photo, LMS screenshot, or official-looking branding is used.

## Public URL

The public deployment URL should be added here after Render creates the service.
