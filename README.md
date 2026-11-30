# HackEval — Hackathon Project Evaluation Platform

**HackEval** is a cloud-ready hackathon management and project evaluation platform. It manages the entire hackathon lifecycle online—from student account sign-up and project submissions to automated GitHub & live deployment checks, AI rubric scoring, organizer review, and live leaderboard publishing.

---

## How the Workflow Works (Step-by-Step)

```
1. Student Sign-Up / Sign-In & Submission (Student Portal)
        │
        ▼
2. Automated Technical Verification (GitHub Repo + Live Demo URL)
        │
        ▼
3. AI Rubric & CLEAR Prompt Analysis (Gemini 2.5 Flash — Optional)
        │
        ▼
4. Admin Score Review & Approval (Admin & AI Studio)
        │
        ▼
5. Verified Leaderboard & Printable Scorecards
```

1. **Student Account & Project Submission:**
   First-time students create an account with their Name, Email/Mobile, and Password (or sign in via Password or 6-digit Email/SMS OTP), submit their team details, problem statement, GitHub repository link, hosted live demo link, and build prompts, and set a private Team PIN.
2. **Automated Technical Verification Engine:**
   When triggered by the Admin, the platform inspects each team's live deployment HTTP status/content and public GitHub repository metrics (accessibility, branch, README, and codebase file evidence).
3. **AI Rubric & CLEAR Scoring (Optional Gemini Integration):**
   When a Gemini API key is configured, the evaluator scores Frontend Experience (`/20`), Backend & Functionality (`/25`), Prompt Engineering Clarity (`/20`), and Frontend/Backend CLEAR metrics (`0-50`), combined with deterministic Deployment (`/20`) and Evidence (`/15`) scores for a `0-100` total. Without Gemini configured, deterministic checks still run safely and mark AI fields unconfigured rather than inventing scores.
4. **Admin Review & Final Standings:**
   The Admin reviews flagged or completed evaluations inside the **Admin & AI Studio**, optionally applies a manual Admin Score Adjustment, approves final status, exports CSVs, and publishes results to the public standings table.
5. **Private Team Scorecards:**
   Teams unlock their private scorecard on the Student Portal using their Team ID and PIN to track progress, inspect CLEAR analysis, update submissions before final review, or print official reports.

---

## Platform Modules & Key Functions

### 1. Student Portal (`/`)
- **First-Time Sign Up, Password Sign In & Email/SMS OTP:** New students register in seconds with Full Name, Email/Mobile, and Password, or sign in anytime via Password or 6-digit OTP when Email (`AgentMail` / `Gmail SMTP`) or SMS (`Twilio`) delivery is enabled.
- **Guided Project Submission:** Collects team details, problem statement, GitHub repository link, live project URL, and frontend/backend prompts.
- **Private Scorecard Tracker:** Teams unlock their scorecard using their Team ID and PIN to track verification status, view AI rubric breakdowns, update entries before final review, or print reports.
- **Live Standings:** Public ranked leaderboard without exposing private notes or internal records.

### 2. Admin & AI Studio (`/admin`)
- **First-Time Organizer Onboarding:** Quick initial setup for the head organizer account, secret passphrase, and verified contact channel.
- **Automated Verification & AI Batch Runs:** Run GitHub + live deployment checks and Gemini AI scoring across pending teams or individual teams anytime.
- **Submissions, Students, Admin Review & Excel Export:** Inspect full team details, registered student accounts, audit logs, AI CLEAR justifications, override or approve final scores, export multi-sheet **Excel (`.xlsx`)**, Teams **CSV**, or **JSON** backups, and reset databases safely.
- **Service Integrations & Diagnostics:** Configure and live-test **AgentMail** (instant free Email OTP inbox — no domain or app password required), **Gmail SMTP**, **Twilio SMS**, **Gemini AI**, **GitHub API**, Browserless, and optional n8n workflow export (`workflow/`).

---

## Live Cloud Hosting

HackEval is ready to deploy online as a live web app using any of the options below (see `.env.example` for optional environment settings):

### Option 1: Deploy on Vercel (with Upstash Redis KV + AgentMail OTP)
1. Import this GitHub repository into **Vercel**.
2. Add **Upstash Redis** (from Vercel Storage / Marketplace) so submissions, accounts, and scores persist across deployments (`UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN`).
3. Add **AgentMail** from Vercel Marketplace (`AGENTMAIL_API_KEY`) for instant Email OTP delivery (or set `SMTP_USER` / `SMTP_PASS` / `TWILIO_*`).
4. Add a random `SESSION_SECRET` environment variable in Vercel Project Settings and click **Deploy**.

### Option 2: Deploy on Render (1-Click Blueprint)
1. Click **New + -> Blueprint** in **Render** and select this GitHub repository (uses `render.yaml`).
2. Add Upstash Redis keys (`UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN`) or attach a persistent disk (`HACKEVAL_DATA_DIR=/var/data`).
3. Deploy and open your generated `https://<your-app>.onrender.com` live URL.

### Option 3: Docker / Any VPS
```bash
docker build -t hackeval .
docker run -p 3000:3000 -v hackeval_data:/data -e SESSION_SECRET=your-secret hackeval
```

## Live Deployment

- **Student Portal:** https://ai-hackathon-evaluator-two.vercel.app/
- **Admin & AI Studio:** https://ai-hackathon-evaluator-two.vercel.app/admin

> **Note:** Student (`/`) and Admin (`/admin`) maintain completely separate session cookies (`hackeval_student_session` and `hackeval_admin_session`), so opening `/admin` directly shows the Admin Studio even if you are signed into the Student Portal in the same browser.
