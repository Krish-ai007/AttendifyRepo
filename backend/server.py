from dotenv import load_dotenv
from pathlib import Path

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

import os
import io
import csv
import uuid
import base64
import asyncio
import logging
import zipfile
import tempfile
import subprocess
from datetime import datetime, timezone, timedelta
from typing import List, Optional, Literal, Dict, Any

import bcrypt
import jwt
import httpx
from fastapi import FastAPI, APIRouter, HTTPException, Depends, Request, Response, UploadFile, File, Form
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, EmailStr
from motor.motor_asyncio import AsyncIOMotorClient
from starlette.middleware.cors import CORSMiddleware

# Face engine (YOLO + InsightFace) is heavy (PyTorch). Import it defensively so the
# rest of the API (login, CRUD, attendance) still boots on small servers.
try:
    from face_engine import detect_faces, get_embedding
    FACE_ENGINE_ERROR: Optional[str] = None
except Exception as _e:  # noqa: BLE001
    detect_faces = get_embedding = None  # type: ignore
    FACE_ENGINE_ERROR = f"{type(_e).__name__}: {_e}"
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

# Email (Emergent-managed Resend)
EMAIL_BASE_URL = "https://integrations.emergentagent.com"
EMAIL_KEY = os.environ.get("EMERGENT_EMAIL_KEY", "")
EMAIL_FROM_NAME = os.environ.get("EMAIL_FROM_NAME", "Attendify by Pixelin")
LOW_ATTENDANCE_THRESHOLD = float(os.environ.get("LOW_ATTENDANCE_THRESHOLD", "75"))

UPLOAD_DIR = ROOT_DIR / "uploads"
FACE_DIR = UPLOAD_DIR / "faces"
FACE_DIR.mkdir(parents=True, exist_ok=True)

client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]

app = FastAPI(title="Attendify by Pixelin API")
api = APIRouter(prefix="/api")

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger("attendify")
if FACE_ENGINE_ERROR:
    logger.error(f"Face engine unavailable - /api/face/detect-embeddings disabled ({FACE_ENGINE_ERROR})")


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


@api.get("/health")
async def health():
    return {"status": "ok", "face_engine": FACE_ENGINE_ERROR is None,
            "face_engine_error": FACE_ENGINE_ERROR}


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


@api.post("/face/detect-embeddings")
async def face_detect_embeddings(payload: dict, user: dict = Depends(get_current_user)):
    if FACE_ENGINE_ERROR or detect_faces is None or get_embedding is None:
        raise HTTPException(
            status_code=503,
            detail="Face recognition engine is not available on this server.",
        )

    data_url = payload.get("image", "")
    if not data_url:
        raise HTTPException(status_code=400, detail="Missing 'image'")
    try:
        _, encoded = data_url.split(",", 1)
    except ValueError:
        encoded = data_url
    try:
        img_bytes = base64.b64decode(encoded)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid base64 image")

    def _run():
        img, boxes = detect_faces(img_bytes)
        out = []
        for box in boxes:
            x1, y1, x2, y2, score = box
            emb = get_embedding(img, box)
            if emb is None:
                continue
            out.append({
                "box": {"x": float(x1), "y": float(y1),
                        "width": float(x2 - x1), "height": float(y2 - y1)},
                "score": float(score),
                "descriptor": emb.tolist(),
            })
        return out

    try:
        # CPU-heavy: run in a worker thread so other requests are not blocked
        detections = await asyncio.to_thread(_run)
    except Exception as e:
        logger.error(f"Face detection failed: {e}")
        raise HTTPException(status_code=500, detail="Face detection failed")

    logger.info(f"Face detection: {len(detections)} face(s)")
    return {"detections": detections}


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
    if sess.get("status") != "locked":
        await db.attendance_sessions.update_one(
            {"id": session_id},
            {"$set": {"status": "locked", "locked_at": now_utc().isoformat()}},
        )
        # Fire low-attendance alerts asynchronously so lock returns fast
        asyncio.create_task(check_and_send_low_attendance_alerts(
            sess["subject_id"], sess["division_id"], session_id,
        ))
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
# RTSP snapshot (ffmpeg) + Bulk enrolment + Low-attendance email alerts
# ----------------------------------------------------------------------------
def _grab_rtsp_frame(rtsp_url: str, timeout: int = 5) -> bytes:
    """Blocking helper — pull a single JPEG frame from an RTSP URL via ffmpeg."""
    cmd = [
        "ffmpeg", "-hide_banner", "-loglevel", "error",
        "-rtsp_transport", "tcp",
        "-timeout", "3000000",  # 3s socket timeout (microseconds)
        "-y", "-i", rtsp_url,
        "-vframes", "1", "-q:v", "3",
        "-f", "image2", "pipe:1",
    ]
    proc = subprocess.run(cmd, capture_output=True, timeout=timeout)
    if proc.returncode != 0 or not proc.stdout:
        err = proc.stderr.decode("utf-8", errors="ignore")[-300:]
        raise RuntimeError(err or "ffmpeg produced no output")
    return proc.stdout


@api.get("/cameras/{cam_id}/snapshot")
async def camera_snapshot(cam_id: str, user: dict = Depends(get_current_user)):
    cam = await db.cameras.find_one({"id": cam_id})
    if not cam:
        raise HTTPException(status_code=404, detail="Camera not found")
    try:
        img = await asyncio.wait_for(
            asyncio.to_thread(_grab_rtsp_frame, cam["rtsp_url"], 5),
            timeout=6,
        )
    except (asyncio.TimeoutError, subprocess.TimeoutExpired):
        raise HTTPException(status_code=504, detail="RTSP stream unreachable (timeout)")
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"RTSP grab failed: {str(e)[:200]}")
    return Response(content=img, media_type="image/jpeg")


@api.post("/students/bulk-import")
async def bulk_import_students(
    csv_file: UploadFile = File(...),
    zip_file: UploadFile = File(...),
    user: dict = Depends(require_role("admin")),
):
    """CSV columns (case-insensitive): roll_no, name, email, password (optional),
    department, division. ZIP contains images named `<roll_no>_<n>.<ext>`.
    Minimum 3 images per student is required.
    """
    csv_bytes = await csv_file.read()
    zip_bytes = await zip_file.read()
    try:
        text = csv_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = csv_bytes.decode("latin-1")
    reader = csv.DictReader(io.StringIO(text))
    # normalise headers
    def norm(k: str) -> str:
        return (k or "").strip().lower().replace(" ", "_")
    rows = [{norm(k): (v or "").strip() for k, v in row.items()} for row in reader]

    # index images by roll_no
    try:
        zf = zipfile.ZipFile(io.BytesIO(zip_bytes))
    except zipfile.BadZipFile:
        raise HTTPException(status_code=400, detail="Invalid ZIP file")
    images_by_roll: Dict[str, List[tuple[str, bytes]]] = {}
    for name in zf.namelist():
        if name.endswith("/"):
            continue
        base = os.path.basename(name)
        if not base or base.startswith("."):
            continue
        stem, ext = os.path.splitext(base)
        ext = ext.lower()
        if ext not in {".jpg", ".jpeg", ".png"}:
            continue
        roll_key = stem.split("_")[0].strip()
        if not roll_key:
            continue
        images_by_roll.setdefault(roll_key, []).append((base, zf.read(name)))

    # cache departments + divisions
    departments = await db.departments.find({}, {"_id": 0}).to_list(1000)
    divisions = await db.divisions.find({}, {"_id": 0}).to_list(1000)

    def find_dept(v: str):
        vl = v.lower()
        for d in departments:
            if d["code"].lower() == vl or d["name"].lower() == vl:
                return d
        return None

    def find_div(dept_id: str, v: str):
        vl = v.lower()
        for d in divisions:
            if d["department_id"] == dept_id and d["name"].lower() == vl:
                return d
        return None

    results = []
    created_students = []
    for row in rows:
        roll_no = row.get("roll_no") or row.get("rollno") or row.get("roll_number") or ""
        name = row.get("name") or ""
        email = (row.get("email") or "").lower()
        password = row.get("password") or f"Att@{roll_no or 'student'}"
        dept_v = row.get("department") or ""
        div_v = row.get("division") or row.get("class") or ""

        entry = {"roll_no": roll_no, "name": name, "email": email, "status": "ok", "errors": []}
        if not (roll_no and name and email and dept_v and div_v):
            entry["status"] = "error"
            entry["errors"].append("Missing required column (roll_no/name/email/department/division)")
            results.append(entry); continue

        dept = find_dept(dept_v)
        if not dept:
            entry["status"] = "error"; entry["errors"].append(f"Department '{dept_v}' not found")
            results.append(entry); continue
        div = find_div(dept["id"], div_v)
        if not div:
            entry["status"] = "error"; entry["errors"].append(f"Division '{div_v}' not found in {dept['name']}")
            results.append(entry); continue

        imgs = images_by_roll.get(roll_no, [])
        if len(imgs) < 3:
            entry["status"] = "error"
            entry["errors"].append(f"Only {len(imgs)} image(s) found in ZIP — need ≥ 3")
            results.append(entry); continue

        if await db.users.find_one({"email": email}):
            entry["status"] = "error"; entry["errors"].append("Email already exists")
            results.append(entry); continue

        # create user + student
        user_id = new_id()
        stu_id = new_id()
        await db.users.insert_one({
            "id": user_id, "email": email, "name": name, "role": "student",
            "password_hash": hash_password(password), "linked_id": stu_id,
            "created_at": now_utc().isoformat(),
        })
        # save images to disk
        stu_dir = FACE_DIR / stu_id
        stu_dir.mkdir(exist_ok=True)
        saved_paths: List[str] = []
        image_urls: List[str] = []
        for idx, (orig_name, data) in enumerate(imgs[:5]):
            ext = os.path.splitext(orig_name)[1].lower() or ".jpg"
            fname = f"{now_utc().strftime('%Y%m%d%H%M%S')}_{idx}{ext}"
            (stu_dir / fname).write_bytes(data)
            saved_paths.append(f"/api/uploads/faces/{stu_id}/{fname}")
            image_urls.append(f"/api/uploads/faces/{stu_id}/{fname}")
        await db.students.insert_one({
            "id": stu_id, "name": name, "email": email, "roll_no": roll_no,
            "division_id": div["id"], "user_id": user_id,
            "face_descriptors": [], "face_images": saved_paths,
            "pending_embeddings": True,
            "created_at": now_utc().isoformat(),
        })
        entry["student_id"] = stu_id
        entry["image_urls"] = image_urls
        entry["image_count"] = len(image_urls)
        created_students.append(entry)
        results.append(entry)

    ok_count = sum(1 for r in results if r["status"] == "ok")
    err_count = len(results) - ok_count
    return {
        "results": results, "ok": ok_count, "errors": err_count,
        "created_students": created_students,
    }


@api.post("/students/{stu_id}/embeddings-only")
async def save_embeddings_only(stu_id: str, descriptors: List[List[float]],
                               user: dict = Depends(require_role("admin"))):
    """Attach 128-D descriptors to an already-imported student (bulk-import
    flow: images live on disk, browser computes descriptors and posts them here)."""
    stu = await db.students.find_one({"id": stu_id})
    if not stu:
        raise HTTPException(status_code=404, detail="Student not found")
    await db.students.update_one(
        {"id": stu_id},
        {"$set": {"face_descriptors": descriptors, "pending_embeddings": False}},
    )
    return {"ok": True, "count": len(descriptors)}


# ---- Low-attendance alerts ----

async def _send_email(to: str, subject: str, html: str) -> bool:
    if not EMAIL_KEY:
        logger.warning("EMERGENT_EMAIL_KEY not set — skipping email")
        return False
    payload = {
        "to": [to], "subject": subject, "html": html,
        "from_name": EMAIL_FROM_NAME,
    }
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            r = await client.post(
                f"{EMAIL_BASE_URL}/api/v1/email/send",
                headers={"X-Email-Key": EMAIL_KEY},
                json=payload,
            )
            r.raise_for_status()
        return True
    except Exception as e:
        logger.error(f"Email send failed to {to}: {e}")
        return False


def _low_att_html(student_name: str, subject_name: str, percent: float, threshold: float) -> str:
    return f"""
    <table width="100%" cellpadding="0" cellspacing="0" style="font-family:Arial,sans-serif;background:#f5f7fb;padding:24px">
      <tr><td align="center">
        <table width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden">
          <tr><td style="background:#0055FF;color:#fff;padding:18px 24px;font-size:14px;letter-spacing:.2em;text-transform:uppercase">Attendify · Attendance alert</td></tr>
          <tr><td style="padding:28px 24px;color:#0f172a">
            <h1 style="margin:0 0 12px 0;font-size:22px">Hi {student_name},</h1>
            <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6">
              Your attendance in <b>{subject_name}</b> has dropped to
              <b style="color:#ef4444">{percent:.1f}%</b> — below the
              required <b>{threshold:.0f}%</b> threshold.
            </p>
            <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6">
              Please attend upcoming lectures to bring it back on track. If you
              believe this is an error, contact your faculty directly.
            </p>
            <p style="margin:24px 0 0 0;font-size:12px;color:#64748b">
              This is an automated alert from Attendify by Pixelin.
            </p>
          </td></tr>
        </table>
      </td></tr>
    </table>
    """


async def check_and_send_low_attendance_alerts(subject_id: str, division_id: str,
                                               current_session_id: str) -> None:
    """Send an alert to every student who just crossed BELOW the threshold in
    this subject as a result of this session being locked."""
    try:
        subj = await db.subjects.find_one({"id": subject_id}, {"_id": 0})
        if not subj:
            return
        students = await db.students.find(
            {"division_id": division_id},
            {"_id": 0, "face_descriptors": 0},
        ).to_list(2000)
        all_sessions = await db.attendance_sessions.find(
            {"subject_id": subject_id, "division_id": division_id, "status": "locked"},
            {"_id": 0},
        ).to_list(2000)
        if not all_sessions:
            return
        prior = [s for s in all_sessions if s["id"] != current_session_id]
        prior_total = len(prior)
        curr_total = len(all_sessions)
        if curr_total == 0:
            return
        for stu in students:
            curr_present = sum(
                1 for s in all_sessions
                if any(p["student_id"] == stu["id"] for p in s.get("present", []))
            )
            curr_pct = (curr_present / curr_total) * 100
            if curr_pct >= LOW_ATTENDANCE_THRESHOLD:
                continue
            # Prior percentage: if no prior sessions, treat as 100 so alert fires
            # only when they missed the very first lecture.
            if prior_total == 0:
                prior_pct = 100.0
            else:
                prior_present = sum(
                    1 for s in prior
                    if any(p["student_id"] == stu["id"] for p in s.get("present", []))
                )
                prior_pct = (prior_present / prior_total) * 100
            if prior_pct < LOW_ATTENDANCE_THRESHOLD:
                # already alerted / already below
                continue
            html = _low_att_html(stu["name"], subj["name"], curr_pct, LOW_ATTENDANCE_THRESHOLD)
            sent = await _send_email(
                stu["email"],
                f"Attendance alert — {subj['name']} ({curr_pct:.1f}%)",
                html,
            )
            await db.attendance_alerts.insert_one({
                "id": new_id(),
                "student_id": stu["id"], "subject_id": subject_id,
                "division_id": division_id, "percent": round(curr_pct, 1),
                "sent": sent, "created_at": now_utc().isoformat(),
            })
    except Exception as e:
        logger.error(f"low attendance alert task failed: {e}")


@api.get("/admin/alerts")
async def list_alerts(user: dict = Depends(require_role("admin"))):
    return await db.attendance_alerts.find({}, {"_id": 0}).sort("created_at", -1).to_list(500)


# ----------------------------------------------------------------------------
# Register
# ----------------------------------------------------------------------------
app.include_router(api)
app.mount("/api/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=[o.strip().rstrip("/") for o in os.environ.get("CORS_ORIGINS", "*").split(",") if o.strip()],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("shutdown")
async def shutdown():
    client.close()