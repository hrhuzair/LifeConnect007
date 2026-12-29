import os
from pathlib import Path
from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS
from dotenv import load_dotenv
import psycopg
from psycopg.rows import dict_row

load_dotenv()

BASE_DIR = Path(__file__).resolve().parent
app = Flask(__name__, static_folder=str(BASE_DIR), static_url_path="")
CORS(app)

DATABASE_URL = os.getenv("DATABASE_URL")
if not DATABASE_URL:
    raise RuntimeError("DATABASE_URL is not set. Add it to .env or environment variables.")

COMPATIBLE_DONORS = {
    "O-": ["O-"],
    "O+": ["O-", "O+"],
    "A-": ["O-", "A-"],
    "A+": ["O-", "O+", "A-", "A+"],
    "B-": ["O-", "B-"],
    "B+": ["O-", "O+", "B-", "B+"],
    "AB-": ["O-", "A-", "B-", "AB-"],
    "AB+": ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"],
}


def get_conn():
    return psycopg.connect(DATABASE_URL, row_factory=dict_row, connect_timeout=10)


@app.get("/")
def home_page():
    return send_from_directory(BASE_DIR, "index.html")


@app.get("/api/health")
def health():
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1 AS ok")
                cur.fetchone()
        return jsonify({"status": "ok", "database": "connected"}), 200
    except psycopg.Error as exc:
        return jsonify({
            "status": "error",
            "database": "disconnected",
            "error": exc.pgerror or str(exc),
        }), 503


@app.get("/api/stats")
def get_stats():
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT COUNT(*) AS count FROM donors WHERE is_available = TRUE")
                donors_count = cur.fetchone()["count"]

                cur.execute("SELECT COUNT(*) AS count FROM blood_requests WHERE status = 'OPEN'")
                requests_count = cur.fetchone()["count"]

        return jsonify({
            "donorsCount": donors_count,
            "requestsCount": requests_count,
            "bloodGroupsCount": len(COMPATIBLE_DONORS),
        })
    except psycopg.Error as exc:
        return jsonify({"error": f"Database connection failed: {exc.pgerror or str(exc)}"}), 503


@app.get("/api/donors/count")
def get_donors_count():
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT COUNT(*) AS total FROM donors")
                total_all = cur.fetchone()["total"]

                cur.execute("SELECT COUNT(*) AS active FROM donors WHERE is_available = TRUE")
                active_count = cur.fetchone()["active"]

        return jsonify({
            "totalRegisteredDonors": total_all,
            "availableDonors": active_count,
        })
    except psycopg.Error as exc:
        return jsonify({"error": f"Database error: {exc.pgerror or str(exc)}"}), 503


@app.get("/api/requests/count")
def get_requests_count():
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT COUNT(*) AS total FROM blood_requests")
                total_requests = cur.fetchone()["total"]

                cur.execute("SELECT COUNT(*) AS open_count FROM blood_requests WHERE status = 'OPEN'")
                open_requests = cur.fetchone()["open_count"]

        return jsonify({
            "totalRequestedDonors": total_requests,
            "openRequests": open_requests,
        })
    except psycopg.Error as exc:
        return jsonify({"error": f"Database error: {exc.pgerror or str(exc)}"}), 503


@app.get("/api/donors")
def list_donors():
    city = (request.args.get("city") or "").strip()
    blood_group = (request.args.get("bloodGroup") or "").strip()

    query = """
        SELECT id, name, phone, blood_group, city, is_available, created_at
        FROM donors
        WHERE is_available = TRUE
    """
    params = []

    if city:
        query += " AND LOWER(city) LIKE LOWER(%s)"
        params.append(f"%{city}%")

    if blood_group:
        query += " AND blood_group = %s"
        params.append(blood_group)

    query += " ORDER BY created_at DESC"

    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(query, params)
                rows = cur.fetchall()
    except psycopg.Error as exc:
        return jsonify({"error": f"Database error: {exc.pgerror or str(exc)}"}), 503

    return jsonify([
        {
            "id": r["id"],
            "name": r["name"],
            "phone": r["phone"],
            "bloodGroup": r["blood_group"],
            "city": r["city"],
            "isAvailable": r["is_available"],
        }
        for r in rows
    ])


@app.post("/api/donors")
def create_donor():
    data = request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()
    phone = (data.get("phone") or "").strip()
    blood_group = (data.get("bloodGroup") or "").strip()
    city = (data.get("city") or "").strip()

    if not all([name, phone, blood_group, city]):
        return jsonify({"error": "name, phone, bloodGroup, and city are required"}), 400

    if blood_group not in COMPATIBLE_DONORS:
        return jsonify({"error": "Invalid bloodGroup"}), 400

    digits_only = "".join(ch for ch in phone if ch.isdigit())
    if len(digits_only) < 10 or len(digits_only) > 15:
        return jsonify({"error": "Enter a valid phone number (10 to 15 digits)"}), 400

    check_sql = """
        SELECT id FROM donors
        WHERE phone = %s AND blood_group = %s AND is_available = TRUE
    """
    insert_sql = """
        INSERT INTO donors (name, phone, blood_group, city)
        VALUES (%s, %s, %s, %s)
        RETURNING id, name, phone, blood_group, city, is_available
    """

    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(check_sql, (phone, blood_group))
                if cur.fetchone():
                    return jsonify({"error": "Donor with this phone and blood group is already registered"}), 409

                cur.execute(insert_sql, (name, phone, blood_group, city))
                row = cur.fetchone()
    except psycopg.Error as exc:
        return jsonify({"error": f"Database error: {exc.pgerror or str(exc)}"}), 400

    return jsonify({
        "id": row["id"],
        "name": row["name"],
        "phone": row["phone"],
        "bloodGroup": row["blood_group"],
        "city": row["city"],
        "isAvailable": row["is_available"],
    }), 201


@app.get("/api/requests")
def list_requests():
    sql = """
        SELECT id, patient_name, hospital_name, blood_group, location, status, created_at
        FROM blood_requests
        ORDER BY created_at DESC
    """
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(sql)
                rows = cur.fetchall()
    except psycopg.Error as exc:
        return jsonify({"error": f"Database error: {exc.pgerror or str(exc)}"}), 503

    return jsonify([
        {
            "id": r["id"],
            "patientName": r["patient_name"],
            "hospitalName": r["hospital_name"],
            "bloodGroup": r["blood_group"],
            "hospitalLocation": r["location"],
            "status": r["status"],
        }
        for r in rows
    ])


@app.post("/api/requests")
def create_request():
    data = request.get_json(silent=True) or {}
    patient_name = (data.get("patientName") or "").strip()
    hospital_name = (data.get("hospitalName") or "").strip()
    blood_group = (data.get("bloodGroup") or "").strip()
    location = (data.get("location") or data.get("hospitalLocation") or "").strip()

    compatible_groups = COMPATIBLE_DONORS.get(blood_group)
    if not all([patient_name, hospital_name, compatible_groups, location]):
        return jsonify({"error": "Valid patientName, hospitalName, bloodGroup, and location are required"}), 400

    insert_sql = """
        INSERT INTO blood_requests (patient_name, hospital_name, blood_group, location)
        VALUES (%s, %s, %s, %s)
        RETURNING id, patient_name, hospital_name, blood_group, location, status
    """
    match_sql = """
        SELECT id, name, phone, blood_group, city
        FROM donors
        WHERE is_available = TRUE
          AND blood_group = ANY(%s)
          AND LOWER(city) LIKE LOWER(%s)
        ORDER BY (blood_group = %s) DESC, created_at DESC
        LIMIT 20
    """

    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(insert_sql, (patient_name, hospital_name, blood_group, location))
                req_row = cur.fetchone()

                cur.execute(match_sql, (compatible_groups, f"%{location}%", blood_group))
                donor_rows = cur.fetchall()
    except psycopg.Error as exc:
        return jsonify({"error": f"Database error: {exc.pgerror or str(exc)}"}), 400

    return jsonify({
        "request": {
            "id": req_row["id"],
            "patientName": req_row["patient_name"],
            "hospitalName": req_row["hospital_name"],
            "bloodGroup": req_row["blood_group"],
            "hospitalLocation": req_row["location"],
            "status": req_row["status"],
        },
        "matchedDonors": [
            {
                "id": d["id"],
                "name": d["name"],
                "phone": d["phone"],
                "bloodGroup": d["blood_group"],
                "city": d["city"],
                "isExactMatch": d["blood_group"] == blood_group,
            }
            for d in donor_rows
        ],
    }), 201


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", "5000")), debug=True)