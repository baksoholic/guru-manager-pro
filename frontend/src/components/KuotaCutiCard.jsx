import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CalendarCheck, CalendarBlank } from "@phosphor-icons/react";

export default function KuotaCutiCard({ empId }) {
  const [k, setK] = useState(null);
  useEffect(() => {
    (async () => {
      try { const { data } = await api.get(`/employees/${empId}/kuota-cuti`); setK(data); }
      catch { setK(null); }
    })();
  }, [empId]);
  if (!k) return null;

  if (k.berhak_cuti_tahunan === false) {
    return (
      <Card className="rounded-sm border border-amber-200 shadow-none bg-amber-50/40 p-6 mt-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-amber-700">Hak Libur Pendidik {k.tahun}</p>
            <h3 className="font-display text-xl font-bold flex items-center gap-2 text-slate-900 mt-1">
              <CalendarBlank size={18} weight="bold" className="text-amber-700" />
              Libur Semester &amp; Kenaikan Kelas
            </h3>
            <p className="text-xs text-slate-600 mt-1">{k.alasan_cuti}</p>
          </div>
          <Badge variant="outline" className="rounded-sm border-amber-300 bg-white text-amber-800 text-[10px] font-mono uppercase">
            Non-Cuti Tahunan
          </Badge>
        </div>
        {k.libur_semester?.length > 0 && (
          <div className="mt-4 pt-3 border-t border-amber-200/70 space-y-1.5">
            <p className="text-[10px] font-mono uppercase tracking-wider text-amber-800">Jadwal Libur Semester / Kenaikan Kelas Terdaftar:</p>
            {k.libur_semester.slice(0, 5).map((ev) => (
              <div key={ev.id} className="text-xs flex items-center justify-between bg-white px-3 py-1.5 rounded-sm border border-amber-200/70">
                <span className="font-medium text-slate-800">{ev.title}</span>
                <span className="font-mono text-slate-500">
                  {ev.start_date}{ev.end_date && ev.end_date !== ev.start_date ? ` s/d ${ev.end_date}` : ""}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
    );
  }

  const pct = k.kuota > 0 ? Math.min(100, Math.round((k.terpakai / k.kuota) * 100)) : 0;
  const over = k.sisa === 0;
  return (
    <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 mt-6">
      <div className="flex items-center justify-between mb-4">
        <div>
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">Kuota Cuti {k.tahun}</p>
          <h3 className="font-display text-xl font-bold flex items-center gap-2"><CalendarCheck size={18} weight="bold" className="text-[#047857]" /> Jatah Cuti Tahunan</h3>
        </div>
        <div className="text-right">
          <p className="font-display text-3xl font-black tabular">
            <span className={over ? "text-[#DC2626]" : "text-[#047857]"}>{k.sisa}</span>
            <span className="text-slate-400 text-xl"> / {k.kuota}</span>
          </p>
          <p className="text-xs font-mono text-slate-500">hari tersisa</p>
        </div>
      </div>
      <div className="h-2 bg-slate-100 rounded-sm overflow-hidden">
        <div className={`h-full ${over ? "bg-[#DC2626]" : pct > 75 ? "bg-[#D97706]" : "bg-[#16A34A]"}`} style={{ width: `${pct}%` }} />
      </div>
      <p className="text-xs font-mono text-slate-500 mt-2 flex items-center justify-between">
        <span>Terpakai: {k.terpakai} hari ({pct}%)</span>
        {over && <span className="text-[#DC2626] font-semibold">⚠ Kuota habis</span>}
      </p>
    </Card>
  );
}
