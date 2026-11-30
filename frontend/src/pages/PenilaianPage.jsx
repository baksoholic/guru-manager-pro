import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Star, Plus, Trash, FloppyDisk } from "@phosphor-icons/react";
import { toast } from "sonner";

function RekapPenilaianCard() {
  const [rec, setRec] = useState({ scope: "", data: [] });
  useEffect(() => { api.get("/reports/penilaian-recap").then(r => setRec(r.data)).catch(() => {}); }, []);
  if (!rec.data?.length) return null;
  return (
    <Card data-testid="rekap-penilaian-card" className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-x-auto mb-6">
      <div className="p-4 border-b border-[#E4E4E7] flex items-center justify-between">
        <h3 className="font-display text-lg font-bold flex items-center gap-2"><Star size={18} weight="bold" /> Rekap Nilai Pegawai {rec.scope === "unit" ? "— Unit Anda" : "— Seluruh Pegawai"}</h3>
        <Badge variant="outline" className="rounded-sm text-[10px] font-mono">{rec.data.length} pegawai</Badge>
      </div>
      <Table>
        <TableHeader><TableRow className="bg-slate-50/80"><TableHead className="w-8">#</TableHead><TableHead>Pegawai</TableHead><TableHead>Unit</TableHead><TableHead className="text-right">Rata Akhir</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
        <TableBody>
          {rec.data.map((e, i) => (
            <TableRow key={e.id} data-testid={`rekap-nilai-${i}`}>
              <TableCell className="font-mono text-xs text-slate-400">{i + 1}</TableCell>
              <TableCell className="font-medium">{e.nama}<span className="block text-xs font-mono text-slate-500">{e.nip}</span></TableCell>
              <TableCell className="text-sm text-slate-600">{e.unit}</TableCell>
              <TableCell className="text-right font-mono font-bold text-[#047857]">{e.rata_akhir != null ? e.rata_akhir.toFixed(2) : "—"}</TableCell>
              <TableCell><Badge variant="outline" className={`rounded-sm text-[9px] font-mono uppercase ${e.status === "selesai" ? "border-[#16A34A] text-[#16A34A] bg-green-50" : e.status ? "border-[#D97706] text-[#D97706] bg-amber-50" : "border-slate-300 text-slate-400"}`}>{e.status === "selesai" ? "Selesai" : e.status ? "Menunggu Tier 2" : "Belum dinilai"}</Badge></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}

export default function PenilaianPage() {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [form, setForm] = useState({ pegawai_id: "", periode: String(new Date().getFullYear()), aspek: [], catatan: "" });
  const [master, setMaster] = useState([]);
  const [tier2, setTier2] = useState(null); // penilaian being tier-2 assessed

  const load = async () => {
    const [p, e] = await Promise.all([api.get("/penilaian"), api.get("/employees").catch(() => ({ data: [] }))]);
    setItems(p.data); setEmployees(e.data || []);
    const { data: st } = await api.get("/settings");
    setMaster(st.aspek_penilaian || []);
    setForm(f => ({ ...f, aspek: (st.aspek_penilaian || []).map(nama => ({ nama, nilai: 0 })) }));
  };
  const saveMaster = async () => {
    try { await api.put("/penilaian-aspek", { aspek: master }); toast.success("Aspek penilaian tersimpan"); load(); }
    catch (e) { toast.error(e.response?.data?.detail || "Gagal"); }
  };
  useEffect(() => { load(); }, []);

  const setAspek = (i, k, v) => setForm(f => ({ ...f, aspek: f.aspek.map((a, idx) => idx === i ? { ...a, [k]: k === "nilai" ? Math.max(1, Math.min(10, parseFloat(v) || 0)) : v } : a) }));
  const submit = async () => {
    if (!form.pegawai_id) return toast.error("Pilih pegawai");
    if (form.aspek.some(a => !a.nilai)) return toast.error("Semua aspek wajib dinilai (1-10)");
    try {
      await api.post("/penilaian", form);
      toast.success("Penilaian tersimpan");
      setForm({ pegawai_id: "", periode: String(new Date().getFullYear()), aspek: [], catatan: "" });
      load();
    } catch (e) { toast.error(e.response?.data?.detail || "Gagal"); }
  };

  const submitTier2 = async () => {
    if (!tier2) return;
    if (tier2.aspek.some(a => !a.nama)) return toast.error("Aspek wajib diisi");
    try {
      await api.put(`/penilaian/${tier2.id}/atasan-tidak-langsung`, { aspek: tier2.aspek, catatan: tier2.catatan });
      toast.success("Penilaian 2 tersimpan"); setTier2(null); load();
    } catch (e) { toast.error(e.response?.data?.detail || "Gagal"); }
  };
  const removePenilaian = async (p) => {
    if (!window.confirm(`Hapus penilaian ${p.pegawai?.nama || ""} periode ${p.periode}?`)) return;
    try { await api.delete(`/penilaian/${p.id}`); toast.success("Penilaian dihapus"); load(); }
    catch (e) { toast.error(e.response?.data?.detail || "Gagal"); }
  };
  const isHR = ["admin", "kabid_sdm"].includes(user?.role);
  const ratees = isHR ? employees : employees.filter(e => e.atasan_langsung === user?.employee_id);
  const set2Aspek = (i, k, v) => setTier2(t => ({ ...t, aspek: t.aspek.map((a, idx) => idx === i ? { ...a, [k]: k === "nilai" ? Math.max(1, Math.min(10, parseFloat(v) || 0)) : v } : a) }));

  return (
    <div className="p-4 sm:p-8 lg:p-12 max-w-[1400px]">
      <div className="mb-8">
        <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#047857] mb-2">/ 011 — Penilaian</p>
        <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight">Penilaian Pegawai</h1>
      </div>

      {isHR && (
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 mb-6" data-testid="aspek-master-card">
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-4">Aspek Penilaian (hanya Kabid SDM)</p>
          {master.map((n, i) => (
            <div key={i} className="flex gap-2 mb-2">
              <Input data-testid={`master-aspek-${i}`} value={n} onChange={e => setMaster(master.map((x, idx) => idx === i ? e.target.value : x))} className="rounded-sm h-9" placeholder="Nama aspek" />
              <Button variant="ghost" size="icon" data-testid={`master-aspek-del-${i}`} onClick={() => setMaster(master.filter((_, idx) => idx !== i))} className="h-9 w-9 text-slate-400 hover:text-[#DC2626]"><Trash size={14} weight="bold" /></Button>
            </div>
          ))}
          <div className="flex gap-2 mt-3">
            <Button variant="outline" size="sm" data-testid="master-aspek-add" onClick={() => setMaster([...master, ""])} className="rounded-sm border-dashed h-9"><Plus size={12} weight="bold" className="mr-1.5" /> Tambah Aspek</Button>
            <Button size="sm" data-testid="master-aspek-save" onClick={saveMaster} className="rounded-sm h-9 bg-[#047857] hover:bg-[#065F46]"><FloppyDisk size={12} weight="bold" className="mr-1.5" /> Simpan Aspek</Button>
          </div>
        </Card>
      )}

      {(isHR || ratees.length > 0) && (
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 mb-6">
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-4">Penilaian Baru {isHR ? "(Admin / Kabid SDM)" : "(sebagai Atasan Langsung)"}</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
            <div>
              <Label className="text-xs mb-1.5 block">Pegawai</Label>
              <Select value={form.pegawai_id} onValueChange={v => setForm({...form, pegawai_id: v})}>
                <SelectTrigger data-testid="p-pegawai" className="rounded-sm h-9"><SelectValue placeholder="Pilih pegawai" /></SelectTrigger>
                <SelectContent>{ratees.map(e => <SelectItem key={e.id} value={e.id}>{e.nama} — {e.jabatan}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><Label className="text-xs mb-1.5 block">Periode</Label><Input value={form.periode} onChange={e => setForm({...form, periode: e.target.value})} className="rounded-sm h-9" /></div>
          </div>
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-2">Aspek Penilaian (skala 1-10)</p>
          {form.aspek.map((a, i) => (
            <div key={i} className="grid grid-cols-12 gap-2 mb-2 items-end">
              <div className="col-span-8 sm:col-span-9"><Input value={a.nama} readOnly className="rounded-sm h-9 bg-slate-50" data-testid={`aspek-nama-${i}`} /></div>
              <div className="col-span-4 sm:col-span-3"><Input type="number" min={1} max={10} step="0.5" value={a.nilai || ""} onChange={e => setAspek(i, "nilai", e.target.value)} className="rounded-sm h-9 font-mono text-center" placeholder="1-10" data-testid={`aspek-nilai-${i}`} /></div>
            </div>
          ))}
          <div className="mb-3"><Label className="text-xs mb-1.5 block">Catatan</Label><Textarea rows={2} value={form.catatan} onChange={e => setForm({...form, catatan: e.target.value})} className="rounded-sm" /></div>
          <div className="flex items-center justify-between pt-3 border-t border-slate-100">
            <p className="text-sm">Rata-rata: <span className="font-mono font-bold text-lg text-[#047857]">{form.aspek.length ? (form.aspek.reduce((a, x) => a + (x.nilai || 0), 0) / form.aspek.length).toFixed(2) : "0.00"}</span></p>
            <Button data-testid="p-submit" onClick={submit} className="rounded-sm bg-[#047857] hover:bg-[#065F46]"><FloppyDisk size={14} weight="bold" className="mr-2" /> Simpan Penilaian</Button>
          </div>
        </Card>
      )}

      {tier2 && (
        <Card className="rounded-sm border border-[#0EA5E9] shadow-none bg-sky-50 p-6 mb-6">
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-[#0EA5E9] mb-4">Penilaian Tier 2 — {tier2.pegawai?.nama} ({tier2.periode})</p>
          {tier2.aspek.map((a, i) => (
            <div key={i} className="grid grid-cols-12 gap-2 mb-2 items-end">
              <div className="col-span-8"><Input value={a.nama} readOnly className="rounded-sm h-9 bg-white/60" /></div>
              <div className="col-span-4"><Input type="number" min={1} max={10} step="0.5" value={a.nilai || ""} onChange={e => set2Aspek(i, "nilai", e.target.value)} className="rounded-sm h-9 font-mono text-center" /></div>
            </div>
          ))}
          <div className="mb-3"><Label className="text-xs mb-1.5 block">Catatan Atasan Tidak Langsung</Label><Textarea rows={2} value={tier2.catatan || ""} onChange={e => setTier2({...tier2, catatan: e.target.value})} className="rounded-sm" /></div>
          <div className="flex gap-2">
            <Button onClick={submitTier2} className="rounded-sm bg-[#0EA5E9] hover:bg-[#0284c7]"><FloppyDisk size={14} weight="bold" className="mr-2" /> Simpan Tier 2</Button>
            <Button variant="ghost" onClick={() => setTier2(null)}>Batal</Button>
          </div>
        </Card>
      )}

      <RekapPenilaianCard />
      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-x-auto">
        <div className="p-4 border-b border-[#E4E4E7]"><h3 className="font-display text-lg font-bold flex items-center gap-2"><Star size={18} weight="bold" /> Rekap Penilaian</h3></div>
        <Table>
          <TableHeader>
            <TableRow className="border-[#E4E4E7] bg-slate-50/80 hover:bg-slate-50/80">
              <TableHead>Pegawai</TableHead><TableHead>Periode</TableHead>
              <TableHead className="text-right">Nilai Atasan</TableHead>
              <TableHead className="text-right">Nilai Kabid</TableHead>
              <TableHead className="text-right">Rata Akhir</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Aksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.length === 0 ? (
              <TableRow><TableCell colSpan={7} className="text-center py-8 text-slate-400 font-mono text-xs">Belum ada penilaian.</TableCell></TableRow>
            ) : items.map(p => (
              <TableRow key={p.id} className="border-[#E4E4E7]">
                <TableCell className="font-medium">{p.pegawai?.nama || "-"}</TableCell>
                <TableCell className="font-mono text-sm">{p.periode}</TableCell>
                <TableCell className="text-right font-mono">{p.rata_atasan.toFixed(2)}</TableCell>
                <TableCell className="text-right font-mono">{p.rata_atasan_tidak_langsung ? p.rata_atasan_tidak_langsung.toFixed(2) : "—"}</TableCell>
                <TableCell className="text-right font-mono font-bold text-[#047857]">{p.rata_akhir.toFixed(2)}</TableCell>
                <TableCell><Badge variant="outline" className={`rounded-sm text-[9px] font-mono uppercase tracking-wider ${p.status === "selesai" ? "border-[#16A34A] text-[#16A34A] bg-green-50" : "border-[#D97706] text-[#D97706] bg-amber-50"}`}>{p.status === "selesai" ? "Selesai" : "Menunggu Tier 2"}</Badge></TableCell>
                {(
                  <TableCell className="text-right whitespace-nowrap">
                    {p.can_delete && (
                      <Button size="sm" variant="ghost" onClick={() => removePenilaian(p)} data-testid={`penilaian-delete-${p.id}`} className="h-7 text-[10px] text-slate-500 hover:text-[#DC2626] mr-1"><Trash size={12} weight="bold" className="mr-1" />Hapus</Button>
                    )}
                    {p.can_tier2 && (
                      <Button size="sm" data-testid={`tier2-btn-${p.id}`} onClick={() => setTier2({...p, aspek: master.map(nama => ({ nama, nilai: 0 })), catatan: ""})} className="rounded-sm bg-[#0EA5E9] hover:bg-[#0284c7] h-7 text-[10px]">Penilaian Tier 2</Button>
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
