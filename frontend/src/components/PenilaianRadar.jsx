import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Radar, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, ResponsiveContainer, Legend, Tooltip } from "recharts";
import { Star, WarningCircle } from "@phosphor-icons/react";

export default function PenilaianRadar({ empId }) {
  const [data, setData] = useState(null);
  const [periode, setPeriode] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get(`/employees/${empId}/penilaian/radar`, { params: periode ? { periode } : {} });
        setData(data);
        if (data?.periode && !periode) setPeriode(data.periode);
      } catch { setData({ available: false, aspek: [] }); }
    })();
  }, [empId, periode]);

  if (!data) return <div className="font-mono text-xs text-slate-500">Memuat radar...</div>;

  return (
    <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 mt-6">
      <div className="flex items-start justify-between mb-4">
        <div>
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">Penilaian</p>
          <h3 className="font-display text-xl font-bold flex items-center gap-2"><Star size={18} weight="bold" className="text-[#D97706]" /> Grafik Radar Kompetensi</h3>
        </div>
        {data.available && data.rata_akhir > 0 && (
          <div className="text-right">
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">Nilai Akhir</p>
            <p className="font-display text-3xl font-black tabular text-[#047857]">{Number(data.rata_akhir).toFixed(2)}</p>
          </div>
        )}
      </div>
      {!data.available || data.aspek.length === 0 ? (
        <p className="text-center text-slate-400 font-mono text-xs py-12">
          {data.awaiting_approval
            ? "Penilaian belum dapat dilihat karena menunggu persetujuan (Approved) dari Kabid SDM."
            : "Belum ada penilaian untuk pegawai ini."}
        </p>
      ) : (
        <>
        {data.di_bawah_target?.length > 0 && (
          <div data-testid="radar-coaching-warning" className="mb-4 flex gap-3 items-start border border-[#DC2626] bg-red-50 rounded-sm p-3">
            <WarningCircle size={20} weight="bold" className="text-[#DC2626] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-[#991B1B]">Perlu Coaching — {data.di_bawah_target.length} aspek di bawah target minimum {data.target_min}</p>
              <p className="text-xs text-[#991B1B]/80 mt-0.5">{data.di_bawah_target.join(", ")}</p>
            </div>
          </div>
        )}
        <div className="h-80" data-testid="radar-chart">
          <ResponsiveContainer width="100%" height="100%">
            <RadarChart data={data.aspek} outerRadius="75%">
              <PolarGrid stroke="#E4E4E7" />
              <PolarAngleAxis dataKey="nama" tick={{ fontSize: 11, fontFamily: "IBM Plex Mono", fill: "#334155" }} />
              <PolarRadiusAxis angle={30} domain={[0, 10]} tick={{ fontSize: 9, fontFamily: "IBM Plex Mono" }} stroke="#94A3B8" />
              <Tooltip contentStyle={{ borderRadius: 2, border: "1px solid #E4E4E7", fontSize: 12 }} />
              <Legend iconType="square" wrapperStyle={{ fontSize: 11 }} />
              <Radar name={`Target Minimum (${data.target_min})`} dataKey="target" stroke="#DC2626" fill="none" strokeDasharray="5 4" strokeWidth={1.5} />
              <Radar name="Atasan Langsung" dataKey="atasan" stroke="#047857" fill="#047857" fillOpacity={0.3} strokeWidth={2} />
              <Radar name="Atasan Tidak Langsung" dataKey="atasan_tidak_langsung" stroke="#D97706" fill="#D97706" fillOpacity={0.25} strokeWidth={2} />
              {data.aspek.some(a => (a.kabid_disiplin || 0) > 0) && (
                <Radar name="Disiplin (Kabid SDM)" dataKey="kabid_disiplin" stroke="#7C3AED" fill="#7C3AED" fillOpacity={0.2} strokeWidth={2} />
              )}
            </RadarChart>
          </ResponsiveContainer>
        </div>
        </>
      )}
    </Card>
  );
}
