import { useState } from "react";
import Shell from "@/components/Shell";
import { api } from "@/lib/api";
import { API } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Upload, FileSpreadsheet, FolderArchive, Loader2, CheckCircle2, XCircle, Sparkles, ScanFace } from "lucide-react";
import { toast } from "sonner";
import { loadFaceModels, detectDescriptors } from "@/lib/faceapi";

export default function AdminBulkImport() {
  const [csvFile, setCsvFile] = useState(null);
  const [zipFile, setZipFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [report, setReport] = useState(null);
  const [embedProgress, setEmbedProgress] = useState({ done: 0, total: 0, running: false });

  const upload = async () => {
    if (!csvFile || !zipFile) return toast.error("Choose both CSV and ZIP");
    setUploading(true);
    setReport(null);
    try {
      const fd = new FormData();
      fd.append("csv_file", csvFile);
      fd.append("zip_file", zipFile);
      const { data } = await api.post("/students/bulk-import", fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setReport(data);
      toast.success(`Imported ${data.ok} of ${data.results.length} rows`);
    } catch (e) {
      const d = e?.response?.data?.detail;
      toast.error(typeof d === "string" ? d : "Bulk import failed");
    } finally {
      setUploading(false);
    }
  };

  const generateEmbeddings = async () => {
    if (!report?.created_students?.length) return;
    setEmbedProgress({ done: 0, total: report.created_students.length, running: true });
    try {
      await loadFaceModels();
    } catch (e) {
      setEmbedProgress((p) => ({ ...p, running: false }));
      toast.error("Failed to load face models");
      return;
    }
    for (let i = 0; i < report.created_students.length; i++) {
      const stu = report.created_students[i];
      try {
        const descriptors = [];
        for (const url of stu.image_urls || []) {
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.src = url.startsWith("http") ? url : `${API.replace(/\/api$/, "")}${url}`;
          await new Promise((res, rej) => { img.onload = res; img.onerror = rej; });
          const dets = await detectDescriptors(img);
          if (dets.length > 0) descriptors.push(Array.from(dets[0].descriptor));
        }
        if (descriptors.length >= 3) {
          await api.post(`/students/${stu.student_id}/embeddings-only`, descriptors);
          stu.embed_status = "ok"; stu.embed_count = descriptors.length;
        } else {
          stu.embed_status = "insufficient";
          stu.embed_count = descriptors.length;
        }
      } catch (e) {
        stu.embed_status = "error";
      }
      setEmbedProgress((p) => ({ ...p, done: i + 1 }));
      setReport({ ...report });
    }
    setEmbedProgress((p) => ({ ...p, running: false }));
    toast.success("Embedding generation finished");
  };

  return (
    <Shell role="admin" title="Bulk enrolment" subtitle="Onboard an entire class from a CSV + ZIP of face photos.">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="card-elev p-6 lg:col-span-1">
          <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground mb-4 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-primary" /> Step 1 · Upload
          </div>
          <div className="space-y-4">
            <label className="block cursor-pointer">
              <div className="border border-dashed border-border/70 rounded-md p-4 hover:border-primary/50 transition-colors" data-testid="bulk-csv-drop">
                <div className="flex items-center gap-2 text-sm">
                  <FileSpreadsheet className="w-4 h-4 text-primary" />
                  <div className="font-display font-medium">CSV of students</div>
                </div>
                <div className="text-xs text-muted-foreground mt-1">{csvFile ? csvFile.name : "roll_no,name,email,password,department,division"}</div>
              </div>
              <input type="file" accept=".csv,text/csv" hidden onChange={(e) => setCsvFile(e.target.files?.[0] || null)} data-testid="bulk-csv-input" />
            </label>
            <label className="block cursor-pointer">
              <div className="border border-dashed border-border/70 rounded-md p-4 hover:border-primary/50 transition-colors" data-testid="bulk-zip-drop">
                <div className="flex items-center gap-2 text-sm">
                  <FolderArchive className="w-4 h-4 text-primary" />
                  <div className="font-display font-medium">ZIP of face images</div>
                </div>
                <div className="text-xs text-muted-foreground mt-1">{zipFile ? zipFile.name : "101_1.jpg, 101_2.jpg, …"}</div>
              </div>
              <input type="file" accept=".zip,application/zip" hidden onChange={(e) => setZipFile(e.target.files?.[0] || null)} data-testid="bulk-zip-input" />
            </label>
            <Button
              onClick={upload} disabled={!csvFile || !zipFile || uploading}
              className="w-full rounded-full" data-testid="bulk-import-btn"
            >
              {uploading ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Upload className="w-4 h-4 mr-1" />}
              Import roster
            </Button>
          </div>

          <div className="mt-6 text-xs text-muted-foreground leading-relaxed">
            <div className="font-semibold text-foreground mb-1">CSV columns</div>
            <code className="block font-mono bg-muted/60 rounded p-2 mt-1">roll_no,name,email,password,department,division</code>
            <div className="mt-3 font-semibold text-foreground">ZIP naming</div>
            <code className="block font-mono bg-muted/60 rounded p-2 mt-1">101_1.jpg · 101_2.jpg · 101_3.jpg</code>
            <div className="mt-2">Each student needs at least 3 images.</div>
          </div>
        </Card>

        <Card className="card-elev p-6 lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground flex items-center gap-2">
              <ScanFace className="w-4 h-4 text-primary" /> Step 2 · Preview & embed
            </div>
            {report && report.created_students?.length > 0 && (
              <Button
                size="sm" onClick={generateEmbeddings}
                disabled={embedProgress.running || report.created_students.every((s) => s.embed_status === "ok")}
                className="rounded-full" data-testid="bulk-generate-embed"
              >
                {embedProgress.running
                  ? <Loader2 className="w-4 h-4 mr-1 animate-spin" />
                  : <ScanFace className="w-4 h-4 mr-1" />}
                Generate face embeddings
              </Button>
            )}
          </div>

          {!report && (
            <div className="text-sm text-muted-foreground py-16 text-center">
              Upload a CSV and a ZIP to see the preview here.
            </div>
          )}

          {report && (
            <>
              <div className="flex gap-2 mb-4">
                <Badge className="rounded-full bg-emerald-500 text-white font-normal">{report.ok} imported</Badge>
                {report.errors > 0 && <Badge variant="outline" className="rounded-full text-red-600 border-red-300 font-normal">{report.errors} errors</Badge>}
              </div>

              {embedProgress.running && (
                <div className="mb-4">
                  <Progress value={(embedProgress.done / embedProgress.total) * 100} className="h-2" />
                  <div className="text-xs font-mono text-muted-foreground mt-1">{embedProgress.done} / {embedProgress.total} students processed</div>
                </div>
              )}

              <div className="divide-y divide-border/70 max-h-[520px] overflow-y-auto">
                {report.results.map((r, i) => (
                  <div key={i} className="flex items-start justify-between py-3">
                    <div className="min-w-0">
                      <div className="font-display font-medium text-sm truncate">
                        {r.name || <span className="text-muted-foreground italic">unnamed</span>}
                        {" "}<span className="text-xs font-mono text-muted-foreground">· {r.roll_no || "—"}</span>
                      </div>
                      <div className="text-xs text-muted-foreground truncate">{r.email}</div>
                      {r.errors?.length > 0 && (
                        <div className="text-xs text-red-600 mt-1">{r.errors.join(" · ")}</div>
                      )}
                      {r.embed_status && (
                        <div className="text-xs mt-1">
                          {r.embed_status === "ok" && <span className="text-emerald-600">Embedded {r.embed_count} faces</span>}
                          {r.embed_status === "insufficient" && <span className="text-amber-600">Only {r.embed_count} faces detected · need ≥ 3</span>}
                          {r.embed_status === "error" && <span className="text-red-600">Embedding failed</span>}
                        </div>
                      )}
                    </div>
                    <div>
                      {r.status === "ok" ? (
                        <Badge className="rounded-full bg-emerald-500 text-white font-normal"><CheckCircle2 className="w-3 h-3 mr-1" /> {r.image_count || 0} imgs</Badge>
                      ) : (
                        <Badge variant="outline" className="rounded-full text-red-600 border-red-300 font-normal"><XCircle className="w-3 h-3 mr-1" /> error</Badge>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </Card>
      </div>
    </Shell>
  );
}
