import { useEffect, useRef, useState, useCallback } from "react";
import { useNavigate, useParams } from "react-router-dom";
import Shell from "@/components/Shell";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, Upload, Lock, Scan, ArrowLeft, CheckCircle2, ScanFace, Radio, StopCircle } from "lucide-react";
import { toast } from "sonner";
import { loadFaceModels, detectDescriptors, matchAgainstStudents } from "@/lib/faceapi";
import { API } from "@/lib/api";

export default function FacultyScan() {
  const { sessionId } = useParams();
  const nav = useNavigate();
  const [session, setSession] = useState(null);
  const [students, setStudents] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [detections, setDetections] = useState([]); // [{studentId,name,confidence,box}]
  const [presentSet, setPresentSet] = useState(new Set());
  const [locking, setLocking] = useState(false);
  const [imageDims, setImageDims] = useState({ w: 0, h: 0 });
  const [livePolling, setLivePolling] = useState(false);
  const [liveError, setLiveError] = useState(null);
  const [lastFrameAt, setLastFrameAt] = useState(null);
  const imgRef = useRef(null);
  const fileInput = useRef(null);
  const pollTimer = useRef(null);
  const busyRef = useRef(false);

  // Memoized load function using useCallback
  const load = useCallback(async () => {
    const { data: sess } = await api.get(`/attendance/session/${sessionId}`);
    setSession(sess);
    const { data: stu } = await api.get("/students", {
      params: { division_id: sess.division_id, include_descriptors: true },
    });
    setStudents(stu);
    setPresentSet(new Set((sess.present || []).map((p) => p.student_id)));
  }, [sessionId]);

  // Updated useEffect including load in the dependencies
  useEffect(() => { 
    load(); 
  }, [load]);

  useEffect(() => {
    loadFaceModels().catch((err) => console.warn("face-api models failed to load", err));
  }, []);

  const onFile = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    stopLive();
    const url = URL.createObjectURL(f);
    setPreviewUrl(url);
    setDetections([]);
  };

  // --- Live RTSP polling ---
  const fetchAndScanFrame = async () => {
    if (busyRef.current || !session?.camera_id) return;
    busyRef.current = true;
    try {
      const url = `${API}/cameras/${session.camera_id}/snapshot?t=${Date.now()}`;
      const token = localStorage.getItem("attendify_token");
      const resp = await fetch(url, {
        credentials: "include",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!resp.ok) {
        const txt = await resp.text().catch(() => "");
        throw new Error(txt || `HTTP ${resp.status}`);
      }
      const blob = await resp.blob();
      const objectUrl = URL.createObjectURL(blob);
      const img = new Image();
      img.src = objectUrl;
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; });
      setPreviewUrl(objectUrl);
      setImageDims({ w: img.naturalWidth, h: img.naturalHeight });
      setLastFrameAt(new Date());
      setLiveError(null);
      // Detect + match on this frame
      const dets = await detectDescriptors(img);
      const enrolled = students.filter((s) => (s.face_descriptors || []).length > 0);
      if (dets.length && enrolled.length) {
        const matches = matchAgainstStudents(dets, enrolled, 0.85);
        setDetections(matches);
        const matched = matches.filter((m) => m.studentId);
        if (matched.length) {
          await api.post(`/attendance/${sessionId}/scan-results`,
            matched.map((m) => ({ student_id: m.studentId, confidence: m.confidence }))
          );
          setPresentSet((prev) => {
            const s = new Set(prev);
            matched.forEach((m) => s.add(m.studentId));
            return s;
          });
        }
      } else {
        setDetections(dets.map((d) => ({ studentId: null, confidence: 0, box: d.box })));
      }
    } catch (e) {
      const msg = e?.message?.replace(/^\{.*"detail":"?/, "").replace(/"?\}$/, "") || "RTSP unreachable";
      setLiveError(msg.slice(0, 140));
    }
    finally {
      busyRef.current = false;
    }
  };

  const startLive = async () => {
    if (!session?.camera_id) return toast.error("No camera set on this session");
    if (isLocked) return;
    await loadFaceModels().catch(() => {});
    setLivePolling(true);
    setLiveError(null);
    fetchAndScanFrame();
    pollTimer.current = setInterval(fetchAndScanFrame, 3000);
  };

  const stopLive = () => {
    if (pollTimer.current) clearInterval(pollTimer.current);
    pollTimer.current = null;
    setLivePolling(false);
  };

  useEffect(() => () => stopLive(), []);

  const runScan = async () => {
    if (!imgRef.current) return toast.error("Upload a snapshot first");
    setScanning(true);
    try {
      const dets = await detectDescriptors(imgRef.current);
      setImageDims({ w: imgRef.current.naturalWidth, h: imgRef.current.naturalHeight });
      if (dets.length === 0) {
        toast.error("No faces detected");
        setDetections([]);
        return;
      }
      const enrolled = students.filter((s) => (s.face_descriptors || []).length > 0);
      if (enrolled.length === 0) {
        toast.error("No enrolled students in this division");
        setDetections(dets.map((d) => ({ studentId: null, confidence: 0, box: d.box })));
        return;
      }
      const matches = matchAgainstStudents(dets, enrolled, 0.45);
      setDetections(matches);
      const matched = matches.filter((m) => m.studentId);
      if (matched.length) {
        await api.post(`/attendance/${sessionId}/scan-results`,
          matched.map((m) => ({ student_id: m.studentId, confidence: m.confidence }))
        );
        const newSet = new Set(presentSet);
        matched.forEach((m) => newSet.add(m.studentId));
        setPresentSet(newSet);
        toast.success(`Detected ${dets.length} faces · matched ${matched.length}`);
      } else {
        toast.warning(`Detected ${dets.length} faces · 0 matches (threshold 0.45)`);
      }
    } catch (e) {
      toast.error("Scan failed");
      console.error(e);
    } finally {
      setScanning(false);
    }
  };

  const toggle = (id) => {
    const s = new Set(presentSet);
    if (s.has(id)) s.delete(id); else s.add(id);
    setPresentSet(s);
  };

  const saveVerify = async () => {
    await api.post(`/attendance/${sessionId}/verify`, {
      present_student_ids: Array.from(presentSet),
    });
    toast.success("Attendance saved");
    load();
  };

  const lockIt = async () => {
    if (!confirm("Lock attendance? You can't change it after this.")) return;
    setLocking(true);
    try {
      await api.post(`/attendance/${sessionId}/verify`, {
        present_student_ids: Array.from(presentSet),
      });
      await api.post(`/attendance/${sessionId}/lock`);
      toast.success("Attendance locked");
      load();
    } finally {
      setLocking(false);
    }
  };

  if (!session) return <Shell role="faculty" title="Loading…"><div /></Shell>;

  const isLocked = session.status === "locked";
  const hasCamera = !!session.camera_id;
  const scale = imgRef.current ? imgRef.current.clientWidth / (imageDims.w || 1) : 1;

  return (
    <Shell
      role="faculty"
      title="Scan classroom"
      subtitle={`Session · ${session.date} · ${session.status.toUpperCase()}`}
      actions={
        <Button variant="outline" size="sm" onClick={() => nav("/faculty")} className="rounded-full">
          <ArrowLeft className="w-3.5 h-3.5 mr-1" /> Back
        </Button>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Video / snapshot area */}
        <Card className="card-elev p-4 lg:col-span-3">
          <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground mb-3 flex items-center gap-2">
            <ScanFace className="w-3.5 h-3.5 text-primary" /> Snapshot from CCTV
            {livePolling && (
              <span className="ml-auto inline-flex items-center gap-1.5 text-[10px] font-mono text-emerald-600">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" /> LIVE · every 3s
              </span>
            )}
          </div>
          <div className="relative rounded-md overflow-hidden border border-primary/30 bg-black min-h-[280px] grid place-items-center">
            {previewUrl ? (
              <>
                <img ref={imgRef} src={previewUrl} alt="Classroom snapshot" className="w-full h-auto max-h-[520px] object-contain block" onLoad={(e) => setImageDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
                {scanning && <div className="scanline" />}
                {detections.map((d, i) => {
                  const b = d.box;
                  const color = d.studentId ? "border-emerald-400" : "border-red-400";
                  const label = d.studentId ? `${d.name || "matched"} · ${(d.confidence * 100).toFixed(0)}%` : "unknown";
                  return (
                    <div key={i}
                      className={`absolute border-2 ${color} rounded-sm`}
                      style={{
                        top: (b.y * scale) + "px",
                        left: (b.x * scale) + "px",
                        width: (b.width * scale) + "px",
                        height: (b.height * scale) + "px",
                      }}
                    >
                      <div className={`absolute -top-6 left-0 text-[10px] font-mono px-1.5 py-0.5 rounded-sm text-white ${d.studentId ? "bg-emerald-500" : "bg-red-500"}`}>
                        {label}
                      </div>
                    </div>
                  );
                })}
              </>
            ) : (
              <div className="text-center text-white/80 py-16 px-6">
                <ScanFace className="w-10 h-10 mx-auto mb-3 opacity-70" />
                <div className="font-display text-lg">Upload a snapshot to begin</div>
                <div className="text-xs text-white/60 mt-2 font-mono">
                  RTSP: {session.camera_id ? "connected" : "not-configured"}
                </div>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2 mt-4">
            <input ref={fileInput} type="file" accept="image/*" hidden onChange={onFile} data-testid="scan-file-input" />
            <Button onClick={() => fileInput.current.click()} variant="outline" className="rounded-full" disabled={isLocked || livePolling} data-testid="scan-upload">
              <Upload className="w-4 h-4 mr-1" /> Upload snapshot
            </Button>
            <Button onClick={runScan} disabled={!previewUrl || scanning || isLocked || livePolling} className="rounded-full" data-testid="scan-run">
              {scanning ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Scan className="w-4 h-4 mr-1" />}
              Run face scan
            </Button>
            {livePolling ? (
              <Button onClick={stopLive} variant="destructive" className="rounded-full" data-testid="live-stop">
                <StopCircle className="w-4 h-4 mr-1" /> Stop live
              </Button>
            ) : (
              <Button onClick={startLive} disabled={!hasCamera || isLocked} className="rounded-full bg-emerald-600 hover:bg-emerald-700 text-white" data-testid="live-start">
                <Radio className="w-4 h-4 mr-1" /> Live RTSP scan
              </Button>
            )}
            <div className="text-xs text-muted-foreground self-center ml-auto font-mono">
              {students.filter((s) => (s.face_descriptors || []).length).length} enrolled · {lastFrameAt ? `frame @ ${lastFrameAt.toLocaleTimeString()}` : "no frame yet"}
            </div>
          </div>
          {liveError && (
            <div className="mt-3 text-xs px-3 py-2 rounded-md bg-red-50 text-red-700 border border-red-200 font-mono" data-testid="live-error">
              RTSP: {liveError}
            </div>
          )}
        </Card>

        {/* Verify roster */}
        <Card className="card-elev p-4 lg:col-span-2">
          <div className="flex items-center justify-between mb-3">
            <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-primary" /> Verify roll-call
            </div>
            <Badge variant="secondary" className="rounded-full font-normal">
              {presentSet.size} / {students.length} present
            </Badge>
          </div>
          <div className="divide-y divide-border/70 max-h-[480px] overflow-y-auto -mx-1">
            {students.length === 0 && <div className="text-sm text-muted-foreground py-6">No students in this division.</div>}
            {students.map((s) => {
              const present = presentSet.has(s.id);
              return (
                <label key={s.id} className={`flex items-center justify-between py-2.5 px-1 cursor-pointer hover:bg-muted/40 ${isLocked ? "opacity-70 cursor-not-allowed" : ""}`}>
                  <div className="flex items-center gap-2 min-w-0">
                    <Checkbox checked={present} disabled={isLocked} onCheckedChange={() => toggle(s.id)} data-testid={`verify-toggle-${s.roll_no}`} />
                    <div className="min-w-0">
                      <div className="font-display font-medium text-sm truncate">{s.name}</div>
                      <div className="text-xs font-mono text-muted-foreground">{s.roll_no}</div>
                    </div>
                  </div>
                  {present ? (
                    <Badge className="rounded-full bg-emerald-500 text-white font-normal">Present</Badge>
                  ) : (
                    <Badge variant="outline" className="rounded-full font-normal">Absent</Badge>
                  )}
                </label>
              );
            })}
          </div>
          <div className="flex gap-2 mt-4">
            <Button variant="outline" onClick={saveVerify} disabled={isLocked} className="rounded-full" data-testid="verify-save">Save</Button>
            <Button onClick={lockIt} disabled={isLocked || locking} className="rounded-full" data-testid="verify-lock">
              {locking ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Lock className="w-4 h-4 mr-1" />}
              {isLocked ? "Locked" : "Lock attendance"}
            </Button>
          </div>
        </Card>
      </div>
    </Shell>
  );
}