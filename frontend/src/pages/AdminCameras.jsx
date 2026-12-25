import { useEffect, useState, useCallback } from "react";
import Shell from "@/components/Shell";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Trash2, Plus, Camera as CameraIcon } from "lucide-react";
import { toast } from "sonner";

export default function AdminCameras() {
  const [items, setItems] = useState([]);
  const [divisions, setDivisions] = useState([]);
  const [form, setForm] = useState({ name: "", rtsp_url: "", division_id: "", location: "" });

  const load = async () => {
    const [c, d] = await Promise.all([api.get("/cameras"), api.get("/divisions")]);
    setItems(c.data); setDivisions(d.data);
    if (d.data.length && !form.division_id) setForm((s) => ({ ...s, division_id: d.data[0].id }));
  };
  useEffect(() => { 
    load(); 
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const create = async (e) => {
    e.preventDefault();
    await api.post("/cameras", form);
    toast.success("Camera added");
    setForm({ name: "", rtsp_url: "", division_id: divisions[0]?.id || "", location: "" });
    load();
  };

  const remove = async (id) => {
    if (!confirm("Delete camera?")) return;
    await api.delete(`/cameras/${id}`);
    load();
  };

  const divName = (id) => divisions.find((d) => d.id === id)?.name || "—";

  return (
    <Shell role="admin" title="CCTV Cameras" subtitle="Register RTSP feeds per classroom / division.">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="card-elev p-6">
          <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground mb-4">New camera</div>
          <form onSubmit={create} className="space-y-3">
            <div>
              <Label className="text-xs">Division</Label>
              <Select value={form.division_id} onValueChange={(v) => setForm({ ...form, division_id: v })}>
                <SelectTrigger data-testid="cam-div"><SelectValue placeholder="Select" /></SelectTrigger>
                <SelectContent>{divisions.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><Label className="text-xs">Name</Label><Input data-testid="cam-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Room 301 - Main" required /></div>
            <div><Label className="text-xs">RTSP URL</Label><Input data-testid="cam-rtsp" value={form.rtsp_url} onChange={(e) => setForm({ ...form, rtsp_url: e.target.value })} placeholder="rtsp://user:pass@ip:554/stream1" required className="font-mono text-xs" /></div>
            <div><Label className="text-xs">Location (optional)</Label><Input data-testid="cam-loc" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="Block A, 3rd Floor" /></div>
            <Button data-testid="cam-create" type="submit" className="w-full rounded-full"><Plus className="w-4 h-4 mr-1" /> Add camera</Button>
          </form>
        </Card>

        <Card className="card-elev p-6 lg:col-span-2">
          <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground mb-4">All cameras ({items.length})</div>
          <div className="divide-y divide-border/70">
            {items.length === 0 && <div className="text-sm text-muted-foreground py-6">No cameras yet.</div>}
            {items.map((c) => (
              <div key={c.id} className="flex items-center justify-between py-3 hover:bg-muted/50 -mx-3 px-3 rounded-md">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-md bg-primary/10 text-primary grid place-items-center"><CameraIcon className="w-4 h-4" /></div>
                  <div>
                    <div className="font-display font-medium">{c.name}</div>
                    <div className="text-xs font-mono text-muted-foreground">{c.rtsp_url}</div>
                    <div className="text-xs text-muted-foreground">{divName(c.division_id)}{c.location ? ` · ${c.location}` : ""}</div>
                  </div>
                </div>
                <Button variant="ghost" size="sm" onClick={() => remove(c.id)}><Trash2 className="w-4 h-4 text-destructive" /></Button>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </Shell>
  );
}
