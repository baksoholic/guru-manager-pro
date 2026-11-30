import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Tooltip, CartesianGrid, Line, ComposedChart } from "recharts";
import { ChartLine } from "@phosphor-icons/react";

const rupiah = (n) => new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 }).format(n || 0);
const rupiahFull = (n) => new Intl.NumberFormat("id-ID").format(Math.round(n || 0));

export default function GajiTrendChart({ empId }) {
  const [tahun, setTahun] = useState(new Date().getFullYear());
  const [data, setData] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get(`/employees/${empId}/gaji-trend`, { params: { tahun } });
        setData(data);
      } catch { setData(null); }
    })();
  }, [empId, tahun]);

  const years = [tahun - 1, tahun, tahun + 1];
  const hasData = data?.data?.some(d => d.gaji_bersih > 0);

  return (
    <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
      <div className="flex items-start justify-between mb-4 flex-wrap gap-3">
        <div>
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1 flex items-center gap-1.5">
            <ChartLine size={12} weight="bold" /> Tren
          </p>
          <h3 className="font-display text-xl font-bold">Riwayat Gaji {tahun}</h3>
        </div>
        <Select value={String(tahun)} onValueChange={v => setTahun(parseInt(v))}>
          <SelectTrigger className="rounded-sm h-9 w-28" data-testid="trend-year"><SelectValue /></SelectTrigger>
          <SelectContent>{years.map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</SelectContent>
        </Select>
      </div>

      {!hasData ? (
        <div className="h-56 flex items-center justify-center text-sm font-mono text-slate-400 border border-dashed border-slate-200 rounded-sm">
          Belum ada data gaji untuk tahun {tahun}
        </div>
      ) : (
        <div className="h-64" data-testid="chart-trend">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data.data} margin={{ left: 10, right: 10, top: 10 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E4E4E7" vertical={false} />
              <XAxis dataKey="nama_bulan" tick={{ fontSize: 10, fontFamily: "IBM Plex Mono" }} stroke="#64748B" />
              <YAxis tick={{ fontSize: 10, fontFamily: "IBM Plex Mono" }} stroke="#64748B" tickFormatter={v => rupiah(v)} width={55} />
              <Tooltip
                contentStyle={{ borderRadius: 2, border: "1px solid #E4E4E7", fontSize: 12 }}
                formatter={(v, n) => [`Rp ${rupiahFull(v)}`, n === "gaji_bersih" ? "Gaji Bersih" : n === "total_pendapatan" ? "Pendapatan" : "Potongan"]}
              />
              <Bar dataKey="total_pendapatan" fill="#0EA5E9" name="Pendapatan" radius={[2, 2, 0, 0]} />
              <Bar dataKey="total_potongan" fill="#DC2626" name="Potongan" radius={[2, 2, 0, 0]} />
              <Line type="monotone" dataKey="gaji_bersih" stroke="#047857" strokeWidth={2.5} dot={{ fill: "#047857", r: 3 }} name="Gaji Bersih" />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}
