import "@/App.css";
import { BrowserRouter, Routes, Route, useLocation, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { SettingsProvider } from "@/context/SettingsContext";
import { Toaster } from "sonner";
import Login from "@/pages/Login";
import AuthCallback from "@/pages/AuthCallback";
import Dashboard from "@/pages/Dashboard";
import EmployeeList from "@/pages/EmployeeList";
import EmployeeDetail from "@/pages/EmployeeDetail";
import EmployeeForm from "@/pages/EmployeeForm";
import UsersPage from "@/pages/UsersPage";
import GajiList from "@/pages/GajiList";
import GajiForm from "@/pages/GajiForm";
import GajiDetail from "@/pages/GajiDetail";
import RekapPage from "@/pages/RekapPage";
import MasterPage from "@/pages/MasterPage";
import AnnouncementsPage from "@/pages/AnnouncementsPage";
import CutiPage from "@/pages/CutiPage";
import AnalyticsPage from "@/pages/AnalyticsPage";
import PenilaianPage from "@/pages/PenilaianPage";
import PresensiPage from "@/pages/PresensiPage";
import SecurityPage from "@/pages/SecurityPage";
import CalendarPage from "@/pages/CalendarPage";
import ActivityLogsPage from "@/pages/ActivityLogsPage";
import UpaPage from "@/pages/UpaPage";
import Layout from "@/components/Layout";

function ProtectedRoute({ children, roles, allowAnalytics, allowEmployeeView, allowEmployeeEdit, allowUpaAccess }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="min-h-screen flex items-center justify-center text-slate-500 font-mono text-sm">Memuat...</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (allowAnalytics && user.can_view_analytics) return children;
  if (allowEmployeeView && user.employee_scope && user.employee_scope !== "self") return children;
  if (allowEmployeeEdit && user.can_edit_employees) return children;
  if (allowUpaAccess && (user.role === "kabid_sdm" || user.is_pengelola_upa || user.is_upa_pembina || user.is_upa_anggota)) return children;
  if (roles && !roles.includes(user.role)) return <Navigate to="/dashboard" replace />;
  return children;
}

function AppRouter() {
  const location = useLocation();
  if (location.hash?.includes("session_id=")) return <AuthCallback />;
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route element={<ProtectedRoute><Layout /></ProtectedRoute>}>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/pegawai" element={<ProtectedRoute roles={["admin", "viewer", "keuangan", "kabid_sdm", "kabid_keuangan"]} allowEmployeeView><EmployeeList /></ProtectedRoute>} />
        <Route path="/pegawai/baru" element={<ProtectedRoute roles={["admin", "kabid_sdm"]} allowEmployeeEdit><EmployeeForm /></ProtectedRoute>} />
        <Route path="/pegawai/:id" element={<ProtectedRoute roles={["admin", "viewer", "keuangan", "kabid_sdm", "kabid_keuangan", "pegawai"]} allowEmployeeView><EmployeeDetail /></ProtectedRoute>} />
        <Route path="/pegawai/:id/edit" element={<ProtectedRoute roles={["admin", "kabid_sdm"]} allowEmployeeEdit><EmployeeForm /></ProtectedRoute>} />
        <Route path="/gaji" element={<GajiList />} />
        <Route path="/gaji/baru" element={<ProtectedRoute roles={["keuangan", "kabid_sdm"]}><GajiForm /></ProtectedRoute>} />
        <Route path="/gaji/:id" element={<GajiDetail />} />
        <Route path="/gaji/:id/edit" element={<ProtectedRoute roles={["keuangan", "kabid_sdm"]}><GajiForm /></ProtectedRoute>} />
        <Route path="/rekap" element={<ProtectedRoute roles={["keuangan", "kabid_sdm", "kabid_keuangan", "viewer"]}><RekapPage /></ProtectedRoute>} />
        <Route path="/pengumuman" element={<AnnouncementsPage />} />
        <Route path="/cuti" element={<ProtectedRoute roles={["kabid_sdm", "pegawai", "keuangan", "kabid_keuangan", "viewer"]}><CutiPage /></ProtectedRoute>} />
        <Route path="/penilaian" element={<ProtectedRoute roles={["kabid_sdm", "pegawai", "keuangan", "kabid_keuangan", "admin", "viewer"]}><PenilaianPage /></ProtectedRoute>} />
        <Route path="/upa" element={<ProtectedRoute roles={["viewer"]} allowUpaAccess><UpaPage /></ProtectedRoute>} />
        <Route path="/presensi" element={<ProtectedRoute roles={["admin", "kabid_sdm", "viewer"]}><PresensiPage /></ProtectedRoute>} />
        <Route path="/analytics" element={<ProtectedRoute roles={["kabid_sdm", "kabid_keuangan", "viewer"]} allowAnalytics><AnalyticsPage /></ProtectedRoute>} />
        <Route path="/master" element={<ProtectedRoute roles={["kabid_sdm", "viewer"]}><MasterPage /></ProtectedRoute>} />
        <Route path="/pengguna" element={<ProtectedRoute roles={["kabid_sdm", "viewer"]}><UsersPage /></ProtectedRoute>} />
        <Route path="/aktivitas" element={<ProtectedRoute roles={["kabid_sdm", "viewer"]}><ActivityLogsPage /></ProtectedRoute>} />
        <Route path="/keamanan" element={<SecurityPage />} />
        <Route path="/kalender" element={<CalendarPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <div className="App">
      <BrowserRouter>
        <AuthProvider>
          <SettingsProvider>
            <AppRouter />
            <Toaster position="top-right" richColors />
          </SettingsProvider>
        </AuthProvider>
      </BrowserRouter>
    </div>
  );
}
