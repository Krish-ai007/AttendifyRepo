import { useEffect, useState, useCallback } from "react";
import Shell from "@/components/Shell";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Trash2, Plus } from "lucide-react";
import { toast } from "sonner";

export default function AdminSubjects() {
  const [items, setItems] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [divisions, setDivisions] = useState([]);
  const [faculty, setFaculty] = useState([]);

  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [deptId, setDeptId] = useState("");
  const [divIds, setDivIds] = useState([]);
  const [facIds, setFacIds] = useState([]);

  const load = async () => {
    const [s, d, dv, f] = await Promise.all([
      api.get("/subjects"), api.get("/departments"), api.get("/divisions"), api.get("/faculty"),
    ]);
    setItems(s.data); setDepartments(d.data); setDivisions(dv.data); setFaculty(f.data);
    if (d.data.length && !deptId) setDeptId(d.data[0].id);
  };
  useEffect(() => { 
    load(); 
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const create = async (e) => {
    e.preventDefault();
    if (!name || !code || !deptId) return toast.error("Fill all required fields");
    await api.post("/subjects", { name, code, department_id: deptId, division_ids: divIds, faculty_ids: facIds });
    toast.success("Subject created");
    setName(""); setCode(""); setDivIds([]); setFacIds([]);
    load();
  };

  const remove = async (id) => {
    if (!confirm("Delete this subject?")) return;
    await api.delete(`/subjects/${id}`);
    load();
  };

  const toggle = (arr, setArr, id) => setArr(arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id]);

  const nameOf = (list, id) => list.find((x) => x.id === id)?.name || "—";

  return (
    <Shell role="admin" title="Subjects" subtitle="Attach subjects to departments, divisions and faculty.">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="card-elev p-6">
          <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground mb-4">New subject</div>
          <form onSubmit={create} className="space-y-3">
            <div>
              <Label className="text-xs">Department</Label>
              <Select value={deptId} onValueChange={setDeptId}>
                <SelectTrigger data-testid="subj-dept"><SelectValue placeholder="Select" /></SelectTrigger>
                <SelectContent>{departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Name</Label>
              <Input data-testid="subj-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Machine Learning" />
            </div>
            <div>
              <Label className="text-xs">Code</Label>
              <Input data-testid="subj-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="CS-501" />
            </div>
            <div>
              <Label className="text-xs">Divisions</Label>
              <div className="max-h-32 overflow-y-auto border border-border/70 rounded-md p-2 space-y-1">
                {divisions.filter((dv) => !deptId || dv.department_id === deptId).map((dv) => (
                  <label key={dv.id} className="flex items-center gap-2 text-sm cursor-pointer">
                    <Checkbox checked={divIds.includes(dv.id)} onCheckedChange={() => toggle(divIds, setDivIds, dv.id)} />
                    {dv.name} <span className="text-xs text-muted-foreground">({dv.year})</span>
                  </label>
                ))}
                {divisions.length === 0 && <div className="text-xs text-muted-foreground">No divisions</div>}
              </div>
            </div>
            <div>
              <Label className="text-xs">Faculty</Label>
              <div className="max-h-28 overflow-y-auto border border-border/70 rounded-md p-2 space-y-1">
                {faculty.filter((f) => !deptId || f.department_id === deptId).map((f) => (
                  <label key={f.id} className="flex items-center gap-2 text-sm cursor-pointer">
                    <Checkbox checked={facIds.includes(f.id)} onCheckedChange={() => toggle(facIds, setFacIds, f.id)} />
                    {f.name}
                  </label>
                ))}
                {faculty.length === 0 && <div className="text-xs text-muted-foreground">Add faculty first</div>}
              </div>
            </div>
            <Button data-testid="subj-create" type="submit" className="w-full rounded-full"><Plus className="w-4 h-4 mr-1" /> Add subject</Button>
          </form>
        </Card>

        <Card className="card-elev p-6 lg:col-span-2">
          <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground mb-4">All subjects ({items.length})</div>
          <div className="divide-y divide-border/70">
            {items.length === 0 && <div className="text-sm text-muted-foreground py-6">No subjects yet.</div>}
            {items.map((s) => (
              <div key={s.id} className="flex items-center justify-between py-3 hover:bg-muted/50 -mx-3 px-3 rounded-md">
                <div>
                  <div className="font-display font-medium">{s.name} <span className="text-xs font-mono text-muted-foreground">· {s.code}</span></div>
                  <div className="text-xs text-muted-foreground mt-0.5">
                    {nameOf(departments, s.department_id)} · {s.division_ids?.length || 0} divisions · {s.faculty_ids?.length || 0} faculty
                  </div>
                </div>
                <Button variant="ghost" size="sm" onClick={() => remove(s.id)}><Trash2 className="w-4 h-4 text-destructive" /></Button>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </Shell>
  );
}
