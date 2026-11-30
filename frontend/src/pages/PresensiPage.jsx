import { useEffect, useRef, useState } from "react";
import { api, BACKEND_URL } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { UploadSimple, Trash, Fingerprint, PencilSimple, FloppyDisk, X, Plus, DownloadSimple } from "@phosphor-icons/react";
import { toast } from "sonner";
import KehadiranBulananCard from "@/components/KehadiranBulananCard";

const err = (e, d) => toast.error(e.response?.data?.detail || d);

function RekapTerlambatCard({ bulan }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    let on = true;
    api.get("/reports/lateness-monthly", { params: { bulan } })
      .then(r => { if (on) setData(r.data); })
      .catch(() => { if (on) setData(null); });
    return () => { on = false; };
  }, [bulan]);
  if (!data) return null;
  return (
    <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 mb-6" data-testid="rekap-terlambat-card">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">Rekap Terlambat Bulanan per Unit — {bulan}</p>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="rounded-sm text-[10px] font-mono border-[#DC2626] text-[#DC2626]">{data.total_terlambat} keterlambatan</Badge>
          <Button variant="outline" size="sm" data-testid="export-terlambat-btn" onClick={() => window.open(`${BACKEND_URL}/api/reports/lateness-monthly/export?bulan=${bulan}`, "_blank")} className="rounded-sm h-8 text-xs"><DownloadSimple size={13} weight="bold" className="mr-1.5" />Excel</Button>
        </div>
      </div>
      {data.per_unit.length === 0 ? (
        <p className="text-slate-400 font-mono text-xs py-4 text-center">Belum ada data presensi di bulan ini.</p>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div>
            <p className="text-xs font-semibold text-slate-700 mb-2">Ranking Unit</p>
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50/80">
                  <TableHead className="w-8">#</TableHead><TableHead>Unit</TableHead>
                  <TableHead className="text-right">Terlambat</TableHead><TableHead className="text-right">% Telat</TableHead><TableHead className="text-right">Menit</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.per_unit.map((u, i) => (
                  <TableRow key={u.unit} data-testid={`rekap-unit-${i}`}>
                    <TableCell className="font-mono text-xs text-slate-400">{i + 1}</TableCell>
                    <TableCell className="font-medium">{u.unit}</TableCell>
                    <TableCell className="text-right font-mono">{u.terlambat}</TableCell>
                    <TableCell className="text-right font-mono text-[#D97706]">{u.persen_terlambat}%</TableCell>
                    <TableCell className="text-right font-mono text-slate-500">{u.menit_terlambat}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div>
            <p className="text-xs font-semibold text-slate-700 mb-2">Pegawai Paling Sering Terlambat</p>
            {data.per_pegawai.length === 0 ? (
              <p className="text-slate-400 font-mono text-xs py-4">Tidak ada keterlambatan bulan ini. 🎉</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="bg-slate-50/80">
                    <TableHead className="w-8">#</TableHead><TableHead>Nama</TableHead><TableHead>Unit</TableHead>
                    <TableHead className="text-right">Terlambat</TableHead><TableHead className="text-right">Menit</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.per_pegawai.map((e, i) => (
                    <TableRow key={e.pegawai_id} data-testid={`rekap-pegawai-${i}`}>
                      <TableCell className="font-mono text-xs text-slate-400">{i + 1}</TableCell>
                      <TableCell className="font-medium">{e.nama}</TableCell>
                      <TableCell className="text-sm text-slate-600">{e.unit}</TableCell>
                      <TableCell className="text-right font-mono text-[#DC2626]">{e.terlambat}</TableCell>
                      <TableCell className="text-right font-mono text-slate-500">{e.menit_terlambat}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

function JamMasukCard() {
  const [jabatans, setJabatans] = useState([]);
  const [jam, setJam] = useState({});
  useEffect(() => {
    Promise.all([api.get("/master/jabatans"), api.get("/settings")]).then(([j, s]) => {
      setJabatans(j.data || []);
      setJam(s.data?.jam_masuk_jabatan || {});
    });
  }, []);
  const save = async () => {
    try { await api.put("/presensi-jam-masuk", { jam_masuk_jabatan: jam }); toast.success("Batas jam masuk per jabatan tersimpan"); }
    catch (e) { err(e, "Gagal menyimpan"); }
  };
  return (
    <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 mb-6" data-testid="jam-masuk-card">
      <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-4">Batas Jam Masuk per Jabatan</p>
      {jabatans.length === 0 ? (
        <p className="text-xs text-slate-500">Belum ada jabatan. Tambahkan di Data Master → Jabatan (oleh Kabid SDM) terlebih dulu.</p>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 items-end">
          {jabatans.map(j => (
            <div key={j.id}><Label className="text-xs mb-1.5 block truncate" title={j.nama}>{j.nama}</Label><Input data-testid={`jam-masuk-${j.nama}`} type="time" value={jam[j.nama] || ""} onChange={e => setJam({ ...jam, [j.nama]: e.target.value })} className="rounded-sm h-10 font-mono" /></div>
          ))}
        </div>
      )}
      <Button data-testid="jam-masuk-save" onClick={save} variant="outline" className="rounded-sm h-10 mt-4"><FloppyDisk size={14} weight="bold" className="mr-2" />Simpan</Button>
      <p className="text-xs text-slate-500 mt-3">Berlaku untuk import dan input manual berikutnya. Jabatan yang dikosongkan memakai batas default pada form import.</p>
    </Card>
  );
}

function ImportCard({ onDone }) {
  const ref = useRef(null);
  const [jam, setJam] = useState("07:30");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const upload = async () => {
    const f = ref.current?.files?.[0];
    if (!f) return toast.error("Pilih file Excel/CSV dari Fingerspot.io");
    const fd = new FormData();
    fd.append("file", f);
    setBusy(true);
    try {
      const { data } = await api.post("/presensi/import", fd, { params: { jam_masuk: jam }, headers: { "Content-Type": "multipart/form-data" } });
      setResult(data);
      toast.success(`${data.imported} data presensi diimport`);
      onDone();
    } catch (e) { err(e, "Gagal import"); }
    finally { setBusy(false); }
  };

  return (
    <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 mb-6">
      <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-4">Import Presensi Fingerspot.io (Excel / CSV)</p>
      <div className="grid grid-cols-1 md:grid-cols-[1fr_160px_auto] gap-3 items-end">
        <div><Label className="text-xs mb-1.5 block">File .xlsx / .csv</Label><Input ref={ref} data-testid="presensi-file" type="file" accept=".xlsx,.csv,text/csv" className="rounded-sm h-10" /></div>
        <div><Label className="text-xs mb-1.5 block">Batas Masuk Default</Label><Input data-testid="presensi-jam-masuk" type="time" value={jam} onChange={e => setJam(e.target.value)} className="rounded-sm h-10 font-mono" /></div>
        <Button data-testid="presensi-import-btn" onClick={upload} disabled={busy} className="rounded-sm h-10 bg-[#047857] hover:bg-[#065F46]"><UploadSimple size={14} weight="bold" className="mr-2" />{busy ? "Mengimport..." : "Import"}</Button>
      </div>
      <p className="text-xs text-slate-500 mt-3">Format report scan Fingerspot: ID, Nama, Tanggal Absensi, Jam Absensi, Tipe Absensi. Kolom ID dicocokkan dengan PIN Presensi pegawai, lalu NIP, lalu nama.</p>
      {result && (
        <div data-testid="presensi-import-result" className="mt-4 border border-slate-200 rounded-sm p-3 text-sm">
          <p><strong>{result.imported}</strong> hari presensi tersimpan.</p>
          {result.unmatched_count > 0 && <p className="text-[#D97706] mt-1">Tidak cocok dengan pegawai ({result.unmatched_count}): {result.unmatched.join(", ")}{result.unmatched_count > result.unmatched.length ? ", …" : ""}</p>}
          {result.errors.length > 0 && <p className="text-[#DC2626] mt-1">{result.errors.join("; ")}</p>}
        </div>
      )}
    </Card>
  );
}

function PinPresensiCard() {
  const fileRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [employees, setEmployees] = useState([]);
  const [pins, setPins] = useState({});
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState(null);

  const loadPins = async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/employees-pins");
      setEmployees(data || []);
      const initial = {};
      (data || []).forEach(e => { initial[e.id] = e.pin_presensi || ""; });
      setPins(initial);
    } catch (e) {
      err(e, "Gagal memuat daftar PIN");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPins();
  }, []);

  const handleImport = async () => {
    const f = fileRef.current?.files?.[0];
    if (!f) return toast.error("Pilih file Excel (.xlsx) atau CSV mapping PIN");
    const fd = new FormData();
    fd.append("file", f);
    setImporting(true);
    try {
      const { data } = await api.post("/employees/import-pin", fd, {
        headers: { "Content-Type": "multipart/form-data" }
      });
      setImportResult(data);
      toast.success(`${data.updated} PIN pegawai berhasil diperbarui`);
      if (fileRef.current) fileRef.current.value = "";
      loadPins();
    } catch (e) {
      err(e, "Gagal mengimpor PIN");
    } finally {
      setImporting(false);
    }
  };

  const handleBulkSave = async () => {
    setSaving(true);
    try {
      const updates = employees
        .filter(e => (pins[e.id] || "") !== (e.pin_presensi || ""))
        .map(e => ({ id: e.id, pin_presensi: pins[e.id] || "" }));

      if (updates.length === 0) {
        toast.info("Tidak ada perubahan PIN untuk disimpan.");
        return;
      }

      const { data } = await api.post("/employees/bulk-pin", { items: updates });
      toast.success(`${data.updated} PIN pegawai tersimpan`);
      loadPins();
    } catch (e) {
      err(e, "Gagal menyimpan perubahan PIN");
    } finally {
      setSaving(false);
    }
  };

  const total = employees.length;
  const withPin = employees.filter(e => Boolean(e.pin_presensi)).length;
  const withoutPin = total - withPin;

  const filtered = employees.filter(e => {
    const s = search.toLowerCase();
    const matchSearch = e.nama.toLowerCase().includes(s) || (e.nip && e.nip.includes(s)) || (e.unit && e.unit.toLowerCase().includes(s));
    if (!matchSearch) return false;
    const currentPin = pins[e.id] !== undefined ? pins[e.id] : e.pin_presensi;
    if (filter === "missing") return !currentPin;
    if (filter === "set") return Boolean(currentPin);
    return true;
  });

  const changedCount = employees.filter(e => (pins[e.id] || "") !== (e.pin_presensi || "")).length;

  return (
    <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 mb-6" data-testid="pin-presensi-card">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">Pemetaan PIN Mesin Presensi (Fingerspot)</p>
          <p className="text-xs text-slate-600 mt-1">
            Petakan ID/PIN pada mesin fingerprint ke pegawai agar proses import scan log Fingerspot langsung cocok otomatis.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="rounded-sm text-[10px] font-mono border-green-600 text-green-700 bg-green-50">
            {withPin} / {total} Terpetakan
          </Badge>
          {withoutPin > 0 && (
            <Badge variant="outline" className="rounded-sm text-[10px] font-mono border-amber-600 text-amber-700 bg-amber-50">
              {withoutPin} Belum Ada PIN
            </Badge>
          )}
        </div>
      </div>

      <div className="bg-slate-50 border border-slate-200 rounded-sm p-4 mb-4">
        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_auto] gap-3 items-end">
          <div>
            <Label className="text-xs font-medium mb-1.5 block">Import Massal File Mapping PIN (Excel / CSV)</Label>
            <Input ref={fileRef} type="file" accept=".xlsx,.csv,text/csv" className="rounded-sm h-10 bg-white" data-testid="pin-import-file" />
          </div>
          <Button
            onClick={handleImport}
            disabled={importing}
            className="rounded-sm h-10 bg-[#047857] hover:bg-[#065F46]"
            data-testid="pin-import-btn"
          >
            <UploadSimple size={14} weight="bold" className="mr-2" />
            {importing ? "Mengimpor..." : "Upload PIN"}
          </Button>
          <Button
            variant="outline"
            onClick={() => window.open(`${BACKEND_URL || ""}/api/employees/pin-template`, "_blank")}
            className="rounded-sm h-10 border-slate-300 text-slate-700 hover:bg-white"
            data-testid="pin-template-btn"
          >
            <DownloadSimple size={14} weight="bold" className="mr-2" />
            Download Template Excel
          </Button>
        </div>
        {importResult && (
          <div className="mt-3 p-3 bg-white border border-slate-200 rounded-sm text-xs">
            <p className="text-green-700 font-medium">✓ <strong>{importResult.updated}</strong> PIN pegawai berhasil diperbarui.</p>
            {importResult.unmatched_count > 0 && (
              <p className="text-amber-700 mt-1">Data tidak cocok ({importResult.unmatched_count}): {importResult.unmatched.join(", ")}</p>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between pt-1">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setOpen(!open)}
          className="text-xs text-[#047857] hover:bg-emerald-50 font-medium p-0 h-auto"
        >
          {open ? "▲ Sembunyikan Tabel Edit PIN Pegawai" : `▼ Lihat & Edit Cepat PIN Pegawai (${total})`}
        </Button>
        {open && changedCount > 0 && (
          <Button
            size="sm"
            onClick={handleBulkSave}
            disabled={saving}
            className="rounded-sm h-8 bg-green-600 hover:bg-green-700 text-white text-xs"
            data-testid="save-all-pins-btn"
          >
            <FloppyDisk size={13} weight="bold" className="mr-1.5" />
            {saving ? "Menyimpan..." : `Simpan ${changedCount} Perubahan PIN`}
          </Button>
        )}
      </div>

      {open && (
        <div className="mt-4 border-t border-slate-200 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div className="w-full sm:w-64">
              <Input
                placeholder="Cari nama, NIP, atau unit..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="rounded-sm h-9 text-xs font-mono"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                variant={filter === "all" ? "default" : "outline"}
                size="sm"
                onClick={() => setFilter("all")}
                className="rounded-sm h-8 text-xs"
              >
                Semua ({total})
              </Button>
              <Button
                variant={filter === "missing" ? "default" : "outline"}
                size="sm"
                onClick={() => setFilter("missing")}
                className="rounded-sm h-8 text-xs"
              >
                Belum Ada PIN ({withoutPin})
              </Button>
              <Button
                variant={filter === "set" ? "default" : "outline"}
                size="sm"
                onClick={() => setFilter("set")}
                className="rounded-sm h-8 text-xs"
              >
                Sudah Ada PIN ({withPin})
              </Button>
            </div>
          </div>

          <div className="max-h-96 overflow-y-auto border border-slate-200 rounded-sm">
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50/90 text-xs">
                  <TableHead className="w-32">NIP</TableHead>
                  <TableHead>Nama Pegawai</TableHead>
                  <TableHead>Jabatan / Unit</TableHead>
                  <TableHead className="w-40 text-right">PIN Mesin Fingerspot</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow><TableCell colSpan={4} className="text-center py-6 text-slate-400 font-mono text-xs">Memuat data pegawai...</TableCell></TableRow>
                ) : filtered.length === 0 ? (
                  <TableRow><TableCell colSpan={4} className="text-center py-6 text-slate-400 font-mono text-xs">Tidak ada data pegawai yang sesuai.</TableCell></TableRow>
                ) : (
                  filtered.map(emp => {
                    const isChanged = (pins[emp.id] || "") !== (emp.pin_presensi || "");
                    return (
                      <TableRow key={emp.id} className={isChanged ? "bg-amber-50/50" : ""}>
                        <TableCell className="font-mono text-xs text-slate-600">{emp.nip}</TableCell>
                        <TableCell className="font-medium text-xs">
                          {emp.nama}
                          {isChanged && <span className="ml-2 text-[10px] text-amber-600 font-mono">*berubah</span>}
                        </TableCell>
                        <TableCell className="text-xs text-slate-500">
                          {emp.jabatan} <span className="opacity-50">·</span> {emp.unit}
                        </TableCell>
                        <TableCell className="text-right">
                          <Input
                            type="text"
                            placeholder="PIN (misal: 101)"
                            value={pins[emp.id] !== undefined ? pins[emp.id] : (emp.pin_presensi || "")}
                            onChange={e => setPins({ ...pins, [emp.id]: e.target.value })}
                            className="rounded-sm h-8 w-36 ml-auto font-mono text-xs text-right"
                            data-testid={`pin-input-${emp.id}`}
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
          {changedCount > 0 && (
            <div className="mt-3 flex justify-end">
              <Button
                size="sm"
                onClick={handleBulkSave}
                disabled={saving}
                className="rounded-sm h-9 bg-green-600 hover:bg-green-700 text-white text-xs"
              >
                <FloppyDisk size={14} weight="bold" className="mr-1.5" />
                {saving ? "Menyimpan..." : `Simpan Semua (${changedCount} Pegawai)`}
              </Button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function ManualCard({ onDone }) {
  const [emps, setEmps] = useState([]);
  const [f, setF] = useState({ pegawai_id: "", tanggal: new Date().toISOString().slice(0, 10), jam_masuk: "", jam_pulang: "" });
  useEffect(() => { api.get("/employees").then(r => setEmps(r.data)); }, []);
  const save = async () => {
    if (!f.pegawai_id) return toast.error("Pilih pegawai");
    try { await api.post("/presensi", f); toast.success("Presensi tersimpan"); setF({ ...f, jam_masuk: "", jam_pulang: "" }); onDone(); }
    catch (e) { err(e, "Gagal menyimpan"); }
  };
  return (
    <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 mb-6" data-testid="presensi-manual-card">
      <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-4">Input Manual Presensi</p>
      <div className="grid grid-cols-1 md:grid-cols-[1fr_160px_130px_130px_auto] gap-3 items-end">
        <div>
          <Label className="text-xs mb-1.5 block">Pegawai</Label>
          <Select value={f.pegawai_id} onValueChange={v => setF({ ...f, pegawai_id: v })}>
            <SelectTrigger data-testid="manual-pegawai" className="rounded-sm h-10"><SelectValue placeholder="Pilih pegawai" /></SelectTrigger>
            <SelectContent>{emps.map(e => <SelectItem key={e.id} value={e.id}>{e.nama} — {e.nip}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div><Label className="text-xs mb-1.5 block">Tanggal</Label><Input data-testid="manual-tanggal" type="date" value={f.tanggal} onChange={e => setF({ ...f, tanggal: e.target.value })} className="rounded-sm h-10 font-mono" /></div>
        <div><Label className="text-xs mb-1.5 block">Jam Masuk</Label><Input data-testid="manual-masuk" type="time" value={f.jam_masuk} onChange={e => setF({ ...f, jam_masuk: e.target.value })} className="rounded-sm h-10 font-mono" /></div>
        <div><Label className="text-xs mb-1.5 block">Jam Pulang</Label><Input data-testid="manual-pulang" type="time" value={f.jam_pulang} onChange={e => setF({ ...f, jam_pulang: e.target.value })} className="rounded-sm h-10 font-mono" /></div>
        <Button data-testid="manual-save" onClick={save} className="rounded-sm h-10 bg-[#047857] hover:bg-[#065F46]"><Plus size={14} weight="bold" className="mr-2" />Simpan</Button>
      </div>
    </Card>
  );
}

export default function PresensiPage() {
  const [bulan, setBulan] = useState(new Date().toISOString().slice(0, 7));
  const [items, setItems] = useState([]);
  const [edit, setEdit] = useState(null);
  const [tick, setTick] = useState(0);

  const load = async () => {
    const { data } = await api.get("/presensi", { params: { bulan } });
    setItems(data); setTick(t => t + 1);
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [bulan]);

  const remove = async (id) => {
    if (!window.confirm("Hapus data presensi ini?")) return;
    await api.delete(`/presensi/${id}`);
    load();
  };
  const saveEdit = async () => {
    try { await api.put(`/presensi/${edit.id}`, edit); toast.success("Presensi diperbarui"); setEdit(null); load(); }
    catch (e) { err(e, "Gagal menyimpan"); }
  };

  return (
    <div className="p-4 sm:p-8 lg:p-12 max-w-[1400px]">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#047857] mb-2">/ 012 — Presensi</p>
          <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight">Presensi</h1>
        </div>
        <Input data-testid="presensi-bulan" type="month" value={bulan} onChange={e => e.target.value && setBulan(e.target.value)} className="rounded-sm h-10 w-44 font-mono bg-white" />
      </div>
      <ImportCard onDone={load} />
      <PinPresensiCard />
      <JamMasukCard />
      <ManualCard onDone={load} />
      <KehadiranBulananCard bulan={bulan} reloadKey={tick} />
      <RekapTerlambatCard bulan={bulan} />
      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-x-auto">
        <div className="p-4 border-b border-[#E4E4E7]">
          <h3 className="font-display text-lg font-bold flex items-center gap-2"><Fingerprint size={18} weight="bold" /> Data Presensi {bulan} ({items.length})</h3>
        </div>
        <Table>
          <TableHeader>
            <TableRow className="bg-slate-50/80">
              <TableHead>Tanggal</TableHead><TableHead>Pegawai</TableHead><TableHead>Unit</TableHead>
              <TableHead>Masuk</TableHead><TableHead>Pulang</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Aksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.length === 0 ? (
              <TableRow><TableCell colSpan={7} className="text-center py-8 text-slate-400 font-mono text-xs">Belum ada data presensi di bulan ini.</TableCell></TableRow>
            ) : items.map(p => {
              const ed = edit?.id === p.id;
              return (
                <TableRow key={p.id} data-testid={`presensi-row-${p.id}`}>
                  <TableCell className="font-mono text-sm">{p.tanggal}</TableCell>
                  <TableCell className="font-medium">{p.pegawai?.nama || "-"}</TableCell>
                  <TableCell className="text-sm">{p.pegawai?.unit || "-"}</TableCell>
                  <TableCell className="font-mono text-sm">{ed ? <Input data-testid="edit-masuk" type="time" value={edit.jam_masuk || ""} onChange={e => setEdit({ ...edit, jam_masuk: e.target.value })} className="rounded-sm h-8 w-28 font-mono" /> : (p.jam_masuk || "—")}</TableCell>
                  <TableCell className="font-mono text-sm">{ed ? <Input data-testid="edit-pulang" type="time" value={edit.jam_pulang || ""} onChange={e => setEdit({ ...edit, jam_pulang: e.target.value })} className="rounded-sm h-8 w-28 font-mono" /> : (p.jam_pulang || "—")}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className={`rounded-sm text-[9px] font-mono uppercase ${p.terlambat ? "border-[#DC2626] text-[#DC2626] bg-red-50" : "border-[#16A34A] text-[#16A34A] bg-green-50"}`}>{p.terlambat ? `Terlambat ${p.menit_terlambat} mnt` : "Tepat Waktu"}</Badge>
                    <span className="block text-[9px] font-mono text-slate-400 mt-0.5">batas {p.batas_masuk || "-"}{p.sumber === "manual" ? " · manual" : ""}</span>
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {ed ? (
                      <>
                        <Button size="sm" variant="ghost" onClick={saveEdit} data-testid="edit-save" className="h-7 text-[#16A34A]"><FloppyDisk size={12} weight="bold" /></Button>
                        <Button size="sm" variant="ghost" onClick={() => setEdit(null)} data-testid="edit-cancel" className="h-7 text-slate-500"><X size={12} weight="bold" /></Button>
                      </>
                    ) : (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => setEdit({ id: p.id, jam_masuk: p.jam_masuk, jam_pulang: p.jam_pulang })} data-testid={`presensi-edit-${p.id}`} className="h-7 text-slate-500 hover:text-[#047857]"><PencilSimple size={12} weight="bold" /></Button>
                        <Button size="sm" variant="ghost" onClick={() => remove(p.id)} data-testid={`presensi-delete-${p.id}`} className="h-7 text-slate-500 hover:text-[#DC2626]"><Trash size={12} weight="bold" /></Button>
                      </>
                    )}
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
