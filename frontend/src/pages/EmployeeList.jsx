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
import { Plus, MagnifyingGlass, DownloadSimple, PencilSimple, Trash, Eye, FileCsv, FileXls } from "@phosphor-icons/react";
import { toast } from "sonner";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";
import ImportCsvDialog from "@/components/ImportCsvDialog";

export default function EmployeeList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [toDelete, setToDelete] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [bulkStatus, setBulkStatus] = useState("PTY");
  const [applying, setApplying] = useState(false);

  const load = async () => {
    try {
      const { data } = await api.get("/employees");
      setItems(data);
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const filtered = useMemo(() => {
    let list = items;
    if (statusFilter === "aktif") {
      list = list.filter(e => e.status_aktif !== "resign");
    } else if (statusFilter === "resign") {
      list = list.filter(e => e.status_aktif === "resign");
    }
    const s = q.toLowerCase().trim();
    if (!s) return list;
    return list.filter(e =>
      e.nama?.toLowerCase().includes(s) ||
      e.nip?.toLowerCase().includes(s) ||
      e.jabatan?.toLowerCase().includes(s) ||
      e.unit?.toLowerCase().includes(s) ||
      e.alasan_resign?.toLowerCase().includes(s)
    );
  }, [items, q, statusFilter]);

  const doDelete = async () => {
    if (!toDelete) return;
    try {
      await api.delete(`/employees/${toDelete.id}`);
      toast.success("Pegawai dihapus");
      setToDelete(null);
      load();
    } catch { toast.error("Gagal menghapus"); }
  };

  const exportFile = (fmt) => {
    const url = `${BACKEND_URL}/api/employees/export/${fmt}`;
    window.open(url, "_blank");
  };

  const isAdmin = ["admin", "kabid_sdm"].includes(user?.role);

  const toggle = (id) => setSelected(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAll = () => setSelected(s => s.size === filtered.length ? new Set() : new Set(filtered.map(e => e.id)));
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
          <p className="text-slate-600 mt-2 tabular"><span className="font-mono text-sm">{filtered.length}</span> dari <span className="font-mono text-sm">{items.length}</span> pegawai</p>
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
          {isAdmin && <ImportCsvDialog onDone={load} />}
          {isAdmin && (
            <Button data-testid="add-employee-btn" onClick={() => navigate("/pegawai/baru")} className="rounded-sm bg-[#047857] hover:bg-[#065F46] h-10">
              <Plus size={16} weight="bold" className="mr-2" /> Tambah Pegawai
            </Button>
          )}
        </div>
      </div>

      {isAdmin && selected.size > 0 && (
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
        <div className="p-4 border-b border-[#E4E4E7] flex flex-col md:flex-row md:items-center justify-between gap-4">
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
              Semua ({items.length})
            </Button>
            <Button
              variant={statusFilter === "aktif" ? "default" : "outline"}
              size="sm"
              onClick={() => setStatusFilter("aktif")}
              className={`rounded-sm h-8 text-xs font-mono uppercase ${statusFilter === "aktif" ? "bg-[#047857] hover:bg-[#065F46] text-white" : ""}`}
            >
              Aktif ({items.filter(e => e.status_aktif !== "resign").length})
            </Button>
            <Button
              variant={statusFilter === "resign" ? "default" : "outline"}
              size="sm"
              onClick={() => setStatusFilter("resign")}
              className={`rounded-sm h-8 text-xs font-mono uppercase ${statusFilter === "resign" ? "bg-amber-600 hover:bg-amber-700 text-white" : "border-amber-200 text-amber-800 hover:bg-amber-50"}`}
            >
              Resign ({items.filter(e => e.status_aktif === "resign").length})
            </Button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="border-[#E4E4E7] bg-slate-50/80 hover:bg-slate-50/80">
                {isAdmin && (
                  <TableHead className="w-10">
                    <Checkbox data-testid="select-all" checked={filtered.length > 0 && selected.size === filtered.length} onCheckedChange={toggleAll} className="border-slate-400 data-[state=checked]:bg-[#047857] data-[state=checked]:border-[#047857]" />
                  </TableHead>
                )}
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 w-16">#</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">NIP</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Nama</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Jabatan</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Unit</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Gender</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Status</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">PIN</TableHead>
                <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500 text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow><TableCell colSpan={isAdmin ? 10 : 9} className="text-center py-16 text-slate-500 font-mono text-xs">Memuat data...</TableCell></TableRow>
              ) : filtered.length === 0 ? (
                <TableRow><TableCell colSpan={isAdmin ? 10 : 9} className="text-center py-16 text-slate-500 font-mono text-xs">Tidak ada pegawai.</TableCell></TableRow>
              ) : filtered.map((e, i) => (
                <TableRow key={e.id} data-testid={`row-${e.nip}`} className="border-[#E4E4E7] hover:bg-slate-50">
                  {isAdmin && (
                    <TableCell>
                      <Checkbox data-testid={`select-${e.nip}`} checked={selected.has(e.id)} onCheckedChange={() => toggle(e.id)} className="border-slate-400 data-[state=checked]:bg-[#047857] data-[state=checked]:border-[#047857]" />
                    </TableCell>
                  )}
                  <TableCell className="font-mono text-xs text-slate-400 tabular">{String(i + 1).padStart(2, "0")}</TableCell>
                  <TableCell className="font-mono text-xs tabular">{e.nip}</TableCell>
                  <TableCell><Link to={`/pegawai/${e.id}`} className="font-medium text-slate-900 hover:text-[#047857]">{e.nama}</Link></TableCell>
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
                    </div>
                  </TableCell>
                  <TableCell className="text-xs text-slate-600 font-mono">{e.pin_presensi || "—"}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button data-testid={`view-${e.nip}`} size="sm" variant="ghost" onClick={() => navigate(`/pegawai/${e.id}`)} className="h-8 w-8 p-0 rounded-sm">
                        <Eye size={15} weight="bold" />
                      </Button>
                      {isAdmin && (
                        <>
                          <Button data-testid={`edit-${e.nip}`} size="sm" variant="ghost" onClick={() => navigate(`/pegawai/${e.id}/edit`)} className="h-8 w-8 p-0 rounded-sm">
                            <PencilSimple size={15} weight="bold" />
                          </Button>
                          <Button data-testid={`delete-${e.nip}`} size="sm" variant="ghost" onClick={() => setToDelete(e)} className="h-8 w-8 p-0 rounded-sm text-[#DC2626] hover:text-[#DC2626] hover:bg-red-50">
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
