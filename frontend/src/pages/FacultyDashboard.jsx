import { useEffect, useState , useCallback } from "react";
import { useNavigate } from "react-router-dom";
import Shell from "@/components/Shell";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ScanFace, ChevronRight, History, Users, Camera as CameraIcon } from "lucide-react";
import { toast } from "sonner";

export default function FacultyDashboard() {
  const nav = useNavigate();
  const { user } = useAuth();
  const [subjects, setSubjects] = useState([]);
  const [divisions, setDivisions] = useState([]);
  const [cameras, setCameras] = useState([]);
  const [subjectId, setSubjectId] = useState("");
  const [divisionId, setDivisionId] = useState("");
  const [cameraId, setCameraId] = useState("");
  const [sessions, setSessions] = useState([]);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    const facultyParam = user?.role === "faculty" ? { params: { faculty_id: user.linked_id } } : {};
    Promise.all([
      api.get("/subjects", facultyParam),
      api.get("/divisions"),
      api.get("/cameras"),
      api.get("/attendance/sessions", user?.role === "faculty" ? { params: { faculty_id: user.linked_id } } : {}),
    ]).then(([s, d, c, sess]) => {
      setSubjects(s.data); setDivisions(d.data); setCameras(c.data); setSessions(sess.data);
    });
  }, [user]);

  const filteredDivisions = subjectId
    ? divisions.filter((d) => subjects.find((s) => s.id === subjectId)?.division_ids?.includes(d.id))
    : divisions;
  const filteredCameras = divisionId ? cameras.filter((c) => c.division_id === divisionId) : [];

  const start = async () => {
    if (!subjectId || !divisionId) return toast.error("Choose subject & division");
    setStarting(true);
    try {
      const { data } = await api.post("/attendance/start", {
        subject_id: subjectId, division_id: divisionId, camera_id: cameraId || null,
      });
      nav(`/faculty/scan/${data.id}`);
    } catch {
      toast.error("Failed to start session");
    } finally {
      setStarting(false);
    }
  };

  const subjName = (id) => subjects.find((s) => s.id === id)?.name || "—";
  const divName = (id) => divisions.find((d) => d.id === id)?.name || "—";

  return (
    <Shell role="faculty" title={`Hi, ${user?.name?.split(" ")[0] || "Faculty"}`} subtitle="Start a scan for your next class or review past sessions.">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="card-elev p-6 lg:col-span-2">
          <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground mb-4 flex items-center gap-2">
            <ScanFace className="w-4 h-4" /> Start attendance session
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <Label className="text-xs">Subject</Label>
              <Select value={subjectId} onValueChange={(v) => { setSubjectId(v); setDivisionId(""); setCameraId(""); }}>
                <SelectTrigger data-testid="scan-subject"><SelectValue placeholder="Select subject" /></SelectTrigger>
                <SelectContent>{subjects.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Division</Label>
              <Select value={divisionId} onValueChange={(v) => { setDivisionId(v); setCameraId(""); }}>
                <SelectTrigger data-testid="scan-division"><SelectValue placeholder="Select division" /></SelectTrigger>
                <SelectContent>{filteredDivisions.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Camera</Label>
              <Select value={cameraId} onValueChange={setCameraId}>
                <SelectTrigger data-testid="scan-camera"><SelectValue placeholder={filteredCameras.length ? "Select camera" : "No cameras"} /></SelectTrigger>
                <SelectContent>{filteredCameras.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex items-center gap-3 mt-6">
            <Button size="lg" onClick={start} disabled={starting || !subjectId || !divisionId} data-testid="start-session" className="rounded-full px-7">
              <ScanFace className="w-4 h-4 mr-1" /> Start scanning <ChevronRight className="w-4 h-4 ml-1" />
            </Button>
            <div className="text-xs text-muted-foreground">Snapshot upload · 128-D matching · Lock when verified</div>
          </div>
        </Card>

        <Card className="card-elev p-6">
          <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground mb-4 flex items-center gap-2">
            <Users className="w-4 h-4" /> Your subjects
          </div>
          {subjects.length === 0 && <div className="text-sm text-muted-foreground">No subjects assigned yet.</div>}
          <div className="space-y-2">
            {subjects.map((s) => (
              <div key={s.id} className="p-3 rounded-md border border-border/60 hover:border-primary/40 transition-colors">
                <div className="font-display font-medium">{s.name}</div>
                <div className="text-xs font-mono text-muted-foreground">{s.code}</div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card className="card-elev p-6 mt-6">
        <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground mb-4 flex items-center gap-2">
          <History className="w-4 h-4" /> Recent sessions
        </div>
        {sessions.length === 0 && <div className="text-sm text-muted-foreground">No sessions yet.</div>}
        <div className="divide-y divide-border/70">
          {sessions.slice(0, 10).map((s) => (
            <div key={s.id} className="flex items-center justify-between py-3 hover:bg-muted/50 -mx-3 px-3 rounded-md">
              <div>
                <div className="font-display font-medium text-sm">{subjName(s.subject_id)} · {divName(s.division_id)}</div>
                <div className="text-xs text-muted-foreground font-mono">{s.date} · {s.present?.length || 0} present · {s.status.toUpperCase()}</div>
              </div>
              <Button size="sm" variant="outline" onClick={() => nav(`/faculty/scan/${s.id}`)} className="rounded-full" data-testid={`open-session-${s.id.slice(0,6)}`}>
                Open
              </Button>
            </div>
          ))}
        </div>
      </Card>
    </Shell>
  );
}
