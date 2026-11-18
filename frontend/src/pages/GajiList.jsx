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
import { Plus, Eye, PencilSimple, Trash, MagnifyingGlass, CheckCircle } from "@phosphor-icons/react";
import { toast } from "sonner";
import BulkGajiDialog from "@/components/BulkGajiDialog";
import { Checkbox } from "@/components/ui/checkbox";

const BULAN = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];
const rupiah = (n) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(n || 0);

export default function GajiList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const isFinance = ["keuangan", "kabid_sdm"].includes(user?.role);
  const isPegawai = user?.role === "pegawai";
  const canApprove = ["kabid_keuangan", "kabid_sdm"].includes(user?.role);
  const isOwnView = !isFinance && !canApprove;
  const [items, setItems] = useState([]);
  const [q, setQ] = useState("");
  const [tahun, setTahun] = useState("all");
  const [toDelete, setToDelete] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [approving, setApproving] = useState(false);

  const load = async () => {
    const params = tahun !== "all" ? { tahun: parseInt(tahun) } : {};
    const { data } = await api.get("/gaji", { params });
    setItems(data);
  };
  useEffect(() => { load(); }, [tahun]);

  const filtered = useMemo(() => {
    const s = q.toLowerCase().trim();
    if (!s) return items;
    return items.filter(g => g.pegawai?.nama?.toLowerCase().includes(s) || g.pegawai?.nip?.includes(s));
  }, [items, q]);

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

  return (
    <div className="p-8 lg:p-12 max-w-[1600px]">
      <div className="flex items-start justify-between mb-8 flex-wrap gap-4">
        <div>
          <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#002FA7] mb-2">
            / 004 — {isOwnView ? "Slip Gaji Saya" : "Manajemen"}
          </p>
          <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight">
            {isOwnView ? "Slip Gaji Saya" : "Data Gaji Pegawai"}
          </h1>
          <p className="text-slate-600 mt-2 tabular"><span className="font-mono text-sm">{filtered.length}</span> slip gaji</p>
        </div>
        {isFinance && (
          <div className="flex items-center gap-2">
            <BulkGajiDialog onDone={load} />
            <Button data-testid="add-gaji-btn" onClick={() => navigate("/gaji/baru")} className="rounded-sm bg-[#002FA7] hover:bg-[#001d70] h-10">
              <Plus size={16} weight="bold" className="mr-2" /> Input Gaji
            </Button>
          </div>
        )}
      </div>

      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-hidden">
        {canApprove && selected.size > 0 && (
          <div className="bg-[#002FA7] text-white p-3 flex items-center justify-between" data-testid="bulk-action-bar">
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
        <div className="p-4 border-b border-[#E4E4E7] flex items-center gap-3 flex-wrap">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <MagnifyingGlass size={16} weight="bold" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input data-testid="search-gaji" placeholder="Cari nama atau NIP pegawai..." value={q} onChange={e => setQ(e.target.value)} className="pl-9 rounded-sm border-slate-200" />
          </div>
          <Select value={tahun} onValueChange={setTahun}>
            <SelectTrigger className="w-40 rounded-sm"><SelectValue placeholder="Semua Tahun" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Tahun</SelectItem>
              {years.map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
            </SelectContent>
          </Select>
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
                    <p className="font-medium">{BULAN[g.bulan - 1]} <span className="tabular font-mono">{g.tahun}</span></p>
                  </TableCell>
                  {!isPegawai && (
                    <TableCell>
                      <p className="font-medium">{g.pegawai?.nama || "-"}</p>
                      <p className="text-xs font-mono text-slate-500">{g.pegawai?.nip}</p>
                    </TableCell>
                  )}
                  <TableCell className="text-right tabular text-sm">{rupiah(g.total_pendapatan)}</TableCell>
                  <TableCell className="text-right tabular text-sm text-[#DC2626]">−{rupiah(g.total_potongan)}</TableCell>
                  <TableCell className="text-right tabular text-sm font-semibold text-[#002FA7]">{rupiah(g.gaji_bersih)}</TableCell>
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
