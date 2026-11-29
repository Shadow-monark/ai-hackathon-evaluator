# HackEval — Hackathon Project Evaluation Platform

**HackEval** is a complete hackathon management and project evaluation platform. It streamlines everything from student team submissions and automated project verification to faculty assignment, rubric-based grading, and live leaderboard publishing.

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
   Students sign in with OTP verification (via Gmail or mobile number), submit their team details, problem statement, GitHub repository link, live hosted project URL, and AI/build prompts, and set a private Team PIN.
2. **Automated Verification Engine:**
   The system inspects each team's live deployment link and public GitHub repository (checking real activity, structure, and documentation) and runs optional AI-assisted review when enabled by the organizer.
3. **Organizer Dispatch & Monitoring:**
   Organizers create Teacher Evaluator accounts, monitor pending/completed reviews from the central Admin dashboard, and either assign teams manually or auto-distribute teams evenly across active teachers.
4. **Faculty Grading & Written Feedback:**
   Each teacher sees only the teams assigned to them, inspects the project links and automated findings side-by-side, scores the project on a structured 100-point rubric, and writes strengths and improvement notes.
5. **Final Standings & Scorecards:**
   Evaluated scores update the live leaderboard automatically, and teams can unlock their private scorecard to check live status, teacher feedback, and printable reports.

---

## Platform Modules & Key Functions

### 1. Student Portal
- **OTP-Verified Sign-In:** Quick Gmail or phone number verification before submitting or checking scores.
- **Guided Project Submission:** Collects team roster, project title, problem statement, GitHub link, live demo link, and frontend/backend build notes.
- **Private Scorecard Tracker:** Teams unlock their own submission using their Team ID and Team PIN to track review progress, view teacher remarks, edit/resubmit before final freeze, or print their evaluation report.
- **Public Standings:** Displays ranked final scores cleanly without exposing private team notes or internal comments.

### 2. Teacher Evaluator Desk
- **Focused Workspace:** Dedicated workspace showing only the teams assigned to the signed-in faculty member.
- **Project Review Side-by-Side:** Displays project summary, repository checks, live URL status, and student prompts in one place.
- **100-Point Structured Rubric:**
  | Criterion | Max Points | What Teachers Check |
  | :--- | :---: | :--- |
  | Deployment & Live Demo | 20 | Working live URL and accessibility |
  | Frontend Experience | 20 | UI clarity, usability, and polish |
  | Backend & Functionality | 25 | Real logic, data handling, and completeness |
  | Repository & Evidence | 15 | Code organization, README, and real commits |
  | Prompt & Engineering Clarity | 20 | Problem understanding and structured build notes |
  | **Total Score** | **100** | Combined final faculty score |
- **Review Remarks:** Strengths, areas for improvement, recommendation (`Approve` / `Needs Review` / `Reject`), and downloadable reports.

### 3. Admin & Monitoring Studio
- **First-Time Organizer Setup:** Clean onboarding to register the organizer account and contact details.
- **Live Batch Control:** Trigger automated checks on pending teams or re-run checks anytime.
- **Teacher & Assignment Hub:** Add or manage faculty evaluators, manually assign teams, or use one-click balanced auto-distribution.
- **Progress & Variance Tracking:** Track every teacher's grading progress, inspect score differences between automated checks and teacher grades, export results to CSV, and view platform activity logs.
- **Service Settings & Diagnostics:** Optional integration setup for AI evaluation, GitHub API, email/SMS OTP providers, and n8n workflow export (`workflow/`), complete with a live service status checker.

---

## Running Locally

### Requirements
- Node.js 20+

### Start the App
```bash
npm install
npm run dev
```

Open in your browser:
- **Student Portal:** `http://localhost:3000`
- **Teacher Evaluator Desk:** `http://localhost:3000/evaluator`
- **Admin Portal:** `http://localhost:3000/admin`

> **Tip:** Each role uses a separate sign-in session. If you are already signed in on one portal and want to switch roles in the same browser, click **Sign Out** first before opening another portal.
