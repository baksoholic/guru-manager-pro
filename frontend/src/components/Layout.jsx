import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useSettings, logoUrl } from "@/context/SettingsContext";
import { api } from "@/lib/api";
import AnnouncementBanner from "@/components/AnnouncementBanner";
import MoodCheckinModal from "@/components/MoodCheckinModal";
import MoodFloatingSummary from "@/components/MoodFloatingSummary";
import { ChartPieSlice, Users, UserGear, SignOut, Buildings, Money, Receipt, Files, Gear, Megaphone, CalendarBlank, Star, ChartLine, Fingerprint, List, X, IdentificationCard, ShieldCheck, ClockCounterClockwise, UsersThree, CheckCircle, ArrowRight, Image as ImageIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";

const navItems = [
  { to: "/dashboard", label: "Dashboard", icon: ChartPieSlice, testid: "nav-dashboard", roles: ["admin", "viewer", "keuangan", "pegawai", "kabid_sdm", "kabid_keuangan"] },
  { to: "/pegawai", label: "Data Pegawai", icon: Users, testid: "nav-pegawai", roles: ["admin", "viewer", "keuangan", "kabid_sdm", "kabid_keuangan"], allowEmployeeView: true },
  { to: "/pegawai/me", label: "Profil Saya", icon: IdentificationCard, testid: "nav-profil-saya", roles: ["pegawai"] },
  { to: "/gaji", label: "Data Gaji", icon: Money, testid: "nav-gaji", roles: ["keuangan", "kabid_sdm", "kabid_keuangan", "viewer"], showPending: true },
  { to: "/gaji", label: "Slip Gaji Saya", icon: Receipt, testid: "nav-slip-saya", roles: ["pegawai", "admin"] },
  // Cuti & Izin dinonaktifkan sementara untuk pegawai hingga migrasi saldo cuti selesai; Admin & Kabid SDM tetap bisa mengatur kebijakan/saldo cuti
  { to: "/cuti", label: "Cuti & Izin", icon: CalendarBlank, testid: "nav-cuti", roles: ["admin", "kabid_sdm"], cutiBadge: true },
  { to: "/presensi", label: "Presensi", icon: Fingerprint, testid: "nav-presensi", roles: ["admin", "kabid_sdm", "viewer"] },
  { to: "/penilaian", label: "Penilaian", icon: Star, testid: "nav-penilaian", roles: ["kabid_sdm", "pegawai", "keuangan", "kabid_keuangan", "admin", "viewer"], atasanOnly: ["keuangan", "kabid_keuangan"] },
  { to: "/upa", label: "Halaqoh / UPA", icon: UsersThree, testid: "nav-upa", roles: ["kabid_sdm", "viewer"], allowUpaAccess: true },
  { to: "/pengumuman", label: "Pengumuman", icon: Megaphone, testid: "nav-pengumuman", roles: ["admin", "viewer", "keuangan", "pegawai", "kabid_sdm", "kabid_keuangan"] },
  { to: "/kalender", label: "Kalender Akademik", icon: CalendarBlank, testid: "nav-kalender", roles: ["admin", "viewer", "keuangan", "pegawai", "kabid_sdm", "kabid_keuangan"] },
  { to: "/rekap", label: "Rekap Gaji", icon: Files, testid: "nav-rekap", roles: ["keuangan", "kabid_sdm", "kabid_keuangan", "viewer"] },
  { to: "/analytics", label: "Analytics SDM", icon: ChartLine, testid: "nav-analytics", roles: ["kabid_sdm", "kabid_keuangan", "viewer"], allowAnalytics: true },
  { to: "/pengguna", label: "Pengguna", icon: UserGear, testid: "nav-pengguna", roles: ["kabid_sdm", "viewer"] },
  { to: "/aktivitas", label: "Log Aktivitas", icon: ClockCounterClockwise, testid: "nav-aktivitas", roles: ["kabid_sdm", "viewer"] },
  { to: "/master", label: "Data Master", icon: Gear, testid: "nav-master", roles: ["kabid_sdm", "viewer"] },
  { to: "/keamanan", label: "Keamanan Akun", icon: ShieldCheck, testid: "nav-keamanan", roles: ["admin", "viewer", "keuangan", "pegawai", "kabid_sdm", "kabid_keuangan"] },
];

const appShortcuts = [
  {
    label: "KPI Tracker & Manajemen Dokumen",
    href: "https://connect.thi.web.id",
    icon: ChartLine,
    testid: "shortcut-thi-connect",
  },
  {
    label: "Manajemen Approval Bidang",
    href: "https://approval.thi.web.id",
    icon: CheckCircle,
    testid: "shortcut-thi-approval",
  },
  {
    label: "Human Resources Management System (HRMS)",
    href: "https://hrms.thi.web.id",
    icon: Users,
    testid: "shortcut-thi-hrms",
  },
  {
    label: "Perpustakaan SMPIT Tunas Harapan Ilahi",
    href: "https://perpustakaan.thi.web.id",
    icon: Files,
    testid: "shortcut-thi-perpustakaan",
  },
  {
    label: "Cloud Storage Foto & Video Kegiatan",
    href: "https://storage.thi.web.id",
    icon: ImageIcon,
    testid: "shortcut-thi-storage",
  },
];

export default function Layout() {
  const { user, logout } = useAuth();
  const { settings, refresh: refreshSettings } = useSettings();

  useEffect(() => {
    if (user) { refreshSettings(); }
  }, [user, refreshSettings]);
  const navigate = useNavigate();
  const [pendingCount, setPendingCount] = useState(0);
  const [cutiCount, setCutiCount] = useState(0);
  const [isAtasan, setIsAtasan] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!user) return;
    let mounted = true;
    const load = async () => {
      try {
        const { data } = await api.get("/cuti/pending-count");
        if (mounted) { setCutiCount(data.count || 0); setIsAtasan(!!data.is_atasan); }
      } catch { /* ignore */ }
    };
    load();
    const iv = setInterval(load, 30000);
    window.addEventListener("cuti-changed", load);
    return () => { mounted = false; clearInterval(iv); window.removeEventListener("cuti-changed", load); };
  }, [user]);

  useEffect(() => {
    if (!user || user.role !== "kabid_sdm") return;
    let mounted = true;
    const load = async () => {
      try {
        const { data } = await api.get("/gaji/pending-count");
        if (mounted) setPendingCount(data.count || 0);
      } catch { /* ignore */ }
    };
    load();
    const iv = setInterval(load, 30000);
    return () => { mounted = false; clearInterval(iv); };
  }, [user]);

  return (
    <div className="min-h-screen flex bg-[#F4F4F5] grain">
      {/* Sidebar */}
      {open && <div data-testid="sidebar-overlay" className="fixed inset-0 bg-slate-900/40 z-30 lg:hidden" onClick={() => setOpen(false)} />}
      <aside data-testid="sidebar" className={`no-print fixed inset-y-0 left-0 z-40 w-64 shrink-0 bg-white border-r border-[#E4E4E7] flex flex-col overflow-y-auto transition-transform duration-200 lg:static lg:z-10 lg:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}>
        <button data-testid="sidebar-close-btn" onClick={() => setOpen(false)} className="lg:hidden absolute top-4 right-3 p-1.5 text-slate-500"><X size={18} weight="bold" /></button>
        <div className="p-6 pr-10 lg:pr-6 border-b border-[#E4E4E7]">
          <div className="flex items-center gap-3">
            {settings.logo_path ? (
              <img src={logoUrl(settings.logo_path)} alt="logo" className="h-9 w-9 rounded-sm object-contain bg-white border border-[#E4E4E7]" />
            ) : (
              <div className="h-9 w-9 rounded-sm bg-[#047857] text-white flex items-center justify-center">
                <Buildings size={20} weight="bold" />
              </div>
            )}
            <div className="min-w-0">
              <div className="font-display text-sm font-bold tracking-tight leading-tight truncate">{settings.institution_name}</div>
              <div className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 truncate">{settings.institution_subtitle}</div>
            </div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          <div className="px-3 py-2 text-[10px] font-mono tracking-[0.2em] uppercase text-slate-400">Menu</div>
          {navItems.map((it) => {
            const allowed =
              it.roles.includes(user?.role) ||
              (it.allowAnalytics && user?.can_view_analytics) ||
              (it.allowEmployeeView && user?.employee_scope && user.employee_scope !== "self") ||
              (it.allowUpaAccess && (user?.is_pengelola_upa || user?.is_upa_pembina || user?.is_upa_anggota));
            if (!allowed) return null;
            if (it.atasanOnly?.includes(user?.role) && !isAtasan) return null;
            const Icon = it.icon;
            const gajiBadge = it.showPending && user?.role === "kabid_sdm" && pendingCount > 0;
            const count = it.cutiBadge ? cutiCount : pendingCount;
            const showBadge = gajiBadge || (it.cutiBadge && cutiCount > 0);
            return (
              <NavLink
                key={it.to + it.label}
                to={it.to === "/pegawai/me" ? `/pegawai/${user?.employee_id}` : it.to}
                data-testid={it.testid}
                onClick={() => setOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-sm text-sm font-medium transition-colors ${
                    isActive
                      ? "bg-[#047857] text-white shadow-sm"
                      : "text-slate-700 hover:bg-emerald-50 hover:text-emerald-900"
                  }`
                }
              >
                <Icon size={18} weight="bold" />
                <span className="flex-1">{it.label}</span>
                {showBadge && (
                  <span
                    data-testid={it.cutiBadge ? "cuti-pending-badge" : "pending-badge"}
                    className="ml-auto min-w-[20px] h-5 px-1.5 rounded-sm bg-[#DC2626] text-white text-[10px] font-mono font-bold flex items-center justify-center"
                  >
                    {count > 99 ? "99+" : count}
                  </span>
                )}
              </NavLink>
            );
          })}

          <div className="pt-4 mt-3 border-t border-[#E4E4E7]">
            <div className="px-3 py-2 text-[10px] font-mono tracking-[0.2em] uppercase text-slate-400">
              Aplikasi YPI THI
            </div>
            <div className="space-y-1">
              {appShortcuts.map((item) => {
                const Icon = item.icon;
                return (
                  <a
                    key={item.href}
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid={item.testid}
                    onClick={() => setOpen(false)}
                    className="flex items-center gap-3 px-3 py-2 rounded-sm text-xs font-medium text-slate-700 hover:bg-emerald-50 hover:text-emerald-900 transition-colors group"
                    title={item.href}
                  >
                    <Icon size={16} weight="bold" className="shrink-0 text-[#047857]" />
                    <span className="flex-1 leading-snug">{item.label}</span>
                    <ArrowRight size={13} weight="bold" className="shrink-0 text-slate-400 group-hover:text-[#047857] transition-colors" />
                  </a>
                );
              })}
            </div>
          </div>
        </nav>

        <div className="p-3 border-t border-[#E4E4E7]">
          <div className="flex items-center gap-3 p-2">
            <Avatar className="h-9 w-9 rounded-sm">
              <AvatarImage src={user?.picture} alt={user?.name} />
              <AvatarFallback className="rounded-sm bg-slate-200 text-slate-700 text-xs font-semibold">
                {user?.name?.slice(0, 2).toUpperCase() || "U"}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium truncate" data-testid="current-user-name">{user?.name}</div>
              <div className="flex items-center gap-1">
                <Badge
                  data-testid="current-user-role"
                  variant="outline"
                  className={`rounded-sm text-[9px] font-mono tracking-wider uppercase px-1.5 py-0 h-4 ${
                    user?.role === "admin" ? "border-[#047857] text-[#047857]" : "border-slate-300 text-slate-500"
                  }`}
                >
                  {user?.role}
                </Badge>
              </div>
            </div>
          </div>
          <Button
            data-testid="logout-btn"
            variant="outline"
            onClick={logout}
            className="w-full mt-2 h-9 rounded-sm border-slate-200 text-slate-700 hover:bg-slate-50 justify-start text-sm"
          >
            <SignOut size={16} weight="bold" className="mr-2" />
            Keluar
          </Button>
        </div>
      </aside>

      {/* Main */}
      <main className="flex-1 min-w-0 relative z-10">
        <div className="no-print lg:hidden sticky top-0 z-20 flex items-center gap-3 px-4 h-14 bg-white border-b border-[#E4E4E7]">
          <button data-testid="sidebar-open-btn" onClick={() => setOpen(true)} className="p-1.5 -ml-1.5 text-slate-700"><List size={22} weight="bold" /></button>
          <span className="font-display text-sm font-bold truncate flex-1">{settings.institution_name}</span>
          {cutiCount > 0 && <span className="min-w-[20px] h-5 px-1.5 rounded-sm bg-[#DC2626] text-white text-[10px] font-mono font-bold flex items-center justify-center">{cutiCount}</span>}
        </div>
        <div className="no-print px-4 sm:px-8 lg:px-12 pt-4 sm:pt-8">
          <AnnouncementBanner />
        </div>
        <Outlet />
      </main>
      <MoodCheckinModal />
      <MoodFloatingSummary />
    </div>
  );
}
