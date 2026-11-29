# HackEval — AI Hackathon Master Evaluator

Full-stack **Student Submission Portal** (`/`), isolated **Teacher Evaluator Desk** (`/evaluator`), protected **Admin & Monitoring Studio** (`/admin`), **Verification & AI Engine**, and hardened **n8n Workflow JSONs** (`workflow/`).

## Platforms, Login & Isolation
- **Mandatory OTP Login Across All 3 Portals:**
  - **Student Portal (`/`):** Students sign in with a **6-digit Gmail or Phone OTP** before submitting projects or tracking scorecards. Team updates require both verified student ownership and Team PIN. Header contains **zero links** to `/evaluator` or `/admin`.
  - **Teacher Evaluator Desk (`/evaluator`):** Two-factor sign-in (**Evaluator ID/Email/Phone + Passcode + 6-digit Gmail/SMS OTP**). Evaluators see and grade **only** teams assigned to them by Admin (strict IDOR enforcement).
  - **Admin & Monitoring Studio (`/admin`):** One-time **Super Admin Setup** (registers Admin Gmail/Phone & password, then permanently locks `/api/auth/setup`), followed by **Password + 6-digit Gmail/SMS OTP 2FA**.
- **Edge Portal Isolation (`proxy.ts`):** Blocks authenticated Student sessions from visiting `/admin` or `/evaluator` (redirects to `/`) and rejects unauthorized API calls (`401` / `403`) at the request boundary.
- **OTP Delivery:** Uses **Gmail SMTP TLS** (built-in pure Node `tls`/`net` RFC 5321 client) and **Twilio REST SMS** when configured in Admin Config / environment variables; prints `[HackEval OTP]` strictly in server terminal stdout during local development when providers are not configured (never returned in HTTP JSON).

## Security Controls (OWASP-Aligned)
- Salted `scrypt` hashing + constant-time `timingSafeEqual` for Admin passwords, Teacher passcodes, Team PINs, and 6-digit single-use OTP challenges (`5 min` TTL, role-pinned, destroyed after `5` wrong guesses).
- Server-validated `HttpOnly` HMAC-SHA256 sessions with immediate revocation (`tokenVersion` & `active` check).
- Strict SSRF guard (`node:dns/promises` IP inspection + manual redirect hop verification) blocking loopback, RFC1918, link-local, and cloud metadata IPs.
- CSRF `Origin` validation, sliding-window rate limiting, sanitized CSV exports, HTML escaping + CSP on reports, and zero fake seed data or fabricated AI scores.
- **6 Live Connection Diagnostics:** `Gemini AI`, `GitHub API`, `Browserless`, `n8n Webhook`, `Gmail SMTP`, and `Twilio SMS`.

## Run Locally
```bash
npm install
npm run dev
```
- Student Portal: `http://localhost:3000`
- Evaluator Desk: `http://localhost:3000/evaluator`
- Admin Studio: `http://localhost:3000/admin`

## Verification
```bash
npx tsc --noEmit --noUnusedLocals --noUnusedParameters
npx eslint . --max-warnings 0
npx vitest run
npm run build
```
