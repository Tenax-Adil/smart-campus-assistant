# Smart Campus Assistant (Campus Service Desk)

A production-structured serverless campus issue reporting, tracking, and maintenance management system built on AWS Free Tier services with a React (Vite + Tailwind CSS) frontend.

## Author

- **Name:** Adil Khan
- **Batch:** AWS Batch 9
- **College Batch:** Batch 2
- **College:** Zeal College of Engineering and Research

## Architecture

- **Frontend (`frontend/`):** React + Vite + Tailwind CSS dark-mode portal with strict separation between:
  - **Student Issue Portal (`/`):** Required Roll No., optional Department/Hostel, drag-and-drop direct-to-S3 image upload, voice dictation, and Roll No. ticket tracking with activity timelines and before/after photo comparisons.
  - **Maintenance Admin Portal (`/admin`):** Passcode-authenticated operations console (HMAC-SHA256 bearer session token) with KPI metrics, category workload breakdown, status/assignee/notes dispatch, resolution proof photo uploads, and CSV export.
- **Backend (`backend/`):** AWS SAM (`template.yaml`) + Python 3.12 AWS Lambda (`src/app.py`):
  - **Amazon API Gateway (REST API):** `/tickets`, `/tickets/{ticketId}`, `/tickets/{ticketId}/voice`, `/uploads/presign`, `/uploads/analyze`, `/admin/login`, and `/webhook`.
  - **Amazon S3 (`CampusMediaBucket`):** Private bucket with CORS (`GET`, `PUT`, `HEAD`), HTTPS-only bucket policy, and 7-day lifecycle expiration for issue photos (`uploads/`), resolution proof photos (`resolutions/`), and voice audio (`audio/`).
  - **Amazon Rekognition:** `DetectLabels` visual inspection on uploaded issue photos.
  - **Amazon Polly:** Bilingual spoken confirmations and status updates (`Kajal` Neural `hi-IN` for Hinglish, `Joanna` Neural `en-US` for English) while keeping all UI text in English.
  - **Amazon DynamoDB (`CampusTicketsTable`):** On-demand (`PAY_PER_REQUEST`) table storing tickets, Roll No. metadata, media keys, and activity timelines.
  - **AI Classification:** Optional Google Gemini API (`GEMINI_API_KEY`) with automatic fallback to a deterministic rule-based NLP classifier.

## Project Structure

```text
├── backend/
│   ├── template.yaml          # AWS SAM infrastructure definition
│   ├── requirements.txt       # Python dependencies
│   ├── src/app.py             # Lambda REST API handler
│   └── tests/test_app.py      # Unit tests with mocked AWS SDK clients
├── frontend/
│   ├── .env.example           # API Gateway endpoint template
│   ├── package.json
│   └── src/
│       ├── api.js             # API client & direct S3 presigned PUT uploader
│       ├── App.jsx            # Portal router (/ vs /admin)
│       └── components/
│           ├── AdminLoginGate.jsx
│           ├── AudioPlayer.jsx
│           ├── DashboardTab.jsx
│           ├── HeaderStatusBar.jsx
│           ├── ReportIssueTab.jsx
│           └── TrackTicketsTab.jsx
├── AGENTS.md / CLAUDE.md / GEMINI.md
└── .gitignore
```

## Setup & Deployment

### 1. Backend (AWS SAM)

```powershell
cd backend
sam validate --lint
sam build
sam deploy --stack-name smart-campus-assistant --resolve-s3 --capabilities CAPABILITY_IAM --parameter-overrides AdminPasscode=<YOUR_STAFF_PASSCODE>
```

Optional: pass `GeminiApiKey=<YOUR_GEMINI_KEY>` in `--parameter-overrides` to enable Gemini classification.

### 2. Backend Unit Tests

```powershell
cd backend
python -m unittest discover -s tests -v
```

### 3. Frontend

Copy `frontend/.env.example` to `frontend/.env`, set `VITE_API_BASE_URL` to the deployed `ApiEndpointUrl` stack output, and run:

```powershell
cd frontend
npm install
npm run dev
```
