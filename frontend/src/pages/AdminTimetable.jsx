import { useEffect, useState , useCallback } from "react";
import Shell from "@/components/Shell";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Trash2, Plus } from "lucide-react";
import { toast } from "sonner";

const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function AdminTimetable() {
  const [items, setItems] = useState([]);
  const [divisions, setDivisions] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [faculty, setFaculty] = useState([]);
  const [cameras, setCameras] = useState([]);
  const [form, setForm] = useState({
    day: "Mon", start_time: "09:00", end_time: "10:00",
    subject_id: "", division_id: "", faculty_id: "", camera_id: "",
  });

  const load = async () => {
    const [t, dv, s, f, c] = await Promise.all([
      api.get("/timetable"), api.get("/divisions"), api.get("/subjects"),
      api.get("/faculty"), api.get("/cameras"),
    ]);
    setItems(t.data); setDivisions(dv.data); setSubjects(s.data); setFaculty(f.data); setCameras(c.data);
  };
  useEffect(() => { load(); }, []);

  const create = async (e) => {
    e.preventDefault();
    if (!form.subject_id || !form.division_id || !form.faculty_id) return toast.error("Fill subject, division, faculty");
    const payload = { ...form, camera_id: form.camera_id || null };
    await api.post("/timetable", payload);
    toast.success("Slot added");
    load();
  };

  const remove = async (id) => {
    if (!confirm("Delete slot?")) return;
    await api.delete(`/timetable/${id}`);
    load();
  };

  const nameOf = (list, id) => list.find((x) => x.id === id)?.name || "—";
  const divCameras = cameras.filter((c) => c.division_id === form.division_id);

  return (
    <Shell role="admin" title="Timetable" subtitle="Schedule which faculty teaches which subject, division and camera.">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="card-elev p-6">
          <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground mb-4">New slot</div>
          <form onSubmit={create} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs">Day</Label>
                <Select value={form.day} onValueChange={(v) => setForm({ ...form, day: v })}>
                  <SelectTrigger data-testid="tt-day"><SelectValue /></SelectTrigger>
                  <SelectContent>{days.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div><Label className="text-xs">Start</Label><Input data-testid="tt-start" type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} /></div>
              <div className="col-span-2"><Label className="text-xs">End</Label><Input data-testid="tt-end" type="time" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} /></div>
            </div>
            <div>
              <Label className="text-xs">Division</Label>
              <Select value={form.division_id} onValueChange={(v) => setForm({ ...form, division_id: v, camera_id: "" })}>
                <SelectTrigger data-testid="tt-div"><SelectValue placeholder="Select" /></SelectTrigger>
                <SelectContent>{divisions.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Subject</Label>
              <Select value={form.subject_id} onValueChange={(v) => setForm({ ...form, subject_id: v })}>
                <SelectTrigger data-testid="tt-subj"><SelectValue placeholder="Select" /></SelectTrigger>
                <SelectContent>{subjects.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Faculty</Label>
              <Select value={form.faculty_id} onValueChange={(v) => setForm({ ...form, faculty_id: v })}>
                <SelectTrigger data-testid="tt-fac"><SelectValue placeholder="Select" /></SelectTrigger>
                <SelectContent>{faculty.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Camera (optional)</Label>
              <Select value={form.camera_id} onValueChange={(v) => setForm({ ...form, camera_id: v })}>
                <SelectTrigger data-testid="tt-cam"><SelectValue placeholder="Select camera" /></SelectTrigger>
                <SelectContent>{divCameras.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <Button data-testid="tt-create" type="submit" className="w-full rounded-full"><Plus className="w-4 h-4 mr-1" /> Add slot</Button>
          </form>
        </Card>

        <Card className="card-elev p-6 lg:col-span-2">
          <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground mb-4">All slots ({items.length})</div>
          <div className="divide-y divide-border/70">
            {items.length === 0 && <div className="text-sm text-muted-foreground py-6">No slots yet.</div>}
            {items.map((t) => (
              <div key={t.id} className="flex items-center justify-between py-3 hover:bg-muted/50 -mx-3 px-3 rounded-md">
                <div className="flex items-center gap-3">
                  <div className="text-xs font-mono w-28 shrink-0">
                    <div className="font-medium text-primary">{t.day}</div>
                    <div className="text-muted-foreground">{t.start_time}–{t.end_time}</div>
                  </div>
                  <div>
                    <div className="font-display font-medium">{nameOf(subjects, t.subject_id)}</div>
                    <div className="text-xs text-muted-foreground">
                      {nameOf(divisions, t.division_id)} · {nameOf(faculty, t.faculty_id)}
                      {t.camera_id ? ` · ${nameOf(cameras, t.camera_id)}` : ""}
                    </div>
                  </div>
                </div>
                <Button variant="ghost" size="sm" onClick={() => remove(t.id)}><Trash2 className="w-4 h-4 text-destructive" /></Button>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </Shell>
  );
}
