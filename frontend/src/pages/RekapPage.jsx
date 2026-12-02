import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Tooltip, CartesianGrid } from "recharts";
import { ArrowDown, Money, CheckCircle, FileXls, X, DownloadSimple } from "@phosphor-icons/react";
import { toast } from "sonner";

const BULAN = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];
const rupiah = (n) => new Intl.NumberFormat("id-ID").format(Math.round(n || 0));
const rupiahCompact = (n) => new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 }).format(n || 0);

export default function RekapPage() {
  const [tahun, setTahun] = useState(new Date().getFullYear());
  const [bulan, setBulan] = useState("all");
  const [unit, setUnit] = useState("all");
  const [jabatan, setJabatan] = useState("all");
  const [jenis, setJenis] = useState("all");
  const [statusSlip, setStatusSlip] = useState("all");
  const [data, setData] = useState(null);
  const [units, setUnits] = useState([]);
  const [jabatans, setJabatans] = useState([]);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    (async () => {
      const params = { tahun };
      if (bulan !== "all") params.bulan = parseInt(bulan, 10);
      if (unit !== "all") params.unit = unit;
      if (jabatan !== "all") params.jabatan = jabatan;
      if (jenis !== "all") params.jenis = jenis;
      if (statusSlip !== "all") params.status = statusSlip;
      const { data } = await api.get("/reports/monthly-summary", { params });
      setData(data);
    })();
  }, [tahun, bulan, unit, jabatan, jenis, statusSlip]);

  useEffect(() => {
    (async () => {
      try {
        const [uRes, jRes, sRes] = await Promise.all([
          api.get("/master/units").catch(() => ({ data: [] })),
          api.get("/master/jabatans").catch(() => ({ data: [] })),
          api.get("/stats/dashboard").catch(() => ({ data: { unit: [], jabatan: [] } })),
        ]);
        const uSet = new Set([
          ...(uRes.data || []).map(x => x.nama).filter(Boolean),
          ...(sRes.data?.unit || []).map(x => x.name).filter(Boolean),
        ]);
        const jSet = new Set([
          ...(jRes.data || []).map(x => x.nama).filter(Boolean),
          ...(sRes.data?.jabatan || []).map(x => x.name).filter(Boolean),
        ]);
        setUnits([...uSet].sort((a, b) => a.localeCompare(b, "id")));
        setJabatans([...jSet].sort((a, b) => a.localeCompare(b, "id")));
      } catch {}
    })();
  }, []);

  const years = [tahun - 1, tahun, tahun + 1];

  const exportExcel = async (unitOverride = null) => {
    setExporting(true);
    try {
      const targetUnit = unitOverride || (unit !== "all" ? unit : null);
      const params = { tahun };
      if (bulan !== "all") params.bulan = parseInt(bulan, 10);
      if (targetUnit) params.unit = targetUnit;
      if (jabatan !== "all") params.jabatan = jabatan;
      if (jenis !== "all") params.jenis = jenis;
      if (statusSlip !== "all") params.status = statusSlip;
      const res = await api.get("/reports/monthly-summary/export", { params, responseType: "blob" });
      const blobUrl = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement("a");
      const safeUnit = targetUnit ? `_${targetUnit.replace(/[^a-zA-Z0-9_-]/g, "_")}` : "";
      const safeBulan = bulan !== "all" ? `_bln${String(bulan).padStart(2, "0")}` : "";
      link.href = blobUrl;
      link.download = `rekap_gaji_${tahun}${safeBulan}${safeUnit}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(blobUrl);
      toast.success(targetUnit ? `Rekap unit ${targetUnit} diunduh` : "Rekap gaji Excel diunduh");
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal mengunduh rekap Excel");
    } finally {
      setExporting(false);
    }
  };

  const resetFilter = () => {
    setBulan("all");
    setUnit("all");
    setJabatan("all");
    setJenis("all");
    setStatusSlip("all");
  };

  if (!data) return <div className="p-10 font-mono text-sm text-slate-500">Memuat rekap...</div>;

  const kpis = [
    { label: "Total Gaji Bersih", value: `Rp ${rupiah(data.total.bersih)}`, icon: Money, color: "text-[#047857]" },
    { label: "Total Pendapatan", value: `Rp ${rupiah(data.total.pendapatan)}`, icon: ArrowDown, color: "text-slate-700" },
    { label: "Total Potongan", value: `Rp ${rupiah(data.total.potongan)}`, icon: ArrowDown, color: "text-[#DC2626]" },
    { label: "Slip Disetujui", value: `${data.total.approved} / ${data.total.count}`, icon: CheckCircle, color: "text-[#16A34A]" },
  ];

  const filterActive = bulan !== "all" || unit !== "all" || jabatan !== "all" || jenis !== "all" || statusSlip !== "all";

  return (
    <div className="p-8 lg:p-12 max-w-[1600px]">
      <div className="flex items-start justify-between mb-8 flex-wrap gap-4">
        <div>
          <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#047857] mb-2">/ 006 — Laporan</p>
          <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight">Rekap Gaji {tahun}</h1>
          <p className="text-slate-600 mt-2">Ringkasan penggajian institusi &amp; ekspor rekap gaji per unit</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Select value={String(tahun)} onValueChange={v => setTahun(parseInt(v))}>
            <SelectTrigger className="w-28 rounded-sm h-10" data-testid="rekap-year"><SelectValue /></SelectTrigger>
            <SelectContent>{years.map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</SelectContent>
          </Select>
          <Button data-testid="export-excel-btn" onClick={() => exportExcel()} disabled={exporting} variant="outline" className="rounded-sm border-[#047857] text-[#047857] hover:bg-emerald-50 h-10">
            <FileXls size={16} weight="bold" className="mr-2" /> {exporting ? "Menyiapkan..." : unit !== "all" ? `Export Unit: ${unit}` : "Export Excel"}
          </Button>
        </div>
      </div>

      {/* Filters */}
      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-4 mb-6 flex items-end gap-3 flex-wrap">
        <div className="flex-1 min-w-36">
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1.5">Filter Bulan</p>
          <Select value={bulan} onValueChange={setBulan}>
            <SelectTrigger data-testid="filter-bulan" className="rounded-sm h-9"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Bulan</SelectItem>
              {BULAN.map((b, idx) => <SelectItem key={idx + 1} value={String(idx + 1)}>{b}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="flex-1 min-w-44">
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
        <div className="flex-1 min-w-36">
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1.5">Jenis Slip</p>
          <Select value={jenis} onValueChange={setJenis}>
            <SelectTrigger data-testid="filter-jenis" className="rounded-sm h-9"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Jenis</SelectItem>
              <SelectItem value="bulanan">Gaji Bulanan</SelectItem>
              <SelectItem value="thr">THR</SelectItem>
              <SelectItem value="bonus">Bonus / Insentif</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex-1 min-w-36">
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1.5">Status Slip</p>
          <Select value={statusSlip} onValueChange={setStatusSlip}>
            <SelectTrigger data-testid="filter-status" className="rounded-sm h-9"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Status</SelectItem>
              <SelectItem value="approved">Disetujui</SelectItem>
              <SelectItem value="draft">Draft</SelectItem>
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
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-hidden">
          <div className="p-4 border-b border-[#E4E4E7] flex items-center justify-between gap-2">
            <h3 className="font-display text-lg font-bold">Ringkasan per Unit</h3>
            <span className="text-[11px] font-mono text-slate-500">{data.per_unit.length} unit</span>
          </div>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-[#E4E4E7] bg-slate-50/80 hover:bg-slate-50/80">
                  <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Unit</TableHead>
                  <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 text-right">Slip</TableHead>
                  <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 text-right">Gaji Bersih</TableHead>
                  <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.per_unit.length === 0 ? (
                  <TableRow><TableCell colSpan={4} className="text-center py-8 text-slate-400 font-mono text-xs">Tidak ada data.</TableCell></TableRow>
                ) : data.per_unit.map(u => (
                  <TableRow key={u.unit} className="border-[#E4E4E7] hover:bg-slate-50">
                    <TableCell className="font-medium">{u.unit}</TableCell>
                    <TableCell className="text-right tabular font-mono">{u.count}</TableCell>
                    <TableCell className="text-right tabular font-mono font-semibold text-[#047857]">Rp {rupiah(u.total_bersih)}</TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={exporting}
                        onClick={() => exportExcel(u.unit)}
                        data-testid={`export-unit-${u.unit}`}
                        className="h-7 px-2 rounded-sm text-xs text-[#047857] hover:bg-emerald-50"
                        title={`Export rekap gaji unit ${u.unit}`}
                      >
                        <DownloadSimple size={13} weight="bold" className="mr-1" /> Excel
                      </Button>
                    </TableCell>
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

      {/* Rincian Pegawai per Unit */}
      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-hidden">
        <div className="p-4 border-b border-[#E4E4E7] flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h3 className="font-display text-lg font-bold">Rincian Gaji Pegawai per Unit</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {(data.detail_pegawai || []).length} baris slip{unit !== "all" ? ` · Unit ${unit}` : ""}{bulan !== "all" ? ` · ${BULAN[parseInt(bulan, 10) - 1]}` : ""}
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="border-[#E4E4E7] bg-slate-50/80 hover:bg-slate-50/80">
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Unit</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Pegawai</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Jabatan</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Periode</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 text-right">Pokok</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 text-right">Tunj. Tetap</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 text-right">Pendapatan</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 text-right">Potongan</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 text-right">Gaji Bersih</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!data.detail_pegawai?.length ? (
                <TableRow><TableCell colSpan={10} className="text-center py-8 text-slate-400 font-mono text-xs">Tidak ada rincian slip sesuai filter.</TableCell></TableRow>
              ) : data.detail_pegawai.map(r => (
                <TableRow key={r.id || `${r.pegawai_id}-${r.bulan}-${r.jenis}`} className="border-[#E4E4E7] hover:bg-slate-50">
                  <TableCell className="text-xs font-medium">{r.unit}</TableCell>
                  <TableCell>
                    <p className="font-medium text-sm">{r.nama}</p>
                    <p className="font-mono text-[11px] text-slate-500">{r.nip}</p>
                  </TableCell>
                  <TableCell className="text-xs text-slate-600">{r.jabatan}</TableCell>
                  <TableCell className="text-xs font-mono">{r.nama_bulan} {r.tahun} · {r.jenis}</TableCell>
                  <TableCell className="text-right tabular font-mono text-xs">Rp {rupiah(r.gaji_pokok)}</TableCell>
                  <TableCell className="text-right tabular font-mono text-xs">Rp {rupiah(r.tunjangan_tetap)}</TableCell>
                  <TableCell className="text-right tabular font-mono text-xs">Rp {rupiah(r.total_pendapatan)}</TableCell>
                  <TableCell className="text-right tabular font-mono text-xs text-[#DC2626]">− Rp {rupiah(r.total_potongan)}</TableCell>
                  <TableCell className="text-right tabular font-mono font-semibold text-sm text-[#047857]">Rp {rupiah(r.gaji_bersih)}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className={`rounded-sm text-[10px] font-mono uppercase ${r.status === "approved" ? "border-[#16A34A] text-[#16A34A]" : "border-slate-300 text-slate-600"}`}>
                      {r.status === "approved" ? "Disetujui" : "Draft"}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  );
}
