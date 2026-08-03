import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { Toaster } from "@/components/ui/sonner";

import Landing from "@/pages/Landing";
import Login from "@/pages/Login";
import AdminDashboard from "@/pages/AdminDashboard";
import AdminDepartments from "@/pages/AdminDepartments";
import AdminDivisions from "@/pages/AdminDivisions";
import AdminSubjects from "@/pages/AdminSubjects";
import AdminFaculty from "@/pages/AdminFaculty";
import AdminStudents from "@/pages/AdminStudents";
import AdminCameras from "@/pages/AdminCameras";
import AdminTimetable from "@/pages/AdminTimetable";
import AdminBulkImport from "@/pages/AdminBulkImport";
import FacultyDashboard from "@/pages/FacultyDashboard";
import FacultyScan from "@/pages/FacultyScan";
import StudentDashboard from "@/pages/StudentDashboard";

const Protected = ({ roles, children }) => {
  const { user, checked } = useAuth();
  if (!checked) return <div className="min-h-screen grid place-items-center text-muted-foreground">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return children;
};

function App() {
  return (
    <div className="App">
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Login />} />

            <Route path="/admin" element={<Protected roles={["admin"]}><AdminDashboard /></Protected>} />
            <Route path="/admin/departments" element={<Protected roles={["admin"]}><AdminDepartments /></Protected>} />
            <Route path="/admin/divisions" element={<Protected roles={["admin"]}><AdminDivisions /></Protected>} />
            <Route path="/admin/subjects" element={<Protected roles={["admin"]}><AdminSubjects /></Protected>} />
            <Route path="/admin/faculty" element={<Protected roles={["admin"]}><AdminFaculty /></Protected>} />
            <Route path="/admin/students" element={<Protected roles={["admin"]}><AdminStudents /></Protected>} />
            <Route path="/admin/cameras" element={<Protected roles={["admin"]}><AdminCameras /></Protected>} />
            <Route path="/admin/timetable" element={<Protected roles={["admin"]}><AdminTimetable /></Protected>} />
            <Route path="/admin/bulk-import" element={<Protected roles={["admin"]}><AdminBulkImport /></Protected>} />

            <Route path="/faculty" element={<Protected roles={["faculty", "admin"]}><FacultyDashboard /></Protected>} />
            <Route path="/faculty/scan/:sessionId" element={<Protected roles={["faculty", "admin"]}><FacultyScan /></Protected>} />

            <Route path="/student" element={<Protected roles={["student"]}><StudentDashboard /></Protected>} />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
        <Toaster position="top-right" richColors />
      </AuthProvider>
    </div>
  );
}

export default App;
