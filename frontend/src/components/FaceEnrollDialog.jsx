import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Loader2, Camera as CameraIcon, RefreshCcw, Check, ScanFace } from "lucide-react";
import { toast } from "sonner";
import { loadFaceModels, detectDescriptors } from "@/lib/faceapi";
import { api } from "@/lib/api";

const TOTAL = 5;

export default function FaceEnrollDialog({ open, onOpenChange, student, onDone }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [modelReady, setModelReady] = useState(false);
  const [status, setStatus] = useState("Loading models…");
  const [shots, setShots] = useState([]); // { descriptor: number[], image: dataURL }
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setShots([]);
    setStatus("Loading models…");
    setModelReady(false);
    (async () => {
      try {
        await loadFaceModels();
        setModelReady(true);
      } catch (err) {
        console.warn("face-api models failed to load", err);
        setStatus("Face model failed to load. Check your internet and retry.");
        return;
      }
      setStatus("Starting camera…");
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setStatus("Look at the camera and capture 5 shots.");
      } catch (e) {
        setStatus("Camera access denied — please allow webcam.");
        toast.error("Camera access denied");
      }
    })();
    return () => {
      const s = streamRef.current;
      if (s) s.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [open]);

  const capture = async () => {
    if (!modelReady || !videoRef.current) return;
    
    // Ensure the video element has loaded its metadata
    if (videoRef.current.readyState < 2) {
      toast.error("Camera is still initializing, please wait.");
      return;
    }

    setBusy(true);
    try {
      // 1. Get the TRUE native dimensions of the webcam feed, NOT the CSS dimensions
      const videoWidth = videoRef.current.videoWidth;
      const videoHeight = videoRef.current.videoHeight;

      // 2. Create the canvas matching the exact native dimensions
      const canvas = document.createElement("canvas");
      canvas.width = videoWidth;
      canvas.height = videoHeight;
      const ctx = canvas.getContext("2d");

      // 3. Draw and extract
      ctx.drawImage(videoRef.current, 0, 0, videoWidth, videoHeight);
      
      // Use standard quality (0.9) to prevent aggressive compression artifacting
      const dataUrl = canvas.toDataURL("image/jpeg", 0.9);

      // 4. Send to backend
      const dets = await detectDescriptors(videoRef.current);
      
      if (dets.length === 0) {
        toast.error("No face detected — center your face in view.");
        return;
      }
      if (dets.length > 1) {
        toast.error("Multiple faces detected — only the student should be visible.");
        return;
      }
      
      const det = dets[0];
      setShots((s) => [...s, { descriptor: Array.from(det.descriptor), image: dataUrl }]);
      toast.success(`Captured ${shots.length + 1}/${TOTAL}`);
      
    } catch (e) {
      console.error(e);
      toast.error("Capture failed");
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (shots.length < 3) return toast.error("Capture at least 3 shots");
    setSaving(true);
    try {
      await api.post(`/students/${student.id}/enroll-face`, {
        descriptors: shots.map((s) => s.descriptor),
        images: shots.map((s) => s.image),
      });
      toast.success(`Enrolled ${shots.length} faces for ${student.name}`);
      onDone?.();
      onOpenChange(false);
    } catch (e) {
      toast.error("Enrolment failed");
    } finally {
      setSaving(false);
    }
  };

  const reset = () => setShots([]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-display flex items-center gap-2">
            <ScanFace className="w-5 h-5 text-primary" /> Face enrolment · {student?.name}
          </DialogTitle>
        </DialogHeader>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="relative rounded-md overflow-hidden border border-primary/30 bg-black aspect-video">
            <video ref={videoRef} muted playsInline className="w-full h-full object-cover" data-testid="enroll-video" />
            {!modelReady && (
              <div className="absolute inset-0 grid place-items-center bg-black/60 text-white text-sm gap-2 flex-col">
                <Loader2 className="w-5 h-5 animate-spin" /> Loading face models…
              </div>
            )}
            {modelReady && <div className="scanline" />}
          </div>
          <div>
            <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground mb-2">Progress</div>
            <Progress value={(shots.length / TOTAL) * 100} className="h-2" />
            <div className="text-xs text-muted-foreground mt-2 font-mono">{shots.length} / {TOTAL} captured</div>
            <p className="text-xs text-muted-foreground mt-3 leading-relaxed">{status}</p>
            <div className="grid grid-cols-5 gap-1.5 mt-4">
              {Array.from({ length: TOTAL }).map((_, i) => (
                <div key={i} className={`aspect-square rounded-md border ${shots[i] ? "border-emerald-500" : "border-dashed border-border/70"} overflow-hidden bg-muted/40`}>
                  {shots[i] && <img src={shots[i].image} className="w-full h-full object-cover" alt="" />}
                </div>
              ))}
            </div>
            <div className="flex gap-2 mt-4">
              <Button onClick={capture} disabled={!modelReady || busy || shots.length >= TOTAL} className="rounded-full" data-testid="enroll-capture">
                {busy ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <CameraIcon className="w-4 h-4 mr-1" />}
                Capture
              </Button>
              <Button variant="outline" onClick={reset} disabled={busy || saving} className="rounded-full" data-testid="enroll-reset">
                <RefreshCcw className="w-4 h-4 mr-1" /> Reset
              </Button>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} data-testid="enroll-cancel">Cancel</Button>
          <Button onClick={save} disabled={saving || shots.length < 3} data-testid="enroll-save" className="rounded-full">
            {saving ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Check className="w-4 h-4 mr-1" />}
            Save enrolment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
