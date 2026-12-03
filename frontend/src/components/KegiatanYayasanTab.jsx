import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import {
  CalendarCheck, Plus, Trash, PencilSimple, FloppyDisk, ListChecks,
  MagnifyingGlass, CheckSquare, XSquare
} from "@phosphor-icons/react";
import { toast } from "sonner";

export default function KegiatanYayasanTab({ isAdminSDM, onAttendanceSaved }) {
  const curYear = new Date().getFullYear();
  const [tahun, setTahun] = useState(curYear);
  const [events, setEvents] = useState([]);
  const [rekap, setRekap] = useState({ tahun: curYear, total_kegiatan: 0, data: [] });
  const [allEmployees, setAllEmployees] = useState([]);
  const [loading, setLoading] = useState(true);

  // Form Tambah / Edit Kegiatan
  const [form, setForm] = useState({ id: null, nama: "", tanggal: "", tahun: curYear, keterangan: "" });
  const [savingForm, setSavingForm] = useState(false);

  // Dialog Checklist Kehadiran
  const [checklistEvent, setChecklistEvent] = useState(null);
  const [checkedIds, setCheckedIds] = useState(new Set());
  const [empSearch, setEmpSearch] = useState("");
  const [empUnit, setEmpUnit] = useState("all");
  const [savingChecklist, setSavingChecklist] = useState(false);

  // Search rekap table
  const [rekapSearch, setRekapSearch] = useState("");

  const loadData = async (yr = tahun) => {
    setLoading(true);
    try {
      const [evRes, rekRes] = await Promise.all([
        api.get("/kegiatan-yayasan", { params: { tahun: yr } }),
        api.get("/kegiatan-yayasan/rekap", { params: { tahun: yr } }),
      ]);
      setEvents(evRes.data || []);
      setRekap(rekRes.data || { tahun: yr, total_kegiatan: 0, data: [] });
    } catch {
      toast.error("Gagal memuat data kegiatan Yayasan");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(tahun);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tahun]);

  useEffect(() => {
    if (!isAdminSDM) return;
    api.get("/employees", { params: { status_aktif: "aktif" } })
      .then(({ data }) => setAllEmployees(data || []))
      .catch(() => {});
  }, [isAdminSDM]);

  const submitEvent = async (e) => {
    e.preventDefault();
    if (!form.nama.trim()) return toast.error("Nama kegiatan wajib diisi");
    if (!form.tanggal) return toast.error("Tanggal kegiatan wajib diisi");
    setSavingForm(true);
    try {
      const payload = {
        nama: form.nama.trim(),
        tanggal: form.tanggal,
        tahun: Number(form.tahun) || tahun,
        keterangan: form.keterangan.trim(),
      };
      if (form.id) {
        await api.put(`/kegiatan-yayasan/${form.id}`, payload);
        toast.success("Kegiatan Yayasan diperbarui");
      } else {
        await api.post("/kegiatan-yayasan", payload);
        toast.success("Kegiatan Yayasan ditambahkan");
      }
      setForm({ id: null, nama: "", tanggal: "", tahun, keterangan: "" });
      await loadData(tahun);
      onAttendanceSaved?.();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal menyimpan kegiatan");
    } finally {
      setSavingForm(false);
    }
  };

  const deleteEvent = async (ev) => {
    if (!window.confirm(`Hapus kegiatan "${ev.nama}" (${ev.tanggal})?`)) return;
    try {
      await api.delete(`/kegiatan-yayasan/${ev.id}`);
      toast.success("Kegiatan Yayasan dihapus");
      await loadData(tahun);
      onAttendanceSaved?.();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal menghapus kegiatan");
    }
  };

  const openChecklist = (ev) => {
    setChecklistEvent(ev);
    setCheckedIds(new Set(ev.peserta_hadir || []));
    setEmpSearch("");
    setEmpUnit("all");
  };

  const unitOptions = useMemo(() => {
    return [...new Set(allEmployees.map(e => e.unit).filter(Boolean))].sort((a, b) => a.localeCompare(b, "id"));
  }, [allEmployees]);

  const filteredModalEmps = useMemo(() => {
    const s = empSearch.toLowerCase().trim();
    return allEmployees.filter(e => {
      if (empUnit !== "all" && (e.unit || "") !== empUnit) return false;
      if (!s) return true;
      return (
        e.nama?.toLowerCase().includes(s) ||
        e.nip?.toLowerCase().includes(s) ||
        e.jabatan?.toLowerCase().includes(s) ||
        e.unit?.toLowerCase().includes(s)
      );
    });
  }, [allEmployees, empSearch, empUnit]);

  const toggleEmpCheck = (empId) => {
    setCheckedIds(prev => {
      const next = new Set(prev);
      if (next.has(empId)) next.delete(empId);
      else next.add(empId);
      return next;
    });
  };

  const checkAllVisible = (markPresent) => {
    setCheckedIds(prev => {
      const next = new Set(prev);
      filteredModalEmps.forEach(e => {
        if (markPresent) next.add(e.id);
        else next.delete(e.id);
      });
      return next;
    });
  };

  const saveChecklist = async () => {
    if (!checklistEvent) return;
    setSavingChecklist(true);
    try {
      await api.put(`/kegiatan-yayasan/${checklistEvent.id}/kehadiran`, {
        peserta_hadir: [...checkedIds],
      });
      toast.success(`Checklist kehadiran "${checklistEvent.nama}" tersimpan (${checkedIds.size} hadir)`);
      setChecklistEvent(null);
      await loadData(tahun);
      onAttendanceSaved?.();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal menyimpan checklist kehadiran");
    } finally {
      setSavingChecklist(false);
    }
  };

  const filteredRekap = useMemo(() => {
    const s = rekapSearch.toLowerCase().trim();
    const list = rekap.data || [];
    if (!s) return list;
    return list.filter(r =>
      r.nama?.toLowerCase().includes(s) ||
      r.nip?.toLowerCase().includes(s) ||
      r.unit?.toLowerCase().includes(s) ||
      r.jabatan?.toLowerCase().includes(s)
    );
  }, [rekap.data, rekapSearch]);

  const years = [curYear - 1, curYear, curYear + 1, curYear + 2];

  return (
    <div className="space-y-6" data-testid="kegiatan-yayasan-tab">
      {/* Header & Year Filter */}
      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-[#047857] mb-1">
            Kehadiran Kegiatan Yayasan — 1 Tahun
          </p>
          <h2 className="font-display text-xl font-bold flex items-center gap-2">
            <CalendarCheck size={20} weight="bold" className="text-[#047857]" />
            Daftar Kegiatan Yayasan Tahun {tahun}
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Rumus nilai kinerja kegiatan Yayasan: <span className="font-mono text-slate-700 font-semibold">(Jumlah Hadir ÷ Total Kegiatan dalam 1 Tahun) × 10</span>
          </p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <Badge variant="outline" className="rounded-sm font-mono text-xs border-emerald-200 bg-emerald-50 text-[#047857] px-3 py-1">
            {events.length} Kegiatan
          </Badge>
          <Select value={String(tahun)} onValueChange={v => {
            const yr = parseInt(v, 10);
            setTahun(yr);
            setForm(f => ({ ...f, tahun: yr }));
          }}>
            <SelectTrigger className="w-32 rounded-sm h-9 font-mono" data-testid="kegiatan-tahun-select">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {years.map(y => <SelectItem key={y} value={String(y)}>Tahun {y}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </Card>

      {/* Form Tambah / Edit Kegiatan (Admin SDM & Kabid SDM) */}
      {isAdminSDM && (
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6" data-testid="kegiatan-form-card">
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-4">
            {form.id ? "Edit Kegiatan Yayasan" : "Input Kegiatan Yayasan Baru (Admin SDM / Kabid SDM)"}
          </p>
          <form onSubmit={submitEvent} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-4">
              <Label className="text-xs mb-1.5 block">Nama Kegiatan *</Label>
              <Input
                data-testid="kegiatan-nama-input"
                value={form.nama}
                onChange={e => setForm({ ...form, nama: e.target.value })}
                placeholder="Contoh: Raker Yayasan / Pembinaan Pegawai"
                className="rounded-sm h-9"
              />
            </div>
            <div className="md:col-span-2">
              <Label className="text-xs mb-1.5 block">Tanggal *</Label>
              <Input
                data-testid="kegiatan-tanggal-input"
                type="date"
                value={form.tanggal}
                onChange={e => {
                  const val = e.target.value;
                  const parsedYr = val ? parseInt(val.slice(0, 4), 10) : tahun;
                  setForm(f => ({ ...f, tanggal: val, tahun: f.id ? f.tahun : (parsedYr || f.tahun) }));
                }}
                className="rounded-sm h-9 font-mono text-xs"
              />
            </div>
            <div className="md:col-span-2">
              <Label className="text-xs mb-1.5 block">Tahun Penilaian</Label>
              <Input
                type="number"
                min={2020}
                max={2099}
                value={form.tahun}
                onChange={e => setForm({ ...form, tahun: parseInt(e.target.value, 10) || tahun })}
                className="rounded-sm h-9 font-mono"
              />
            </div>
            <div className="md:col-span-4">
              <Label className="text-xs mb-1.5 block">Keterangan (Opsional)</Label>
              <Input
                value={form.keterangan}
                onChange={e => setForm({ ...form, keterangan: e.target.value })}
                placeholder="Lokasi atau catatan kegiatan..."
                className="rounded-sm h-9"
              />
            </div>
            <div className="md:col-span-12 flex items-center gap-2 justify-end pt-2">
              {form.id && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setForm({ id: null, nama: "", tanggal: "", tahun, keterangan: "" })}
                  className="rounded-sm h-9"
                >
                  Batal
                </Button>
              )}
              <Button
                type="submit"
                disabled={savingForm}
                data-testid="kegiatan-submit-btn"
                className="rounded-sm h-9 bg-[#047857] hover:bg-[#065F46] text-white"
              >
                {form.id ? <FloppyDisk size={14} weight="bold" className="mr-1.5" /> : <Plus size={14} weight="bold" className="mr-1.5" />}
                {savingForm ? "Menyimpan..." : form.id ? "Simpan Perubahan" : "Tambah Kegiatan"}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Daftar Kegiatan Yayasan */}
      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-hidden">
        <div className="p-4 border-b border-[#E4E4E7] flex items-center justify-between">
          <h3 className="font-display text-lg font-bold">Jadwal &amp; Checklist Kegiatan ({tahun})</h3>
          <span className="text-xs font-mono text-slate-500">{events.length} kegiatan</span>
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="border-[#E4E4E7] bg-slate-50/80 hover:bg-slate-50/80">
                <TableHead className="w-12 font-mono text-[10px] uppercase tracking-wider text-slate-500">#</TableHead>
                <TableHead className="font-mono text-[10px] uppercase tracking-wider text-slate-500">Tanggal</TableHead>
                <TableHead className="font-mono text-[10px] uppercase tracking-wider text-slate-500">Nama Kegiatan</TableHead>
                <TableHead className="font-mono text-[10px] uppercase tracking-wider text-slate-500">Keterangan</TableHead>
                <TableHead className="font-mono text-[10px] uppercase tracking-wider text-slate-500 text-right">Hadir</TableHead>
                {isAdminSDM && <TableHead className="font-mono text-[10px] uppercase tracking-wider text-slate-500 text-right">Aksi</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow><TableCell colSpan={isAdminSDM ? 6 : 5} className="text-center py-8 text-xs font-mono text-slate-400">Memuat...</TableCell></TableRow>
              ) : events.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={isAdminSDM ? 6 : 5} className="text-center py-10 text-xs font-mono text-slate-400">
                    Belum ada kegiatan Yayasan yang diinput untuk tahun {tahun}.
                  </TableCell>
                </TableRow>
              ) : events.map((ev, idx) => (
                <TableRow key={ev.id} data-testid={`kegiatan-row-${ev.id}`} className="border-[#E4E4E7] hover:bg-slate-50">
                  <TableCell className="font-mono text-xs text-slate-400">{idx + 1}</TableCell>
                  <TableCell className="font-mono text-xs whitespace-nowrap">{ev.tanggal}</TableCell>
                  <TableCell className="font-medium text-sm">{ev.nama}</TableCell>
                  <TableCell className="text-xs text-slate-600">{ev.keterangan || "—"}</TableCell>
                  <TableCell className="text-right font-mono text-xs">
                    <Badge variant="outline" className="rounded-sm border-emerald-200 bg-emerald-50 text-[#047857]">
                      {ev.total_hadir ?? (ev.peserta_hadir || []).length}
                      {allEmployees.length > 0 ? ` / ${allEmployees.length}` : ""} hadir
                    </Badge>
                  </TableCell>
                  {isAdminSDM && (
                    <TableCell className="text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          size="sm"
                          onClick={() => openChecklist(ev)}
                          data-testid={`checklist-btn-${ev.id}`}
                          className="rounded-sm h-7 px-2.5 text-[11px] bg-[#047857] hover:bg-[#065F46] text-white"
                        >
                          <ListChecks size={13} weight="bold" className="mr-1" /> Checklist Kehadiran
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setForm({
                            id: ev.id,
                            nama: ev.nama || "",
                            tanggal: ev.tanggal || "",
                            tahun: ev.tahun || tahun,
                            keterangan: ev.keterangan || "",
                          })}
                          className="h-7 w-7 p-0 rounded-sm"
                          title="Edit kegiatan"
                        >
                          <PencilSimple size={14} weight="bold" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => deleteEvent(ev)}
                          className="h-7 w-7 p-0 rounded-sm text-[#DC2626] hover:bg-red-50"
                          title="Hapus kegiatan"
                        >
                          <Trash size={14} weight="bold" />
                        </Button>
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* Rekap Nilai Kehadiran Kegiatan Yayasan per Pegawai */}
      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-hidden" data-testid="kegiatan-rekap-card">
        <div className="p-4 border-b border-[#E4E4E7] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-bold">Rekap Kehadiran &amp; Nilai Kegiatan Yayasan ({tahun})</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Total kegiatan tahun {tahun}: <strong className="font-mono">{rekap.total_kegiatan || 0}</strong> kegiatan
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <MagnifyingGlass size={15} weight="bold" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input
              placeholder="Cari pegawai / unit..."
              value={rekapSearch}
              onChange={e => setRekapSearch(e.target.value)}
              className="pl-9 rounded-sm h-9 text-xs"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="border-[#E4E4E7] bg-slate-50/80 hover:bg-slate-50/80">
                <TableHead className="w-10 font-mono text-[10px] uppercase tracking-wider text-slate-500">#</TableHead>
                <TableHead className="font-mono text-[10px] uppercase tracking-wider text-slate-500">Pegawai</TableHead>
                <TableHead className="font-mono text-[10px] uppercase tracking-wider text-slate-500">Unit</TableHead>
                <TableHead className="font-mono text-[10px] uppercase tracking-wider text-slate-500">Jabatan</TableHead>
                <TableHead className="font-mono text-[10px] uppercase tracking-wider text-slate-500 text-right">Hadir</TableHead>
                <TableHead className="font-mono text-[10px] uppercase tracking-wider text-slate-500 text-right">Tidak Hadir</TableHead>
                <TableHead className="font-mono text-[10px] uppercase tracking-wider text-slate-500 text-right">Total</TableHead>
                <TableHead className="font-mono text-[10px] uppercase tracking-wider text-slate-500 text-right">Rasio (%)</TableHead>
                <TableHead className="font-mono text-[10px] uppercase tracking-wider text-slate-500 text-right">Nilai (0–10)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredRekap.length === 0 ? (
                <TableRow><TableCell colSpan={9} className="text-center py-8 text-xs font-mono text-slate-400">Tidak ada data pegawai.</TableCell></TableRow>
              ) : filteredRekap.map((r, i) => (
                <TableRow key={r.id} className="border-[#E4E4E7] hover:bg-slate-50">
                  <TableCell className="font-mono text-xs text-slate-400">{i + 1}</TableCell>
                  <TableCell className="font-medium text-sm">
                    {r.nama}
                    <span className="block font-mono text-[11px] text-slate-500">{r.nip}</span>
                  </TableCell>
                  <TableCell className="text-xs text-slate-600">{r.unit}</TableCell>
                  <TableCell className="text-xs text-slate-600">{r.jabatan}</TableCell>
                  <TableCell className="text-right font-mono text-xs text-[#047857] font-semibold">{r.hadir_count}</TableCell>
                  <TableCell className="text-right font-mono text-xs text-slate-500">{r.tidak_hadir_count}</TableCell>
                  <TableCell className="text-right font-mono text-xs">{r.total_kegiatan}</TableCell>
                  <TableCell className="text-right font-mono text-xs">
                    {r.persen != null ? `${r.persen}%` : "—"}
                  </TableCell>
                  <TableCell className="text-right font-mono">
                    {r.nilai != null ? (
                      <Badge
                        variant="outline"
                        className={`rounded-sm font-mono text-xs font-bold ${
                          r.nilai >= 7 ? "border-[#16A34A] bg-green-50 text-[#16A34A]" : "border-amber-300 bg-amber-50 text-amber-800"
                        }`}
                      >
                        {Number(r.nilai).toFixed(2)}
                      </Badge>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* Dialog Checklist Kehadiran Pegawai per Kegiatan */}
      <Dialog open={!!checklistEvent} onOpenChange={(o) => !o && setChecklistEvent(null)}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="font-display text-lg flex items-center gap-2">
              <ListChecks size={20} weight="bold" className="text-[#047857]" />
              Checklist Kehadiran: {checklistEvent?.nama}
            </DialogTitle>
            <p className="text-xs font-mono text-slate-500">
              Tanggal: {checklistEvent?.tanggal} · Centang pegawai yang Hadir ({checkedIds.size} dari {allEmployees.length} hadir)
            </p>
          </DialogHeader>

          <div className="flex flex-wrap items-center gap-2 py-2 border-y border-slate-100">
            <div className="relative flex-1 min-w-[180px]">
              <MagnifyingGlass size={14} weight="bold" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <Input
                placeholder="Cari nama / NIP / jabatan..."
                value={empSearch}
                onChange={e => setEmpSearch(e.target.value)}
                className="pl-8 rounded-sm h-9 text-xs"
              />
            </div>
            <Select value={empUnit} onValueChange={setEmpUnit}>
              <SelectTrigger className="w-44 rounded-sm h-9 text-xs">
                <SelectValue placeholder="Semua Unit" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Unit</SelectItem>
                {unitOptions.map(u => <SelectItem key={u} value={u}>{u}</SelectItem>)}
              </SelectContent>
            </Select>
            <Button type="button" size="sm" variant="outline" onClick={() => checkAllVisible(true)} className="rounded-sm h-9 text-xs border-emerald-300 text-[#047857]">
              <CheckSquare size={14} weight="bold" className="mr-1" /> Hadir Semua
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => checkAllVisible(false)} className="rounded-sm h-9 text-xs">
              <XSquare size={14} weight="bold" className="mr-1" /> Kosongkan
            </Button>
          </div>

          <div className="flex-1 overflow-y-auto border border-slate-200 rounded-sm divide-y divide-slate-100">
            {filteredModalEmps.length === 0 ? (
              <p className="text-center py-8 text-xs font-mono text-slate-400">Tidak ada pegawai yang cocok.</p>
            ) : filteredModalEmps.map(emp => {
              const hadir = checkedIds.has(emp.id);
              return (
                <label
                  key={emp.id}
                  className={`flex items-center justify-between gap-3 px-3 py-2 cursor-pointer hover:bg-slate-50 ${hadir ? "bg-emerald-50/40" : ""}`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Checkbox
                      checked={hadir}
                      onCheckedChange={() => toggleEmpCheck(emp.id)}
                      data-testid={`kegiatan-chk-${emp.nip}`}
                      className="border-slate-400 data-[state=checked]:bg-[#047857] data-[state=checked]:border-[#047857]"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{emp.nama}</p>
                      <p className="text-[11px] font-mono text-slate-500 truncate">
                        {emp.nip} · {emp.jabatan}{emp.unit ? ` · ${emp.unit}` : ""}
                      </p>
                    </div>
                  </div>
                  <Badge
                    variant="outline"
                    className={`rounded-sm shrink-0 text-[10px] font-mono uppercase ${
                      hadir ? "border-[#16A34A] bg-green-50 text-[#16A34A]" : "border-slate-200 bg-slate-50 text-slate-400"
                    }`}
                  >
                    {hadir ? "Hadir" : "Tidak Hadir"}
                  </Badge>
                </label>
              );
            })}
          </div>

          <DialogFooter className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
            <span className="text-xs font-mono text-slate-500 mr-auto">
              Total dicentang hadir: <strong className="text-[#047857]">{checkedIds.size}</strong> pegawai
            </span>
            <Button type="button" variant="outline" onClick={() => setChecklistEvent(null)} className="rounded-sm">
              Batal
            </Button>
            <Button
              type="button"
              onClick={saveChecklist}
              disabled={savingChecklist}
              data-testid="save-checklist-btn"
              className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white"
            >
              <FloppyDisk size={14} weight="bold" className="mr-1.5" />
              {savingChecklist ? "Menyimpan..." : "Simpan Checklist"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
