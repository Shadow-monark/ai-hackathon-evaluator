# HackEval — Hackathon Project Evaluation Platform

**HackEval** is a cloud-ready hackathon management and project evaluation platform. It manages the entire hackathon lifecycle online—from student team submissions and automated verification to faculty assignment, rubric-based grading, and live leaderboard publishing.

---

## How the Workflow Works (Step-by-Step)

```
1. Team Sign-In & Submission (Student Portal)
        │
        ▼
2. Automated Technical Check (GitHub Repo + Live Demo URL + AI Review)
        │
        ▼
3. Team Assignment & Load Balancing (Admin Portal)
        │
        ▼
4. Faculty Grading & Feedback (Teacher Evaluator Desk)
        │
        ▼
5. Verified Leaderboard & Printable Scorecards
```

1. **Team Verification & Project Submission:**
   Students sign in via Gmail or mobile OTP verification, submit their team details, problem statement, GitHub repository link, hosted live demo link, and build notes, and set a private Team PIN.
2. **Automated Verification Engine:**
   When triggered by organizers, the platform verifies each team's live deployment URL and public GitHub repository metrics (repository status, documentation, and structure) and runs optional AI-assisted review when enabled.
3. **Organizer Dispatch & Monitoring:**
   Organizers set up Teacher Evaluator accounts, monitor review progress from the Admin Studio, and assign teams manually or auto-distribute teams evenly across active teachers.
4. **Faculty Grading & Written Feedback:**
   Each teacher sees only their assigned teams, reviews project links and automated findings side-by-side, scores the project out of 100, and adds written strengths and improvement suggestions.
5. **Final Standings & Scorecards:**
   Approved teacher scores publish directly to the live standings table, where teams can unlock their private scorecard, review feedback, and print official reports.

---

## Platform Modules & Key Functions

### 1. Student Portal (`/`)
- **First-Time Sign Up, Password Sign In & Optional OTP:** New students create an account in seconds with Full Name, Gmail/Mobile, and Password (or sign in via 6-digit OTP when email/SMS is enabled).
- **Guided Project Submission:** Collects team details, problem statement, GitHub repository link, live project URL, and frontend/backend build notes.
- **Private Scorecard Tracker:** Teams unlock their scorecard using their Team ID and PIN to track progress, read faculty feedback, update entries before final review, or print reports.
- **Live Standings:** Public ranked leaderboard without exposing private notes or internal records.

### Why Both Automated AI & Teacher Evaluators?
- **Automated Verification + Optional AI** saves time by verifying GitHub repos, live demo URLs, and running an initial rubric check—and automatically flags low-confidence or unconfigured runs as **Review Required** instead of guessing scores.
- **Teacher Evaluators make the final academic decision:** Faculty judge real live demos, UX quality, and originality, write personalized feedback, and their score always takes priority over automated scores on the final leaderboard.

### 2. Teacher Evaluator Desk (`/evaluator`)
- **Focused Workspace:** Dedicated portal displaying only the teams assigned to the signed-in faculty member.
- **100-Point Structured Rubric:**
  | Criterion | Max Points | What Teachers Evaluate |
  | :--- | :---: | :--- |
  | Deployment & Live Demo | 20 | Working hosted URL and live responsiveness |
  | Frontend Experience | 20 | UI clarity, usability, and overall finish |
  | Backend & Functionality | 25 | Core functionality, data handling, and logic |
  | Repository & Evidence | 15 | Project structure, documentation, and real code |
  | Prompt & Engineering Clarity | 20 | Problem framing and structured build workflow |
  | **Total Score** | **100** | Combined final faculty score |
- **Remarks & Printable Reports:** Written strengths, improvements, final recommendation (`Approve` / `Needs Review` / `Reject`), and report download.

### 3. Admin & Monitoring Studio (`/admin`)
- **First-Time Organizer Onboarding:** Quick initial setup for the head organizer account and contact channels.
- **Verification & Batch Runs:** Run automated checks across pending teams anytime.
- **Teacher & Team Dispatch Hub:** Add or manage faculty evaluators, manually assign teams, or use balanced one-click auto-distribution.
- **Monitoring & Exports:** Track teacher evaluation progress, review score differences, inspect activity logs, and export standings to CSV.
- **Service Integrations:** Optional configuration UI for Gemini AI, GitHub API, Gmail SMTP / Twilio SMS OTP delivery, and n8n workflow export (`workflow/`).

---

## Live Cloud Hosting

HackEval is ready to deploy online as a live web app using any of the options below (see `.env.example` for optional environment settings):

### Option 1: Deploy on Vercel (with Upstash Redis KV)
1. Import this GitHub repository into **Vercel**.
2. Add **Upstash Redis** (from Vercel Storage / Marketplace) so submissions, accounts, and scores persist across deployments (`UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN`).
3. Add a random `SESSION_SECRET` environment variable in Vercel Project Settings and click **Deploy**.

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
- **Teacher Desk:** https://ai-hackathon-evaluator-two.vercel.app/evaluator
- **Admin Portal:** https://ai-hackathon-evaluator-two.vercel.app/admin

> **Note:** Each role maintains its own sign-in session. To switch roles in the same browser, sign out from the current portal first.
