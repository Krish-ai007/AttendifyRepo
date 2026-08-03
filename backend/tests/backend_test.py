"""Attendify backend tests - covers auth, CRUD, face enroll, attendance flow."""
import os
import uuid
import base64
import pytest
import requests

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") if os.environ.get("REACT_APP_BACKEND_URL") else None
if not BASE_URL:
    # read from frontend/.env
    with open("/app/frontend/.env") as f:
        for line in f:
            if line.startswith("REACT_APP_BACKEND_URL="):
                BASE_URL = line.split("=", 1)[1].strip().rstrip("/")

API = f"{BASE_URL}/api"

ADMIN = {"email": "24ic05ca003@ppsu.ac.in", "password": "Admin@Pixelin2026"}
FACULTY = {"email": "faculty@pixelin.demo", "password": "Faculty@123"}
STUDENT = {"email": "student@pixelin.demo", "password": "Student@123"}

# Simple 1x1 red pixel JPEG dataURL (using PNG for simplicity)
TINY_PNG_B64 = (
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=="
)
DATA_URL = f"data:image/png;base64,{TINY_PNG_B64}"


def _login(email, password):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": password})
    return r


def _headers(token):
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture(scope="session")
def admin_token():
    r = _login(**ADMIN)
    assert r.status_code == 200, f"admin login failed: {r.status_code} {r.text}"
    return r.json()["token"]


@pytest.fixture(scope="session")
def faculty_token():
    r = _login(**FACULTY)
    assert r.status_code == 200, f"faculty login failed: {r.status_code} {r.text}"
    return r.json()["token"]


@pytest.fixture(scope="session")
def student_token():
    r = _login(**STUDENT)
    assert r.status_code == 200, f"student login failed: {r.status_code} {r.text}"
    return r.json()["token"]


# ----- Auth -----
class TestAuth:
    def test_admin_login(self):
        r = _login(**ADMIN)
        assert r.status_code == 200
        d = r.json()
        assert d["user"]["role"] == "admin"
        assert d["user"]["email"] == ADMIN["email"].lower()
        assert isinstance(d["token"], str) and len(d["token"]) > 20

    def test_faculty_login(self):
        r = _login(**FACULTY)
        assert r.status_code == 200
        d = r.json()
        assert d["user"]["role"] == "faculty"
        assert d["user"]["linked_id"]

    def test_student_login(self):
        r = _login(**STUDENT)
        assert r.status_code == 200
        d = r.json()
        assert d["user"]["role"] == "student"
        assert d["user"]["linked_id"]

    def test_wrong_password(self):
        r = _login(ADMIN["email"], "wrong-password-xxx")
        assert r.status_code == 401
        assert r.json()["detail"] == "Invalid email or password"

    def test_me(self, admin_token):
        r = requests.get(f"{API}/auth/me", headers=_headers(admin_token))
        assert r.status_code == 200
        assert r.json()["role"] == "admin"

    def test_me_unauth(self):
        r = requests.get(f"{API}/auth/me")
        assert r.status_code == 401


# ----- Departments/Divisions/Subjects CRUD -----
class TestCRUD:
    def test_departments(self, admin_token):
        h = _headers(admin_token)
        code = f"TEST{uuid.uuid4().hex[:6].upper()}"
        r = requests.post(f"{API}/departments", json={"name": "TEST Dept", "code": code}, headers=h)
        assert r.status_code == 200
        dept_id = r.json()["id"]
        r2 = requests.get(f"{API}/departments", headers=h)
        assert r2.status_code == 200
        assert any(d["id"] == dept_id for d in r2.json())
        r3 = requests.delete(f"{API}/departments/{dept_id}", headers=h)
        assert r3.status_code == 200

    def test_divisions(self, admin_token):
        h = _headers(admin_token)
        d = requests.post(f"{API}/departments", json={"name": "TEST DDept", "code": f"TDD{uuid.uuid4().hex[:5]}"}, headers=h).json()
        r = requests.post(f"{API}/divisions", json={"name": "TESTDIV", "year": "TY", "department_id": d["id"]}, headers=h)
        assert r.status_code == 200
        div_id = r.json()["id"]
        r2 = requests.get(f"{API}/divisions", headers=h)
        assert any(x["id"] == div_id for x in r2.json())
        assert requests.delete(f"{API}/divisions/{div_id}", headers=h).status_code == 200
        requests.delete(f"{API}/departments/{d['id']}", headers=h)

    def test_subjects(self, admin_token):
        h = _headers(admin_token)
        d = requests.post(f"{API}/departments", json={"name": "TEST SDept", "code": f"TSD{uuid.uuid4().hex[:5]}"}, headers=h).json()
        r = requests.post(f"{API}/subjects", json={"name": "TEST Subj", "code": f"S{uuid.uuid4().hex[:5]}", "department_id": d["id"]}, headers=h)
        assert r.status_code == 200
        sid = r.json()["id"]
        assert any(x["id"] == sid for x in requests.get(f"{API}/subjects", headers=h).json())
        assert requests.delete(f"{API}/subjects/{sid}", headers=h).status_code == 200
        requests.delete(f"{API}/departments/{d['id']}", headers=h)


# ----- Faculty & Students -----
class TestPeople:
    def test_create_faculty_and_duplicate(self, admin_token):
        h = _headers(admin_token)
        d = requests.post(f"{API}/departments", json={"name": "TEST FDept", "code": f"TFD{uuid.uuid4().hex[:5]}"}, headers=h).json()
        email = f"test_fac_{uuid.uuid4().hex[:6]}@pixelin.demo"
        r = requests.post(f"{API}/faculty", json={"name": "TEST Fac", "email": email, "password": "Pass@123", "department_id": d["id"]}, headers=h)
        assert r.status_code == 200
        fac_id = r.json()["id"]
        # verify linked user role
        lr = _login(email, "Pass@123")
        assert lr.status_code == 200
        assert lr.json()["user"]["role"] == "faculty"
        # dup
        r2 = requests.post(f"{API}/faculty", json={"name": "X", "email": email, "password": "Pass@123", "department_id": d["id"]}, headers=h)
        assert r2.status_code == 400
        requests.delete(f"{API}/faculty/{fac_id}", headers=h)
        requests.delete(f"{API}/departments/{d['id']}", headers=h)

    def test_create_student(self, admin_token):
        h = _headers(admin_token)
        d = requests.post(f"{API}/departments", json={"name": "TEST STDept", "code": f"TST{uuid.uuid4().hex[:5]}"}, headers=h).json()
        div = requests.post(f"{API}/divisions", json={"name": "TSTDIV", "year": "SY", "department_id": d["id"]}, headers=h).json()
        email = f"test_stu_{uuid.uuid4().hex[:6]}@pixelin.demo"
        r = requests.post(f"{API}/students", json={"name": "TEST Stu", "email": email, "password": "Pass@123", "roll_no": "T001", "division_id": div["id"]}, headers=h)
        assert r.status_code == 200
        sid = r.json()["id"]
        lr = _login(email, "Pass@123")
        assert lr.status_code == 200 and lr.json()["user"]["role"] == "student"

        # enroll face - 3 descriptors + images
        descs = [[0.1 * (i + 1)] * 128 for i in range(3)]
        imgs = [DATA_URL] * 3
        er = requests.post(f"{API}/students/{sid}/enroll-face", json={"descriptors": descs, "images": imgs}, headers=h)
        assert er.status_code == 200
        assert er.json()["count"] == 3
        # verify persisted
        gr = requests.get(f"{API}/students?division_id={div['id']}&include_descriptors=true", headers=h)
        found = [s for s in gr.json() if s["id"] == sid][0]
        assert len(found["face_descriptors"]) == 3
        assert len(found["face_images"]) == 3

        requests.delete(f"{API}/students/{sid}", headers=h)
        requests.delete(f"{API}/divisions/{div['id']}", headers=h)
        requests.delete(f"{API}/departments/{d['id']}", headers=h)


# ----- Cameras and Timetable -----
class TestCamerasTimetable:
    def test_cameras(self, admin_token):
        h = _headers(admin_token)
        d = requests.post(f"{API}/departments", json={"name": "TEST CDept", "code": f"TCD{uuid.uuid4().hex[:5]}"}, headers=h).json()
        div = requests.post(f"{API}/divisions", json={"name": "TCDIV", "year": "TY", "department_id": d["id"]}, headers=h).json()
        r = requests.post(f"{API}/cameras", json={"name": "TEST Cam", "rtsp_url": "rtsp://x", "division_id": div["id"]}, headers=h)
        assert r.status_code == 200
        cid = r.json()["id"]
        assert any(c["id"] == cid for c in requests.get(f"{API}/cameras", headers=h).json())
        assert requests.delete(f"{API}/cameras/{cid}", headers=h).status_code == 200
        requests.delete(f"{API}/divisions/{div['id']}", headers=h)
        requests.delete(f"{API}/departments/{d['id']}", headers=h)

    def test_timetable(self, admin_token):
        h = _headers(admin_token)
        subj = requests.get(f"{API}/subjects", headers=h).json()[0]
        divs = requests.get(f"{API}/divisions", headers=h).json()
        facs = requests.get(f"{API}/faculty", headers=h).json()
        body = {"day": "Mon", "start_time": "09:00", "end_time": "10:00", "subject_id": subj["id"], "division_id": divs[0]["id"], "faculty_id": facs[0]["id"]}
        r = requests.post(f"{API}/timetable", json=body, headers=h)
        assert r.status_code == 200
        tid = r.json()["id"]
        assert requests.delete(f"{API}/timetable/{tid}", headers=h).status_code == 200


# ----- Attendance full flow -----
class TestAttendance:
    def test_full_flow(self, admin_token, faculty_token, student_token):
        h = _headers(faculty_token)
        subj = requests.get(f"{API}/subjects", headers=h).json()[0]
        divs = requests.get(f"{API}/divisions", headers=h).json()
        cams = requests.get(f"{API}/cameras", headers=h).json()
        div_id = divs[0]["id"]
        # find student in this division
        students = requests.get(f"{API}/students?division_id={div_id}", headers=h).json()
        assert students, "seed student missing"
        stu_id = students[0]["id"]

        # start
        r = requests.post(f"{API}/attendance/start", json={"subject_id": subj["id"], "division_id": div_id, "camera_id": cams[0]["id"] if cams else None}, headers=h)
        assert r.status_code == 200
        sess_id = r.json()["id"]
        assert r.json()["status"] == "draft"

        # scan-results merging
        r1 = requests.post(f"{API}/attendance/{sess_id}/scan-results", json=[{"student_id": stu_id, "confidence": 0.7}], headers=h)
        assert r1.status_code == 200
        assert r1.json()["present_count"] == 1
        # higher confidence should override
        r2 = requests.post(f"{API}/attendance/{sess_id}/scan-results", json=[{"student_id": stu_id, "confidence": 0.9}], headers=h)
        assert r2.status_code == 200

        sess = requests.get(f"{API}/attendance/session/{sess_id}", headers=h).json()
        p = [x for x in sess["present"] if x["student_id"] == stu_id][0]
        assert p["confidence"] == 0.9

        # verify
        v = requests.post(f"{API}/attendance/{sess_id}/verify", json={"present_student_ids": [stu_id]}, headers=h)
        assert v.status_code == 200

        # lock
        l = requests.post(f"{API}/attendance/{sess_id}/lock", headers=h)
        assert l.status_code == 200

        # locked-> scan-results/verify 400
        r3 = requests.post(f"{API}/attendance/{sess_id}/scan-results", json=[{"student_id": stu_id, "confidence": 0.5}], headers=h)
        assert r3.status_code == 400
        r4 = requests.post(f"{API}/attendance/{sess_id}/verify", json={"present_student_ids": []}, headers=h)
        assert r4.status_code == 400

        # student /attendance/mine
        sr = requests.get(f"{API}/attendance/mine", headers=_headers(student_token))
        assert sr.status_code == 200
        data = sr.json()
        assert "student" in data and "records" in data and "summary" in data
        # find our subject in summary and confirm percent
        summ = [s for s in data["summary"] if s["subject_id"] == subj["id"]]
        assert summ, "expected subject in summary"
        assert summ[0]["percent"] >= 0


# ----- Role-based access -----
class TestRoles:
    def test_student_cannot_create_students(self, student_token):
        r = requests.post(f"{API}/students", json={"name": "x", "email": "x@y.z", "password": "p", "roll_no": "1", "division_id": "d"}, headers=_headers(student_token))
        assert r.status_code == 403

    def test_unauth_students(self):
        r = requests.post(f"{API}/students", json={"name": "x", "email": "x@y.z", "password": "p", "roll_no": "1", "division_id": "d"})
        assert r.status_code == 401
