import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Plus, CheckCircle, X, ClockClockwise, DownloadSimple, Trash } from "@phosphor-icons/react";
import { toast } from "sonner";

const JENIS = ["Cuti Tahunan", "Cuti Sakit", "Izin Sakit", "Izin Keperluan Pribadi", "Izin Lainnya"];
const STATUS = {
  pending_atasan: { label: "Menunggu Atasan", c: "border-[#D97706] text-[#D97706] bg-amber-50" },
  pending_kabid: { label: "Menunggu Kabid SDM", c: "border-[#0EA5E9] text-[#0EA5E9] bg-sky-50" },
  approved: { label: "Disetujui", c: "border-[#16A34A] text-[#16A34A] bg-green-50" },
  rejected: { label: "Ditolak", c: "border-[#DC2626] text-[#DC2626] bg-red-50" },
};

export default function CutiPage() {
  const { user } = useAuth();
  const isPegawai = user?.role === "pegawai";
  const canApproveKabid = ["admin", "kabid_sdm"].includes(user?.role);
  const [items, setItems] = useState([]);
  const [pendingAtasan, setPendingAtasan] = useState([]);
  const [form, setForm] = useState({ jenis: "Cuti Tahunan", tanggal_mulai: "", tanggal_selesai: "", jumlah_hari: 1, alasan: "" });

  const load = async () => {
    const [c, p] = await Promise.all([
      api.get("/cuti"),
      user?.employee_id ? api.get("/cuti/pending-atasan").catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
    ]);
    setItems(c.data);
    setPendingAtasan(p.data);
    window.dispatchEvent(new Event("cuti-changed"));
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  const setTanggal = (k, v) => setForm(f => {
    const n = { ...f, [k]: v };
    if (n.tanggal_mulai && n.tanggal_selesai) {
      const d = Math.round((new Date(n.tanggal_selesai) - new Date(n.tanggal_mulai)) / 86400000) + 1;
      n.jumlah_hari = d > 0 ? d : 0;
    }
    return n;
  });

  const submit = async () => {
    if (!form.tanggal_mulai || !form.tanggal_selesai) return toast.error("Tanggal wajib diisi");
    try {
      await api.post("/cuti", form);
      toast.success("Pengajuan cuti terkirim");
      setForm({ jenis: "Cuti Tahunan", tanggal_mulai: "", tanggal_selesai: "", jumlah_hari: 1, alasan: "" });
      load();
    } catch (e) { toast.error(e.response?.data?.detail || "Gagal"); }
  };

  const approveAtasan = async (id, approved) => {
    const note = approved ? "" : window.prompt("Alasan penolakan:") || "";
    try {
      await api.post(`/cuti/${id}/approve-atasan`, { approved, note });
      toast.success(approved ? "Disetujui, diteruskan ke Kabid SDM" : "Ditolak");
      load();
    } catch (e) { toast.error(e.response?.data?.detail || "Gagal"); }
  };
  const approveKabid = async (id, approved) => {
    const note = approved ? "" : window.prompt("Alasan penolakan:") || "";
    try {
      await api.post(`/cuti/${id}/approve-kabid`, { approved, note });
      toast.success(approved ? "Cuti disetujui" : "Ditolak");
      load();
    } catch (e) { toast.error(e.response?.data?.detail || "Gagal"); }
  };

  const removeCuti = async (c) => {
    const own = c.pegawai_id === user?.employee_id && c.status.startsWith("pending");
    if (!window.confirm(own && !canApproveKabid ? "Batalkan pengajuan ini?" : "Hapus pengajuan ini secara permanen?")) return;
    try {
      await api.delete(`/cuti/${c.id}`);
      toast.success("Pengajuan dihapus");
      load();
    } catch (e) { toast.error(e.response?.data?.detail || "Gagal"); }
  };

  const [tahun, setTahun] = useState(String(new Date().getFullYear()));
  const exportKehadiran = async () => {
    try {
      const res = await api.get("/reports/kehadiran/export", { params: { tahun }, responseType: "blob" });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url; a.download = `rekap_kehadiran_${tahun}.xlsx`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { toast.error("Gagal mengunduh rekap"); }
  };

  return (
    <div className="p-4 sm:p-8 lg:p-12 max-w-[1400px]">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#002FA7] mb-2">/ 009 — Cuti & Izin</p>
          <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight">Cuti & Izin</h1>
        </div>
        {canApproveKabid && (
          <div className="flex items-center gap-2">
            <Input data-testid="kehadiran-tahun" type="number" value={tahun} onChange={e => setTahun(e.target.value)} className="rounded-sm h-9 w-24 font-mono" />
            <Button data-testid="export-kehadiran-btn" onClick={exportKehadiran} variant="outline" className="rounded-sm h-9 border-[#16A34A] text-[#16A34A] hover:bg-green-50">
              <DownloadSimple size={14} weight="bold" className="mr-2" /> Rekap Kehadiran (Excel)
            </Button>
          </div>
        )}
      </div>

      {(isPegawai || user?.employee_id) && (
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 mb-6">
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-4">Ajukan Cuti / Izin</p>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-3">
            <div>
              <Label className="text-xs mb-1.5 block">Jenis</Label>
              <Select value={form.jenis} onValueChange={v => setForm({...form, jenis: v})}>
                <SelectTrigger data-testid="cuti-jenis" className="rounded-sm h-9"><SelectValue /></SelectTrigger>
                <SelectContent>{JENIS.map(j => <SelectItem key={j} value={j}>{j}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><Label className="text-xs mb-1.5 block">Tanggal Mulai</Label><Input data-testid="cuti-mulai" type="date" value={form.tanggal_mulai} onChange={e => setTanggal("tanggal_mulai", e.target.value)} className="rounded-sm h-9" /></div>
            <div><Label className="text-xs mb-1.5 block">Tanggal Selesai</Label><Input data-testid="cuti-selesai" type="date" value={form.tanggal_selesai} onChange={e => setTanggal("tanggal_selesai", e.target.value)} className="rounded-sm h-9" /></div>
            <div><Label className="text-xs mb-1.5 block">Jumlah Hari</Label><Input data-testid="cuti-jumlah-hari" type="number" readOnly value={form.jumlah_hari} className="rounded-sm h-9 font-mono bg-slate-50" /></div>
          </div>
          <div className="mb-3"><Label className="text-xs mb-1.5 block">Alasan</Label><Textarea rows={2} data-testid="cuti-alasan" value={form.alasan} onChange={e => setForm({...form, alasan: e.target.value})} className="rounded-sm" /></div>
          <Button data-testid="cuti-submit" onClick={submit} className="rounded-sm bg-[#002FA7] hover:bg-[#001d70]"><Plus size={14} weight="bold" className="mr-2" /> Ajukan</Button>
        </Card>
      )}

      {pendingAtasan.length > 0 && (
        <Card className="rounded-sm border border-[#D97706] shadow-none bg-amber-50 p-4 mb-6">
          <p className="text-xs font-mono tracking-[0.2em] uppercase text-[#78350F] mb-3" data-testid="pending-atasan-title">Tahap 1 — Pengajuan Anak Buah Menunggu Persetujuan Anda ({pendingAtasan.length})</p>
          {pendingAtasan.map(c => (
            <div key={c.id} className="bg-white border border-amber-200 rounded-sm p-3 mb-2 flex items-center justify-between">
              <div><p className="font-medium text-sm">{c.pegawai?.nama ? `${c.pegawai.nama} · ` : ""}{c.jenis} — {c.jumlah_hari} hari</p><p className="text-xs text-slate-500">{c.tanggal_mulai} s/d {c.tanggal_selesai}: {c.alasan}</p></div>
              <div className="flex gap-2">
                <Button size="sm" data-testid={`atasan-approve-${c.id}`} onClick={() => approveAtasan(c.id, true)} className="rounded-sm bg-[#16A34A] hover:bg-[#15803d] h-8 text-xs"><CheckCircle size={12} weight="bold" className="mr-1" /> Setujui</Button>
                <Button size="sm" variant="outline" data-testid={`atasan-reject-${c.id}`} onClick={() => approveAtasan(c.id, false)} className="rounded-sm border-[#DC2626] text-[#DC2626] h-8 text-xs"><X size={12} weight="bold" className="mr-1" /> Tolak</Button>
              </div>
            </div>
          ))}
        </Card>
      )}

      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-x-auto">
        <div className="p-4 border-b border-[#E4E4E7]"><h3 className="font-display text-lg font-bold flex items-center gap-2"><ClockClockwise size={18} weight="bold" /> Riwayat Pengajuan</h3></div>
        <Table>
          <TableHeader>
            <TableRow className="border-[#E4E4E7] bg-slate-50/80 hover:bg-slate-50/80">
              {!isPegawai && <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Pegawai</TableHead>}
              <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Jenis</TableHead>
              <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Periode</TableHead>
              <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Hari</TableHead>
              <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Status</TableHead>
              <TableHead className="w-32 text-right font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Aksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.length === 0 ? (
              <TableRow><TableCell colSpan={6} className="text-center py-8 text-slate-400 font-mono text-xs">Belum ada pengajuan.</TableCell></TableRow>
            ) : items.map(c => {
              const st = STATUS[c.status] || { label: c.status, c: "" };
              return (
                <TableRow key={c.id} className="border-[#E4E4E7] hover:bg-slate-50">
                  {!isPegawai && <TableCell>{c.pegawai?.nama || "-"}</TableCell>}
                  <TableCell className="font-medium">{c.jenis}</TableCell>
                  <TableCell className="text-sm font-mono">{c.tanggal_mulai} → {c.tanggal_selesai}</TableCell>
                  <TableCell className="text-sm font-mono">{c.jumlah_hari}</TableCell>
                  <TableCell><Badge variant="outline" className={`rounded-sm text-[9px] font-mono uppercase tracking-wider ${st.c}`}>{st.label}</Badge></TableCell>
                  <TableCell className="text-right">
                    <div className="flex flex-col items-end gap-1">
                      {canApproveKabid && c.status === "pending_kabid" && (
                        <>
                        <p className="text-[9px] font-mono uppercase tracking-wider text-slate-400 mb-1">Tahap 2 — HR</p>
                        <div className="flex gap-1 justify-end">
                          <Button size="sm" onClick={() => approveKabid(c.id, true)} className="rounded-sm bg-[#16A34A] hover:bg-[#15803d] h-7 text-[10px]" data-testid={`kabid-approve-${c.id}`}>Setujui</Button>
                          <Button size="sm" variant="outline" onClick={() => approveKabid(c.id, false)} className="rounded-sm border-[#DC2626] text-[#DC2626] h-7 text-[10px]" data-testid={`kabid-reject-${c.id}`}>Tolak</Button>
                        </div>
                        </>
                      )}
                      {(canApproveKabid || (c.pegawai_id === user?.employee_id && c.status.startsWith("pending"))) && (
                        <Button size="sm" variant="ghost" onClick={() => removeCuti(c)} data-testid={`cuti-delete-${c.id}`} className="h-7 text-[10px] text-slate-500 hover:text-[#DC2626]">
                          <Trash size={12} weight="bold" className="mr-1" />{canApproveKabid ? "Hapus" : "Batalkan"}
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
