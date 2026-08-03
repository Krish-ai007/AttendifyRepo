"""Iteration 2 tests: RTSP snapshot, bulk import, low-attendance alerts."""
import io
import os
import csv
import time
import uuid
import zipfile
import struct
import zlib
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")
if not BASE_URL:
    with open("/app/frontend/.env") as f:
        for line in f:
            if line.startswith("REACT_APP_BACKEND_URL="):
                BASE_URL = line.split("=", 1)[1].strip().rstrip("/")
API = f"{BASE_URL}/api"

ADMIN = {"email": "24ic05ca003@ppsu.ac.in", "password": "Admin@Pixelin2026"}
FACULTY = {"email": "faculty@pixelin.demo", "password": "Faculty@123"}
STUDENT = {"email": "student@pixelin.demo", "password": "Student@123"}


def _login(email, password):
    return requests.post(f"{API}/auth/login", json={"email": email, "password": password})


def _h(t):
    return {"Authorization": f"Bearer {t}"}


@pytest.fixture(scope="module")
def admin_token():
    r = _login(**ADMIN); assert r.status_code == 200
    return r.json()["token"]


@pytest.fixture(scope="module")
def faculty_token():
    r = _login(**FACULTY); assert r.status_code == 200
    return r.json()["token"]


@pytest.fixture(scope="module")
def student_token():
    r = _login(**STUDENT); assert r.status_code == 200
    return r.json()["token"]


def _tiny_jpeg() -> bytes:
    # backend only validates extension, so any bytes work. Use tiny PNG bytes.
    import base64
    return base64.b64decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=="
    )


# ============= RTSP snapshot =============
class TestRTSPSnapshot:
    def test_snapshot_fake_rtsp_fails_cleanly(self, admin_token):
        cams = requests.get(f"{API}/cameras", headers=_h(admin_token)).json()
        assert cams, "seed camera missing"
        cam_id = cams[0]["id"]
        t0 = time.time()
        r = requests.get(f"{API}/cameras/{cam_id}/snapshot", headers=_h(admin_token), timeout=20)
        elapsed = time.time() - t0
        assert r.status_code in (502, 504), f"expected 502/504, got {r.status_code}: {r.text[:200]}"
        # must not be a successful image response
        assert not r.headers.get("content-type", "").startswith("image/jpeg")
        assert elapsed < 20, f"took too long: {elapsed}"

    def test_snapshot_invalid_id(self, admin_token):
        r = requests.get(f"{API}/cameras/does-not-exist-xyz/snapshot", headers=_h(admin_token))
        assert r.status_code == 404
        assert r.json()["detail"] == "Camera not found"

    def test_snapshot_requires_auth(self):
        r = requests.get(f"{API}/cameras/anything/snapshot")
        assert r.status_code == 401


# ============= Bulk import =============
def _mk_csv(rows):
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=["roll_no", "name", "email", "password", "department", "division"])
    w.writeheader()
    for r in rows:
        w.writerow(r)
    return buf.getvalue().encode("utf-8")


def _mk_zip(entries):
    # entries: list of (filename, bytes)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in entries:
            z.writestr(name, data)
    return buf.getvalue()


class TestBulkImport:
    def test_bulk_import_success_and_errors(self, admin_token):
        jpg = _tiny_jpeg()
        uid = uuid.uuid4().hex[:6]
        ok_roll = f"BULK{uid}A"
        only2_roll = f"BULK{uid}B"
        badDept_roll = f"BULK{uid}C"
        dup_roll = f"BULK{uid}D"

        # First create a "duplicate" user by pre-registering one via bulk import
        rows = [
            {"roll_no": ok_roll, "name": "Bulk Ok", "email": f"{ok_roll.lower()}@t.demo", "password": "P@ss1234",
             "department": "DEMO", "division": "TY-CS-A"},
            {"roll_no": only2_roll, "name": "Bulk Only2", "email": f"{only2_roll.lower()}@t.demo", "password": "",
             "department": "DEMO", "division": "TY-CS-A"},
            {"roll_no": badDept_roll, "name": "Bulk BadDept", "email": f"{badDept_roll.lower()}@t.demo", "password": "",
             "department": "NOPE", "division": "TY-CS-A"},
            {"roll_no": dup_roll, "name": "Bulk Dup", "email": ADMIN["email"], "password": "",
             "department": "DEMO", "division": "TY-CS-A"},
        ]
        zip_entries = []
        for i in range(1, 4):
            zip_entries.append((f"{ok_roll}_{i}.jpg", jpg))
        # only 2 images for only2_roll
        zip_entries.append((f"{only2_roll}_1.jpg", jpg))
        zip_entries.append((f"{only2_roll}_2.jpg", jpg))
        for i in range(1, 4):
            zip_entries.append((f"{badDept_roll}_{i}.jpg", jpg))
        for i in range(1, 4):
            zip_entries.append((f"{dup_roll}_{i}.jpg", jpg))

        files = {
            "csv_file": ("roster.csv", _mk_csv(rows), "text/csv"),
            "zip_file": ("faces.zip", _mk_zip(zip_entries), "application/zip"),
        }
        r = requests.post(f"{API}/students/bulk-import", headers=_h(admin_token), files=files)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["ok"] == 1
        assert data["errors"] == 3
        by_roll = {x["roll_no"]: x for x in data["results"]}
        assert by_roll[ok_roll]["status"] == "ok"
        assert by_roll[only2_roll]["status"] == "error"
        assert any("3" in e or "need" in e.lower() for e in by_roll[only2_roll]["errors"])
        assert by_roll[badDept_roll]["status"] == "error"
        assert any("department" in e.lower() for e in by_roll[badDept_roll]["errors"])
        assert by_roll[dup_roll]["status"] == "error"
        assert any("email" in e.lower() for e in by_roll[dup_roll]["errors"])

        # Verify student created + login works
        stu_id = by_roll[ok_roll]["student_id"]
        # find division id
        divs = requests.get(f"{API}/divisions", headers=_h(admin_token)).json()
        depts = requests.get(f"{API}/departments", headers=_h(admin_token)).json()
        demo_dept = [d for d in depts if d["code"] == "DEMO"][0]
        demo_div = [d for d in divs if d["department_id"] == demo_dept["id"] and d["name"] == "TY-CS-A"][0]
        studs = requests.get(f"{API}/students?division_id={demo_div['id']}", headers=_h(admin_token)).json()
        found = [s for s in studs if s["id"] == stu_id]
        assert found, "created student not visible via /students"
        assert len(found[0]["face_images"]) >= 3

        # user login
        lr = _login(f"{ok_roll.lower()}@t.demo", "P@ss1234")
        assert lr.status_code == 200
        assert lr.json()["user"]["role"] == "student"

        # embeddings-only endpoint
        descs = [[0.01 * i] * 128 for i in range(3)]
        er = requests.post(f"{API}/students/{stu_id}/embeddings-only", json=descs, headers=_h(admin_token))
        assert er.status_code == 200, er.text
        assert er.json()["ok"] is True and er.json()["count"] == 3
        # verify persisted
        studs2 = requests.get(f"{API}/students?division_id={demo_div['id']}&include_descriptors=true", headers=_h(admin_token)).json()
        f2 = [s for s in studs2 if s["id"] == stu_id][0]
        assert len(f2["face_descriptors"]) == 3
        assert f2.get("pending_embeddings") is False

        # cleanup
        requests.delete(f"{API}/students/{stu_id}", headers=_h(admin_token))

    def test_bulk_import_forbidden_faculty(self, faculty_token):
        files = {
            "csv_file": ("r.csv", b"roll_no,name,email,department,division\n", "text/csv"),
            "zip_file": ("z.zip", _mk_zip([("dummy.txt", b"x")]), "application/zip"),
        }
        r = requests.post(f"{API}/students/bulk-import", headers=_h(faculty_token), files=files)
        assert r.status_code == 403

    def test_bulk_import_forbidden_student(self, student_token):
        files = {
            "csv_file": ("r.csv", b"roll_no,name,email,department,division\n", "text/csv"),
            "zip_file": ("z.zip", _mk_zip([("dummy.txt", b"x")]), "application/zip"),
        }
        r = requests.post(f"{API}/students/bulk-import", headers=_h(student_token), files=files)
        assert r.status_code == 403


# ============= Low-attendance alerts =============
class TestLowAttendanceAlert:
    def test_alert_flow(self, admin_token, faculty_token):
        h = _h(admin_token)
        # create isolated dept, division, 2 students, subject
        uid = uuid.uuid4().hex[:6]
        dept = requests.post(f"{API}/departments", json={"name": f"TEST LA {uid}", "code": f"LA{uid}"}, headers=h).json()
        div = requests.post(f"{API}/divisions", json={"name": f"LADIV{uid}", "year": "TY", "department_id": dept["id"]}, headers=h).json()
        subj = requests.post(f"{API}/subjects", json={"name": f"LA Subj {uid}", "code": f"LAS{uid}", "department_id": dept["id"]}, headers=h).json()
        emailA = f"la_a_{uid}@t.demo"
        emailB = f"la_b_{uid}@t.demo"
        stuA = requests.post(f"{API}/students", json={"name": "LA A", "email": emailA, "password": "P@ss1234", "roll_no": f"LAA{uid}", "division_id": div["id"]}, headers=h).json()
        stuB = requests.post(f"{API}/students", json={"name": "LA B", "email": emailB, "password": "P@ss1234", "roll_no": f"LAB{uid}", "division_id": div["id"]}, headers=h).json()

        fh = _h(faculty_token)

        def _run_session(present_ids):
            r = requests.post(f"{API}/attendance/start",
                              json={"subject_id": subj["id"], "division_id": div["id"], "camera_id": None},
                              headers=fh)
            assert r.status_code == 200, r.text
            sid = r.json()["id"]
            requests.post(f"{API}/attendance/{sid}/verify",
                          json={"present_student_ids": present_ids}, headers=fh)
            r2 = requests.post(f"{API}/attendance/{sid}/lock", headers=fh)
            assert r2.status_code == 200, r2.text
            return sid

        # 4 sessions where both present -> both 100%
        for _ in range(4):
            _run_session([stuA["id"], stuB["id"]])
        time.sleep(1)
        alerts0 = requests.get(f"{API}/admin/alerts", headers=h).json()
        a0_count = sum(1 for a in alerts0 if a["student_id"] == stuA["id"] and a["subject_id"] == subj["id"])
        assert a0_count == 0

        # 5th session: A absent -> 4/5=80% (>=75, no alert)
        _run_session([stuB["id"]])
        time.sleep(1)
        alerts1 = requests.get(f"{API}/admin/alerts", headers=h).json()
        a1_count = sum(1 for a in alerts1 if a["student_id"] == stuA["id"] and a["subject_id"] == subj["id"])
        assert a1_count == 0, f"unexpected alert at 80%: {a1_count}"

        # 6th session: A absent again -> 4/6=66.7% (crosses below 75)
        _run_session([stuB["id"]])
        time.sleep(2)
        alerts2 = requests.get(f"{API}/admin/alerts", headers=h).json()
        a_alerts = [a for a in alerts2 if a["student_id"] == stuA["id"] and a["subject_id"] == subj["id"]]
        assert len(a_alerts) >= 1, f"expected alert for stuA below threshold; got {len(a_alerts)}"
        assert 60 < a_alerts[0]["percent"] < 75

        # stuB should have no alerts (still 100%)
        b_alerts = [a for a in alerts2 if a["student_id"] == stuB["id"] and a["subject_id"] == subj["id"]]
        assert len(b_alerts) == 0

        # cleanup
        requests.delete(f"{API}/students/{stuA['id']}", headers=h)
        requests.delete(f"{API}/students/{stuB['id']}", headers=h)
        requests.delete(f"{API}/subjects/{subj['id']}", headers=h)
        requests.delete(f"{API}/divisions/{div['id']}", headers=h)
        requests.delete(f"{API}/departments/{dept['id']}", headers=h)

    def test_admin_alerts_requires_admin(self, faculty_token):
        r = requests.get(f"{API}/admin/alerts", headers=_h(faculty_token))
        assert r.status_code == 403
