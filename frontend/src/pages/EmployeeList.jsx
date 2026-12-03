import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, BACKEND_URL } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow
} from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle
} from "@/components/ui/alert-dialog";
import { Plus, MagnifyingGlass, DownloadSimple, PencilSimple, Trash, Eye, FileCsv, FileXls, Funnel, X, ArrowsDownUp, SortAscending, SortDescending } from "@phosphor-icons/react";
import { toast } from "sonner";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";
import ImportCsvDialog from "@/components/ImportCsvDialog";
import { masaKerja, masaKerjaYears, usiaTahunBulan } from "@/lib/date";

export default function EmployeeList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [masters, setMasters] = useState({ units: [], jabatans: [] });
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [unitFilter, setUnitFilter] = useState("all");
  const [statusKepegawaianFilter, setStatusKepegawaianFilter] = useState("all");
  const [jabatanFilter, setJabatanFilter] = useState("all");
  const [sortBy, setSortBy] = useState("nama");
  const [sortDir, setSortDir] = useState("asc");
  const [loading, setLoading] = useState(true);
  const [toDelete, setToDelete] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [bulkStatus, setBulkStatus] = useState("PTY");
  const [applying, setApplying] = useState(false);

  const load = async () => {
    try {
      const [empRes, unitRes, jabRes] = await Promise.all([
        api.get("/employees"),
        api.get("/master/units").catch(() => ({ data: [] })),
        api.get("/master/jabatans").catch(() => ({ data: [] })),
      ]);
      setItems(empRes.data || []);
      setMasters({ units: unitRes.data || [], jabatans: jabRes.data || [] });
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const unitOptions = useMemo(() => {
    const vals = new Set([
      ...masters.units.map(u => u.nama).filter(Boolean),
      ...items.map(e => e.unit).filter(Boolean),
    ]);
    return [...vals].sort((a, b) => a.localeCompare(b, "id"));
  }, [masters.units, items]);

  const jabatanOptions = useMemo(() => {
    const vals = new Set([
      ...masters.jabatans.map(j => j.nama).filter(Boolean),
      ...items.map(e => e.jabatan).filter(Boolean),
    ]);
    return [...vals].sort((a, b) => a.localeCompare(b, "id"));
  }, [masters.jabatans, items]);

  const statusKepegawaianOptions = useMemo(() => {
    const vals = new Set([
      "PTY", "PTTY", "PKWT", "CAPEG", "Freelance",
      ...items.map(e => e.status_kepegawaian).filter(Boolean),
    ]);
    return [...vals];
  }, [items]);

  const baseFiltered = useMemo(() => {
    let list = items;
    if (unitFilter !== "all") {
      list = list.filter(e => (e.unit || "") === unitFilter);
    }
    if (statusKepegawaianFilter !== "all") {
      list = list.filter(e => (e.status_kepegawaian || "") === statusKepegawaianFilter);
    }
    if (jabatanFilter !== "all") {
      list = list.filter(e => (e.jabatan || "") === jabatanFilter);
    }
    const s = q.toLowerCase().trim();
    if (!s) return list;
    return list.filter(e =>
      e.nama?.toLowerCase().includes(s) ||
      e.nip?.toLowerCase().includes(s) ||
      e.jabatan?.toLowerCase().includes(s) ||
      e.unit?.toLowerCase().includes(s) ||
      e.status_kepegawaian?.toLowerCase().includes(s) ||
      e.alasan_resign?.toLowerCase().includes(s)
    );
  }, [items, q, unitFilter, statusKepegawaianFilter, jabatanFilter]);

  const handleSortChange = (val) => {
    setSortBy(val);
    setSortDir(val === "nama" ? "asc" : "desc");
  };

  const filtered = useMemo(() => {
    const byStatus =
      statusFilter === "aktif"
        ? baseFiltered.filter(e => e.status_aktif !== "resign")
        : statusFilter === "resign"
        ? baseFiltered.filter(e => e.status_aktif === "resign")
        : [...baseFiltered];

    const mult = sortDir === "asc" ? 1 : -1;
    const metricOf = (e) => {
      if (sortBy === "masa_kerja") {
        const y = e.tanggal_masuk ? masaKerjaYears(e.tanggal_masuk) : null;
        return e.tanggal_masuk ? y : null;
      }
      if (sortBy === "usia") {
        const u = usiaTahunBulan(e.tanggal_lahir);
        return u ? u.yearsFloat : null;
      }
      if (sortBy === "nilai_kinerja") {
        return e.nilai_kinerja != null ? Number(e.nilai_kinerja) : null;
      }
      return e.nama || "";
    };

    return [...byStatus].sort((a, b) => {
      if (sortBy === "nama") {
        return (a.nama || "").localeCompare(b.nama || "", "id") * mult;
      }
      const va = metricOf(a);
      const vb = metricOf(b);
      if (va == null && vb == null) return (a.nama || "").localeCompare(b.nama || "", "id");
      if (va == null) return 1;
      if (vb == null) return -1;
      if (va !== vb) return (va - vb) * mult;
      return (a.nama || "").localeCompare(b.nama || "", "id");
    });
  }, [baseFiltered, statusFilter, sortBy, sortDir]);

  const hasActiveFilter = q.trim() !== "" || statusFilter !== "all" || unitFilter !== "all" || statusKepegawaianFilter !== "all" || jabatanFilter !== "all" || sortBy !== "nama";
  const resetFilters = () => {
    setQ("");
    setStatusFilter("all");
    setUnitFilter("all");
    setStatusKepegawaianFilter("all");
    setJabatanFilter("all");
    setSortBy("nama");
    setSortDir("asc");
  };

  const doDelete = async () => {
    if (!toDelete) return;
    try {
      await api.delete(`/employees/${toDelete.id}`);
      toast.success("Pegawai dihapus");
      setToDelete(null);
      load();
    } catch { toast.error("Gagal menghapus"); }
  };

  const exportFile = async (fmt) => {
    try {
      const params = {};
      if (statusFilter !== "all") params.status_aktif = statusFilter;
      if (unitFilter !== "all") params.unit = unitFilter;
      if (statusKepegawaianFilter !== "all") params.status_kepegawaian = statusKepegawaianFilter;
      if (jabatanFilter !== "all") params.jabatan = jabatanFilter;
      if (q.trim()) params.q = q.trim();
      const res = await api.get(`/employees/export/${fmt}`, { params, responseType: "blob" });
      const blobUrl = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = `data_pegawai.${fmt}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(blobUrl);
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal mengunduh file export");
    }
  };

  const isUnitScoped = user?.employee_scope === "unit" && Boolean(user?.unit);
  const canEditEmployees = ["admin", "kabid_sdm"].includes(user?.role) || Boolean(user?.can_edit_employees);
  const canDelete = ["admin", "kabid_sdm"].includes(user?.role);

  const toggle = (id) => setSelected(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const allFilteredSelected = filtered.length > 0 && filtered.every(e => selected.has(e.id));
  const toggleAll = () => setSelected(s => {
    const n = new Set(s);
    if (allFilteredSelected) filtered.forEach(e => n.delete(e.id));
    else filtered.forEach(e => n.add(e.id));
    return n;
  });
  const applyBulk = async () => {
    setApplying(true);
    try {
      const { data } = await api.post("/employees/bulk-status", { ids: [...selected], status_kepegawaian: bulkStatus });
      toast.success(`${data.updated} pegawai diubah ke ${data.status_kepegawaian}`);
      setSelected(new Set());
      load();
    } catch (e) { toast.error(e.response?.data?.detail || "Gagal mengubah status"); }
    finally { setApplying(false); }
  };

  return (
    <div className="p-8 lg:p-12 max-w-[1600px]">
      <div className="flex items-start justify-between mb-8 flex-wrap gap-4">
        <div>
          <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#047857] mb-2">/ 002 — Direktori</p>
          <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight">Data Pegawai</h1>
          <p className="text-slate-600 mt-2 tabular flex items-center gap-2 flex-wrap">
            <span><span className="font-mono text-sm">{filtered.length}</span> dari <span className="font-mono text-sm">{items.length}</span> pegawai</span>
            {isUnitScoped && (
              <Badge variant="outline" className="rounded-sm border-[#047857] text-[#047857] bg-emerald-50/70 font-mono text-[10px] uppercase">
                Unit: {user.unit}{!canEditEmployees ? " · Hanya Lihat" : ""}
              </Badge>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button data-testid="export-btn" variant="outline" className="rounded-sm border-slate-200 h-10">
                <DownloadSimple size={16} weight="bold" className="mr-2" /> Export
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="rounded-sm">
              <DropdownMenuItem data-testid="export-csv" onClick={() => exportFile("csv")}>
                <FileCsv size={16} weight="bold" className="mr-2" /> CSV
              </DropdownMenuItem>
              <DropdownMenuItem data-testid="export-xlsx" onClick={() => exportFile("xlsx")}>
                <FileXls size={16} weight="bold" className="mr-2" /> Excel
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {canEditEmployees && <ImportCsvDialog onDone={load} />}
          {canEditEmployees && (
            <Button data-testid="add-employee-btn" onClick={() => navigate("/pegawai/baru")} className="rounded-sm bg-[#047857] hover:bg-[#065F46] h-10">
              <Plus size={16} weight="bold" className="mr-2" /> Tambah Pegawai
            </Button>
          )}
        </div>
      </div>

      {canEditEmployees && selected.size > 0 && (
        <div data-testid="bulk-status-bar" className="flex flex-wrap items-center gap-3 mb-4 p-3 rounded-sm bg-[#047857] text-white">
          <span className="text-sm font-medium" data-testid="bulk-selected-count">{selected.size} pegawai dipilih</span>
          <span className="text-xs text-emerald-100">Ubah status kepegawaian ke:</span>
          <Select value={bulkStatus} onValueChange={setBulkStatus}>
            <SelectTrigger data-testid="bulk-status-select" className="rounded-sm h-9 w-40 bg-white text-slate-900"><SelectValue /></SelectTrigger>
            <SelectContent>
              {[["PTY", "PTY"], ["PTTY", "PTTY"], ["PKWT", "PKWT"], ["CAPEG", "CAPEG"], ["Freelance", "Freelance"]].map(([v, l]) => (
                <SelectItem key={v} value={v}>{l}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button data-testid="bulk-status-apply" onClick={applyBulk} disabled={applying} className="rounded-sm h-9 bg-white text-[#047857] hover:bg-slate-100">
            {applying ? "Menerapkan..." : "Terapkan"}
          </Button>
          <Button variant="ghost" onClick={() => setSelected(new Set())} className="rounded-sm h-9 text-white hover:bg-white/10">Batal</Button>
        </div>
      )}

      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-hidden">
        <div className="p-4 border-b border-[#E4E4E7] flex flex-col gap-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative max-w-md w-full">
              <MagnifyingGlass size={16} weight="bold" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <Input
                data-testid="search-input"
                placeholder="Cari nama, NIP, jabatan, unit, atau alasan..."
                value={q}
                onChange={(e) => setQ(e.target.value)}
                className="pl-9 rounded-sm border-slate-200"
              />
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <Button
                variant={statusFilter === "all" ? "default" : "outline"}
                size="sm"
                onClick={() => setStatusFilter("all")}
                className={`rounded-sm h-8 text-xs font-mono uppercase ${statusFilter === "all" ? "bg-[#047857] hover:bg-[#065F46] text-white" : ""}`}
              >
                Semua ({baseFiltered.length})
              </Button>
              <Button
                variant={statusFilter === "aktif" ? "default" : "outline"}
                size="sm"
                onClick={() => setStatusFilter("aktif")}
                className={`rounded-sm h-8 text-xs font-mono uppercase ${statusFilter === "aktif" ? "bg-[#047857] hover:bg-[#065F46] text-white" : ""}`}
              >
                Aktif ({baseFiltered.filter(e => e.status_aktif !== "resign").length})
              </Button>
              <Button
                variant={statusFilter === "resign" ? "default" : "outline"}
                size="sm"
                onClick={() => setStatusFilter("resign")}
                className={`rounded-sm h-8 text-xs font-mono uppercase ${statusFilter === "resign" ? "bg-amber-600 hover:bg-amber-700 text-white" : "border-amber-200 text-amber-800 hover:bg-amber-50"}`}
              >
                Resign ({baseFiltered.filter(e => e.status_aktif === "resign").length})
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-mono tracking-[0.15em] uppercase text-slate-500 mr-1">
              <Funnel size={13} weight="bold" /> Filter:
            </span>
            <Select value={isUnitScoped ? user.unit : unitFilter} onValueChange={setUnitFilter} disabled={isUnitScoped}>
              <SelectTrigger data-testid="filter-unit" className="rounded-sm h-9 w-full sm:w-52 text-xs border-slate-200">
                <SelectValue placeholder="Semua Unit Kerja" />
              </SelectTrigger>
              <SelectContent>
                {!isUnitScoped && <SelectItem value="all">Semua Unit Kerja</SelectItem>}
                {isUnitScoped && !unitOptions.includes(user.unit) && (
                  <SelectItem value={user.unit}>{user.unit}</SelectItem>
                )}
                {unitOptions.map(u => (
                  <SelectItem key={u} value={u}>{u}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={statusKepegawaianFilter} onValueChange={setStatusKepegawaianFilter}>
              <SelectTrigger data-testid="filter-status-kepegawaian" className="rounded-sm h-9 w-full sm:w-52 text-xs border-slate-200">
                <SelectValue placeholder="Semua Status Kepegawaian" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Status Kepegawaian</SelectItem>
                {statusKepegawaianOptions.map(s => (
                  <SelectItem key={s} value={s}>{s}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={jabatanFilter} onValueChange={setJabatanFilter}>
              <SelectTrigger data-testid="filter-jabatan" className="rounded-sm h-9 w-full sm:w-56 text-xs border-slate-200">
                <SelectValue placeholder="Semua Jabatan" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Jabatan</SelectItem>
                {jabatanOptions.map(j => (
                  <SelectItem key={j} value={j}>{j}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[10px] font-mono tracking-[0.15em] uppercase text-slate-500 ml-1">
                <ArrowsDownUp size={13} weight="bold" /> Urut:
              </span>
              <Select value={sortBy} onValueChange={handleSortChange}>
                <SelectTrigger data-testid="sort-by" className="rounded-sm h-9 w-44 text-xs border-slate-200">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="nama">Nama Pegawai</SelectItem>
                  <SelectItem value="masa_kerja">Masa Kerja</SelectItem>
                  <SelectItem value="usia">Usia</SelectItem>
                  <SelectItem value="nilai_kinerja">Nilai Kinerja</SelectItem>
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="sort-dir-btn"
                onClick={() => setSortDir(d => d === "asc" ? "desc" : "asc")}
                className="rounded-sm h-9 px-2.5 text-xs border-slate-200 font-mono"
                title={sortDir === "desc" ? "Menurun (Tertinggi / Tertua / Terlama)" : "Menaik (Terendah / Termuda / Terbaru)"}
              >
                {sortDir === "desc" ? <SortDescending size={14} weight="bold" className="mr-1" /> : <SortAscending size={14} weight="bold" className="mr-1" />}
                {sortBy === "nama"
                  ? sortDir === "asc" ? "A–Z" : "Z–A"
                  : sortBy === "masa_kerja"
                  ? sortDir === "desc" ? "Terlama" : "Terbaru"
                  : sortBy === "usia"
                  ? sortDir === "desc" ? "Tertua" : "Termuda"
                  : sortDir === "desc" ? "Tertinggi" : "Terendah"}
              </Button>
            </div>

            {hasActiveFilter && (
              <Button
                data-testid="reset-filters-btn"
                variant="ghost"
                size="sm"
                onClick={resetFilters}
                className="rounded-sm h-9 text-xs text-slate-600 hover:text-slate-900"
              >
                <X size={13} weight="bold" className="mr-1" /> Reset Filter
              </Button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="border-[#E4E4E7] bg-slate-50/80 hover:bg-slate-50/80">
                {canEditEmployees && (
                  <TableHead className="w-10">
                    <Checkbox data-testid="select-all" checked={allFilteredSelected} onCheckedChange={toggleAll} className="border-slate-400 data-[state=checked]:bg-[#047857] data-[state=checked]:border-[#047857]" />
                  </TableHead>
                )}
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 w-16">#</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">NIP</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Nama</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Jabatan</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Unit</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Gender</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Status</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 text-right">Kinerja</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">PIN</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow><TableCell colSpan={canEditEmployees ? 11 : 10} className="text-center py-16 text-slate-500 font-mono text-xs">Memuat data...</TableCell></TableRow>
              ) : filtered.length === 0 ? (
                <TableRow><TableCell colSpan={canEditEmployees ? 11 : 10} className="text-center py-16 text-slate-500 font-mono text-xs">Tidak ada pegawai.</TableCell></TableRow>
              ) : filtered.map((e, i) => {
                const mk = e.tanggal_masuk ? masaKerja(e.tanggal_masuk) : null;
                const usia = usiaTahunBulan(e.tanggal_lahir);
                return (
                <TableRow key={e.id} data-testid={`row-${e.nip}`} className="border-[#E4E4E7] hover:bg-slate-50">
                  {canEditEmployees && (
                    <TableCell>
                      <Checkbox data-testid={`select-${e.nip}`} checked={selected.has(e.id)} onCheckedChange={() => toggle(e.id)} className="border-slate-400 data-[state=checked]:bg-[#047857] data-[state=checked]:border-[#047857]" />
                    </TableCell>
                  )}
                  <TableCell className="font-mono text-xs text-slate-400 tabular">{String(i + 1).padStart(2, "0")}</TableCell>
                  <TableCell className="font-mono text-xs tabular">{e.nip}</TableCell>
                  <TableCell>
                    <Link to={`/pegawai/${e.id}`} className="font-medium text-slate-900 hover:text-[#047857]">{e.nama}</Link>
                    {(usia || (mk && mk !== "-")) && (
                      <div className="text-[10px] font-mono text-slate-400 leading-tight mt-0.5">
                        {usia ? `Usia ${usia.label}` : ""}
                        {usia && mk && mk !== "-" ? " · " : ""}
                        {mk && mk !== "-" ? `Kerja ${mk}` : ""}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">{e.jabatan}</TableCell>
                  <TableCell className="text-sm text-slate-600">{e.unit}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className={`rounded-sm text-[10px] font-mono uppercase ${e.gender === "L" ? "border-[#047857] text-[#047857]" : "border-[#D97706] text-[#D97706]"}`}>
                      {e.gender === "L" ? "Laki-laki" : "Perempuan"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs">
                    <div className="flex flex-col gap-1 items-start">
                      {e.status_aktif === "resign" ? (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-100 text-amber-800 border border-amber-200" title={`Resign: ${e.alasan_resign || "-"}`}>
                          ● Resign
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                          ● Aktif
                        </span>
                      )}
                      <span className="text-[11px] font-mono text-slate-500">{e.status_kepegawaian || "—"}</span>
                      {e.status_kepegawaian === "PTY" && (e.tanggal_masuk || e.tanggal_pengangkatan_pty) && (
                        <div className="text-[10px] font-mono text-slate-400 leading-tight">
                          {e.tanggal_masuk && <div>Masuk: {e.tanggal_masuk}</div>}
                          {e.tanggal_pengangkatan_pty && <div className="text-sky-700">PTY: {e.tanggal_pengangkatan_pty}</div>}
                        </div>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs tabular">
                    {e.nilai_kinerja != null ? (
                      <Badge
                        variant="outline"
                        className="rounded-sm font-mono text-[11px] border-emerald-200 bg-emerald-50 text-[#047857]"
                        title={e.nilai_kinerja_periode ? `Periode: ${e.nilai_kinerja_periode}` : ""}
                      >
                        {Number(e.nilai_kinerja).toFixed(2)}
                      </Badge>
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-slate-600 font-mono">{e.pin_presensi || "—"}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button data-testid={`view-${e.nip}`} size="sm" variant="ghost" onClick={() => navigate(`/pegawai/${e.id}`)} className="h-8 w-8 p-0 rounded-sm">
                        <Eye size={15} weight="bold" />
                      </Button>
                      {canEditEmployees && (
                        <Button data-testid={`edit-${e.nip}`} size="sm" variant="ghost" onClick={() => navigate(`/pegawai/${e.id}/edit`)} className="h-8 w-8 p-0 rounded-sm">
                          <PencilSimple size={15} weight="bold" />
                        </Button>
                      )}
                      {canDelete && (
                        <Button data-testid={`delete-${e.nip}`} size="sm" variant="ghost" onClick={() => setToDelete(e)} className="h-8 w-8 p-0 rounded-sm text-[#DC2626] hover:text-[#DC2626] hover:bg-red-50">
                          <Trash size={15} weight="bold" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </Card>

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent className="rounded-sm">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display">Hapus pegawai?</AlertDialogTitle>
            <AlertDialogDescription>
              Anda akan menghapus <span className="font-semibold">{toDelete?.nama}</span>. Tindakan ini tidak dapat dibatalkan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-sm">Batal</AlertDialogCancel>
            <AlertDialogAction data-testid="confirm-delete" onClick={doDelete} className="rounded-sm bg-[#DC2626] hover:bg-[#b91c1c]">Hapus</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
