import { useState, useEffect } from "react";
import { useNavigate, useLocation, Link } from "react-router-dom";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { Loader2, ArrowLeft, ScanFace, GraduationCap, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/context/AuthContext";

const demoAccounts = {
  admin: { email: "24ic05ca003@ppsu.ac.in", password: "Admin@Pixelin2026", Icon: ShieldCheck, label: "Admin" },
  faculty: { email: "faculty@pixelin.demo", password: "Faculty@123", Icon: ScanFace, label: "Faculty" },
  student: { email: "student@pixelin.demo", password: "Student@123", Icon: GraduationCap, label: "Student" },
};

const roleRoute = { admin: "/admin", faculty: "/faculty", student: "/student" };

export default function Login() {
  const nav = useNavigate();
  const location = useLocation();
  const { login, user, checked } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (checked && user) nav(roleRoute[user.role] || "/", { replace: true });
  }, [user, checked, nav]);

  useEffect(() => {
    const r = location.state?.role;
    if (r && demoAccounts[r]) setEmail(demoAccounts[r].email);
  }, [location.state]);

  const onSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const u = await login(email.trim().toLowerCase(), password);
      toast.success(`Welcome, ${u.name}`);
      nav(roleRoute[u.role] || "/", { replace: true });
    } catch (err) {
      const detail = err?.response?.data?.detail;
      const msg = typeof detail === "string" ? detail : "Invalid email or password.";
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const applyDemo = (k) => {
    setEmail(demoAccounts[k].email);
    setPassword(demoAccounts[k].password);
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bp-grid" data-testid="login-page">
      {/* Left visual */}
      <div className="hidden lg:flex relative overflow-hidden bg-gradient-to-br from-primary via-secondary to-slate-900 text-white p-12 flex-col justify-between">
        <Link to="/" className="inline-flex items-center gap-2 text-sm/none opacity-80 hover:opacity-100 transition-opacity">
          <ArrowLeft className="w-4 h-4" /> Back home
        </Link>
        <div>
          <div className="text-xs uppercase tracking-[0.24em] opacity-70 mb-4">Attendify · by Pixelin</div>
          <h1 className="font-display text-4xl xl:text-5xl font-bold leading-tight">
            One snapshot.<br /> Every face verified.
          </h1>
          <p className="opacity-80 mt-4 max-w-md">
            Blazing-fast 128-D face embeddings, RTSP-ready, and built for classrooms that shouldn't
            waste a minute on roll-call.
          </p>
        </div>
        <div className="text-xs font-mono opacity-70">
          v1.0 · tinyFaceDetector · faceRecognitionNet
        </div>
      </div>

      {/* Right form */}
      <div className="flex items-center justify-center p-6 md:p-12">
        <motion.div
          initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}
          className="w-full max-w-md"
        >
          <Link to="/" className="lg:hidden inline-flex items-center gap-2 text-sm text-muted-foreground mb-6">
            <ArrowLeft className="w-4 h-4" /> Back
          </Link>
          <h2 className="font-display text-3xl font-medium tracking-tight mb-1">Welcome back</h2>
          <p className="text-sm text-muted-foreground mb-8">Sign in with your Attendify credentials.</p>

          <Card className="p-6 card-elev">
            <form onSubmit={onSubmit} className="space-y-4">
              <div>
                <Label className="text-xs uppercase tracking-[0.14em] font-semibold text-muted-foreground">Email</Label>
                <Input
                  data-testid="login-email"
                  type="email" required
                  value={email} onChange={(e) => setEmail(e.target.value)}
                  className="mt-1.5"
                  placeholder="you@institute.edu"
                />
              </div>
              <div>
                <Label className="text-xs uppercase tracking-[0.14em] font-semibold text-muted-foreground">Password</Label>
                <Input
                  data-testid="login-password"
                  type="password" required
                  value={password} onChange={(e) => setPassword(e.target.value)}
                  className="mt-1.5"
                  placeholder="••••••••"
                />
              </div>
              <Button
                type="submit" disabled={loading} data-testid="login-submit"
                className="w-full rounded-full mt-2"
              >
                {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                Sign in
              </Button>
            </form>
          </Card>

          <div className="mt-6">
            <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground mb-3">Try a demo account</div>
            <div className="grid grid-cols-3 gap-2">
              {Object.entries(demoAccounts).map(([k, v]) => (
                <button
                  key={k} type="button" onClick={() => applyDemo(k)}
                  data-testid={`demo-fill-${k}`}
                  className="rounded-md border border-border/70 bg-card p-3 text-left hover:border-primary/50 transition-colors"
                >
                  <v.Icon className="w-4 h-4 text-primary" />
                  <div className="font-display text-sm font-medium mt-1.5">{v.label}</div>
                  <div className="text-[10px] font-mono text-muted-foreground truncate">{v.email}</div>
                </button>
              ))}
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
