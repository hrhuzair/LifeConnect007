# LifeConnect007
# Life Connect — Emergency Blood Donor Finder

Life Connect is a multi-page blood donation and donor-matching web application backed by a Python Flask API and Supabase PostgreSQL.

## Features
- **Dashboard (`index.html`)**: Live available donor and open request counts, plus on-demand actions for total registered donors (`GET /api/donors/count`) and total requested donors (`GET /api/requests/count`).
- **Donor Registration (`register.html`)**: Register donors with phone/blood-group validation and duplicate checks (`POST /api/donors`), plus a separate browser-local **Your Recorded Donors** block.
- **Find Donors (`find.html`)**: Search available donors by city and blood group (`GET /api/donors`).
- **Request Blood (`request.html`)**: Log emergency requests with compatible donor matching (`POST /api/requests`), update request statuses (`PATCH /api/requests/<id>/status` to `FULFILLED` or `CANCELLED`), and view both **Your Recorded Blood Requests** and **All Open Blood Requests**.
- **About Us (`about.html`)**: Project overview and mission.

## Project Structure
- `app.py` — Flask API and static file server
- `lineconnect.sql` — PostgreSQL schema and indexes for `donors` and `blood_requests`
- `index.html`, `find.html`, `register.html`, `request.html`, `about.html` — Frontend pages
- `script.js` — API client, status actions, and `localStorage` recorded-item views
- `style.css` — Styling, badges, banners, and cards
- `requirements.txt` — Python dependencies including `gunicorn`
- `.env.example` — Environment variable template (do not commit `.env`)

## Database Setup
1. Open the Supabase SQL Editor for your project.
2. Run `lineconnect.sql` to create the `donors` and `blood_requests` tables and indexes.

## Local Setup (Windows PowerShell)
1. Copy `.env.example` to `.env` and set your Supabase `DATABASE_URL` and `PORT=5000`.
2. Install dependencies:
   ```powershell
   python -m pip install -r requirements.txt
