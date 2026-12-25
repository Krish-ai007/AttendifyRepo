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

const years = ["FY", "SY", "TY", "BE"];

export default function AdminDivisions() {
  const [items, setItems] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [name, setName] = useState("");
  const [year, setYear] = useState("TY");
  const [deptId, setDeptId] = useState("");

  const load = async () => {
    const [dv, dp] = await Promise.all([api.get("/divisions"), api.get("/departments")]);
    setItems(dv.data); setDepartments(dp.data);
    if (dp.data.length && !deptId) setDeptId(dp.data[0].id);
  };
  useEffect(() => { 
    load(); 
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const create = async (e) => {
    e.preventDefault();
    if (!name || !deptId) return toast.error("Choose a department");
    await api.post("/divisions", { name, year, department_id: deptId });
    toast.success("Division created");
    setName("");
    load();
  };

  const remove = async (id) => {
    if (!confirm("Delete this division?")) return;
    await api.delete(`/divisions/${id}`);
    load();
  };

  const deptName = (id) => departments.find((d) => d.id === id)?.name || "—";

  return (
    <Shell role="admin" title="Divisions" subtitle="Section-wise groups students belong to (e.g. TY-CS-A).">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="card-elev p-6">
          <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground mb-4">New division</div>
          <form onSubmit={create} className="space-y-3">
            <div>
              <Label className="text-xs">Department</Label>
              <Select value={deptId} onValueChange={setDeptId}>
                <SelectTrigger data-testid="div-department"><SelectValue placeholder="Select" /></SelectTrigger>
                <SelectContent>
                  {departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Year</Label>
              <Select value={year} onValueChange={setYear}>
                <SelectTrigger data-testid="div-year"><SelectValue /></SelectTrigger>
                <SelectContent>{years.map((y) => <SelectItem key={y} value={y}>{y}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Name</Label>
              <Input data-testid="div-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="TY-CS-A" />
            </div>
            <Button data-testid="div-create" type="submit" className="w-full rounded-full"><Plus className="w-4 h-4 mr-1" /> Add division</Button>
          </form>
        </Card>

        <Card className="card-elev p-6 lg:col-span-2">
          <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground mb-4">All divisions ({items.length})</div>
          <div className="divide-y divide-border/70">
            {items.length === 0 && <div className="text-sm text-muted-foreground py-6">No divisions yet.</div>}
            {items.map((d) => (
              <div key={d.id} className="flex items-center justify-between py-3 hover:bg-muted/50 -mx-3 px-3 rounded-md">
                <div>
                  <div className="font-display font-medium">{d.name}</div>
                  <div className="text-xs text-muted-foreground">{d.year} · {deptName(d.department_id)}</div>
                </div>
                <Button variant="ghost" size="sm" onClick={() => remove(d.id)}><Trash2 className="w-4 h-4 text-destructive" /></Button>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </Shell>
  );
}
