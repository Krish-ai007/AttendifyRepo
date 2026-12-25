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

export default function AdminFaculty() {
  const [items, setItems] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [form, setForm] = useState({ name: "", email: "", password: "", department_id: "" });

  const load = async () => {
    const [f, d] = await Promise.all([api.get("/faculty"), api.get("/departments")]);
    setItems(f.data); setDepartments(d.data);
    if (d.data.length && !form.department_id) setForm((s) => ({ ...s, department_id: d.data[0].id }));
  };
  useEffect(() => { 
    load(); 
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const create = async (e) => {
    e.preventDefault();
    try {
      await api.post("/faculty", form);
      toast.success("Faculty created");
      setForm({ name: "", email: "", password: "", department_id: departments[0]?.id || "" });
      load();
    } catch (err) {
      const d = err?.response?.data?.detail;
      toast.error(typeof d === "string" ? d : "Failed");
    }
  };

  const remove = async (id) => {
    if (!confirm("Delete faculty & their login?")) return;
    await api.delete(`/faculty/${id}`);
    load();
  };

  const deptName = (id) => departments.find((d) => d.id === id)?.name || "—";

  return (
    <Shell role="admin" title="Faculty" subtitle="Create teacher accounts and link them to departments.">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="card-elev p-6">
          <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground mb-4">New faculty</div>
          <form onSubmit={create} className="space-y-3">
            <div>
              <Label className="text-xs">Department</Label>
              <Select value={form.department_id} onValueChange={(v) => setForm({ ...form, department_id: v })}>
                <SelectTrigger data-testid="fac-dept"><SelectValue placeholder="Select" /></SelectTrigger>
                <SelectContent>{departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><Label className="text-xs">Full name</Label>
              <Input data-testid="fac-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            </div>
            <div><Label className="text-xs">Email</Label>
              <Input data-testid="fac-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
            </div>
            <div><Label className="text-xs">Temporary password</Label>
              <Input data-testid="fac-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength={6} />
            </div>
            <Button data-testid="fac-create" type="submit" className="w-full rounded-full"><Plus className="w-4 h-4 mr-1" /> Add faculty</Button>
          </form>
        </Card>

        <Card className="card-elev p-6 lg:col-span-2">
          <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground mb-4">All faculty ({items.length})</div>
          <div className="divide-y divide-border/70">
            {items.length === 0 && <div className="text-sm text-muted-foreground py-6">No faculty yet.</div>}
            {items.map((f) => (
              <div key={f.id} className="flex items-center justify-between py-3 hover:bg-muted/50 -mx-3 px-3 rounded-md">
                <div>
                  <div className="font-display font-medium">{f.name}</div>
                  <div className="text-xs text-muted-foreground">{f.email} · {deptName(f.department_id)} · {f.subject_ids?.length || 0} subjects</div>
                </div>
                <Button variant="ghost" size="sm" onClick={() => remove(f.id)}><Trash2 className="w-4 h-4 text-destructive" /></Button>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </Shell>
  );
}
