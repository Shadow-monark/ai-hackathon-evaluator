# HackEval — AI Hackathon Master Evaluator

Full-stack **Student Submission Portal** (`/`), isolated **Teacher Evaluator Desk** (`/evaluator`), protected **Admin & Monitoring Studio** (`/admin`), **Verification & AI Engine**, and hardened **n8n Workflow JSONs** (`workflow/`).

## Platforms & Roles
- **Student Portal (`/`):**
  - Clean 2-step frosted-glass submission wizard with **Team Access Passcode** protection so no unauthorized party can overwrite another team's submission.
  - Private **Track Your Team Scorecard** unlock (`Team_ID` + Passcode) displaying real GitHub & live deployment telemetry, assigned teacher progress, official feedback, printable HTML/PDF report, and **Edit & Resubmit**.
  - Public non-sensitive standings leaderboard (zero prompts or private notes exposed).
- **Teacher Evaluator Desk (`/evaluator`):**
  - Role-gated workspace where each authenticated Teacher Evaluator sees and scores **only** teams assigned to them by Admin (strict IDOR enforcement).
  - Real GitHub repo tree, live HTTP/DOM audit, student prompts, and interactive 5-criterion 100-point rubric (`Deployment /20`, `Frontend /20`, `Backend /25`, `Evidence /15`, `Prompt Eng /20`).
- **Admin & Monitoring Studio (`/admin`):**
  - One-time **Super Admin Setup** (zero hardcoded passwords) and `HttpOnly` HMAC-signed session auth.
  - **Monitor & Assign:** Teacher roster management (`Add / Disable / Remove`), manual & load-balanced **Auto-Distribute**, per-teacher progress bars & team badges, AI-vs-Teacher score variance detection, and Security Audit Log.
  - **Live Connection Diagnostics:** `Test All Connections` verifies real connectivity & latency to **Gemini AI**, **GitHub API**, **Browserless**, and **n8n Webhook**.

## Security Controls (OWASP-Aligned)
- Salted `scrypt` hashing + constant-time `timingSafeEqual` for Admin passwords, Teacher passcodes, and Team PINs.
- Server-validated `HttpOnly` HMAC-SHA256 sessions with immediate revocation (`tokenVersion` & `active` check).
- Strict SSRF guard (`node:dns/promises` IP inspection + manual redirect hop verification) blocking loopback, RFC1918, link-local, and cloud metadata IPs.
- CSRF `Origin` validation, sliding-window auth/submission rate limiting, sanitized CSV exports, HTML escaping + CSP on reports, and strict HTTP security headers.
- Zero fake seed data and zero fabricated AI scores when Gemini API key is unconfigured.

## Run Locally
```bash
npm install
npm run dev
```
- Student Portal: `http://localhost:3000`
- Evaluator Desk: `http://localhost:3000/evaluator`
- Admin Studio: `http://localhost:3000/admin` (prompts for initial Super Admin password on first launch, or set `ADMIN_PASSWORD` env var)

## Verification
```bash
npx tsc --noEmit
npm run lint
npm test
npm run build
```
