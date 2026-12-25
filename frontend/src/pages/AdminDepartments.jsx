import { useEffect, useState, useCallback } from "react";
import Shell from "@/components/Shell";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Trash2, Plus } from "lucide-react";
import { toast } from "sonner";

export default function AdminDepartments() {
  const [items, setItems] = useState([]);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");

  const load = () => api.get("/departments").then((r) => setItems(r.data));
  useEffect(() => { load(); }, []);

  const create = async (e) => {
    e.preventDefault();
    if (!name || !code) return;
    try {
      await api.post("/departments", { name, code });
      toast.success("Department created");
      setName(""); setCode("");
      load();
    } catch (e) {
      toast.error("Failed to create");
    }
  };

  const remove = async (id) => {
    if (!confirm("Delete this department?")) return;
    await api.delete(`/departments/${id}`);
    toast.success("Deleted");
    load();
  };

  return (
    <Shell role="admin" title="Departments" subtitle="Group your institute by department.">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="card-elev p-6 lg:col-span-1">
          <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground mb-4">New department</div>
          <form onSubmit={create} className="space-y-3">
            <div>
              <Label className="text-xs">Name</Label>
              <Input data-testid="dept-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Computer Science" />
            </div>
            <div>
              <Label className="text-xs">Code</Label>
              <Input data-testid="dept-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="CS" />
            </div>
            <Button data-testid="dept-create" type="submit" className="w-full rounded-full"><Plus className="w-4 h-4 mr-1" /> Add department</Button>
          </form>
        </Card>

        <Card className="card-elev p-6 lg:col-span-2">
          <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground mb-4">All departments ({items.length})</div>
          <div className="divide-y divide-border/70">
            {items.length === 0 && <div className="text-sm text-muted-foreground py-6">No departments yet.</div>}
            {items.map((d) => (
              <div key={d.id} className="flex items-center justify-between py-3 hover:bg-muted/50 -mx-3 px-3 rounded-md" data-testid={`dept-row-${d.code}`}>
                <div>
                  <div className="font-display font-medium">{d.name}</div>
                  <div className="text-xs font-mono text-muted-foreground">{d.code}</div>
                </div>
                <Button variant="ghost" size="sm" onClick={() => remove(d.id)} data-testid={`dept-delete-${d.code}`}>
                  <Trash2 className="w-4 h-4 text-destructive" />
                </Button>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </Shell>
  );
}
