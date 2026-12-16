import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Plus, Eye, PencilSimple, Trash, MagnifyingGlass, CheckCircle, CalendarBlank, EnvelopeSimple, ArrowCounterClockwise, Receipt, PlusCircle, MinusCircle, FileXls, X, Table as TableIcon } from "@phosphor-icons/react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import BulkGajiDialog from "@/components/BulkGajiDialog";
import BulkBonusDialog from "@/components/BulkBonusDialog";
import GajiPresetManager from "@/components/GajiPresetManager";
import GajiBatchGrid from "@/components/GajiBatchGrid";
import { Checkbox } from "@/components/ui/checkbox";

const BULAN = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];
const rupiah = (n) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(n || 0);

function PayrollPeriodBar({ readOnly = false }) {
  const now = new Date();
  const [bulan, setBulan] = useState(now.getMonth() + 1);
  const [tahun, setTahun] = useState(now.getFullYear());
  const [per, setPer] = useState(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ tanggal_mulai: "", tanggal_selesai: "", catatan: "" });
  const [saving, setSaving] = useState(false);

  const loadPeriode = async (b = bulan, t = tahun) => {
    try {
      const { data } = await api.get("/gaji/periode", { params: { bulan: b, tahun: t } });
      setPer(data);
      setForm({
        tanggal_mulai: data.tanggal_mulai || "",
        tanggal_selesai: data.tanggal_selesai || "",
        catatan: data.catatan || "",
      });
    } catch { setPer(null); }
  };

  useEffect(() => { loadPeriode(bulan, tahun); }, [bulan, tahun]);

  const save = async () => {
    if (!form.tanggal_mulai || !form.tanggal_selesai) return toast.error("Tanggal mulai & akhir wajib diisi");
    setSaving(true);
    try {
      const { data } = await api.put("/gaji/periode", { bulan, tahun, ...form });
      setPer(data);
      setEditing(false);
      toast.success(`Periode gaji ${BULAN[bulan - 1]} ${tahun} disimpan (${data.tanggal_mulai} s/d ${data.tanggal_selesai})`);
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal menyimpan periode");
    } finally { setSaving(false); }
  };

  const resetDefault = async () => {
    setSaving(true);
    try {
      const { data } = await api.delete("/gaji/periode", { params: { bulan, tahun } });
      setPer(data);
      setForm({ tanggal_mulai: data.tanggal_mulai, tanggal_selesai: data.tanggal_selesai, catatan: "" });
      setEditing(false);
      toast.success(`Periode ${BULAN[bulan - 1]} ${tahun} dikembalikan ke default`);
    } catch { toast.error("Gagal mereset periode"); }
    finally { setSaving(false); }
  };

  return (
    <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-4 mb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <CalendarBlank size={18} weight="bold" className="text-[#047857]" />
          <span className="text-xs font-mono uppercase tracking-wider text-slate-600">Periode Hitung Gaji:</span>
          <Select value={String(bulan)} onValueChange={(v) => setBulan(parseInt(v))}>
            <SelectTrigger className="w-36 h-8 rounded-sm text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>{BULAN.map((b, i) => <SelectItem key={i} value={String(i + 1)}>{b}</SelectItem>)}</SelectContent>
          </Select>
          <Input type="number" value={tahun} onChange={(e) => setTahun(parseInt(e.target.value) || tahun)} className="w-20 h-8 rounded-sm font-mono text-xs" />
          {per && (
            <div className="flex items-center gap-2 text-xs">
              <span className="font-mono font-semibold text-slate-900 bg-slate-100 px-2.5 py-1 rounded-sm">
                {per.tanggal_mulai} s/d {per.tanggal_selesai}
              </span>
              <Badge variant="outline" className={`rounded-sm text-[10px] font-mono ${per.is_custom ? "border-amber-300 bg-amber-50 text-amber-800" : "border-emerald-200 bg-emerald-50 text-[#047857]"}`}>
                {per.is_custom ? (per.catatan || "Kustom") : "Default"}
              </Badge>
            </div>
          )}
        </div>
        {!readOnly && (
          <div className="flex items-center gap-2">
            {per?.is_custom && (
              <Button size="sm" variant="ghost" onClick={resetDefault} disabled={saving} className="h-8 text-xs rounded-sm text-slate-500">
                <ArrowCounterClockwise size={13} className="mr-1" /> Reset Default
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => setEditing(!editing)} className="h-8 text-xs rounded-sm">
              {editing ? "Tutup" : "Atur Periode Kustom (mis. Idul Fitri)"}
            </Button>
          </div>
        )}
      </div>

      {!readOnly && editing && (
        <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <span className="text-[10px] font-mono uppercase text-slate-500 block mb-1">Tanggal Mulai Hitung</span>
            <Input type="date" value={form.tanggal_mulai} onChange={(e) => setForm({ ...form, tanggal_mulai: e.target.value })} className="h-9 rounded-sm font-mono text-xs" />
          </div>
          <div>
            <span className="text-[10px] font-mono uppercase text-slate-500 block mb-1">Tanggal Akhir Hitung</span>
            <Input type="date" value={form.tanggal_selesai} onChange={(e) => setForm({ ...form, tanggal_selesai: e.target.value })} className="h-9 rounded-sm font-mono text-xs" />
          </div>
          <div>
            <span className="text-[10px] font-mono uppercase text-slate-500 block mb-1">Keterangan (Opsional)</span>
            <Input value={form.catatan} onChange={(e) => setForm({ ...form, catatan: e.target.value })} placeholder="Mis. Cutoff Awal Idul Fitri" className="h-9 rounded-sm text-xs" />
          </div>
          <Button size="sm" onClick={save} disabled={saving} className="h-9 rounded-sm bg-[#047857] hover:bg-[#065F46] text-white">
            {saving ? "Menyimpan..." : "Simpan Periode Bulan Ini"}
          </Button>
        </div>
      )}
    </Card>
  );
}

export default function GajiList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const isFinance = ["keuangan", "kabid_sdm"].includes(user?.role);
  const isFinanceView = ["keuangan", "kabid_keuangan", "kabid_sdm", "viewer"].includes(user?.role);
  const isPegawai = user?.role === "pegawai";
  const canApprove = user?.role === "kabid_sdm";
  const isOwnView = !isFinanceView;
  const [items, setItems] = useState([]);
  const [masterUnits, setMasterUnits] = useState([]);
  const [q, setQ] = useState("");
  const [tahun, setTahun] = useState("all");
  const [bulanFilter, setBulanFilter] = useState("all");
  const [unitFilter, setUnitFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [jenis, setJenis] = useState("all");
  const [toDelete, setToDelete] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [approving, setApproving] = useState(false);
  const [sendingBulkEmail, setSendingBulkEmail] = useState(false);
  const [exportingRekap, setExportingRekap] = useState(false);
  const [activeTab, setActiveTab] = useState("slips");

  const load = async () => {
    const params = {};
    if (tahun !== "all") params.tahun = parseInt(tahun);
    if (jenis !== "all") params.jenis = jenis;
    const { data } = await api.get("/gaji", { params });
    setItems(data);
  };
  useEffect(() => { load(); }, [tahun, jenis]);

  useEffect(() => {
    if (!isFinanceView) return;
    api.get("/master/units")
      .then(({ data }) => setMasterUnits((data || []).map(u => u.nama).filter(Boolean)))
      .catch(() => {});
  }, [isFinanceView]);

  const unitOptions = useMemo(() => {
    const set = new Set([
      ...masterUnits,
      ...items.map(g => g.pegawai?.unit).filter(Boolean),
    ]);
    return [...set].sort((a, b) => a.localeCompare(b, "id"));
  }, [masterUnits, items]);

  const filtered = useMemo(() => {
    const s = q.toLowerCase().trim();
    return items.filter(g => {
      if (unitFilter !== "all" && (g.pegawai?.unit || "") !== unitFilter) return false;
      if (bulanFilter !== "all" && Number(g.bulan) !== parseInt(bulanFilter, 10)) return false;
      if (statusFilter !== "all" && (g.status || "draft") !== statusFilter) return false;
      if (!s) return true;
      return (
        g.pegawai?.nama?.toLowerCase().includes(s) ||
        g.pegawai?.nip?.toLowerCase().includes(s) ||
        g.pegawai?.unit?.toLowerCase().includes(s)
      );
    });
  }, [items, q, unitFilter, bulanFilter, statusFilter]);

  const hasFilter = q.trim() !== "" || unitFilter !== "all" || bulanFilter !== "all" || statusFilter !== "all" || jenis !== "all" || tahun !== "all";
  const resetFilters = () => {
    setQ("");
    setUnitFilter("all");
    setBulanFilter("all");
    setStatusFilter("all");
    setJenis("all");
    setTahun("all");
  };

  const exportRekapUnit = async () => {
    setExportingRekap(true);
    try {
      const targetYear = tahun !== "all" ? parseInt(tahun, 10) : new Date().getFullYear();
      const params = { tahun: targetYear };
      if (bulanFilter !== "all") params.bulan = parseInt(bulanFilter, 10);
      if (unitFilter !== "all") params.unit = unitFilter;
      if (jenis !== "all") params.jenis = jenis;
      if (statusFilter !== "all") params.status = statusFilter;
      const res = await api.get("/reports/monthly-summary/export", { params, responseType: "blob" });
      const blobUrl = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement("a");
      const safeUnit = unitFilter !== "all" ? `_${unitFilter.replace(/[^a-zA-Z0-9_-]/g, "_")}` : "";
      link.href = blobUrl;
      link.download = `rekap_gaji_${targetYear}${safeUnit}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(blobUrl);
      toast.success(unitFilter !== "all" ? `Rekap gaji unit ${unitFilter} diunduh` : "Rekap gaji Excel diunduh");
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal mengunduh rekap gaji");
    } finally {
      setExportingRekap(false);
    }
  };

  const years = useMemo(() => Array.from(new Set(items.map(i => i.tahun))).sort((a,b) => b - a), [items]);

  const doDelete = async () => {
    try {
      await api.delete(`/gaji/${toDelete.id}`);
      toast.success("Slip gaji dihapus");
      setToDelete(null); load();
    } catch { toast.error("Gagal menghapus"); }
  };

  const toggleSelect = (id) => {
    setSelected(s => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  };
  const toggleAll = () => {
    const draftIds = filtered.filter(g => g.status === "draft").map(g => g.id);
    const allSelected = draftIds.length > 0 && draftIds.every(id => selected.has(id));
    setSelected(allSelected ? new Set() : new Set(draftIds));
  };
  const bulkApprove = async () => {
    if (selected.size === 0) return;
    setApproving(true);
    try {
      const { data } = await api.post("/gaji/bulk-approve", { ids: Array.from(selected) });
      toast.success(`${data.approved} slip disetujui. Email dikirim ke pegawai.`);
      setSelected(new Set());
      load();
    } catch (e) { toast.error(e.response?.data?.detail || "Gagal bulk approve"); }
    finally { setApproving(false); }
  };

  const sendBulkEmail = async () => {
    setSendingBulkEmail(true);
    try {
      const payload = {};
      if (tahun !== "all") payload.tahun = parseInt(tahun);
      if (jenis !== "all") payload.jenis = jenis;
      const { data } = await api.post("/gaji/send-bulk-email", payload);
      toast.success(`${data.queued} email slip disiapkan untuk dikirim${data.no_email ? ` (${data.no_email} tanpa email)` : ""}`);
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal mengirim email massal");
    } finally { setSendingBulkEmail(false); }
  };

  const slipsContent = (
    <>
      {(isFinanceView || canApprove) && <PayrollPeriodBar readOnly={!isFinance && !canApprove} />}

      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-hidden">
        {canApprove && selected.size > 0 && (
          <div className="bg-[#047857] text-white p-3 flex items-center justify-between" data-testid="bulk-action-bar">
            <p className="text-sm font-mono">
              <span className="font-bold tabular">{selected.size}</span> slip dipilih
            </p>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())} className="rounded-sm h-8 text-xs text-white hover:bg-white/20">Batal</Button>
              <Button size="sm" onClick={bulkApprove} disabled={approving} className="rounded-sm h-8 text-xs bg-[#16A34A] hover:bg-[#15803d] text-white" data-testid="bulk-approve-btn">
                <CheckCircle size={14} weight="bold" className="mr-1.5" />
                {approving ? "Memproses..." : `Setujui ${selected.size} Slip`}
              </Button>
            </div>
          </div>
        )}
        <div className="p-4 border-b border-[#E4E4E7] flex items-center gap-2.5 flex-wrap">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <MagnifyingGlass size={16} weight="bold" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input data-testid="search-gaji" placeholder="Cari nama, NIP, atau unit..." value={q} onChange={e => setQ(e.target.value)} className="pl-9 rounded-sm border-slate-200" />
          </div>
          {!isOwnView && (
            <Select value={unitFilter} onValueChange={setUnitFilter}>
              <SelectTrigger className="w-44 rounded-sm" data-testid="filter-unit-gaji"><SelectValue placeholder="Semua Unit" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Unit</SelectItem>
                {unitOptions.map(u => <SelectItem key={u} value={u}>{u}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          <Select value={bulanFilter} onValueChange={setBulanFilter}>
            <SelectTrigger className="w-36 rounded-sm" data-testid="filter-bulan-gaji"><SelectValue placeholder="Semua Bulan" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Bulan</SelectItem>
              {BULAN.map((b, idx) => <SelectItem key={idx + 1} value={String(idx + 1)}>{b}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={jenis} onValueChange={setJenis}>
            <SelectTrigger className="w-40 rounded-sm" data-testid="filter-jenis-gaji"><SelectValue placeholder="Semua Jenis" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Jenis Slip</SelectItem>
              <SelectItem value="bulanan">Gaji Bulanan</SelectItem>
              <SelectItem value="thr">THR</SelectItem>
              <SelectItem value="bonus">Bonus / Insentif</SelectItem>
            </SelectContent>
          </Select>
          <Select value={tahun} onValueChange={setTahun}>
            <SelectTrigger className="w-36 rounded-sm" data-testid="filter-tahun-gaji"><SelectValue placeholder="Semua Tahun" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Tahun</SelectItem>
              {years.map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-36 rounded-sm" data-testid="filter-status-gaji"><SelectValue placeholder="Semua Status" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Status</SelectItem>
              <SelectItem value="approved">Disetujui</SelectItem>
              <SelectItem value="draft">Draft</SelectItem>
            </SelectContent>
          </Select>
          {hasFilter && (
            <Button variant="ghost" size="sm" onClick={resetFilters} className="rounded-sm h-9 text-xs text-slate-600" data-testid="reset-gaji-filters">
              <X size={13} weight="bold" className="mr-1" /> Reset
            </Button>
          )}
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="border-[#E4E4E7] bg-slate-50/80 hover:bg-slate-50/80">
                {canApprove && (
                  <TableHead className="w-10">
                    <Checkbox
                      data-testid="select-all-chk"
                      checked={filtered.filter(g => g.status === "draft").length > 0 && filtered.filter(g => g.status === "draft").every(g => selected.has(g.id))}
                      onCheckedChange={toggleAll}
                      className="rounded-sm"
                    />
                  </TableHead>
                )}
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Periode</TableHead>
                {!isPegawai && <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Pegawai</TableHead>}
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 text-right">Pendapatan</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 text-right">Potongan</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 text-right">Gaji Bersih</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Status</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <TableRow><TableCell colSpan={(canApprove ? 8 : 7) - (isPegawai ? 1 : 0)} className="text-center py-16 text-slate-500 font-mono text-xs">Belum ada slip gaji.</TableCell></TableRow>
              ) : filtered.map(g => (
                <TableRow key={g.id} className="border-[#E4E4E7] hover:bg-slate-50" data-testid={`gaji-row-${g.id}`}>
                  {canApprove && (
                    <TableCell>
                      {g.status === "draft" && (
                        <Checkbox
                          data-testid={`select-${g.id}`}
                          checked={selected.has(g.id)}
                          onCheckedChange={() => toggleSelect(g.id)}
                          className="rounded-sm"
                        />
                      )}
                    </TableCell>
                  )}
                  <TableCell>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="font-medium">{BULAN[g.bulan - 1]} <span className="tabular font-mono">{g.tahun}</span></p>
                      {g.jenis === "thr" && (
                        <span className="px-1.5 py-0.5 text-[9px] font-mono uppercase rounded-sm bg-amber-100 text-amber-800 border border-amber-200">
                          THR
                        </span>
                      )}
                      {g.jenis === "bonus" && (
                        <span className="px-1.5 py-0.5 text-[9px] font-mono uppercase rounded-sm bg-sky-100 text-sky-800 border border-sky-200">
                          Bonus
                        </span>
                      )}
                    </div>
                    {g.judul_khusus && <p className="text-[11px] text-slate-600">{g.judul_khusus}</p>}
                    {g.periode_awal && g.periode_akhir && (
                      <p className="text-[10px] font-mono text-slate-400">{g.periode_awal} s/d {g.periode_akhir}</p>
                    )}
                  </TableCell>
                  {!isPegawai && (
                    <TableCell>
                      <p className="font-medium">{g.pegawai?.nama || "-"}</p>
                      <p className="text-xs font-mono text-slate-500">{g.pegawai?.nip}</p>
                    </TableCell>
                  )}
                  <TableCell className="text-right tabular text-sm">{rupiah(g.total_pendapatan)}</TableCell>
                  <TableCell className="text-right tabular text-sm text-[#DC2626]">−{rupiah(g.total_potongan)}</TableCell>
                  <TableCell className="text-right tabular text-sm font-semibold text-[#047857]">{rupiah(g.gaji_bersih)}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className={`rounded-sm text-[9px] font-mono uppercase tracking-wider ${
                      g.status === "approved"
                        ? "border-[#16A34A] text-[#16A34A] bg-green-50"
                        : "border-[#D97706] text-[#D97706] bg-amber-50"
                    }`}>
                      {g.status === "approved" ? "✓ Disetujui" : "⏳ Draft"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button size="sm" variant="ghost" onClick={() => navigate(`/gaji/${g.id}`)} className="h-8 w-8 p-0 rounded-sm" data-testid={`view-gaji-${g.id}`}>
                        <Eye size={15} weight="bold" />
                      </Button>
                      {isFinance && (
                        <>
                          <Button size="sm" variant="ghost" onClick={() => navigate(`/gaji/${g.id}/edit`)} className="h-8 w-8 p-0 rounded-sm">
                            <PencilSimple size={15} weight="bold" />
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setToDelete(g)} className="h-8 w-8 p-0 rounded-sm text-[#DC2626] hover:bg-red-50">
                            <Trash size={15} weight="bold" />
                          </Button>
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>
    </>
  );

  return (
    <div className="p-8 lg:p-12 max-w-[1600px]">
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#047857] mb-2">
            / 004 — {isOwnView ? "Slip Gaji Saya" : "Manajemen"}
          </p>
          <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight">
            {isOwnView ? "Slip Gaji Saya" : "Data Gaji & Bonus Pegawai"}
          </h1>
          <p className="text-slate-600 mt-2 tabular"><span className="font-mono text-sm">{filtered.length}</span> slip</p>
        </div>
        {(isFinance || isFinanceView) && activeTab === "slips" && (
          <div className="flex items-center gap-2 flex-wrap">
            {isFinanceView && (
              <Button variant="outline" onClick={exportRekapUnit} disabled={exportingRekap} className="rounded-sm border-[#047857] text-[#047857] hover:bg-emerald-50 h-10" data-testid="export-rekap-unit-btn">
                <FileXls size={16} weight="bold" className="mr-2" />
                {exportingRekap ? "Mengunduh..." : unitFilter !== "all" ? `Export Rekap: ${unitFilter}` : "Export Rekap Unit"}
              </Button>
            )}
            {isFinance && (
              <>
                <Button variant="outline" onClick={sendBulkEmail} disabled={sendingBulkEmail} className="rounded-sm border-slate-200 h-10" data-testid="bulk-email-gaji-btn">
                  <EnvelopeSimple size={16} weight="bold" className="mr-2 text-[#047857]" />
                  {sendingBulkEmail ? "Mengirim..." : "Kirim Email Approved"}
                </Button>
                <BulkBonusDialog onDone={load} />
                <BulkGajiDialog onDone={load} />
                <Button
                  variant="outline"
                  onClick={() => setActiveTab("batch-excel")}
                  data-testid="open-excel-gaji-btn"
                  className="rounded-sm border-[#047857] text-[#047857] hover:bg-emerald-50 h-10"
                >
                  <TableIcon size={16} weight="bold" className="mr-2" /> Edit Tabel (Excel)
                </Button>
                <Button data-testid="add-gaji-btn" onClick={() => navigate("/gaji/baru")} className="rounded-sm bg-[#047857] hover:bg-[#065F46] h-10">
                  <Plus size={16} weight="bold" className="mr-2" /> Input Gaji / Bonus
                </Button>
              </>
            )}
          </div>
        )}
      </div>

      {(isFinanceView || canApprove) ? (
        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <TabsList className="w-full justify-start bg-transparent border-b border-[#E4E4E7] rounded-none h-auto p-0 gap-0 overflow-x-auto mb-6">
            <TabsTrigger
              value="slips"
              data-testid="tab-gaji-slips"
              className="rounded-none border-b-2 border-transparent data-[state=active]:border-[#047857] data-[state=active]:text-[#047857] data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4 py-3 text-sm font-medium whitespace-nowrap"
            >
              <Receipt size={16} weight="bold" className="mr-2" /> Daftar Slip Gaji
            </TabsTrigger>
            {isFinanceView && (
              <TabsTrigger
                value="batch-excel"
                data-testid="tab-gaji-batch-excel"
                className="rounded-none border-b-2 border-transparent data-[state=active]:border-[#047857] data-[state=active]:text-[#047857] data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4 py-3 text-sm font-medium whitespace-nowrap"
              >
                <TableIcon size={16} weight="bold" className="mr-2" /> {isFinance ? "Input / Edit Tabel (Excel)" : "Tabel Gaji (Excel)"}
              </TabsTrigger>
            )}
            <TabsTrigger
              value="preset-insentif"
              data-testid="tab-gaji-preset-insentif"
              className="rounded-none border-b-2 border-transparent data-[state=active]:border-[#047857] data-[state=active]:text-[#047857] data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4 py-3 text-sm font-medium whitespace-nowrap"
            >
              <PlusCircle size={16} weight="bold" className="mr-2" /> Preset Gaji Tidak Tetap (Insentif)
            </TabsTrigger>
            <TabsTrigger
              value="preset-potongan"
              data-testid="tab-gaji-preset-potongan"
              className="rounded-none border-b-2 border-transparent data-[state=active]:border-[#047857] data-[state=active]:text-[#047857] data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4 py-3 text-sm font-medium whitespace-nowrap"
            >
              <MinusCircle size={16} weight="bold" className="mr-2" /> Preset Potongan
            </TabsTrigger>
          </TabsList>
          <TabsContent value="slips">{slipsContent}</TabsContent>
          {isFinanceView && (
            <TabsContent value="batch-excel">
              <GajiBatchGrid onSaved={load} />
            </TabsContent>
          )}
          <TabsContent value="preset-insentif"><GajiPresetManager kind="insentif" /></TabsContent>
          <TabsContent value="preset-potongan"><GajiPresetManager kind="potongan" /></TabsContent>
        </Tabs>
      ) : (
        slipsContent
      )}

      <AlertDialog open={!!toDelete} onOpenChange={o => !o && setToDelete(null)}>
        <AlertDialogContent className="rounded-sm">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display">Hapus slip gaji?</AlertDialogTitle>
            <AlertDialogDescription>Slip gaji {toDelete && `${BULAN[toDelete.bulan-1]} ${toDelete.tahun}`} akan dihapus permanen.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-sm">Batal</AlertDialogCancel>
            <AlertDialogAction onClick={doDelete} className="rounded-sm bg-[#DC2626] hover:bg-[#b91c1c]">Hapus</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
