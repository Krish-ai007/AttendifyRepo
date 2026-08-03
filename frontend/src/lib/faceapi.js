// Lightweight loader for @vladmandic/face-api models.
import * as faceapi from "@vladmandic/face-api";

const MODEL_URL = "https://vladmandic.github.io/face-api/model";

let loaded = false;
let loadingPromise = null;

export async function loadFaceModels() {
  if (loaded) return faceapi;
  if (loadingPromise) return loadingPromise;
  loadingPromise = (async () => {
    // Initialise TF backend (CPU is safest in browser environments where WASM
    // assets from the CDN may be blocked). tf is bundled inside face-api.
    try {
      if (faceapi.tf) {
        await faceapi.tf.setBackend("cpu");
        await faceapi.tf.ready();
      }
    } catch (e) {
      console.warn("face-api tf backend init failed", e);
    }
    await faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL);
    await faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL);
    await faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL);
    loaded = true;
    return faceapi;
  })();
  return loadingPromise.catch((err) => {
    // reset so retry is possible
    loadingPromise = null;
    throw err;
  });
}

/**
 * Detect all faces + descriptors from an HTMLImageElement / HTMLVideoElement / HTMLCanvasElement.
 * Returns list of {box, descriptor: Float32Array}.
 */
export async function detectDescriptors(source) {
  await loadFaceModels();
  const opts = new faceapi.TinyFaceDetectorOptions({
    inputSize: 416,
    scoreThreshold: 0.4,
  });
  const results = await faceapi
    .detectAllFaces(source, opts)
    .withFaceLandmarks()
    .withFaceDescriptors();
  return results.map((r) => ({
    box: r.detection.box,
    score: r.detection.score,
    descriptor: r.descriptor,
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
 * Threshold: 0.55 is typical for face-api's 128-D embeddings.
 */
export function matchAgainstStudents(detections, students, threshold = 0.55) {
  const out = [];
  for (const det of detections) {
    let best = { studentId: null, distance: Infinity };
    const dArr = Array.from(det.descriptor);
    for (const stu of students) {
      const descs = stu.face_descriptors || [];
      for (const d of descs) {
        const dist = euclidean(dArr, d);
        if (dist < best.distance) {
          best = { studentId: stu.id, distance: dist, name: stu.name, roll_no: stu.roll_no };
        }
      }
    }
    if (best.studentId && best.distance <= threshold) {
      // convert to confidence
      const confidence = Math.max(0, 1 - best.distance / threshold) * 0.5 + 0.5;
      out.push({ ...best, confidence, box: det.box });
    } else {
      out.push({ studentId: null, distance: best.distance, box: det.box, confidence: 0 });
    }
  }
  return out;
}
