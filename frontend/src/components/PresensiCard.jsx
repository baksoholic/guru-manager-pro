import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend, CartesianGrid } from "recharts";
import { Fingerprint } from "@phosphor-icons/react";

const BLN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

const Kpi = ({ label, value, testid, tone = "text-slate-900" }) => (
  <div data-testid={testid} className="border border-[#E4E4E7] rounded-sm p-4">
    <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">{label}</p>
    <p className={`font-display text-3xl font-black tabular mt-1 ${tone}`}>{value}</p>
  </div>
);

export default function PresensiCard({ empId }) {
  const [bulan, setBulan] = useState(new Date().toISOString().slice(0, 7));
  const [sum, setSum] = useState(null);
  const [rows, setRows] = useState([]);
  const tahun = bulan.slice(0, 4);

  useEffect(() => {
    api.get(`/employees/${empId}/presensi-summary`, { params: { tahun } }).then(r => setSum(r.data)).catch(() => setSum(null));
  }, [empId, tahun]);
  useEffect(() => {
    api.get("/presensi", { params: { bulan, pegawai_id: empId } }).then(r => setRows(r.data)).catch(() => setRows([]));
  }, [empId, bulan]);

  if (!sum) return null;
  const m = sum.per_bulan[parseInt(bulan.slice(5, 7), 10) - 1];
  const chart = sum.per_bulan.map(r => ({ name: BLN[r.bulan - 1], "Tepat Waktu": r.hadir - r.terlambat, Terlambat: r.terlambat }));

  return (
    <Card data-testid="presensi-card" className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 mt-6">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">Kehadiran</p>
          <h3 className="font-display text-xl font-bold flex items-center gap-2"><Fingerprint size={18} weight="bold" className="text-[#047857]" /> Riwayat Presensi</h3>
        </div>
        <Input data-testid="presensi-card-bulan" type="month" value={bulan} onChange={e => e.target.value && setBulan(e.target.value)} className="rounded-sm h-9 w-44 font-mono" />
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <Kpi label={`Hadir ${BLN[m.bulan - 1]}`} value={m.hadir} testid="presensi-kpi-hadir" />
        <Kpi label={`Terlambat ${BLN[m.bulan - 1]}`} value={m.terlambat} testid="presensi-kpi-terlambat" tone={m.terlambat ? "text-[#DC2626]" : "text-slate-900"} />
        <Kpi label="Menit Terlambat" value={m.menit_terlambat} testid="presensi-kpi-menit" />
        <Kpi label={`Terlambat ${tahun}`} value={`${sum.total_terlambat}/${sum.total_hadir}`} testid="presensi-kpi-tahun" />
      </div>
      <div className="h-56 mb-6" data-testid="presensi-chart">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chart}>
            <CartesianGrid stroke="#F1F5F9" vertical={false} />
            <XAxis dataKey="name" tick={{ fontSize: 11 }} />
            <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={28} />
            <Tooltip contentStyle={{ borderRadius: 2, fontSize: 12 }} />
            <Legend iconType="square" wrapperStyle={{ fontSize: 11 }} />
            <Bar dataKey="Tepat Waktu" stackId="a" fill="#047857" />
            <Bar dataKey="Terlambat" stackId="a" fill="#DC2626" />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="bg-slate-50/80"><TableHead>Tanggal</TableHead><TableHead>Masuk</TableHead><TableHead>Pulang</TableHead><TableHead>Status</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow><TableCell colSpan={4} className="text-center py-6 text-slate-400 font-mono text-xs">Belum ada data presensi di bulan ini.</TableCell></TableRow>
            ) : rows.map(p => (
              <TableRow key={p.id}>
                <TableCell className="font-mono text-sm">{p.tanggal}</TableCell>
                <TableCell className="font-mono text-sm">{p.jam_masuk || "—"}</TableCell>
                <TableCell className="font-mono text-sm">{p.jam_pulang || "—"}</TableCell>
                <TableCell>
                  <Badge variant="outline" className={`rounded-sm text-[9px] font-mono uppercase ${p.terlambat ? "border-[#DC2626] text-[#DC2626] bg-red-50" : "border-[#16A34A] text-[#16A34A] bg-green-50"}`}>
                    {p.terlambat ? `Terlambat ${p.menit_terlambat} mnt` : "Tepat Waktu"}
                  </Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Card>
  );
}
