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
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Star, Plus, Trash, FloppyDisk, ClockCounterClockwise, ShieldCheck } from "@phosphor-icons/react";
import { toast } from "sonner";

const isDisiplinAspek = (nama = "") => /disiplin|kehadiran|keterlambatan/i.test(nama);

function RekapPenilaianCard() {
  const [rec, setRec] = useState({ scope: "", data: [] });
  useEffect(() => { api.get("/reports/penilaian-recap").then(r => setRec(r.data)).catch(() => {}); }, []);
  if (!rec.data?.length) return null;
  return (
    <Card data-testid="rekap-penilaian-card" className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-x-auto mb-6">
      <div className="p-4 border-b border-[#E4E4E7] flex items-center justify-between">
        <h3 className="font-display text-lg font-bold flex items-center gap-2">
          <Star size={18} weight="bold" /> Rekap Nilai Pegawai {rec.scope === "unit" ? "— Unit Anda" : "— Seluruh Pegawai"}
        </h3>
        <Badge variant="outline" className="rounded-sm text-[10px] font-mono">{rec.data.length} pegawai</Badge>
      </div>
      <Table>
        <TableHeader>
          <TableRow className="bg-slate-50/80">
            <TableHead className="w-8">#</TableHead>
            <TableHead>Pegawai</TableHead>
            <TableHead>Unit</TableHead>
            <TableHead className="text-right">Disiplin (Kabid)</TableHead>
            <TableHead className="text-right">Rata Akhir</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rec.data.map((e, i) => (
            <TableRow key={e.id} data-testid={`rekap-nilai-${i}`}>
              <TableCell className="font-mono text-xs text-slate-400">{i + 1}</TableCell>
              <TableCell className="font-medium">
                {e.nama}
                <span className="block text-xs font-mono text-slate-500">{e.nip}</span>
              </TableCell>
              <TableCell className="text-sm text-slate-600">{e.unit}</TableCell>
              <TableCell className="text-right font-mono text-slate-700">
                {e.nilai_disiplin_kabid > 0 ? Number(e.nilai_disiplin_kabid).toFixed(1) : "—"}
              </TableCell>
              <TableCell className="text-right font-mono font-bold text-[#047857]">
                {e.rata_akhir != null ? e.rata_akhir.toFixed(2) : "—"}
              </TableCell>
              <TableCell>
                <Badge
                  variant="outline"
                  className={`rounded-sm text-[9px] font-mono uppercase ${
                    e.status === "selesai"
                      ? "border-[#16A34A] text-[#16A34A] bg-green-50"
                      : e.status
                      ? "border-[#D97706] text-[#D97706] bg-amber-50"
                      : "border-slate-300 text-slate-400"
                  }`}
                >
                  {e.status === "selesai" ? "Selesai" : e.status ? "Menunggu Tier 2" : "Belum dinilai"}
                </Badge>
              </TableCell>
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
  const [tier2, setTier2] = useState(null);
  const [disiplinModal, setDisiplinModal] = useState(null);
  const [disiplinForm, setDisiplinForm] = useState({ nilai_disiplin: "", catatan: "" });
  const [empPresensi, setEmpPresensi] = useState(null);

  const isKabidSDM = user?.role === "kabid_sdm";
  const isHR = ["admin", "kabid_sdm"].includes(user?.role);

  const load = async () => {
    const [p, e] = await Promise.all([api.get("/penilaian"), api.get("/employees").catch(() => ({ data: [] }))]);
    setItems(p.data);
    setEmployees(e.data || []);
    const { data: st } = await api.get("/settings");
    setMaster(st.aspek_penilaian || []);
    setForm(f => ({ ...f, aspek: (st.aspek_penilaian || []).map(nama => ({ nama, nilai: 0 })) }));
  };

  const saveMaster = async () => {
    try {
      await api.put("/penilaian-aspek", { aspek: master });
      toast.success("Aspek penilaian tersimpan");
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal");
    }
  };

  useEffect(() => { load(); }, []);

  // Load presensi summary when Kabid SDM selects an employee in Penilaian Baru
  useEffect(() => {
    if (!isKabidSDM || !form.pegawai_id) {
      setEmpPresensi(null);
      return;
    }
    const yr = parseInt(String(form.periode || "").slice(0, 4), 10) || new Date().getFullYear();
    api.get(`/employees/${form.pegawai_id}/presensi-summary`, { params: { tahun: yr } })
      .then(r => setEmpPresensi(r.data))
      .catch(() => setEmpPresensi(null));
  }, [form.pegawai_id, form.periode, isKabidSDM]);

  const setAspek = (i, k, v) =>
    setForm(f => ({
      ...f,
      aspek: f.aspek.map((a, idx) =>
        idx === i ? { ...a, [k]: k === "nilai" ? (v === "" ? 0 : Math.max(1, Math.min(10, parseFloat(v) || 0))) : v } : a
      ),
    }));

  const submit = async () => {
    if (!form.pegawai_id) return toast.error("Pilih pegawai");
    const missingRequired = form.aspek.some(a => {
      if (!isKabidSDM && isDisiplinAspek(a.nama)) return false;
      return !a.nilai;
    });
    if (missingRequired) return toast.error("Semua aspek wajib dinilai (skala 1-10)");
    try {
      await api.post("/penilaian", form);
      toast.success("Penilaian tersimpan");
      setForm({
        pegawai_id: "",
        periode: String(new Date().getFullYear()),
        aspek: master.map(nama => ({ nama, nilai: 0 })),
        catatan: "",
      });
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal");
    }
  };

  const submitTier2 = async () => {
    if (!tier2) return;
    if (tier2.aspek.some(a => !a.nama)) return toast.error("Aspek wajib diisi");
    const missingReq = tier2.aspek.some(a => {
      if (!isKabidSDM && isDisiplinAspek(a.nama)) return false;
      return !a.nilai;
    });
    if (missingReq) return toast.error("Semua aspek wajib dinilai (skala 1-10)");
    try {
      await api.put(`/penilaian/${tier2.id}/atasan-tidak-langsung`, { aspek: tier2.aspek, catatan: tier2.catatan });
      toast.success("Penilaian 2 tersimpan");
      setTier2(null);
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal");
    }
  };

  const submitDisiplin = async (e) => {
    e.preventDefault();
    if (!disiplinModal) return;
    const val = parseFloat(disiplinForm.nilai_disiplin);
    if (!val || val < 1 || val > 10) return toast.error("Nilai kedisiplinan wajib diisi (1–10)");
    try {
      await api.put(`/penilaian/${disiplinModal.id}/disiplin-kabid`, {
        nilai_disiplin: val,
        catatan: disiplinForm.catatan,
      });
      toast.success("Nilai kedisiplinan Kabid SDM tersimpan");
      setDisiplinModal(null);
      load();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal menyimpan nilai kedisiplinan");
    }
  };

  const removePenilaian = async (p) => {
    if (!window.confirm(`Hapus penilaian ${p.pegawai?.nama || ""} periode ${p.periode}?`)) return;
    try {
      await api.delete(`/penilaian/${p.id}`);
      toast.success("Penilaian dihapus");
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal");
    }
  };

  const directSubs = employees.filter(e => user?.employee_id && e.atasan_langsung === user.employee_id);
  const otherEmps = isHR ? employees.filter(e => !user?.employee_id || e.atasan_langsung !== user.employee_id) : [];
  const ratees = [...directSubs, ...otherEmps];

  const set2Aspek = (i, k, v) =>
    setTier2(t => ({
      ...t,
      aspek: t.aspek.map((a, idx) =>
        idx === i ? { ...a, [k]: k === "nilai" ? (v === "" ? 0 : Math.max(1, Math.min(10, parseFloat(v) || 0))) : v } : a
      ),
    }));

  const filledVals = form.aspek.filter(a => a.nilai > 0);
  const avgForm = filledVals.length ? (filledVals.reduce((a, x) => a + x.nilai, 0) / filledVals.length).toFixed(2) : "0.00";

  return (
    <div className="p-4 sm:p-8 lg:p-12 max-w-[1400px]">
      <div className="mb-8">
        <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#047857] mb-2">/ 011 — Penilaian</p>
        <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight">Penilaian Pegawai</h1>
        <p className="text-slate-600 mt-2 text-sm">
          Penilaian reguler oleh Atasan Langsung & Tier 2, serta penilaian khusus aspek Kedisiplinan (kehadiran & keterlambatan) oleh Kabid SDM.
        </p>
      </div>

      {isKabidSDM && (
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 mb-6" data-testid="aspek-master-card">
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-4">Aspek Penilaian (hanya Kabid SDM)</p>
          {master.map((n, i) => (
            <div key={i} className="flex gap-2 mb-2">
              <Input
                data-testid={`master-aspek-${i}`}
                value={n}
                onChange={e => setMaster(master.map((x, idx) => idx === i ? e.target.value : x))}
                className="rounded-sm h-9"
                placeholder="Nama aspek"
              />
              <Button
                variant="ghost"
                size="icon"
                data-testid={`master-aspek-del-${i}`}
                onClick={() => setMaster(master.filter((_, idx) => idx !== i))}
                className="h-9 w-9 text-slate-400 hover:text-[#DC2626]"
              >
                <Trash size={14} weight="bold" />
              </Button>
            </div>
          ))}
          <div className="flex gap-2 mt-3">
            <Button
              variant="outline"
              size="sm"
              data-testid="master-aspek-add"
              onClick={() => setMaster([...master, ""])}
              className="rounded-sm border-dashed h-9"
            >
              <Plus size={12} weight="bold" className="mr-1.5" /> Tambah Aspek
            </Button>
            <Button
              size="sm"
              data-testid="master-aspek-save"
              onClick={saveMaster}
              className="rounded-sm h-9 bg-[#047857] hover:bg-[#065F46] text-white"
            >
              <FloppyDisk size={12} weight="bold" className="mr-1.5" /> Simpan Aspek
            </Button>
          </div>
        </Card>
      )}

      {(isHR || ratees.length > 0) && (
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 mb-6">
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-4">
            Penilaian Reguler Baru {isKabidSDM ? "(Kabid SDM — Bawahan Langsung & Pegawai)" : isHR ? "(Admin SDM)" : "(sebagai Atasan Langsung)"}
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
            <div>
              <Label className="text-xs mb-1.5 block">Pegawai</Label>
              <Select value={form.pegawai_id} onValueChange={v => setForm({ ...form, pegawai_id: v })}>
                <SelectTrigger data-testid="p-pegawai" className="rounded-sm h-9">
                  <SelectValue placeholder="Pilih pegawai" />
                </SelectTrigger>
                <SelectContent>
                  {directSubs.map(e => (
                    <SelectItem key={e.id} value={e.id}>
                      ★ {e.nama} — {e.jabatan} (Bawahan Langsung)
                    </SelectItem>
                  ))}
                  {otherEmps.map(e => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.nama} — {e.jabatan}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs mb-1.5 block">Periode</Label>
              <Input value={form.periode} onChange={e => setForm({ ...form, periode: e.target.value })} className="rounded-sm h-9" />
            </div>
          </div>

          {isKabidSDM && empPresensi && (
            <div className="mb-4 p-3 rounded-sm border border-emerald-200 bg-emerald-50/60 flex flex-wrap items-center gap-4 text-xs text-emerald-950">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#047857]">
                <ClockCounterClockwise size={15} weight="bold" />
                Data Presensi Tahun {empPresensi.tahun}:
              </span>
              <span className="font-mono">Hadir: <strong>{empPresensi.total_hadir} hari</strong></span>
              <span className="font-mono">Terlambat: <strong className={empPresensi.total_terlambat > 0 ? "text-amber-700" : "text-emerald-700"}>{empPresensi.total_terlambat}×</strong></span>
              <span className="font-mono">Total Menit Telat: <strong>{empPresensi.total_menit_terlambat} mnt</strong></span>
            </div>
          )}

          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-2">Aspek Penilaian (skala 1-10)</p>
          {form.aspek.map((a, i) => {
            const isDisc = isDisiplinAspek(a.nama);
            return (
              <div key={i} className="grid grid-cols-12 gap-2 mb-2 items-center">
                <div className="col-span-8 sm:col-span-9 flex items-center gap-2">
                  <Input value={a.nama} readOnly className="rounded-sm h-9 bg-slate-50" data-testid={`aspek-nama-${i}`} />
                  {isDisc && (
                    <Badge variant="outline" className="hidden sm:inline-flex shrink-0 rounded-sm text-[9px] font-mono border-purple-300 bg-purple-50 text-purple-800">
                      {isKabidSDM ? "Dinilai Kabid SDM" : "Opsional (Dinilai Kabid SDM)"}
                    </Badge>
                  )}
                </div>
                <div className="col-span-4 sm:col-span-3">
                  <Input
                    type="number"
                    min={1}
                    max={10}
                    step="0.5"
                    value={a.nilai || ""}
                    onChange={e => setAspek(i, "nilai", e.target.value)}
                    className="rounded-sm h-9 font-mono text-center"
                    placeholder={!isKabidSDM && isDisc ? "Opsional" : "1-10"}
                    data-testid={`aspek-nilai-${i}`}
                  />
                </div>
              </div>
            );
          })}
          <div className="mb-3">
            <Label className="text-xs mb-1.5 block">Catatan</Label>
            <Textarea rows={2} value={form.catatan} onChange={e => setForm({ ...form, catatan: e.target.value })} className="rounded-sm" />
          </div>
          <div className="flex items-center justify-between pt-3 border-t border-slate-100">
            <p className="text-sm">
              Rata-rata: <span className="font-mono font-bold text-lg text-[#047857]">{avgForm}</span>
            </p>
            <Button data-testid="p-submit" onClick={submit} className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white">
              <FloppyDisk size={14} weight="bold" className="mr-2" /> Simpan Penilaian
            </Button>
          </div>
        </Card>
      )}

      {tier2 && (
        <Card className="rounded-sm border border-[#0EA5E9] shadow-none bg-sky-50 p-6 mb-6">
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-[#0EA5E9] mb-3">
            Penilaian Tier 2 — {tier2.pegawai?.nama} ({tier2.periode})
          </p>
          {tier2.presensi_ringkas && (
            <div className="mb-4 p-2.5 rounded-sm border border-sky-200 bg-white/80 flex flex-wrap items-center gap-4 text-xs text-slate-700">
              <span className="font-semibold text-sky-900">Ringkasan Presensi ({tier2.periode}):</span>
              <span className="font-mono">Hadir: <strong>{tier2.presensi_ringkas.hadir} hari</strong></span>
              <span className="font-mono">Terlambat: <strong>{tier2.presensi_ringkas.terlambat}× ({tier2.presensi_ringkas.menit_terlambat} mnt)</strong></span>
            </div>
          )}
          {tier2.aspek.map((a, i) => {
            const isDisc = isDisiplinAspek(a.nama);
            return (
              <div key={i} className="grid grid-cols-12 gap-2 mb-2 items-center">
                <div className="col-span-8 flex items-center gap-2">
                  <Input value={a.nama} readOnly className="rounded-sm h-9 bg-white/60" />
                  {isDisc && !isKabidSDM && (
                    <Badge variant="outline" className="hidden sm:inline-flex shrink-0 rounded-sm text-[9px] font-mono border-purple-300 bg-white text-purple-700">
                      Opsional
                    </Badge>
                  )}
                </div>
                <div className="col-span-4">
                  <Input
                    type="number"
                    min={1}
                    max={10}
                    step="0.5"
                    value={a.nilai || ""}
                    onChange={e => set2Aspek(i, "nilai", e.target.value)}
                    className="rounded-sm h-9 font-mono text-center"
                    placeholder={!isKabidSDM && isDisc ? "Opsional" : "1-10"}
                  />
                </div>
              </div>
            );
          })}
          <div className="mb-3">
            <Label className="text-xs mb-1.5 block">Catatan Atasan Tidak Langsung / Tier 2</Label>
            <Textarea rows={2} value={tier2.catatan || ""} onChange={e => setTier2({ ...tier2, catatan: e.target.value })} className="rounded-sm" />
          </div>
          <div className="flex gap-2">
            <Button onClick={submitTier2} className="rounded-sm bg-[#0EA5E9] hover:bg-[#0284c7] text-white">
              <FloppyDisk size={14} weight="bold" className="mr-2" /> Simpan Tier 2
            </Button>
            <Button variant="ghost" onClick={() => setTier2(null)}>Batal</Button>
          </div>
        </Card>
      )}

      <RekapPenilaianCard />
      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-x-auto">
        <div className="p-4 border-b border-[#E4E4E7]">
          <h3 className="font-display text-lg font-bold flex items-center gap-2">
            <Star size={18} weight="bold" /> Rekap Penilaian
          </h3>
        </div>
        <Table>
          <TableHeader>
            <TableRow className="border-[#E4E4E7] bg-slate-50/80 hover:bg-slate-50/80">
              <TableHead>Pegawai</TableHead>
              <TableHead>Periode</TableHead>
              <TableHead className="text-right">Nilai Atasan</TableHead>
              <TableHead className="text-right">Nilai Tier 2</TableHead>
              <TableHead className="text-right">Disiplin (Kabid SDM)</TableHead>
              <TableHead className="text-right">Rata Akhir</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Aksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="text-center py-8 text-slate-400 font-mono text-xs">
                  Belum ada penilaian.
                </TableCell>
              </TableRow>
            ) : (
              items.map(p => (
                <TableRow key={p.id} className="border-[#E4E4E7]">
                  <TableCell className="font-medium">
                    {p.pegawai?.nama || "-"}
                    {p.presensi_ringkas && (
                      <span className="block text-[10px] font-mono text-slate-500 mt-0.5">
                        Hadir {p.presensi_ringkas.hadir} hr · Telat {p.presensi_ringkas.terlambat}× ({p.presensi_ringkas.menit_terlambat} mnt)
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-sm">{p.periode}</TableCell>
                  <TableCell className="text-right font-mono">{p.rata_atasan.toFixed(2)}</TableCell>
                  <TableCell className="text-right font-mono">
                    {p.rata_atasan_tidak_langsung ? p.rata_atasan_tidak_langsung.toFixed(2) : "—"}
                  </TableCell>
                  <TableCell className="text-right font-mono">
                    {p.nilai_disiplin_kabid > 0 ? (
                      <Badge variant="outline" className="rounded-sm text-[10px] font-mono border-purple-300 bg-purple-50 text-purple-800">
                        {Number(p.nilai_disiplin_kabid).toFixed(1)}
                      </Badge>
                    ) : (
                      <span className="text-xs text-slate-400 italic">Menunggu Kabid</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right font-mono font-bold text-[#047857]">{p.rata_akhir.toFixed(2)}</TableCell>
                  <TableCell>
                    <Badge
                      variant="outline"
                      className={`rounded-sm text-[9px] font-mono uppercase tracking-wider ${
                        p.status === "selesai" ? "border-[#16A34A] text-[#16A34A] bg-green-50" : "border-[#D97706] text-[#D97706] bg-amber-50"
                      }`}
                    >
                      {p.status === "selesai" ? "Selesai" : "Menunggu Tier 2"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      {p.can_disiplin_kabid && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setDisiplinModal(p);
                            setDisiplinForm({
                              nilai_disiplin: p.nilai_disiplin_kabid > 0 ? String(p.nilai_disiplin_kabid) : "",
                              catatan: p.catatan_disiplin_kabid || "",
                            });
                          }}
                          className="rounded-sm border-purple-300 text-purple-800 hover:bg-purple-50 h-7 text-[10px]"
                        >
                          <ShieldCheck size={12} weight="bold" className="mr-1" />
                          {p.nilai_disiplin_kabid > 0 ? "Edit Disiplin" : "Nilai Disiplin"}
                        </Button>
                      )}
                      {p.can_tier2 && (
                        <Button
                          size="sm"
                          data-testid={`tier2-btn-${p.id}`}
                          onClick={() => setTier2({ ...p, aspek: master.map(nama => ({ nama, nilai: 0 })), catatan: "" })}
                          className="rounded-sm bg-[#0EA5E9] hover:bg-[#0284c7] text-white h-7 text-[10px]"
                        >
                          Penilaian Tier 2
                        </Button>
                      )}
                      {p.can_delete && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => removePenilaian(p)}
                          data-testid={`penilaian-delete-${p.id}`}
                          className="h-7 text-[10px] text-slate-500 hover:text-[#DC2626]"
                        >
                          <Trash size={12} weight="bold" className="mr-1" />
                          Hapus
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>

      {/* Dialog Penilaian Aspek Kedisiplinan oleh Kabid SDM */}
      <Dialog open={!!disiplinModal} onOpenChange={(o) => !o && setDisiplinModal(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <ShieldCheck size={20} weight="bold" className="text-purple-700" />
              Nilai Kedisiplinan (Kabid SDM)
            </DialogTitle>
          </DialogHeader>
          {disiplinModal && (
            <form onSubmit={submitDisiplin} className="space-y-4 py-1">
              <div className="p-3 rounded-sm bg-slate-50 border border-slate-200 text-xs space-y-1">
                <p className="font-semibold text-slate-900 text-sm">{disiplinModal.pegawai?.nama} <span className="font-mono text-xs text-slate-500">({disiplinModal.periode})</span></p>
                <div className="flex flex-wrap gap-4 pt-1 font-mono text-slate-700">
                  <span>Hadir: <strong>{disiplinModal.presensi_ringkas?.hadir ?? 0} hari</strong></span>
                  <span>Terlambat: <strong className={disiplinModal.presensi_ringkas?.terlambat > 0 ? "text-amber-700" : "text-emerald-700"}>{disiplinModal.presensi_ringkas?.terlambat ?? 0}×</strong></span>
                  <span>Menit Telat: <strong>{disiplinModal.presensi_ringkas?.menit_terlambat ?? 0} mnt</strong></span>
                </div>
              </div>

              <div>
                <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">
                  Skor Kedisiplinan & Kehadiran (1 – 10) *
                </Label>
                <Input
                  required
                  type="number"
                  min={1}
                  max={10}
                  step="0.5"
                  value={disiplinForm.nilai_disiplin}
                  onChange={e => setDisiplinForm({ ...disiplinForm, nilai_disiplin: e.target.value })}
                  placeholder="Contoh: 8.5"
                  className="rounded-sm font-mono"
                />
              </div>

              <div>
                <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">
                  Catatan Kedisiplinan (Opsional)
                </Label>
                <Textarea
                  rows={2}
                  value={disiplinForm.catatan}
                  onChange={e => setDisiplinForm({ ...disiplinForm, catatan: e.target.value })}
                  placeholder="Catatan kehadiran, ketepatan waktu, atau izin..."
                  className="rounded-sm text-sm"
                />
              </div>

              <DialogFooter className="pt-3 border-t border-slate-100 flex gap-2">
                <Button type="button" variant="outline" onClick={() => setDisiplinModal(null)} className="rounded-sm">
                  Batal
                </Button>
                <Button type="submit" className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white">
                  <FloppyDisk size={14} weight="bold" className="mr-1.5" /> Simpan Nilai Disiplin
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
