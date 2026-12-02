import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ComposedChart, Legend } from "recharts";
import { TrendUp, ChartLine, Clock } from "@phosphor-icons/react";

export default function AnalyticsPage() {
  const [data, setData] = useState(null);
  useEffect(() => {
    (async () => {
      try { const { data } = await api.get("/analytics/hr"); setData(data); } catch {}
    })();
  }, []);
  if (!data) return <div className="p-10 font-mono text-sm text-slate-500">Memuat analytics...</div>;
  return (
    <div className="p-8 lg:p-12 max-w-[1600px]">
      <div className="mb-8">
        <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#047857] mb-2">/ 010 — Analytics SDM</p>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight">Analytics SDM</h1>
          {data.scope === "unit" && data.unit_name && (
            <span className="px-2.5 py-1 rounded-sm bg-emerald-50 border border-emerald-200 text-[#047857] font-mono text-xs font-semibold">
              Unit: {data.unit_name}
            </span>
          )}
        </div>
        <p className="text-slate-600 mt-2">
          {data.scope === "unit"
            ? `Analisis ketenagakerjaan khusus pegawai unit ${data.unit_name || "-"}.`
            : "Analisis strategis ketenagakerjaan seluruh unit institusi."}
        </p>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 card-hover">
          <div className="flex items-start justify-between mb-4"><p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">Total Pegawai</p><TrendUp size={18} weight="bold" className="text-[#047857]" /></div>
          <p className="font-display text-4xl font-black tabular">{data.total_pegawai}</p>
        </Card>
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 card-hover">
          <div className="flex items-start justify-between mb-4"><p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">Perekrutan Tertinggi</p><ChartLine size={18} weight="bold" className="text-[#16A34A]" /></div>
          <p className="font-display text-4xl font-black tabular">{data.growth_per_year.reduce((a, b) => a.hires > b.hires ? a : b, {hires: 0, tahun: "-"}).tahun}</p>
        </Card>
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 card-hover">
          <div className="flex items-start justify-between mb-4"><p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">Senior (10+ thn)</p><Clock size={18} weight="bold" className="text-[#D97706]" /></div>
          <p className="font-display text-4xl font-black tabular">{data.masa_kerja_distribution.find(x => x.bucket === "10+ thn")?.count || 0}</p>
        </Card>
      </div>
      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 mb-6">
        <div className="mb-4"><p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Growth</p><h3 className="font-display text-xl font-bold">Pertumbuhan Pegawai per Tahun</h3></div>
        <div className="h-80" data-testid="chart-growth">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data.growth_per_year}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E4E4E7" vertical={false} />
              <XAxis dataKey="tahun" tick={{ fontSize: 11, fontFamily: "IBM Plex Mono" }} stroke="#64748B" />
              <YAxis tick={{ fontSize: 11, fontFamily: "IBM Plex Mono" }} stroke="#64748B" />
              <Tooltip contentStyle={{ borderRadius: 2, border: "1px solid #E4E4E7", fontSize: 12 }} />
              <Legend iconType="square" wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="hires" name="Rekrut Baru" fill="#16A34A" radius={[2,2,0,0]} />
              <Line dataKey="total" name="Kumulatif" stroke="#047857" strokeWidth={2.5} dot={{ r: 4 }} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </Card>
      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
        <div className="mb-4"><p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Sebaran</p><h3 className="font-display text-xl font-bold">Distribusi Masa Kerja</h3></div>
        <div className="h-72" data-testid="chart-masa-kerja">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.masa_kerja_distribution}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E4E4E7" vertical={false} />
              <XAxis dataKey="bucket" tick={{ fontSize: 11, fontFamily: "IBM Plex Mono" }} stroke="#64748B" />
              <YAxis tick={{ fontSize: 11, fontFamily: "IBM Plex Mono" }} stroke="#64748B" allowDecimals={false} />
              <Tooltip contentStyle={{ borderRadius: 2, border: "1px solid #E4E4E7", fontSize: 12 }} />
              <Bar dataKey="count" fill="#047857" radius={[2,2,0,0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </div>
  );
}
