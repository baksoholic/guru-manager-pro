import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ClockCounterClockwise, MagnifyingGlass, ArrowsClockwise, FileXls, X, Users } from "@phosphor-icons/react";
import { toast } from "sonner";

const CATEGORIES = [
  { value: "all", label: "Semua Kategori" },
  { value: "auth", label: "Login / Autentikasi" },
  { value: "pegawai", label: "Data Pegawai" },
  { value: "gaji", label: "Gaji & Slip" },
  { value: "presensi", label: "Presensi & Fingerspot" },
  { value: "penilaian", label: "Penilaian & Kegiatan" },
  { value: "cuti", label: "Cuti & Izin" },
  { value: "master", label: "Data Master & Pengaturan" },
  { value: "pengguna", label: "Manajemen Pengguna" },
  { value: "pengumuman", label: "Pengumuman" },
  { value: "kalender", label: "Kalender" },
  { value: "backup", label: "Backup" },
];

const ROLES = [
  { value: "all", label: "Semua Role" },
  { value: "kabid_sdm", label: "Kabid SDM" },
  { value: "admin", label: "Admin SDM" },
  { value: "keuangan", label: "Staff Keuangan" },
  { value: "kabid_keuangan", label: "Kabid Keuangan" },
  { value: "viewer", label: "Viewer / Kepsek" },
  { value: "pegawai", label: "Pegawai" },
];

const CAT_BADGE = {
  auth: "border-sky-300 bg-sky-50 text-sky-800",
  pegawai: "border-emerald-300 bg-emerald-50 text-[#047857]",
  gaji: "border-purple-300 bg-purple-50 text-purple-800",
  presensi: "border-amber-300 bg-amber-50 text-amber-800",
  penilaian: "border-teal-300 bg-teal-50 text-teal-800",
  cuti: "border-indigo-300 bg-indigo-50 text-indigo-800",
  master: "border-slate-300 bg-slate-100 text-slate-700",
  pengguna: "border-red-300 bg-red-50 text-[#DC2626]",
};

export default function ActivityLogsPage() {
  const [data, setData] = useState({ total: 0, today_count: 0, items: [], users: [] });
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const [q, setQ] = useState("");
  const [userId, setUserId] = useState("all");
  const [role, setRole] = useState("all");
  const [category, setCategory] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const load = async () => {
    setLoading(true);
    try {
      const params = { limit: 200 };
      if (q.trim()) params.q = q.trim();
      if (userId !== "all") params.user_id = userId;
      if (role !== "all") params.role = role;
      if (category !== "all") params.category = category;
      if (dateFrom) params.date_from = dateFrom;
      if (dateTo) params.date_to = dateTo;
      const res = await api.get("/activity-logs", { params });
      setData(res.data || { total: 0, today_count: 0, items: [], users: [] });
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal memuat log aktivitas user");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, role, category, dateFrom, dateTo]);

  const resetFilters = () => {
    setQ("");
    setUserId("all");
    setRole("all");
    setCategory("all");
    setDateFrom("");
    setDateTo("");
  };

  const exportExcel = async () => {
    setExporting(true);
    try {
      const params = {};
      if (q.trim()) params.q = q.trim();
      if (userId !== "all") params.user_id = userId;
      if (role !== "all") params.role = role;
      if (category !== "all") params.category = category;
      if (dateFrom) params.date_from = dateFrom;
      if (dateTo) params.date_to = dateTo;
      const res = await api.get("/activity-logs/export", { params, responseType: "blob" });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement("a");
      a.href = url;
      a.download = "log_aktivitas_user.xlsx";
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast.success("Log aktivitas Excel berhasil diunduh");
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal mengekspor log aktivitas");
    } finally {
      setExporting(false);
    }
  };

  const hasFilter = q.trim() !== "" || userId !== "all" || role !== "all" || category !== "all" || dateFrom !== "" || dateTo !== "";
  const activeUsersInView = new Set((data.items || []).map(i => i.user_id).filter(Boolean)).size;

  return (
    <div className="p-8 lg:p-12 max-w-[1600px]">
      <div className="flex items-start justify-between mb-8 flex-wrap gap-4">
        <div>
          <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#047857] mb-2">/ Audit — Super User</p>
          <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight flex items-center gap-3">
            Log Aktivitas User
          </h1>
          <p className="text-slate-600 mt-2">
            Rekam jejak login, perubahan data pegawai, penggajian, presensi, penilaian, dan pengaturan oleh pengguna (khusus Kabid SDM).
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="outline" onClick={load} disabled={loading} className="rounded-sm border-slate-200 h-10" data-testid="activity-refresh-btn">
            <ArrowsClockwise size={15} weight="bold" className={`mr-1.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </Button>
          <Button variant="outline" onClick={exportExcel} disabled={exporting} className="rounded-sm border-[#047857] text-[#047857] hover:bg-emerald-50 h-10" data-testid="activity-export-btn">
            <FileXls size={16} weight="bold" className="mr-1.5" /> {exporting ? "Mengunduh..." : "Export Excel"}
          </Button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-5">
          <div className="flex items-start justify-between mb-3">
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">Total Log Sesuai Filter</p>
            <ClockCounterClockwise size={18} weight="bold" className="text-[#047857]" />
          </div>
          <p className="font-display text-3xl font-black tabular">{data.total || 0}</p>
        </Card>
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-5">
          <div className="flex items-start justify-between mb-3">
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">Aktivitas Hari Ini</p>
            <ClockCounterClockwise size={18} weight="bold" className="text-[#0EA5E9]" />
          </div>
          <p className="font-display text-3xl font-black tabular">{data.today_count || 0}</p>
        </Card>
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-5">
          <div className="flex items-start justify-between mb-3">
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">User Aktif di Daftar</p>
            <Users size={18} weight="bold" className="text-[#D97706]" />
          </div>
          <p className="font-display text-3xl font-black tabular">{activeUsersInView}</p>
        </Card>
      </div>

      {/* Filters */}
      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-hidden">
        <div className="p-4 border-b border-[#E4E4E7] space-y-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <MagnifyingGlass size={15} weight="bold" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <Input
                data-testid="activity-search"
                placeholder="Cari nama user, email, aktivitas, endpoint..."
                value={q}
                onChange={e => setQ(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") load(); }}
                className="pl-9 rounded-sm h-9 text-xs"
              />
            </div>
            <Button size="sm" onClick={load} className="rounded-sm h-9 bg-[#047857] hover:bg-[#065F46] text-white text-xs">
              Cari
            </Button>
            <Select value={userId} onValueChange={setUserId}>
              <SelectTrigger className="w-48 rounded-sm h-9 text-xs" data-testid="activity-filter-user">
                <SelectValue placeholder="Semua User" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua User</SelectItem>
                {(data.users || []).map(u => (
                  <SelectItem key={u.user_id} value={u.user_id}>{u.name} ({u.role})</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={role} onValueChange={setRole}>
              <SelectTrigger className="w-40 rounded-sm h-9 text-xs" data-testid="activity-filter-role">
                <SelectValue placeholder="Semua Role" />
              </SelectTrigger>
              <SelectContent>
                {ROLES.map(r => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger className="w-48 rounded-sm h-9 text-xs" data-testid="activity-filter-category">
                <SelectValue placeholder="Semua Kategori" />
              </SelectTrigger>
              <SelectContent>
                {CATEGORIES.map(c => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
              </SelectContent>
            </Select>
            <Input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} className="w-36 rounded-sm h-9 text-xs font-mono" title="Dari tanggal" />
            <Input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} className="w-36 rounded-sm h-9 text-xs font-mono" title="Sampai tanggal" />
            {hasFilter && (
              <Button variant="ghost" size="sm" onClick={resetFilters} className="rounded-sm h-9 text-xs text-slate-600">
                <X size={13} weight="bold" className="mr-1" /> Reset
              </Button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="border-[#E4E4E7] bg-slate-50/80 hover:bg-slate-50/80">
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Waktu (WIB)</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">User</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Kategori</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Aktivitas</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Endpoint</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">IP</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow><TableCell colSpan={6} className="text-center py-12 font-mono text-xs text-slate-400">Memuat log aktivitas...</TableCell></TableRow>
              ) : !(data.items || []).length ? (
                <TableRow><TableCell colSpan={6} className="text-center py-12 font-mono text-xs text-slate-400">Belum ada log aktivitas user yang cocok.</TableCell></TableRow>
              ) : (data.items || []).map(it => (
                <TableRow key={it.id} className="border-[#E4E4E7] hover:bg-slate-50">
                  <TableCell className="font-mono text-xs whitespace-nowrap text-slate-600">
                    {it.timestamp ? new Date(it.timestamp).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }) : "—"}
                  </TableCell>
                  <TableCell>
                    <p className="font-medium text-sm text-slate-900">{it.user_name}</p>
                    <p className="text-[11px] font-mono text-slate-500">
                      {it.user_email} · <span className="uppercase">{it.user_role}</span>
                    </p>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className={`rounded-sm text-[10px] font-mono uppercase ${CAT_BADGE[it.category] || "border-slate-200 bg-slate-50 text-slate-700"}`}>
                      {it.category}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-sm text-slate-800">{it.summary}</TableCell>
                  <TableCell className="font-mono text-[11px] text-slate-500 whitespace-nowrap">
                    <Badge variant="outline" className="rounded-sm mr-1.5 text-[9px] font-mono">{it.method}</Badge>
                    {it.path}
                    {it.status_code >= 400 && (
                      <Badge variant="outline" className="ml-1.5 rounded-sm text-[9px] font-mono border-red-300 text-[#DC2626]">{it.status_code}</Badge>
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-slate-500 whitespace-nowrap">{it.ip || "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  );
}
