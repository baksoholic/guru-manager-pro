import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Users, GenderIntersex, Buildings, GraduationCap, Sparkle, Money, IdentificationCard } from "@phosphor-icons/react";
import {
  BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Tooltip,
  PieChart, Pie, Cell, Legend, CartesianGrid
} from "recharts";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import PegawaiDashboard from "@/components/PegawaiDashboard";

const COLORS = ["#002FA7", "#0EA5E9", "#D97706", "#16A34A", "#DC2626", "#7C3AED", "#DB2777", "#0891B2"];

const rupiah = (n) => new Intl.NumberFormat("id-ID").format(Math.round(n || 0));

export default function Dashboard() {
  const { user } = useAuth();
  return user?.role === "pegawai" ? <PegawaiDashboard /> : <StaffDashboard />;
}

function StaffDashboard() {
  const { user } = useAuth();
  const [stats, setStats] = useState(null);
  const [rekap, setRekap] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try {
      const [s, r] = await Promise.all([
        api.get("/stats/dashboard"),
        api.get("/stats/current-month-rekap"),
      ]);
      setStats(s.data);
      setRekap(r.data);
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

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
    { label: "Total Pegawai", value: stats.total, icon: Users, color: "text-[#002FA7]", testid: "kpi-total" },
    { label: "Laki-laki", value: stats.gender.find(g => g.name === "Laki-laki")?.value || 0, icon: GenderIntersex, color: "text-slate-700", testid: "kpi-male" },
    { label: "Perempuan", value: stats.gender.find(g => g.name === "Perempuan")?.value || 0, icon: GenderIntersex, color: "text-slate-700", testid: "kpi-female" },
    { label: "Unit Kerja", value: stats.unit.length, icon: Buildings, color: "text-slate-700", testid: "kpi-units" },
  ];

  return (
    <div className="p-8 lg:p-12 max-w-[1600px]">
      {/* Header */}
      <div className="flex items-start justify-between mb-10">
        <div>
          <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#002FA7] mb-2">/ 001 — Ringkasan</p>
          <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight">Dashboard</h1>
          <p className="text-slate-600 mt-2">Selamat datang kembali, <span className="text-slate-900 font-medium">{user?.name?.split(" ")[0]}</span>. Berikut ringkasan data pegawai institusi.</p>
        </div>
        {["admin", "kabid_sdm"].includes(user?.role) && stats.total === 0 && (
          <Button data-testid="seed-btn" onClick={seedData} className="rounded-sm bg-[#002FA7] hover:bg-[#001d70]">
            <Sparkle size={16} weight="bold" className="mr-2" /> Muat Data Contoh
          </Button>
        )}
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
              <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-[#002FA7] mb-1">Ringkasan Gaji Bulan Berjalan</p>
              <h3 className="font-display text-2xl font-black">{rekap.nama_bulan} {rekap.tahun}</h3>
            </div>
            <Link to="/rekap" className="text-xs font-mono tracking-wider uppercase text-[#002FA7] hover:underline">Lihat Rekap →</Link>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-4 border-t border-slate-100">
            <div>
              <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Total Gaji Bersih</p>
              <p className="font-display text-2xl font-black tabular text-[#002FA7]">Rp {rupiah(rekap.total_bersih)}</p>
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
                <Bar dataKey="value" fill="#002FA7" radius={[0, 2, 2, 0]} />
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
                  {stats.gender.map((_, i) => <Cell key={i} fill={i === 0 ? "#002FA7" : "#D97706"} />)}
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
    </div>
  );
}
