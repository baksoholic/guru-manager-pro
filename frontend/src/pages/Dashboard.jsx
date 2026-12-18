import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Users, GenderIntersex, Buildings, Sparkle, IdentificationCard, CalendarPlus, TrendUp, ChartLine, Clock, Cake, HourglassHigh } from "@phosphor-icons/react";
import {
  BarChart, Bar, ComposedChart, Line, XAxis, YAxis, ResponsiveContainer, Tooltip,
  PieChart, Pie, Cell, Legend, CartesianGrid
} from "recharts";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import PegawaiDashboard from "@/components/PegawaiDashboard";
import KuotaCutiCard from "@/components/KuotaCutiCard";
import PresensiCard from "@/components/PresensiCard";
import WeeklyBirthdaysCard from "@/components/WeeklyBirthdaysCard";

const COLORS = ["#047857", "#0EA5E9", "#D97706", "#16A34A", "#DC2626", "#7C3AED", "#DB2777", "#0891B2"];

const rupiah = (n) => new Intl.NumberFormat("id-ID").format(Math.round(n || 0));

const BULAN_NAMA = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const fmtDateShort = (iso) => {
  if (!iso) return "-";
  const [y, m, d] = String(iso).slice(0, 10).split("-");
  const mi = parseInt(m, 10) - 1;
  return y && m && d && BULAN_NAMA[mi] ? `${parseInt(d, 10)} ${BULAN_NAMA[mi]} ${y}` : iso;
};
const fmtDayMonth = (iso) => {
  if (!iso) return "-";
  const [, m, d] = String(iso).slice(0, 10).split("-");
  const mi = parseInt(m, 10) - 1;
  return m && d && BULAN_NAMA[mi] ? `${parseInt(d, 10)} ${BULAN_NAMA[mi]}` : iso;
};
const fmtSisaPensiun = (days) => {
  if (days <= 0) return "Sudah ≥ 56 thn";
  if (days <= 45) return `${days} hari lagi`;
  const months = Math.round(days / 30.4375);
  if (months < 12) return `${months} bln lagi`;
  const yrs = Math.floor(months / 12);
  const rem = months % 12;
  return rem > 0 ? `${yrs} thn ${rem} bln lagi` : `${yrs} thn lagi`;
};

export default function Dashboard() {
  const { user } = useAuth();
  const hasStaffDashboard =
    user?.dashboard_scope === "all" ||
    user?.dashboard_scope === "unit" ||
    (user?.role && user.role !== "pegawai");
  return hasStaffDashboard ? <StaffDashboard /> : <PegawaiDashboard />;
}

function StaffDashboard() {
  const { user } = useAuth();
  const [stats, setStats] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [rekap, setRekap] = useState(null);
  const [loading, setLoading] = useState(true);

  const canFetchRekap =
    ["keuangan", "kabid_keuangan", "kabid_sdm", "admin", "viewer"].includes(user?.role) &&
    user?.dashboard_scope !== "unit";

  const load = async () => {
    try {
      const [s, a, r] = await Promise.all([
        api.get("/stats/dashboard"),
        user?.can_view_analytics ? api.get("/analytics/hr").catch(() => ({ data: null })) : Promise.resolve({ data: null }),
        canFetchRekap ? api.get("/stats/current-month-rekap").catch(() => ({ data: null })) : Promise.resolve({ data: null }),
      ]);
      setStats(s.data);
      setAnalytics(a.data || null);
      setRekap(r.data || null);
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [user?.dashboard_scope, user?.can_view_analytics]);

  const seedData = async () => {
    try {
      const { data } = await api.post("/seed");
      if (data.seeded) toast.success(`Berhasil menambahkan ${data.count} pegawai contoh`);
      else toast.info("Data pegawai sudah ada");
      load();
    } catch (e) {
      toast.error("Gagal seed data");
    }
  };

  if (loading || !stats) return <div className="p-10 font-mono text-sm text-slate-500">Memuat statistik...</div>;

  const kpis = [
    { label: "Total Pegawai", value: stats.total, icon: Users, color: "text-[#047857]", testid: "kpi-total" },
    { label: "Laki-laki", value: stats.gender.find(g => g.name === "Laki-laki")?.value || 0, icon: GenderIntersex, color: "text-slate-700", testid: "kpi-male" },
    { label: "Perempuan", value: stats.gender.find(g => g.name === "Perempuan")?.value || 0, icon: GenderIntersex, color: "text-slate-700", testid: "kpi-female" },
    { label: "Unit Kerja", value: stats.unit.length, icon: Buildings, color: "text-slate-700", testid: "kpi-units" },
  ];

  return (
    <div className="p-8 lg:p-12 max-w-[1600px]">
      {/* Header */}
      <div className="flex items-start justify-between mb-10 flex-wrap gap-4">
        <div>
          <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#047857] mb-2">/ 001 — Ringkasan</p>
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight">Dashboard</h1>
            {stats.scope === "unit" ? (
              <span data-testid="dashboard-scope-badge" className="px-2.5 py-1 rounded-sm bg-emerald-50 border border-emerald-200 text-[#047857] font-mono text-xs font-semibold">
                Unit: {stats.unit_name || user?.unit || "-"}
              </span>
            ) : (user?.role?.startsWith("kabid") || /kabid|kepala bidang/i.test(user?.jabatan || "")) ? (
              <span data-testid="dashboard-scope-badge" className="px-2.5 py-1 rounded-sm bg-sky-50 border border-sky-200 text-sky-800 font-mono text-xs font-semibold">
                Semua Unit
              </span>
            ) : null}
          </div>
          <p className="text-slate-600 mt-2">
            Selamat datang kembali, <span className="text-slate-900 font-medium">{user?.name?.split(" ")[0]}</span>.{" "}
            {stats.scope === "unit"
              ? `Berikut ringkasan statistik dan analytics pegawai khusus unit ${stats.unit_name || user?.unit || "Anda"}.`
              : "Berikut ringkasan statistik dan analytics data pegawai seluruh unit institusi."}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {user?.role === "pegawai" && user?.employee_id && (
            <>
              <Button asChild variant="outline" className="rounded-sm border-[#047857] text-[#047857]" data-testid="dash-profil-btn">
                <Link to={`/pegawai/${user.employee_id}`}><IdentificationCard size={16} weight="bold" className="mr-2" /> Profil Saya</Link>
              </Button>
              <Button asChild variant="outline" className="rounded-sm" data-testid="dash-cuti-btn">
                <Link to="/cuti"><CalendarPlus size={16} weight="bold" className="mr-2" /> Ajukan Cuti</Link>
              </Button>
            </>
          )}
          {["admin", "kabid_sdm"].includes(user?.role) && stats.total === 0 && (
            <Button data-testid="seed-btn" onClick={seedData} className="rounded-sm bg-[#047857] hover:bg-[#065F46]">
              <Sparkle size={16} weight="bold" className="mr-2" /> Muat Data Contoh
            </Button>
          )}
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <Card key={k.label} data-testid={k.testid} className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 card-hover">
              <div className="flex items-start justify-between mb-6">
                <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">{k.label}</p>
                <Icon size={18} weight="bold" className={k.color} />
              </div>
              <p className="font-display text-4xl font-black tabular">{k.value}</p>
            </Card>
          );
        })}
      </div>

      {/* Rekap Widget */}
      {rekap && (
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 mb-8 card-hover" data-testid="rekap-widget">
          <div className="flex items-start justify-between mb-4">
            <div>
              <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-[#047857] mb-1">Ringkasan Gaji Bulan Berjalan</p>
              <h3 className="font-display text-2xl font-black">{rekap.nama_bulan} {rekap.tahun}</h3>
            </div>
            <Link to="/rekap" className="text-xs font-mono tracking-wider uppercase text-[#047857] hover:underline">Lihat Rekap →</Link>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-4 border-t border-slate-100">
            <div>
              <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Total Gaji Bersih</p>
              <p className="font-display text-2xl font-black tabular text-[#047857]">Rp {rupiah(rekap.total_bersih)}</p>
            </div>
            <div>
              <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Pendapatan</p>
              <p className="font-display text-xl font-bold tabular">Rp {rupiah(rekap.total_pendapatan)}</p>
            </div>
            <div>
              <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Potongan</p>
              <p className="font-display text-xl font-bold tabular text-[#DC2626]">Rp {rupiah(rekap.total_potongan)}</p>
            </div>
            <div>
              <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Status Slip</p>
              <p className="font-display text-xl font-bold tabular"><span className="text-[#16A34A]">{rekap.approved}</span> <span className="text-slate-400 text-base">/ {rekap.total_slip}</span> <span className="text-xs text-slate-500 font-mono ml-1">disetujui</span></p>
            </div>
          </div>
        </Card>
      )}

      {/* Ulang Tahun Bulan Ini & Mendekati Masa Pensiun (56 Tahun) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-8">
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6" data-testid="dashboard-birthdays-card">
          <div className="flex items-start justify-between mb-4 gap-2">
            <div>
              <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-[#047857] mb-1">
                Ulang Tahun Terdekat — {stats.bulan_ini || "Bulan Ini"}
              </p>
              <h3 className="font-display text-xl font-bold flex items-center gap-2">
                <Cake size={20} weight="bold" className="text-[#047857]" />
                Ulang Tahun Pegawai Bulan Ini
              </h3>
            </div>
            <Badge variant="outline" className="rounded-sm font-mono text-[10px] border-emerald-200 bg-emerald-50 text-[#047857]">
              {(stats.ulang_tahun_bulan_ini || []).length} pegawai
            </Badge>
          </div>
          {!(stats.ulang_tahun_bulan_ini || []).length ? (
            <p className="text-xs font-mono text-slate-400 py-6 text-center">
              Tidak ada pegawai aktif yang berulang tahun pada bulan ini.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto pr-1">
              {(stats.ulang_tahun_bulan_ini || []).map((b) => {
                const isToday = b.days_diff === 0;
                const isSoon = b.days_diff > 0 && b.days_diff <= 7;
                const badgeText = isToday
                  ? "Hari ini!"
                  : b.days_diff === 1
                  ? "Besok"
                  : b.days_diff > 1
                  ? `${b.days_diff} hari lagi`
                  : "Sudah lewat";
                const badgeCls = isToday
                  ? "border-[#16A34A] bg-emerald-600 text-white"
                  : isSoon
                  ? "border-emerald-300 bg-emerald-50 text-[#047857]"
                  : b.days_diff > 7
                  ? "border-sky-200 bg-sky-50 text-sky-800"
                  : "border-slate-200 bg-slate-50 text-slate-400";
                return (
                  <div key={b.id} className={`py-2.5 flex items-center justify-between gap-3 ${b.days_diff < 0 ? "opacity-65" : ""}`}>
                    <div className="min-w-0">
                      <Link to={`/pegawai/${b.id}`} className="font-medium text-sm text-slate-900 hover:text-[#047857] truncate block">
                        {b.nama}
                      </Link>
                      <p className="text-xs text-slate-500 truncate">
                        {b.jabatan}{b.unit ? ` · ${b.unit}` : ""} · <span className="font-mono text-slate-700">{fmtDayMonth(b.tanggal_ultah)}</span> (ke-{b.usia_ke} thn)
                      </p>
                    </div>
                    <Badge variant="outline" className={`rounded-sm shrink-0 font-mono text-[10px] ${badgeCls}`}>
                      {badgeText}
                    </Badge>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6" data-testid="dashboard-retirement-card">
          <div className="flex items-start justify-between mb-4 gap-2">
            <div>
              <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-[#D97706] mb-1">
                Proyeksi Pensiun (Batas Usia 56 Tahun)
              </p>
              <h3 className="font-display text-xl font-bold flex items-center gap-2">
                <HourglassHigh size={20} weight="bold" className="text-[#D97706]" />
                Mendekati Masa Pensiun
              </h3>
            </div>
            <Badge variant="outline" className="rounded-sm font-mono text-[10px] border-amber-200 bg-amber-50 text-amber-800">
              {(stats.mendekati_pensiun || []).length} pegawai
            </Badge>
          </div>
          {!(stats.mendekati_pensiun || []).length ? (
            <p className="text-xs font-mono text-slate-400 py-6 text-center">
              Belum ada pegawai aktif dalam 5 tahun menuju usia pensiun 56 tahun.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto pr-1">
              {(stats.mendekati_pensiun || []).map((r) => {
                const overdue = r.days_to_pensiun <= 0;
                const urgent = r.days_to_pensiun > 0 && r.days_to_pensiun <= 365;
                const badgeCls = overdue
                  ? "border-[#DC2626] bg-red-50 text-[#DC2626]"
                  : urgent
                  ? "border-amber-300 bg-amber-50 text-amber-800"
                  : "border-slate-200 bg-slate-50 text-slate-700";
                return (
                  <div key={r.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <Link to={`/pegawai/${r.id}`} className="font-medium text-sm text-slate-900 hover:text-[#047857] truncate block">
                        {r.nama}
                      </Link>
                      <p className="text-xs text-slate-500 truncate">
                        {r.jabatan}{r.unit ? ` · ${r.unit}` : ""} · Usia <span className="font-mono text-slate-700">{r.usia_tahun} thn {r.usia_bulan} bln</span> · Pensiun <span className="font-mono">{fmtDateShort(r.tanggal_pensiun)}</span>
                      </p>
                    </div>
                    <Badge variant="outline" className={`rounded-sm shrink-0 font-mono text-[10px] ${badgeCls}`}>
                      {fmtSisaPensiun(r.days_to_pensiun)}
                    </Badge>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      <WeeklyBirthdaysCard className="mb-8" />

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-8">
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 lg:col-span-2">
          <div className="mb-6">
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Distribusi</p>
            <h3 className="font-display text-xl font-bold">Pegawai per Jabatan</h3>
          </div>
          <div className="h-80" data-testid="chart-jabatan">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.jabatan} layout="vertical" margin={{ left: 20, right: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E4E4E7" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11, fontFamily: 'IBM Plex Mono' }} stroke="#64748B" />
                <YAxis type="category" dataKey="name" width={150} tick={{ fontSize: 11 }} stroke="#64748B" />
                <Tooltip contentStyle={{ borderRadius: 2, border: "1px solid #E4E4E7", fontSize: 12 }} />
                <Bar dataKey="value" fill="#047857" radius={[0, 2, 2, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
          <div className="mb-6">
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Rasio</p>
            <h3 className="font-display text-xl font-bold">Gender</h3>
          </div>
          <div className="h-80" data-testid="chart-gender">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={stats.gender} innerRadius={60} outerRadius={100} paddingAngle={2} dataKey="value" nameKey="name">
                  {stats.gender.map((_, i) => <Cell key={i} fill={i === 0 ? "#047857" : "#D97706"} />)}
                </Pie>
                <Tooltip contentStyle={{ borderRadius: 2, border: "1px solid #E4E4E7", fontSize: 12 }} />
                <Legend iconType="square" wrapperStyle={{ fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
          <div className="mb-6">
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Sebaran</p>
            <h3 className="font-display text-xl font-bold">Pegawai per Unit</h3>
          </div>
          <div className="h-72" data-testid="chart-unit">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.unit}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E4E4E7" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10, fontFamily: 'IBM Plex Mono' }} stroke="#64748B" angle={-20} textAnchor="end" height={70} />
                <YAxis tick={{ fontSize: 11, fontFamily: 'IBM Plex Mono' }} stroke="#64748B" allowDecimals={false} />
                <Tooltip contentStyle={{ borderRadius: 2, border: "1px solid #E4E4E7", fontSize: 12 }} />
                <Bar dataKey="value" fill="#0EA5E9" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
          <div className="mb-6">
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Klasifikasi</p>
            <h3 className="font-display text-xl font-bold">Status Kepegawaian</h3>
          </div>
          <div className="h-72" data-testid="chart-status">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={stats.status_kepegawaian} innerRadius={50} outerRadius={95} dataKey="value" nameKey="name" paddingAngle={2}>
                  {stats.status_kepegawaian.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                </Pie>
                <Tooltip contentStyle={{ borderRadius: 2, border: "1px solid #E4E4E7", fontSize: 12 }} />
                <Legend iconType="square" wrapperStyle={{ fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Analytics Section (Semua Kabid: semua unit; Kepala Sekolah: unitnya saja) */}
      {analytics && (
        <div className="mt-8 space-y-4" data-testid="dashboard-analytics-section">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-[#047857]">Analytics Kepegawaian</p>
              <h2 className="font-display text-2xl font-black tracking-tight">
                {analytics.scope === "unit" ? `Analytics Unit ${analytics.unit_name || ""}` : "Analytics Semua Unit"}
              </h2>
            </div>
            <Link to="/analytics" className="text-xs font-mono tracking-wider uppercase text-[#047857] hover:underline">
              Buka Halaman Analytics →
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-5">
              <div className="flex items-start justify-between mb-3">
                <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">Total Pegawai ({analytics.scope === "unit" ? "Unit" : "Semua"})</p>
                <TrendUp size={18} weight="bold" className="text-[#047857]" />
              </div>
              <p className="font-display text-3xl font-black tabular">{analytics.total_pegawai}</p>
            </Card>
            <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-5">
              <div className="flex items-start justify-between mb-3">
                <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">Perekrutan Tertinggi</p>
                <ChartLine size={18} weight="bold" className="text-[#16A34A]" />
              </div>
              <p className="font-display text-3xl font-black tabular">
                {analytics.growth_per_year?.reduce((a, b) => (a.hires > b.hires ? a : b), { hires: 0, tahun: "-" }).tahun}
              </p>
            </Card>
            <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-5">
              <div className="flex items-start justify-between mb-3">
                <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">Senior (10+ thn)</p>
                <Clock size={18} weight="bold" className="text-[#D97706]" />
              </div>
              <p className="font-display text-3xl font-black tabular">
                {analytics.masa_kerja_distribution?.find((x) => x.bucket === "10+ thn")?.count || 0}
              </p>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
              <div className="mb-4">
                <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Growth</p>
                <h3 className="font-display text-xl font-bold">Pertumbuhan Pegawai per Tahun</h3>
              </div>
              <div className="h-72" data-testid="dash-chart-growth">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={analytics.growth_per_year || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E4E4E7" vertical={false} />
                    <XAxis dataKey="tahun" tick={{ fontSize: 11, fontFamily: "IBM Plex Mono" }} stroke="#64748B" />
                    <YAxis tick={{ fontSize: 11, fontFamily: "IBM Plex Mono" }} stroke="#64748B" allowDecimals={false} />
                    <Tooltip contentStyle={{ borderRadius: 2, border: "1px solid #E4E4E7", fontSize: 12 }} />
                    <Legend iconType="square" wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="hires" name="Rekrut Baru" fill="#16A34A" radius={[2, 2, 0, 0]} />
                    <Line dataKey="total" name="Kumulatif" stroke="#047857" strokeWidth={2.5} dot={{ r: 4 }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
              <div className="mb-4">
                <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Sebaran</p>
                <h3 className="font-display text-xl font-bold">Distribusi Masa Kerja</h3>
              </div>
              <div className="h-72" data-testid="dash-chart-masa-kerja">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.masa_kerja_distribution || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E4E4E7" vertical={false} />
                    <XAxis dataKey="bucket" tick={{ fontSize: 11, fontFamily: "IBM Plex Mono" }} stroke="#64748B" />
                    <YAxis tick={{ fontSize: 11, fontFamily: "IBM Plex Mono" }} stroke="#64748B" allowDecimals={false} />
                    <Tooltip contentStyle={{ borderRadius: 2, border: "1px solid #E4E4E7", fontSize: 12 }} />
                    <Bar dataKey="count" name="Pegawai" fill="#047857" radius={[2, 2, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* Personal cards for Kepsek / Kabid with role pegawai */}
      {user?.role === "pegawai" && user?.employee_id && (
        <div className="mt-8 space-y-6">
          <KuotaCutiCard empId={user.employee_id} />
          <PresensiCard empId={user.employee_id} />
        </div>
      )}
    </div>
  );
}
