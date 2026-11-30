import { useEffect, useState } from "react";
import { api, BACKEND_URL } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Tooltip, CartesianGrid } from "recharts";
import { ArrowDown, Money, CheckCircle, FileXls, X } from "@phosphor-icons/react";

const rupiah = (n) => new Intl.NumberFormat("id-ID").format(Math.round(n || 0));
const rupiahCompact = (n) => new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 }).format(n || 0);

export default function RekapPage() {
  const [tahun, setTahun] = useState(new Date().getFullYear());
  const [unit, setUnit] = useState("all");
  const [jabatan, setJabatan] = useState("all");
  const [data, setData] = useState(null);
  const [units, setUnits] = useState([]);
  const [jabatans, setJabatans] = useState([]);

  useEffect(() => {
    (async () => {
      const params = { tahun };
      if (unit !== "all") params.unit = unit;
      if (jabatan !== "all") params.jabatan = jabatan;
      const { data } = await api.get("/reports/monthly-summary", { params });
      setData(data);
    })();
  }, [tahun, unit, jabatan]);

  useEffect(() => {
    (async () => {
      try {
        const [u, j] = await Promise.all([api.get("/stats/dashboard"), api.get("/stats/dashboard")]);
        setUnits(u.data.unit.map(x => x.name));
        setJabatans(j.data.jabatan.map(x => x.name));
      } catch {}
    })();
  }, []);

  const years = [tahun - 1, tahun, tahun + 1];

  const exportExcel = () => {
    const p = new URLSearchParams({ tahun: String(tahun) });
    if (unit !== "all") p.append("unit", unit);
    if (jabatan !== "all") p.append("jabatan", jabatan);
    window.open(`${BACKEND_URL}/api/reports/monthly-summary/export?${p.toString()}`, "_blank");
  };

  const resetFilter = () => { setUnit("all"); setJabatan("all"); };

  if (!data) return <div className="p-10 font-mono text-sm text-slate-500">Memuat rekap...</div>;

  const kpis = [
    { label: "Total Gaji Bersih", value: `Rp ${rupiah(data.total.bersih)}`, icon: Money, color: "text-[#047857]" },
    { label: "Total Pendapatan", value: `Rp ${rupiah(data.total.pendapatan)}`, icon: ArrowDown, color: "text-slate-700" },
    { label: "Total Potongan", value: `Rp ${rupiah(data.total.potongan)}`, icon: ArrowDown, color: "text-[#DC2626]" },
    { label: "Slip Disetujui", value: `${data.total.approved} / ${data.total.count}`, icon: CheckCircle, color: "text-[#16A34A]" },
  ];

  const filterActive = unit !== "all" || jabatan !== "all";

  return (
    <div className="p-8 lg:p-12 max-w-[1600px]">
      <div className="flex items-start justify-between mb-8 flex-wrap gap-4">
        <div>
          <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#047857] mb-2">/ 006 — Laporan</p>
          <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight">Rekap Gaji {tahun}</h1>
          <p className="text-slate-600 mt-2">Ringkasan penggajian institusi untuk laporan Yayasan</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Select value={String(tahun)} onValueChange={v => setTahun(parseInt(v))}>
            <SelectTrigger className="w-28 rounded-sm h-10" data-testid="rekap-year"><SelectValue /></SelectTrigger>
            <SelectContent>{years.map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</SelectContent>
          </Select>
          <Button data-testid="export-excel-btn" onClick={exportExcel} variant="outline" className="rounded-sm border-[#047857] text-[#047857] hover:bg-emerald-50 h-10">
            <FileXls size={16} weight="bold" className="mr-2" /> Export Excel
          </Button>
        </div>
      </div>

      {/* Filters */}
      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-4 mb-6 flex items-end gap-3 flex-wrap">
        <div className="flex-1 min-w-40">
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1.5">Filter Unit</p>
          <Select value={unit} onValueChange={setUnit}>
            <SelectTrigger data-testid="filter-unit" className="rounded-sm h-9"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Unit</SelectItem>
              {units.map(u => <SelectItem key={u} value={u}>{u}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="flex-1 min-w-40">
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1.5">Filter Jabatan</p>
          <Select value={jabatan} onValueChange={setJabatan}>
            <SelectTrigger data-testid="filter-jabatan" className="rounded-sm h-9"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Jabatan</SelectItem>
              {jabatans.map(j => <SelectItem key={j} value={j}>{j}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {filterActive && (
          <Button variant="ghost" onClick={resetFilter} className="rounded-sm h-9 text-slate-500 hover:text-slate-900" data-testid="reset-filter">
            <X size={14} weight="bold" className="mr-1" /> Reset
          </Button>
        )}
      </Card>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {kpis.map(k => {
          const Icon = k.icon;
          return (
            <Card key={k.label} className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 card-hover">
              <div className="flex items-start justify-between mb-4">
                <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">{k.label}</p>
                <Icon size={18} weight="bold" className={k.color} />
              </div>
              <p className="font-display text-2xl font-black tabular">{k.value}</p>
            </Card>
          );
        })}
      </div>

      {/* Chart */}
      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 mb-6">
        <div className="mb-4">
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Distribusi</p>
          <h3 className="font-display text-xl font-bold">Total Gaji Bersih per Bulan</h3>
        </div>
        <div className="h-72" data-testid="rekap-chart">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.per_bulan}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E4E4E7" vertical={false} />
              <XAxis dataKey="nama_bulan" tick={{ fontSize: 11, fontFamily: "IBM Plex Mono" }} stroke="#64748B" />
              <YAxis tick={{ fontSize: 10, fontFamily: "IBM Plex Mono" }} stroke="#64748B" tickFormatter={rupiahCompact} width={60} />
              <Tooltip contentStyle={{ borderRadius: 2, border: "1px solid #E4E4E7", fontSize: 12 }} formatter={v => `Rp ${rupiah(v)}`} />
              <Bar dataKey="total_bersih" fill="#047857" name="Gaji Bersih" radius={[2, 2, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      {/* Table Per Bulan */}
      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white mb-6 overflow-hidden">
        <div className="p-4 border-b border-[#E4E4E7]">
          <h3 className="font-display text-lg font-bold">Detail per Bulan</h3>
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="border-[#E4E4E7] bg-slate-50/80 hover:bg-slate-50/80">
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Bulan</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 text-right">Slip</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 text-right">Disetujui</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 text-right">Pendapatan</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 text-right">Potongan</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 text-right">Gaji Bersih</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.per_bulan.filter(m => m.count > 0).map(m => (
                <TableRow key={m.bulan} className="border-[#E4E4E7] hover:bg-slate-50" data-testid={`rekap-bulan-${m.bulan}`}>
                  <TableCell className="font-medium">{m.nama_bulan}</TableCell>
                  <TableCell className="text-right tabular font-mono">{m.count}</TableCell>
                  <TableCell className="text-right tabular font-mono text-[#16A34A]">{m.approved}</TableCell>
                  <TableCell className="text-right tabular font-mono text-sm">Rp {rupiah(m.total_pendapatan)}</TableCell>
                  <TableCell className="text-right tabular font-mono text-sm text-[#DC2626]">− Rp {rupiah(m.total_potongan)}</TableCell>
                  <TableCell className="text-right tabular font-mono font-semibold text-[#047857]">Rp {rupiah(m.total_bersih)}</TableCell>
                </TableRow>
              ))}
              {data.per_bulan.every(m => m.count === 0) && (
                <TableRow><TableCell colSpan={6} className="text-center py-8 text-slate-400 font-mono text-xs">Belum ada data gaji.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* Per Unit + Per Jabatan */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-hidden">
          <div className="p-4 border-b border-[#E4E4E7]"><h3 className="font-display text-lg font-bold">Ringkasan per Unit</h3></div>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-[#E4E4E7] bg-slate-50/80 hover:bg-slate-50/80">
                  <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Unit</TableHead>
                  <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 text-right">Slip</TableHead>
                  <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 text-right">Gaji Bersih</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.per_unit.length === 0 ? (
                  <TableRow><TableCell colSpan={3} className="text-center py-8 text-slate-400 font-mono text-xs">Tidak ada data.</TableCell></TableRow>
                ) : data.per_unit.map(u => (
                  <TableRow key={u.unit} className="border-[#E4E4E7] hover:bg-slate-50">
                    <TableCell className="font-medium">{u.unit}</TableCell>
                    <TableCell className="text-right tabular font-mono">{u.count}</TableCell>
                    <TableCell className="text-right tabular font-mono font-semibold text-[#047857]">Rp {rupiah(u.total_bersih)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Card>
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-hidden">
          <div className="p-4 border-b border-[#E4E4E7]"><h3 className="font-display text-lg font-bold">Ringkasan per Jabatan</h3></div>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-[#E4E4E7] bg-slate-50/80 hover:bg-slate-50/80">
                  <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Jabatan</TableHead>
                  <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 text-right">Slip</TableHead>
                  <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 text-right">Gaji Bersih</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!data.per_jabatan?.length ? (
                  <TableRow><TableCell colSpan={3} className="text-center py-8 text-slate-400 font-mono text-xs">Tidak ada data.</TableCell></TableRow>
                ) : data.per_jabatan.map(j => (
                  <TableRow key={j.jabatan} className="border-[#E4E4E7] hover:bg-slate-50">
                    <TableCell className="font-medium">{j.jabatan}</TableCell>
                    <TableCell className="text-right tabular font-mono">{j.count}</TableCell>
                    <TableCell className="text-right tabular font-mono font-semibold text-[#047857]">Rp {rupiah(j.total_bersih)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Card>
      </div>
    </div>
  );
}
