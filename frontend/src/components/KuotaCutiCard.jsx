import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { CalendarCheck } from "@phosphor-icons/react";

export default function KuotaCutiCard({ empId }) {
  const [k, setK] = useState(null);
  useEffect(() => {
    (async () => {
      try { const { data } = await api.get(`/employees/${empId}/kuota-cuti`); setK(data); }
      catch { setK(null); }
    })();
  }, [empId]);
  if (!k) return null;
  const pct = Math.min(100, Math.round((k.terpakai / k.kuota) * 100));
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
