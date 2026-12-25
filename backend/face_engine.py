"""Face detection (YOLOv8/v10-face) + recognition (InsightFace ArcFace).

Default setup runs on CPU. If you have Intel integrated graphics (Iris Xe,
Arc, etc.) and want to use it:
  1. pip install openvino onnxruntime-openvino --break-system-packages
  2. One-time export: YOLO("models/yolov10s-face.pt").export(format="openvino")
     -> creates models/yolov10s-face_openvino_model/
  3. Change MODEL_PATH below to that folder, and change
     providers=["CPUExecutionProvider"] to ["OpenVINOExecutionProvider"]
     in the FaceAnalysis() call.
"""
from pathlib import Path
import numpy as np
import cv2
from ultralytics import YOLO
from insightface.app import FaceAnalysis

MODEL_PATH = Path(__file__).parent / "models" / "yolov10s-face.pt"
_yolo = YOLO(str(MODEL_PATH))

_face_app = FaceAnalysis(name="buffalo_l", providers=["CPUExecutionProvider"])
_face_app.prepare(ctx_id=0, det_size=(640, 640))


def detect_faces(image_bytes: bytes, conf_threshold: float = 0.5):
    arr = np.frombuffer(image_bytes, np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("Could not decode image")
    results = _yolo.predict(img, conf=conf_threshold, imgsz=960, verbose=False)[0]
    boxes = []
    for box in results.boxes:
        x1, y1, x2, y2 = box.xyxy[0].tolist()
        conf = float(box.conf[0])
        boxes.append((int(x1), int(y1), int(x2), int(y2), conf))
    return img, boxes


def get_embedding(img: np.ndarray, box: tuple):
    x1, y1, x2, y2, _ = box
    h, w = img.shape[:2]
    
    # THE FIX: Increase padding from 0.15 (15%) to 0.7 (70%)
    # This shrinks the face relative to the crop size, giving InsightFace 
    # the background context it needs to successfully run its own detector.
    pad = int(0.7 * max(x2 - x1, y2 - y1))
    
    x1_crop = max(0, x1 - pad)
    y1_crop = max(0, y1 - pad)
    x2_crop = min(w, x2 + pad)
    y2_crop = min(h, y2 + pad)
    
    crop = img[y1_crop:y2_crop, x1_crop:x2_crop]
    
    if crop.size == 0:
        return None
        
    faces = _face_app.get(crop)
    
    if not faces:
        return None
        
    # InsightFace automatically sorts by bounding box size, 
    # so faces[0] will safely be our target student.
    return faces[0].normed_embedding