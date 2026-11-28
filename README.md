# HackEval — AI Hackathon Master Evaluator

Full-stack **Student Submission Portal** (`/`), dedicated **Admin & Faculty Evaluation Studio** (`/admin`), **27-stage Evaluation Engine**, and fixed **n8n Workflow JSONs** (`workflow/`).

## Features
- **Student Portal (`/`):**
  - Clean 2-step frosted-glass submission wizard (`1. Team & Idea` -> `2. Links & Prompts`) validating 9 mandatory fields (`Team_ID`, `Team_Name`, `Project_Title`, `Student_Names`, `Problem_Statement`, `GitHub_URL`, `Live_Website_URL`, `Frontend_Prompt`, `Backend_Prompt`).
  - Live prompt token estimation, accessible validation error summaries, **Track Score** lookup, **Edit & Resubmit** flow, and printable HTML/PDF evaluation reports.
- **Admin & Faculty Studio (`/admin`):**
  - **Overview:** Batch workflow runner (up to 5 pending teams), KPI widgets, and live node-by-node execution trace.
  - **Submissions:** Filter by status (`Pending`, `Evaluated`, `Approved`, `Review Required`, `Incomplete`), inspect GitHub/Live links, re-queue, or run single-team evaluation.
  - **Faculty Review:** Adjust scores (`Faculty_Adjusted_Score`), add reviewer comments, and sync directly to `Submissions`, `Analytics`, and `Leaderboard`.
  - **Leaderboard & AI/CLEAR Details:** Ranked podium/table, CSV export, and per-criterion CLEAR (`C, L, E, A, R`) breakdown.
- **Fixed n8n Workflows (`workflow/`):**
  - `workflow/ai-hackathon-evaluator.fixed.json` (screenshot-free, `Problem_Statement` schema aligned, HTML-escaped report, resilient `14c` evaluator).
  - `workflow/student-submission-webhook.json` (companion webhook ingest workflow).

## Run Locally
```bash
npm install
npm run dev
```
- Student Portal: `http://localhost:3000`
- Admin Studio: `http://localhost:3000/admin`

## Verification
```bash
npx tsc --noEmit
npm run lint
npm test
npm run build
```
