import { useEffect, useState, useCallback } from "react";
import Shell from "@/components/Shell";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Trash2, Plus, ScanFace, Check } from "lucide-react";
import { toast } from "sonner";
import FaceEnrollDialog from "@/components/FaceEnrollDialog";

export default function AdminStudents() {
  const [items, setItems] = useState([]);
  const [divisions, setDivisions] = useState([]);
  const [filter, setFilter] = useState("all");
  const [form, setForm] = useState({ name: "", email: "", password: "", roll_no: "", division_id: "" });
  const [enrolling, setEnrolling] = useState(null); // student obj

  const load = async () => {
    const [s, d] = await Promise.all([api.get("/students"), api.get("/divisions")]);
    setItems(s.data); setDivisions(d.data);
    if (d.data.length && !form.division_id) setForm((v) => ({ ...v, division_id: d.data[0].id }));
  };
  useEffect(() => { 
    load(); 
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const create = async (e) => {
    e.preventDefault();
    try {
      await api.post("/students", form);
      toast.success("Student created");
      setForm({ name: "", email: "", password: "", roll_no: "", division_id: divisions[0]?.id || "" });
      load();
    } catch (err) {
      const d = err?.response?.data?.detail;
      toast.error(typeof d === "string" ? d : "Failed");
    }
  };

  const remove = async (id) => {
    if (!confirm("Delete student & their login?")) return;
    await api.delete(`/students/${id}`);
    load();
  };

  const divName = (id) => divisions.find((d) => d.id === id)?.name || "—";
  const visible = filter === "all" ? items : items.filter((s) => s.division_id === filter);

  return (
    <Shell role="admin" title="Students" subtitle="Manage rosters and enrol faces for CCTV scanning.">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="card-elev p-6">
          <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground mb-4">New student</div>
          <form onSubmit={create} className="space-y-3">
            <div>
              <Label className="text-xs">Division</Label>
              <Select value={form.division_id} onValueChange={(v) => setForm({ ...form, division_id: v })}>
                <SelectTrigger data-testid="stu-div"><SelectValue placeholder="Select" /></SelectTrigger>
                <SelectContent>{divisions.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><Label className="text-xs">Full name</Label><Input data-testid="stu-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></div>
            <div><Label className="text-xs">Roll no</Label><Input data-testid="stu-roll" value={form.roll_no} onChange={(e) => setForm({ ...form, roll_no: e.target.value })} required /></div>
            <div><Label className="text-xs">Email</Label><Input data-testid="stu-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></div>
            <div><Label className="text-xs">Temp password</Label><Input data-testid="stu-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength={6} /></div>
            <Button data-testid="stu-create" type="submit" className="w-full rounded-full"><Plus className="w-4 h-4 mr-1" /> Add student</Button>
          </form>
        </Card>

        <Card className="card-elev p-6 lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground">All students ({visible.length})</div>
            <Select value={filter} onValueChange={setFilter}>
              <SelectTrigger className="w-48" data-testid="stu-filter"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All divisions</SelectItem>
                {divisions.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="divide-y divide-border/70">
            {visible.length === 0 && <div className="text-sm text-muted-foreground py-6">No students yet.</div>}
            {visible.map((s) => (
              <div key={s.id} className="flex items-center justify-between py-3 hover:bg-muted/50 -mx-3 px-3 rounded-md">
                <div>
                  <div className="font-display font-medium">{s.name} <span className="text-xs font-mono text-muted-foreground">· {s.roll_no}</span></div>
                  <div className="text-xs text-muted-foreground">{s.email} · {divName(s.division_id)}</div>
                </div>
                <div className="flex items-center gap-2">
                  {s.face_images?.length > 0 ? (
                    <Badge variant="secondary" className="rounded-full font-normal bg-emerald-100 text-emerald-800 hover:bg-emerald-100">
                      <Check className="w-3 h-3 mr-1" /> {s.face_images.length} faces
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="rounded-full font-normal">No face</Badge>
                  )}
                  <Button size="sm" variant="outline" onClick={() => setEnrolling(s)} data-testid={`enroll-${s.roll_no}`} className="rounded-full">
                    <ScanFace className="w-3.5 h-3.5 mr-1" /> Enrol
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => remove(s.id)}><Trash2 className="w-4 h-4 text-destructive" /></Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <FaceEnrollDialog
        open={!!enrolling}
        onOpenChange={(v) => !v && setEnrolling(null)}
        student={enrolling}
        onDone={load}
      />
    </Shell>
  );
}
