from dotenv import load_dotenv
from pathlib import Path

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

import os
import uuid
import base64
import logging
from datetime import datetime, timezone, timedelta
from typing import List, Optional, Literal, Dict, Any

import bcrypt
import jwt
from fastapi import FastAPI, APIRouter, HTTPException, Depends, Request, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, EmailStr
from motor.motor_asyncio import AsyncIOMotorClient
from starlette.middleware.cors import CORSMiddleware

# ----------------------------------------------------------------------------
# Setup
# ----------------------------------------------------------------------------
MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]
JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ALGORITHM = "HS256"
ADMIN_EMAIL = os.environ["ADMIN_EMAIL"]
ADMIN_PASSWORD = os.environ["ADMIN_PASSWORD"]
ADMIN_NAME = os.environ.get("ADMIN_NAME", "Admin")

UPLOAD_DIR = ROOT_DIR / "uploads"
FACE_DIR = UPLOAD_DIR / "faces"
FACE_DIR.mkdir(parents=True, exist_ok=True)

client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]

app = FastAPI(title="Attendify by Pixelin API")
api = APIRouter(prefix="/api")

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger("attendify")


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def new_id() -> str:
    return str(uuid.uuid4())


# ----------------------------------------------------------------------------
# Auth helpers
# ----------------------------------------------------------------------------
def hash_password(pw: str) -> str:
    return bcrypt.hashpw(pw.encode(), bcrypt.gensalt()).decode()


def verify_password(pw: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(pw.encode(), hashed.encode())
    except Exception:
        return False


def create_access_token(user_id: str, role: str) -> str:
    payload = {
        "sub": user_id,
        "role": role,
        "type": "access",
        "exp": now_utc() + timedelta(days=7),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


async def get_current_user(request: Request) -> dict:
    token = request.cookies.get("access_token")
    if not token:
        auth = request.headers.get("Authorization", "")
        if auth.startswith("Bearer "):
            token = auth[7:]
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")
    user = await db.users.find_one({"id": payload["sub"]}, {"_id": 0, "password_hash": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


def require_role(*roles: str):
    async def _dep(user: dict = Depends(get_current_user)) -> dict:
        if user.get("role") not in roles:
            raise HTTPException(status_code=403, detail="Forbidden")
        return user
    return _dep


def set_auth_cookie(response: Response, token: str):
    response.set_cookie(
        key="access_token",
        value=token,
        httponly=True,
        secure=True,
        samesite="none",
        max_age=7 * 24 * 3600,
        path="/",
    )


# ----------------------------------------------------------------------------
# Models
# ----------------------------------------------------------------------------
Role = Literal["admin", "faculty", "student"]


class LoginBody(BaseModel):
    email: EmailStr
    password: str


class DepartmentIn(BaseModel):
    name: str
    code: str


class DivisionIn(BaseModel):
    name: str
    year: str
    department_id: str


class SubjectIn(BaseModel):
    name: str
    code: str
    department_id: str
    faculty_ids: List[str] = []
    division_ids: List[str] = []


class FacultyIn(BaseModel):
    name: str
    email: EmailStr
    password: str
    department_id: str
    subject_ids: List[str] = []


class StudentIn(BaseModel):
    name: str
    email: EmailStr
    password: str
    roll_no: str
    division_id: str


class CameraIn(BaseModel):
    name: str
    rtsp_url: str
    division_id: str
    location: Optional[str] = None


class TimetableIn(BaseModel):
    day: Literal["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
    start_time: str
    end_time: str
    subject_id: str
    division_id: str
    faculty_id: str
    camera_id: Optional[str] = None


class FaceEnrollBody(BaseModel):
    descriptors: List[List[float]]
    images: List[str]


class ScanMatchIn(BaseModel):
    student_id: str
    confidence: float


class StartSessionBody(BaseModel):
    subject_id: str
    division_id: str
    camera_id: Optional[str] = None


class VerifyBody(BaseModel):
    present_student_ids: List[str]


# ----------------------------------------------------------------------------
# Startup - indexes + seed
# ----------------------------------------------------------------------------
@app.on_event("startup")
async def startup():
    await db.users.create_index("email", unique=True)
    await db.students.create_index("roll_no")
    await db.attendance_sessions.create_index([("subject_id", 1), ("division_id", 1), ("date", 1)])

    existing = await db.users.find_one({"email": ADMIN_EMAIL})
    hashed = hash_password(ADMIN_PASSWORD)
    if not existing:
        await db.users.insert_one({
            "id": new_id(),
            "email": ADMIN_EMAIL,
            "name": ADMIN_NAME,
            "role": "admin",
            "password_hash": hashed,
            "linked_id": None,
            "created_at": now_utc().isoformat(),
        })
        logger.info(f"Seeded admin: {ADMIN_EMAIL}")
    else:
        if not verify_password(ADMIN_PASSWORD, existing["password_hash"]):
            await db.users.update_one({"email": ADMIN_EMAIL}, {"$set": {"password_hash": hashed}})

    dept = await db.departments.find_one({"code": "DEMO"})
    if not dept:
        dept_id = new_id()
        await db.departments.insert_one({
            "id": dept_id, "name": "Computer Science (Demo)", "code": "DEMO",
            "created_at": now_utc().isoformat(),
        })
        div_id = new_id()
        await db.divisions.insert_one({
            "id": div_id, "name": "TY-CS-A", "year": "TY", "department_id": dept_id,
            "created_at": now_utc().isoformat(),
        })
        subj_id = new_id()
        await db.subjects.insert_one({
            "id": subj_id, "name": "Machine Learning", "code": "CS-501",
            "department_id": dept_id, "faculty_ids": [], "division_ids": [div_id],
            "created_at": now_utc().isoformat(),
        })
        fac_user_id = new_id()
        fac_id = new_id()
        await db.users.insert_one({
            "id": fac_user_id, "email": "faculty@pixelin.demo", "name": "Prof. Rahul Sharma",
            "role": "faculty", "password_hash": hash_password("Faculty@123"),
            "linked_id": fac_id, "created_at": now_utc().isoformat(),
        })
        await db.faculty.insert_one({
            "id": fac_id, "name": "Prof. Rahul Sharma", "email": "faculty@pixelin.demo",
            "department_id": dept_id, "subject_ids": [subj_id], "user_id": fac_user_id,
            "created_at": now_utc().isoformat(),
        })
        await db.subjects.update_one({"id": subj_id}, {"$set": {"faculty_ids": [fac_id]}})
        await db.cameras.insert_one({
            "id": new_id(), "name": "Room 301 - Main",
            "rtsp_url": "rtsp://demo:demo@192.168.1.20:554/stream1",
            "division_id": div_id, "location": "Block A, 3rd Floor",
            "created_at": now_utc().isoformat(),
        })
        stu_user_id = new_id()
        stu_id = new_id()
        await db.users.insert_one({
            "id": stu_user_id, "email": "student@pixelin.demo", "name": "Ananya Patel",
            "role": "student", "password_hash": hash_password("Student@123"),
            "linked_id": stu_id, "created_at": now_utc().isoformat(),
        })
        await db.students.insert_one({
            "id": stu_id, "roll_no": "TYCS-001", "name": "Ananya Patel",
            "email": "student@pixelin.demo", "division_id": div_id,
            "user_id": stu_user_id, "face_descriptors": [], "face_images": [],
            "created_at": now_utc().isoformat(),
        })
        logger.info("Seeded demo data")


# ----------------------------------------------------------------------------
# Auth
# ----------------------------------------------------------------------------
@api.post("/auth/login")
async def login(body: LoginBody, response: Response):
    email = body.email.lower()
    user = await db.users.find_one({"email": email})
    if not user or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    token = create_access_token(user["id"], user["role"])
    set_auth_cookie(response, token)
    return {
        "token": token,
        "user": {
            "id": user["id"], "email": user["email"], "name": user["name"],
            "role": user["role"], "linked_id": user.get("linked_id"),
        },
    }


@api.post("/auth/logout")
async def logout(response: Response):
    response.delete_cookie("access_token", path="/")
    return {"ok": True}


@api.get("/auth/me")
async def me(user: dict = Depends(get_current_user)):
    return {
        "id": user["id"], "email": user["email"], "name": user["name"],
        "role": user["role"], "linked_id": user.get("linked_id"),
    }


# ----------------------------------------------------------------------------
# Departments
# ----------------------------------------------------------------------------
@api.get("/departments")
async def list_departments(user: dict = Depends(get_current_user)):
    return await db.departments.find({}, {"_id": 0}).to_list(1000)


@api.post("/departments")
async def create_department(body: DepartmentIn, user: dict = Depends(require_role("admin"))):
    doc = {"id": new_id(), **body.model_dump(), "created_at": now_utc().isoformat()}
    await db.departments.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api.delete("/departments/{dept_id}")
async def delete_department(dept_id: str, user: dict = Depends(require_role("admin"))):
    await db.departments.delete_one({"id": dept_id})
    return {"ok": True}


# ----------------------------------------------------------------------------
# Divisions
# ----------------------------------------------------------------------------
@api.get("/divisions")
async def list_divisions(department_id: Optional[str] = None, user: dict = Depends(get_current_user)):
    q = {"department_id": department_id} if department_id else {}
    return await db.divisions.find(q, {"_id": 0}).to_list(1000)


@api.post("/divisions")
async def create_division(body: DivisionIn, user: dict = Depends(require_role("admin"))):
    doc = {"id": new_id(), **body.model_dump(), "created_at": now_utc().isoformat()}
    await db.divisions.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api.delete("/divisions/{div_id}")
async def delete_division(div_id: str, user: dict = Depends(require_role("admin"))):
    await db.divisions.delete_one({"id": div_id})
    return {"ok": True}


# ----------------------------------------------------------------------------
# Subjects
# ----------------------------------------------------------------------------
@api.get("/subjects")
async def list_subjects(department_id: Optional[str] = None, division_id: Optional[str] = None,
                        faculty_id: Optional[str] = None, user: dict = Depends(get_current_user)):
    q: Dict[str, Any] = {}
    if department_id:
        q["department_id"] = department_id
    if division_id:
        q["division_ids"] = division_id
    if faculty_id:
        q["faculty_ids"] = faculty_id
    return await db.subjects.find(q, {"_id": 0}).to_list(1000)


@api.post("/subjects")
async def create_subject(body: SubjectIn, user: dict = Depends(require_role("admin"))):
    doc = {"id": new_id(), **body.model_dump(), "created_at": now_utc().isoformat()}
    await db.subjects.insert_one(doc)
    if body.faculty_ids:
        await db.faculty.update_many(
            {"id": {"$in": body.faculty_ids}},
            {"$addToSet": {"subject_ids": doc["id"]}},
        )
    doc.pop("_id", None)
    return doc


@api.delete("/subjects/{subj_id}")
async def delete_subject(subj_id: str, user: dict = Depends(require_role("admin"))):
    await db.subjects.delete_one({"id": subj_id})
    await db.faculty.update_many({}, {"$pull": {"subject_ids": subj_id}})
    return {"ok": True}


# ----------------------------------------------------------------------------
# Faculty
# ----------------------------------------------------------------------------
@api.get("/faculty")
async def list_faculty(department_id: Optional[str] = None, user: dict = Depends(get_current_user)):
    q = {"department_id": department_id} if department_id else {}
    return await db.faculty.find(q, {"_id": 0}).to_list(1000)


@api.post("/faculty")
async def create_faculty(body: FacultyIn, user: dict = Depends(require_role("admin"))):
    email = body.email.lower()
    if await db.users.find_one({"email": email}):
        raise HTTPException(status_code=400, detail="Email already exists")
    user_id = new_id()
    fac_id = new_id()
    await db.users.insert_one({
        "id": user_id, "email": email, "name": body.name, "role": "faculty",
        "password_hash": hash_password(body.password), "linked_id": fac_id,
        "created_at": now_utc().isoformat(),
    })
    doc = {
        "id": fac_id, "name": body.name, "email": email,
        "department_id": body.department_id, "subject_ids": body.subject_ids,
        "user_id": user_id, "created_at": now_utc().isoformat(),
    }
    await db.faculty.insert_one(doc)
    if body.subject_ids:
        await db.subjects.update_many(
            {"id": {"$in": body.subject_ids}},
            {"$addToSet": {"faculty_ids": fac_id}},
        )
    doc.pop("_id", None)
    return doc


@api.delete("/faculty/{fac_id}")
async def delete_faculty(fac_id: str, user: dict = Depends(require_role("admin"))):
    fac = await db.faculty.find_one({"id": fac_id})
    if fac:
        await db.users.delete_one({"id": fac["user_id"]})
        await db.subjects.update_many({}, {"$pull": {"faculty_ids": fac_id}})
    await db.faculty.delete_one({"id": fac_id})
    return {"ok": True}


# ----------------------------------------------------------------------------
# Students
# ----------------------------------------------------------------------------
@api.get("/students")
async def list_students(division_id: Optional[str] = None,
                        include_descriptors: bool = False,
                        user: dict = Depends(get_current_user)):
    q = {"division_id": division_id} if division_id else {}
    proj = {"_id": 0}
    if not include_descriptors:
        proj["face_descriptors"] = 0
    return await db.students.find(q, proj).to_list(2000)


@api.post("/students")
async def create_student(body: StudentIn, user: dict = Depends(require_role("admin"))):
    email = body.email.lower()
    if await db.users.find_one({"email": email}):
        raise HTTPException(status_code=400, detail="Email already exists")
    user_id = new_id()
    stu_id = new_id()
    await db.users.insert_one({
        "id": user_id, "email": email, "name": body.name, "role": "student",
        "password_hash": hash_password(body.password), "linked_id": stu_id,
        "created_at": now_utc().isoformat(),
    })
    doc = {
        "id": stu_id, "name": body.name, "email": email, "roll_no": body.roll_no,
        "division_id": body.division_id, "user_id": user_id,
        "face_descriptors": [], "face_images": [],
        "created_at": now_utc().isoformat(),
    }
    await db.students.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api.delete("/students/{stu_id}")
async def delete_student(stu_id: str, user: dict = Depends(require_role("admin"))):
    stu = await db.students.find_one({"id": stu_id})
    if stu:
        await db.users.delete_one({"id": stu["user_id"]})
    await db.students.delete_one({"id": stu_id})
    return {"ok": True}


@api.post("/students/{stu_id}/enroll-face")
async def enroll_face(stu_id: str, body: FaceEnrollBody,
                      user: dict = Depends(require_role("admin"))):
    stu = await db.students.find_one({"id": stu_id})
    if not stu:
        raise HTTPException(status_code=404, detail="Student not found")
    if len(body.descriptors) != len(body.images):
        raise HTTPException(status_code=400, detail="Descriptor/image count mismatch")
    saved_paths: List[str] = []
    stu_dir = FACE_DIR / stu_id
    stu_dir.mkdir(exist_ok=True)
    for idx, data_url in enumerate(body.images):
        try:
            _, encoded = data_url.split(",", 1)
        except ValueError:
            encoded = data_url
        img_bytes = base64.b64decode(encoded)
        fname = f"{now_utc().strftime('%Y%m%d%H%M%S')}_{idx}.jpg"
        fpath = stu_dir / fname
        fpath.write_bytes(img_bytes)
        saved_paths.append(f"/api/uploads/faces/{stu_id}/{fname}")
    await db.students.update_one(
        {"id": stu_id},
        {"$set": {"face_descriptors": body.descriptors, "face_images": saved_paths}},
    )
    return {"ok": True, "count": len(saved_paths), "images": saved_paths}


# ----------------------------------------------------------------------------
# Cameras
# ----------------------------------------------------------------------------
@api.get("/cameras")
async def list_cameras(division_id: Optional[str] = None, user: dict = Depends(get_current_user)):
    q = {"division_id": division_id} if division_id else {}
    return await db.cameras.find(q, {"_id": 0}).to_list(1000)


@api.post("/cameras")
async def create_camera(body: CameraIn, user: dict = Depends(require_role("admin"))):
    doc = {"id": new_id(), **body.model_dump(), "created_at": now_utc().isoformat()}
    await db.cameras.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api.delete("/cameras/{cam_id}")
async def delete_camera(cam_id: str, user: dict = Depends(require_role("admin"))):
    await db.cameras.delete_one({"id": cam_id})
    return {"ok": True}


# ----------------------------------------------------------------------------
# Timetable
# ----------------------------------------------------------------------------
@api.get("/timetable")
async def list_timetable(division_id: Optional[str] = None, faculty_id: Optional[str] = None,
                         user: dict = Depends(get_current_user)):
    q: Dict[str, Any] = {}
    if division_id:
        q["division_id"] = division_id
    if faculty_id:
        q["faculty_id"] = faculty_id
    return await db.timetable.find(q, {"_id": 0}).to_list(2000)


@api.post("/timetable")
async def create_timetable(body: TimetableIn, user: dict = Depends(require_role("admin"))):
    doc = {"id": new_id(), **body.model_dump(), "created_at": now_utc().isoformat()}
    await db.timetable.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api.delete("/timetable/{tt_id}")
async def delete_timetable(tt_id: str, user: dict = Depends(require_role("admin"))):
    await db.timetable.delete_one({"id": tt_id})
    return {"ok": True}


# ----------------------------------------------------------------------------
# Attendance
# ----------------------------------------------------------------------------
@api.post("/attendance/start")
async def start_session(body: StartSessionBody,
                        user: dict = Depends(require_role("faculty", "admin"))):
    faculty_id = user.get("linked_id") if user["role"] == "faculty" else None
    doc = {
        "id": new_id(),
        "subject_id": body.subject_id,
        "division_id": body.division_id,
        "camera_id": body.camera_id,
        "faculty_id": faculty_id,
        "date": now_utc().strftime("%Y-%m-%d"),
        "started_at": now_utc().isoformat(),
        "status": "draft",
        "present": [],
        "locked_at": None,
    }
    await db.attendance_sessions.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api.post("/attendance/{session_id}/scan-results")
async def scan_results(session_id: str, matches: List[ScanMatchIn],
                       user: dict = Depends(require_role("faculty", "admin"))):
    sess = await db.attendance_sessions.find_one({"id": session_id})
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found")
    if sess["status"] == "locked":
        raise HTTPException(status_code=400, detail="Session locked")
    existing = {p["student_id"]: p for p in sess.get("present", [])}
    for m in matches:
        prev = existing.get(m.student_id)
        if not prev or m.confidence > prev["confidence"]:
            existing[m.student_id] = {"student_id": m.student_id, "confidence": m.confidence}
    await db.attendance_sessions.update_one(
        {"id": session_id},
        {"$set": {"present": list(existing.values())}},
    )
    return {"ok": True, "present_count": len(existing)}


@api.post("/attendance/{session_id}/verify")
async def verify_session(session_id: str, body: VerifyBody,
                         user: dict = Depends(require_role("faculty", "admin"))):
    sess = await db.attendance_sessions.find_one({"id": session_id})
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found")
    if sess["status"] == "locked":
        raise HTTPException(status_code=400, detail="Session locked")
    current = {p["student_id"]: p for p in sess.get("present", [])}
    new_present = []
    for sid in body.present_student_ids:
        conf = current.get(sid, {}).get("confidence", 1.0)
        new_present.append({"student_id": sid, "confidence": conf})
    await db.attendance_sessions.update_one(
        {"id": session_id}, {"$set": {"present": new_present}}
    )
    return {"ok": True}


@api.post("/attendance/{session_id}/lock")
async def lock_session(session_id: str,
                       user: dict = Depends(require_role("faculty", "admin"))):
    sess = await db.attendance_sessions.find_one({"id": session_id})
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found")
    await db.attendance_sessions.update_one(
        {"id": session_id},
        {"$set": {"status": "locked", "locked_at": now_utc().isoformat()}},
    )
    return {"ok": True}


@api.get("/attendance/session/{session_id}")
async def get_session(session_id: str, user: dict = Depends(get_current_user)):
    sess = await db.attendance_sessions.find_one({"id": session_id}, {"_id": 0})
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found")
    return sess


@api.get("/attendance/sessions")
async def list_sessions(division_id: Optional[str] = None, subject_id: Optional[str] = None,
                        faculty_id: Optional[str] = None,
                        user: dict = Depends(get_current_user)):
    q: Dict[str, Any] = {}
    if division_id:
        q["division_id"] = division_id
    if subject_id:
        q["subject_id"] = subject_id
    if faculty_id:
        q["faculty_id"] = faculty_id
    return await db.attendance_sessions.find(q, {"_id": 0}).sort("started_at", -1).to_list(500)


@api.get("/attendance/mine")
async def my_attendance(user: dict = Depends(require_role("student"))):
    stu = await db.students.find_one({"user_id": user["id"]}, {"_id": 0})
    if not stu:
        raise HTTPException(status_code=404, detail="Student profile missing")
    sessions = await db.attendance_sessions.find(
        {"division_id": stu["division_id"], "status": "locked"},
        {"_id": 0},
    ).sort("started_at", -1).to_list(1000)
    subjects = {s["id"]: s for s in await db.subjects.find({}, {"_id": 0}).to_list(1000)}
    per_subject: Dict[str, Dict[str, Any]] = {}
    records = []
    for s in sessions:
        present = any(p["student_id"] == stu["id"] for p in s.get("present", []))
        subj = subjects.get(s["subject_id"], {})
        records.append({
            "session_id": s["id"], "date": s["date"], "subject_id": s["subject_id"],
            "subject_name": subj.get("name", "Unknown"),
            "subject_code": subj.get("code", ""),
            "present": present, "locked_at": s.get("locked_at"),
        })
        ps = per_subject.setdefault(s["subject_id"], {
            "subject_id": s["subject_id"], "subject_name": subj.get("name", "Unknown"),
            "subject_code": subj.get("code", ""), "total": 0, "present": 0,
        })
        ps["total"] += 1
        if present:
            ps["present"] += 1
    for ps in per_subject.values():
        ps["percent"] = round(100 * ps["present"] / ps["total"], 1) if ps["total"] else 0.0
    return {"student": stu, "records": records, "summary": list(per_subject.values())}


@api.get("/admin/stats")
async def admin_stats(user: dict = Depends(require_role("admin"))):
    today = now_utc().strftime("%Y-%m-%d")
    return {
        "departments": await db.departments.count_documents({}),
        "divisions": await db.divisions.count_documents({}),
        "subjects": await db.subjects.count_documents({}),
        "students": await db.students.count_documents({}),
        "faculty": await db.faculty.count_documents({}),
        "cameras": await db.cameras.count_documents({}),
        "sessions_today": await db.attendance_sessions.count_documents({"date": today}),
        "sessions_locked_today": await db.attendance_sessions.count_documents({"date": today, "status": "locked"}),
    }


# ----------------------------------------------------------------------------
# Register
# ----------------------------------------------------------------------------
app.include_router(api)
app.mount("/api/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get("CORS_ORIGINS", "*").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("shutdown")
async def shutdown():
    client.close()
