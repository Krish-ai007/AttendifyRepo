# Attendify by Pixelin — PRD

## Original problem statement
Build a SaaS platform (Attendify by Pixelin) that scans faces from CCTV cameras and marks classroom attendance. Three logins (Student/Faculty/Admin). Faculty selects the classroom camera → starts attendance → verifies present students → locks. Admin manages departments, divisions, subjects, faculty, students, cameras and timetable. Face enrolment stores embeddings in MongoDB; images on disk. Design: blue and white, simple but techy.

## User choices
- Face scanning: **Placeholder RTSP URL field + snapshot upload** on faculty scan screen.
- Face enrolment: capture **3-5 photos per student via webcam** on admin panel; store **128-D descriptors in MongoDB** and images on disk with paths in DB. Matching happens on descriptors (browser-side via @vladmandic/face-api).
- Auth: **JWT email+password** (multi-role).
- Software name: **Attendify by Pixelin**. Owner admin email seeded as `24ic05ca003@ppsu.ac.in`.

## Personas
- **Admin** — institute IT / academic office. Sets up masters, enrols student faces.
- **Faculty** — teachers. Run scans, verify and lock attendance per session.
- **Student** — sees personal daily / subject-wise attendance history and %.

## Architecture
- **Backend:** FastAPI + Motor (MongoDB). UUID string ids. JWT httpOnly cookie + Bearer fallback. Static uploads served at `/api/uploads/faces/{student_id}/*`.
- **Frontend:** React + React Router + Shadcn UI + framer-motion + face-api.js.
- **Face pipeline:** face-api.js loads models from vladmandic CDN, computes 128-D embeddings client-side, matches by Euclidean distance ≤ 0.55 against enrolled descriptors served by API.

## What's been implemented (Feb 2026)
- JWT auth (login/logout/me) + 3 roles + demo seed (admin/faculty/student).
- Full admin CRUD: departments, divisions, subjects, faculty, students, cameras, timetable.
- Face enrolment (5-shot webcam wizard) with client-side embedding + server storage.
- Faculty flow: pick subject → division → camera → start session → upload snapshot → run scan → verify → lock.
- Student dashboard: overall attendance ring + subject-wise cards + session history.
- Blue/white techy design (Outfit + IBM Plex Sans + JetBrains Mono) with scanner-line motion.
- Backend regression suite (`/app/backend/tests/backend_test.py`) — 16/16 pass.

## Backlog (P0/P1/P2)
- **P0 — Cascade deletes** for departments/divisions/subjects so admins can't leave dangling references.
- **P0 — Explicit CORS** origin (currently `*` masked by Bearer fallback).
- **P1 — RTSP live scan**: poll a snapshot every N seconds from the RTSP-URL (via a small backend snapshot service using ffmpeg) instead of manual upload.
- **P1 — Bulk student import** via CSV.
- **P1 — Attendance reports export** (CSV / PDF) per subject/division.
- **P2 — Push notifications** to students on low attendance.
- **P2 — Admin analytics charts** (recharts) — trend lines per subject/division.
- **P2 — Multi-tenant SaaS**: institute-level isolation, billing.
