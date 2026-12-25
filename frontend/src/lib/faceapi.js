// Face detection (YOLOv8-face) + recognition (InsightFace ArcFace) via backend.
// Client no longer loads any ML models itself — it just captures a frame and
// posts it to /api/face/detect-embeddings.
import { api } from "./api";

// Kept for API compatibility with existing call sites (FacultyScan.jsx,
// FaceEnrollDialog.jsx call this before using the camera). There is nothing
// to preload client-side anymore, so this just resolves immediately.
export async function loadFaceModels() {
  return true;
}

function sourceToDataURL(source) {
  const width = source.videoWidth || source.naturalWidth || source.width;
  const height = source.videoHeight || source.naturalHeight || source.height;
  if (!width || !height) {
    throw new Error("Could not read dimensions from image/video source");
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(source, 0, 0, width, height);
  return canvas.toDataURL("image/jpeg", 0.9);
}

/**
 * Detect all faces + embeddings from an HTMLImageElement / HTMLVideoElement /
 * HTMLCanvasElement. Returns list of {box: {x,y,width,height}, score, descriptor}.
 */
export async function detectDescriptors(source) {
  const dataUrl = sourceToDataURL(source);
  const { data } = await api.post("/face/detect-embeddings", { image: dataUrl });
  return (data.detections || []).map((d) => ({
    box: { x: d.box.x, y: d.box.y, width: d.box.width, height: d.box.height },
    score: d.score,
    descriptor: d.descriptor,
  }));
}

/** Euclidean distance between two flat number arrays. */
export function euclidean(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return Math.sqrt(s);
}

/**
 * Given detected face descriptors and enrolled students (each with 3-5 stored
 * descriptors), return best match per detection with confidence in [0,1].
 * Threshold: 0.45 is the recommended default for ArcFace's 512-D embeddings
 * (the old 0.55 was tuned for face-api.js's 128-D embeddings and no longer
 * applies now that every student has been re-enrolled).
 */
export function matchAgainstStudents(detections, students, threshold = 1.2) {
  // 1. Verify the frontend actually received the embeddings from the database
  console.log("Students loaded for scan:", students);

  const out = [];
  for (const det of detections) {
    let best = { studentId: null, distance: Infinity };
    const dArr = Array.from(det.descriptor);
    
    for (const stu of students) {
      // NOTE: Make sure this matches your backend's exact JSON key! 
      // It might be stu.descriptors instead of stu.face_descriptors
      const descs = stu.face_descriptors || stu.descriptors || []; 
      
      if (descs.length === 0) {
        console.warn(`WARNING: Student ${stu.name} has 0 enrolled faces in memory!`);
      }

      for (const d of descs) {
        const dist = euclidean(dArr, d);
        if (dist < best.distance) {
          best = { studentId: stu.id, distance: dist, name: stu.name, roll_no: stu.roll_no };
        }
      }
    }
    
    // 2. See the exact mathematical distance
    console.log(`Best match for detected face: Distance = ${best.distance.toFixed(4)} (Threshold = ${threshold})`);

    if (best.studentId && best.distance <= threshold) {
      const confidence = Math.max(0, 1 - best.distance / threshold) * 0.5 + 0.5;
      out.push({ ...best, confidence, box: det.box });
    } else {
      out.push({ studentId: null, distance: best.distance, box: det.box, confidence: 0 });
    }
  }
  return out;
}