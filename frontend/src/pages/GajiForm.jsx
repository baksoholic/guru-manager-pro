import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft, FloppyDisk, Plus, Trash, Calculator, PlusCircle } from "@phosphor-icons/react";
import { toast } from "sonner";

const BULAN = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];
const rupiah = (n) => new Intl.NumberFormat("id-ID").format(Math.round(n || 0));

const DEFAULT_PRESET_PENDAPATAN = [
  "Tunjangan Transport", "Tunjangan Makan", "Tunjangan Kehadiran",
  "Honor Mengajar (JP)", "Honor Piket", "Honor Wali Kelas",
  "Honor Ekskul", "Honor Ekstrakurikuler", "Honor Lembur", "Insentif Kinerja",
  "Tunjangan Hari Raya",
].map((nama) => ({ nama, default_jumlah: 0 }));
const DEFAULT_PRESET_POTONGAN = [
  "BPJS Kesehatan", "BPJS Ketenagakerjaan", "PPh21",
  "Pinjaman Koperasi", "Iuran Koperasi", "Kas Yayasan",
  "Potongan Absensi", "Zakat/Infak",
].map((nama) => ({ nama, default_jumlah: 0 }));

const emptyForm = {
  pegawai_id: "", bulan: new Date().getMonth() + 1, tahun: new Date().getFullYear(),
  jenis: "bulanan", judul_khusus: "", periode_awal: "", periode_akhir: "",
  gaji_pokok: 0, tunjangan_tetap: 0,
  tunjangan_jabatan: 0, tunjangan_kesehatan: 0, tunjangan_keluarga: 0, tkj: 0, tky: 0,
  transport_harian: 0, tarif_jam: 0, hari_hadir: 0, jam_mengajar: 0,
  rincian_mengajar: [],
  pendapatan_lain: [], potongan: [],
  catatan: "",
};

const normalizeTetapBreakdown = (src) => {
  const jab = parseFloat(src?.tunjangan_jabatan) || 0;
  const kes = parseFloat(src?.tunjangan_kesehatan) || 0;
  const kel = parseFloat(src?.tunjangan_keluarga) || 0;
  const tkj = parseFloat(src?.tkj) || 0;
  const tky = parseFloat(src?.tky) || 0;
  const sum = jab + kes + kel + tkj + tky;
  if (sum === 0 && (parseFloat(src?.tunjangan_tetap) || 0) > 0) {
    return {
      tunjangan_jabatan: parseFloat(src.tunjangan_tetap) || 0,
      tunjangan_kesehatan: 0,
      tunjangan_keluarga: 0,
      tkj: 0,
      tky: 0,
    };
  }
  return { tunjangan_jabatan: jab, tunjangan_kesehatan: kes, tunjangan_keluarga: kel, tkj, tky };
};

function Field({ label, children, required }) {
  return (
    <div>
      <Label className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-600 mb-1.5 block">
        {label} {required && <span className="text-[#DC2626]">*</span>}
      </Label>
      {children}
    </div>
  );
}

const isEkskulItem = (nama) => /honor\s*ekskul|honor\s*ekstrakurikuler/i.test(nama || "");

function ComponentSection({ title, items, setItems, presets, testPrefix, colorClass }) {
  const [pick, setPick] = useState("");
  const mergedPresets = (() => {
    const out = [...(presets || [])];
    if (testPrefix === "pendapatan") {
      const names = new Set(out.map((p) => (typeof p === "string" ? p : p.nama).toLowerCase()));
      if (!names.has("honor ekskul") && !names.has("honor ekstrakurikuler")) {
        out.push({ nama: "Honor Ekskul", qty: 1, tarif: 0, default_jumlah: 0 });
      }
    }
    return out;
  })();

  const add = (presetOrName = "") => {
    if (presetOrName && typeof presetOrName === "object") {
      const nm = presetOrName.nama || "";
      const def = parseFloat(presetOrName.default_jumlah) || 0;
      if (testPrefix === "pendapatan" && isEkskulItem(nm)) {
        const qty = presetOrName.qty !== undefined ? (parseFloat(presetOrName.qty) || 0) : 1;
        const tarif = presetOrName.tarif !== undefined ? (parseFloat(presetOrName.tarif) || 0) : def;
        setItems([...items, { nama: nm, qty, tarif, jumlah: Math.round(qty * tarif) }]);
      } else {
        setItems([...items, { nama: nm, jumlah: def }]);
      }
    } else if (testPrefix === "pendapatan" && isEkskulItem(presetOrName)) {
      setItems([...items, { nama: presetOrName, qty: 1, tarif: 0, jumlah: 0 }]);
    } else {
      setItems([...items, { nama: presetOrName, jumlah: 0 }]);
    }
  };
  const remove = (i) => setItems(items.filter((_, idx) => idx !== i));
  const update = (i, k, v) => {
    const arr = [...items];
    const cur = { ...arr[i] };
    if (k === "qty" || k === "tarif") {
      cur[k] = parseFloat(v) || 0;
      const q = parseFloat(cur.qty) || 0;
      const t = parseFloat(cur.tarif) || 0;
      cur.jumlah = Math.round(q * t);
    } else if (k === "jumlah") {
      cur.jumlah = parseFloat(v) || 0;
    } else {
      cur[k] = v;
      if (k === "nama" && isEkskulItem(v) && cur.qty === undefined) {
        cur.qty = 1;
        cur.tarif = parseFloat(cur.jumlah) || 0;
      }
    }
    arr[i] = cur;
    setItems(arr);
  };

  const total = items.reduce((s, it) => s + (parseFloat(it.jumlah) || 0), 0);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className={`text-[10px] font-mono tracking-[0.2em] uppercase ${colorClass}`}>{title}</p>
        <div className="flex items-center gap-2">
          <Select value={pick} onValueChange={(v) => {
            const found = mergedPresets.find((p) => (typeof p === "string" ? p : p.nama) === v);
            add(found || v);
            setPick("");
          }}>
            <SelectTrigger className="rounded-sm h-8 text-xs w-56" data-testid={`${testPrefix}-preset`}>
              <SelectValue placeholder="Pilih dari preset..." />
            </SelectTrigger>
            <SelectContent>
              {mergedPresets.map((p) => {
                const name = typeof p === "string" ? p : p.nama;
                const defAmt = typeof p === "object" ? (parseFloat(p.default_jumlah) || 0) : 0;
                return (
                  <SelectItem key={name} value={name}>
                    {defAmt > 0 ? `${name} (Rp ${rupiah(defAmt)})` : name}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => add("")}
            data-testid={`${testPrefix}-add`}
            className="rounded-sm h-8 text-xs"
          >
            <PlusCircle size={14} weight="bold" className="mr-1.5" /> Tambah
          </Button>
        </div>
      </div>

      {items.length === 0 ? (
        <p className="text-xs text-slate-400 font-mono py-4 text-center border border-dashed border-slate-200 rounded-sm">
          Belum ada komponen. Tambah manual atau pilih preset di atas.
        </p>
      ) : (
        <div className="space-y-2">
          {items.map((it, i) => {
            const ekskulMode = testPrefix === "pendapatan" && isEkskulItem(it.nama);
            const qtyVal = it.qty ?? (ekskulMode ? 1 : 0);
            const tarifVal = it.tarif ?? (ekskulMode ? (parseFloat(it.jumlah) || 0) : 0);
            return ekskulMode ? (
              <div key={i} className="p-2.5 rounded-sm border border-emerald-200 bg-emerald-50/30 space-y-2" data-testid={`${testPrefix}-row-${i}`}>
                <div className="grid grid-cols-12 gap-2 items-center">
                  <Input
                    placeholder="Nama komponen"
                    value={it.nama}
                    onChange={e => update(i, "nama", e.target.value)}
                    className="col-span-7 rounded-sm h-9 bg-white"
                    data-testid={`${testPrefix}-nama-${i}`}
                  />
                  <Input
                    readOnly
                    value={`Rp ${rupiah(it.jumlah)}`}
                    className="col-span-4 rounded-sm h-9 font-mono text-right bg-slate-50 font-semibold text-[#047857]"
                    data-testid={`${testPrefix}-jumlah-${i}`}
                  />
                  <Button type="button" variant="ghost" size="icon" onClick={() => remove(i)} className="col-span-1 h-9 w-9 text-slate-400 hover:text-[#DC2626]"><Trash size={14} weight="bold" /></Button>
                </div>
                <div className="grid grid-cols-12 gap-2 items-center text-xs">
                  <div className="col-span-5">
                    <span className="text-[10px] font-mono uppercase text-slate-500 block mb-0.5">Jml Kehadiran Ekskul</span>
                    <Input
                      type="number"
                      min={0}
                      step="1"
                      value={qtyVal}
                      onChange={e => update(i, "qty", e.target.value)}
                      className="rounded-sm h-8 font-mono bg-white"
                      data-testid={`${testPrefix}-ekskul-qty-${i}`}
                    />
                  </div>
                  <div className="col-span-1 text-center font-mono text-slate-400 pt-4">×</div>
                  <div className="col-span-6">
                    <span className="text-[10px] font-mono uppercase text-slate-500 block mb-0.5">Honor / Kehadiran (Rp)</span>
                    <Input
                      type="number"
                      min={0}
                      value={tarifVal}
                      onChange={e => update(i, "tarif", e.target.value)}
                      className="rounded-sm h-8 font-mono text-right bg-white"
                      data-testid={`${testPrefix}-ekskul-tarif-${i}`}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div key={i} className="grid grid-cols-12 gap-2 items-center" data-testid={`${testPrefix}-row-${i}`}>
                <Input
                  placeholder="Nama komponen"
                  value={it.nama}
                  onChange={e => update(i, "nama", e.target.value)}
                  className="col-span-7 rounded-sm h-9"
                  data-testid={`${testPrefix}-nama-${i}`}
                />
                <Input
                  type="number"
                  placeholder="0"
                  value={it.jumlah}
                  onChange={e => update(i, "jumlah", e.target.value)}
                  className="col-span-4 rounded-sm h-9 font-mono text-right"
                  data-testid={`${testPrefix}-jumlah-${i}`}
                />
                <Button type="button" variant="ghost" size="icon" onClick={() => remove(i)} data-testid={`${testPrefix}-remove-${i}`} className="col-span-1 h-9 w-9 text-slate-400 hover:text-[#DC2626]"><Trash size={14} weight="bold" /></Button>
              </div>
            );
          })}
          <div className="flex justify-between pt-2 border-t border-slate-100 text-xs">
            <span className="font-mono tracking-wider uppercase text-slate-500">Subtotal</span>
            <span className="font-mono tabular font-semibold">Rp {rupiah(total)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

export default function GajiForm() {
  const { id } = useParams();
  const isEdit = !!id;
  const navigate = useNavigate();
  const [form, setForm] = useState(emptyForm);
  const [pegawai, setPegawai] = useState([]);
  const [unitList, setUnitList] = useState([]);
  const [presets, setPresets] = useState({ insentif: DEFAULT_PRESET_PENDAPATAN, potongan: DEFAULT_PRESET_POTONGAN });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const [{ data }, presetRes, unitRes] = await Promise.all([
        api.get("/employees"),
        api.get("/gaji/presets").catch(() => ({ data: null })),
        api.get("/master/units").catch(() => ({ data: [] })),
      ]);
      setPegawai(data);
      setUnitList((unitRes?.data || []).map(u => u.nama).filter(Boolean));
      if (presetRes?.data) {
        setPresets({
          insentif: presetRes.data.insentif || DEFAULT_PRESET_PENDAPATAN,
          potongan: presetRes.data.potongan || DEFAULT_PRESET_POTONGAN,
        });
      }
      if (isEdit) {
        const { data: g } = await api.get(`/gaji/${id}`);
        setForm({
          ...emptyForm,
          ...g,
          ...normalizeTetapBreakdown(g),
          pendapatan_lain: (g.pendapatan_lain || []).filter(k => !(k.nama || "").startsWith("Tunjangan Transport (")),
          potongan: g.potongan || [],
        });
      }
    })();
  }, [id, isEdit]);

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const num = (k, v) => set(k, parseFloat(v) || 0);

  const [info, setInfo] = useState({ label_pokok: "Gaji/Tunjangan Pokok", hari_hadir: 0, hari_presensi: 0, jam_mengajar: 0, manual: false, prefill_source: "none", prev_periode: "", periode_awal: "", periode_akhir: "" });
  const lastPrefillKey = useRef("");
  const isBulanan = (form.jenis || "bulanan") === "bulanan";
  useEffect(() => {
    if (!form.pegawai_id) return;
    const key = `${form.pegawai_id}:${form.bulan}:${form.tahun}`;
    api.get("/gaji-prefill", { params: { pegawai_id: form.pegawai_id, bulan: form.bulan, tahun: form.tahun } }).then(({ data }) => {
      setInfo(data);
      if (!isEdit && isBulanan && lastPrefillKey.current !== key) {
        const t = data.template || {};
        const flMode = /FREELANCE/i.test(data.status_kepegawaian || "");
        const initPend = (t.pendapatan_lain && t.pendapatan_lain.length > 0)
          ? t.pendapatan_lain
          : (flMode ? [{ nama: "Honor Ekskul", qty: 1, tarif: 0, jumlah: 0 }] : []);
        setForm(f => ({
          ...f,
          periode_awal: data.periode_awal || f.periode_awal,
          periode_akhir: data.periode_akhir || f.periode_akhir,
          gaji_pokok: flMode ? 0 : (t.gaji_pokok || 0),
          tunjangan_tetap: t.tunjangan_tetap || 0,
          ...normalizeTetapBreakdown(t),
          transport_harian: flMode ? 0 : (t.transport_harian || 0),
          tarif_jam: flMode ? 0 : (t.tarif_jam || 0),
          hari_hadir: flMode ? 0 : (data.hari_hadir ?? 0),
          jam_mengajar: flMode ? 0 : (data.jam_mengajar || t.jam_mengajar || 0),
          rincian_mengajar: (!flMode && Array.isArray(t.rincian_mengajar)) ? t.rincian_mengajar : [],
          pendapatan_lain: initPend,
          potongan: t.potongan || [],
        }));
      } else if (!isEdit && isBulanan) {
        setForm(f => ({
          ...f,
          periode_awal: data.periode_awal || f.periode_awal,
          periode_akhir: data.periode_akhir || f.periode_akhir,
        }));
      }
      lastPrefillKey.current = key;
    }).catch(() => {});
  }, [form.pegawai_id, form.bulan, form.tahun, isEdit, isBulanan]);
  const isFreelance = isBulanan && /FREELANCE/i.test(info.status_kepegawaian || "");
  const isTM = isBulanan && !isFreelance && info.label_pokok === "Tunjangan Tatap Muka";
  const rincianMengajar = isTM && Array.isArray(form.rincian_mengajar) ? form.rincian_mengajar : [];
  const hasMultiUnit = rincianMengajar.length > 0;
  const hasMultiUnitHari = hasMultiUnit && rincianMengajar.some(r => (parseFloat(r.hari_hadir) || 0) > 0);
  const effHari = (isBulanan && !isFreelance)
    ? (hasMultiUnitHari ? rincianMengajar.reduce((s, r) => s + (parseFloat(r.hari_hadir) || 0), 0) : Math.max(0, Math.min(31, parseFloat(form.hari_hadir) || 0)))
    : 0;
  const effJam = (isBulanan && !isFreelance)
    ? (hasMultiUnit ? rincianMengajar.reduce((s, r) => s + (parseFloat(r.jam_mengajar) || 0), 0) : Math.max(0, parseFloat(form.jam_mengajar) || 0))
    : 0;
  const pokokEff = isFreelance
    ? 0
    : isTM
    ? (hasMultiUnit ? rincianMengajar.reduce((s, r) => s + Math.round((parseFloat(r.jam_mengajar) || 0) * (parseFloat(r.tarif_jam) || 0)), 0) : effJam * (parseFloat(form.tarif_jam) || 0))
    : (parseFloat(form.gaji_pokok) || 0);

  const syncRincianForm = (nextRows) => {
    const clean = nextRows.map(r => {
      const jam = Math.max(0, parseFloat(r.jam_mengajar) || 0);
      const tarif = Math.max(0, parseFloat(r.tarif_jam) || 0);
      const hari = Math.max(0, parseFloat(r.hari_hadir) || 0);
      const tr = Math.max(0, parseFloat(r.transport_harian) || 0);
      const effTr = tr > 0 ? tr : (parseFloat(form.transport_harian) || 0);
      return {
        ...r,
        jam_mengajar: jam,
        tarif_jam: tarif,
        jumlah: Math.round(jam * tarif),
        hari_hadir: hari,
        transport_harian: tr,
        jumlah_transport: Math.round(hari * effTr),
      };
    });
    const totJam = clean.reduce((s, r) => s + r.jam_mengajar, 0);
    const totRp = clean.reduce((s, r) => s + r.jumlah, 0);
    const hasHari = clean.some(r => r.hari_hadir > 0);
    const totHari = clean.reduce((s, r) => s + r.hari_hadir, 0);
    setForm(f => ({
      ...f,
      rincian_mengajar: clean,
      ...(clean.length > 0 ? {
        jam_mengajar: totJam,
        tarif_jam: totJam > 0 ? Math.round(totRp / totJam) : f.tarif_jam,
        ...(hasHari ? { hari_hadir: totHari } : {}),
      } : {}),
    }));
  };
  const transport = isBulanan
    ? (hasMultiUnitHari
        ? rincianMengajar.reduce((s, r) => {
            const effTr = (parseFloat(r.transport_harian) || 0) > 0 ? (parseFloat(r.transport_harian) || 0) : (parseFloat(form.transport_harian) || 0);
            return s + Math.round((parseFloat(r.hari_hadir) || 0) * effTr);
          }, 0)
        : effHari * (parseFloat(form.transport_harian) || 0))
    : 0;
  const sdmHasPresensi = (info.hari_presensi || 0) > 0 || !!info.manual;

  const tetapBreakdownTotal =
    (parseFloat(form.tunjangan_jabatan) || 0) +
    (parseFloat(form.tunjangan_kesehatan) || 0) +
    (parseFloat(form.tunjangan_keluarga) || 0) +
    (parseFloat(form.tkj) || 0) +
    (parseFloat(form.tky) || 0);

  const totalPendapatan = pokokEff + transport +
    tetapBreakdownTotal +
    form.pendapatan_lain.reduce((s, it) => s + (parseFloat(it.jumlah) || 0), 0);
  const totalPotongan = form.potongan.reduce((s, it) => s + (parseFloat(it.jumlah) || 0), 0);
  const gajiBersih = totalPendapatan - totalPotongan;

  const applyPph21 = async () => {
    try {
      const { data } = await api.post("/gaji/compute-pph21", {
        gaji_pokok: pokokEff + transport,
        tunjangan_tetap: tetapBreakdownTotal,
      });
      // Update existing PPh21 row or add
      const idx = form.potongan.findIndex(p => (p.nama || "").toLowerCase() === "pph21");
      const arr = [...form.potongan];
      if (idx >= 0) arr[idx] = { ...arr[idx], jumlah: data.pph21_bulanan };
      else arr.push({ nama: "PPh21", jumlah: data.pph21_bulanan });
      set("potongan", arr);
      toast.success(`PPh21 dihitung: Rp ${rupiah(data.pph21_bulanan)}/bln`);
    } catch { toast.error("Gagal menghitung PPh21"); }
  };

  const submit = async () => {
    if (!form.pegawai_id) { toast.error("Pilih pegawai"); return; }
    // Filter out empty rows
    const payload = {
      ...form,
      tunjangan_tetap: tetapBreakdownTotal,
      hari_hadir: isBulanan ? effHari : null,
      jam_mengajar: isBulanan ? effJam : null,
      rincian_mengajar: hasMultiUnit ? rincianMengajar.filter(r => r.unit) : [],
      pendapatan_lain: form.pendapatan_lain.filter(k => k.nama && (parseFloat(k.jumlah) || 0) !== 0),
      potongan: form.potongan.filter(k => k.nama && (parseFloat(k.jumlah) || 0) !== 0),
    };
    setSaving(true);
    try {
      if (isEdit) {
        await api.put(`/gaji/${id}`, payload);
        toast.success("Slip gaji diperbarui");
        navigate(`/gaji/${id}`);
      } else {
        const { data } = await api.post("/gaji", payload);
        toast.success("Slip gaji ditambahkan");
        navigate(`/gaji/${data.id}`);
      }
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal menyimpan");
    } finally { setSaving(false); }
  };

  return (
    <div className="p-8 lg:p-12 max-w-[1200px]">
      <div className="flex items-center justify-between mb-8 flex-wrap gap-4">
        <div>
          <Button variant="ghost" onClick={() => navigate(-1)} className="rounded-sm -ml-3 mb-2">
            <ArrowLeft size={16} weight="bold" className="mr-2" /> Kembali
          </Button>
          <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#047857] mb-1">/ {isEdit ? "Edit" : "Input"} Gaji</p>
          <h1 className="font-display text-4xl font-black tracking-tight">{isEdit ? "Edit Slip Gaji" : "Input Slip Gaji"}</h1>
        </div>
        <Button data-testid="save-gaji-btn" onClick={submit} disabled={saving} className="rounded-sm bg-[#047857] hover:bg-[#065F46] h-11">
          <FloppyDisk size={16} weight="bold" className="mr-2" /> {saving ? "Menyimpan..." : "Simpan"}
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2 rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 space-y-6">
          {/* Periode */}
          <div>
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-4">Periode & Pegawai</p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-3">
                <Field label="Pegawai" required>
                  <Select value={form.pegawai_id || undefined} onValueChange={v => set("pegawai_id", v)} disabled={isEdit}>
                    <SelectTrigger data-testid="select-pegawai" className="rounded-sm"><SelectValue placeholder="Pilih pegawai" /></SelectTrigger>
                    <SelectContent>
                      {pegawai.map(p => <SelectItem key={p.id} value={p.id}>{p.nama} — {p.nip}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              <Field label="Bulan" required>
                <Select value={String(form.bulan)} onValueChange={v => set("bulan", parseInt(v))}>
                  <SelectTrigger className="rounded-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>{BULAN.map((b, i) => <SelectItem key={i} value={String(i+1)}>{b}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              <Field label="Tahun" required>
                <Input type="number" value={form.tahun} onChange={e => set("tahun", parseInt(e.target.value) || form.tahun)} className="rounded-sm font-mono" />
              </Field>
              <Field label="Jenis Slip">
                <Select value={form.jenis || "bulanan"} onValueChange={v => setForm(f => ({ ...f, jenis: v, judul_khusus: v === "bulanan" ? "" : (f.judul_khusus || (v === "thr" ? "THR Keagamaan" : "Bonus Kinerja")) }))} disabled={isEdit}>
                  <SelectTrigger data-testid="select-jenis-gaji" className="rounded-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="bulanan">Gaji Bulanan</SelectItem>
                    <SelectItem value="thr">THR (Non-Gaji Bulanan)</SelectItem>
                    <SelectItem value="bonus">Bonus / Insentif</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              {!isBulanan && (
                <div className="md:col-span-3">
                  <Field label="Judul / Nama Bonus atau THR" required>
                    <Input value={form.judul_khusus || ""} onChange={e => set("judul_khusus", e.target.value)} placeholder="Mis. THR Idul Fitri 1447 H / Bonus Kinerja" className="rounded-sm" />
                  </Field>
                </div>
              )}
              {isBulanan && !isFreelance && (info.periode_awal || form.periode_awal) && (
                <div className="md:col-span-3 space-y-2">
                  <div className="text-xs font-mono text-[#047857] bg-emerald-50 border border-emerald-200 rounded-sm px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Periode Penghitungan Kehadiran: <strong>{info.periode_awal || form.periode_awal} s/d {info.periode_akhir || form.periode_akhir}</strong> ({effHari} hari hadir)
                    </span>
                    {!isEdit && info.prefill_source === "prev_month" && (
                      <span className="text-[11px] bg-white border border-emerald-200 px-2 py-0.5 rounded-sm" data-testid="prefill-prev-badge">
                        ✓ Diisi otomatis dari gaji {info.prev_periode}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Komponen Tetap */}
          <div className="pt-4 border-t border-slate-100">
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-[#047857] mb-4">{isBulanan ? "Pendapatan Tetap" : (form.judul_khusus || "Nominal THR / Bonus")}</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {isFreelance ? (
                <div className="p-3 rounded-sm border border-sky-200 bg-sky-50/40 text-xs text-slate-700 flex items-center">
                  <span><strong className="text-[#0284c7]">Status Freelance:</strong> Hanya menggunakan <strong>Tunjangan Tetap</strong> dan <strong>Jumlah Kehadiran Ekskul × Honor Ekskul</strong>.</span>
                </div>
              ) : isTM ? (
                <Field label={hasMultiUnit ? `Total Tunj. Tatap Muka (${effJam} jam lintas ${rincianMengajar.length} unit)` : `Tarif Tatap Muka / Jam (× ${effJam} jam mengajar)`}>
                  {hasMultiUnit ? (
                    <Input readOnly value={`Rp ${rupiah(pokokEff)}`} className="rounded-sm font-mono bg-slate-50 font-semibold text-[#047857]" />
                  ) : (
                    <Input data-testid="input-tarif-jam" type="number" value={form.tarif_jam} onChange={e => num("tarif_jam", e.target.value)} className="rounded-sm font-mono" />
                  )}
                </Field>
              ) : (
                <Field label={isBulanan ? (info.label_pokok || "Gaji/Tunjangan Pokok") : (form.jenis === "thr" ? "Nominal THR Pokok" : "Nominal Bonus Pokok")}><Input data-testid="input-gaji-pokok" type="number" value={form.gaji_pokok} onChange={e => num("gaji_pokok", e.target.value)} className="rounded-sm font-mono" /></Field>
              )}
              <Field label="Total Tunjangan Tetap (otomatis)"><Input data-testid="input-tunjangan-tetap" readOnly value={`Rp ${rupiah(tetapBreakdownTotal)}`} className="rounded-sm font-mono bg-slate-50" /></Field>
            </div>
            {isTM && (
              <div className="mt-4 p-4 rounded-sm border border-sky-200 bg-sky-50/40 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-[#0284c7]">
                      Rincian Jam Mengajar per Unit (Multi-Unit PTTY)
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Jika mengajar di lebih dari 1 unit, masukkan jam &amp; tarif tiap unit di sini agar tergabung dalam 1 slip gaji.
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid="add-unit-mengajar-btn"
                    onClick={() => syncRincianForm([...(form.rincian_mengajar || []), { unit: unitList[0] || "", jam_mengajar: 0, tarif_jam: form.tarif_jam || 0, jumlah: 0, hari_hadir: 0, transport_harian: form.transport_harian || 0, jumlah_transport: 0 }])}
                    className="rounded-sm h-8 text-xs bg-white"
                  >
                    <PlusCircle size={14} weight="bold" className="mr-1.5" /> Tambah Unit Mengajar
                  </Button>
                </div>
                {hasMultiUnit && (
                  <div className="space-y-2">
                    {rincianMengajar.map((rm, idx) => {
                      const effTr = (parseFloat(rm.transport_harian) || 0) > 0 ? (parseFloat(rm.transport_harian) || 0) : (parseFloat(form.transport_harian) || 0);
                      const subJam = (parseFloat(rm.jam_mengajar) || 0) * (parseFloat(rm.tarif_jam) || 0);
                      const subTrans = (parseFloat(rm.hari_hadir) || 0) * effTr;
                      return (
                      <div key={idx} className="bg-white p-2.5 rounded-sm border border-sky-100 space-y-2">
                        <div className="grid grid-cols-12 gap-2 items-center">
                          <div className="col-span-5">
                            <select
                              value={rm.unit || ""}
                              onChange={e => syncRincianForm(rincianMengajar.map((x, i) => i === idx ? { ...x, unit: e.target.value } : x))}
                              className="w-full h-9 px-2 text-xs rounded-sm border border-slate-200 bg-white"
                            >
                              <option value="">-- Pilih Unit --</option>
                              {rm.unit && !unitList.includes(rm.unit) && <option value={rm.unit}>{rm.unit}</option>}
                              {unitList.map(u => <option key={u} value={u}>{u}</option>)}
                            </select>
                          </div>
                          <div className="col-span-2">
                            <Input
                              type="number"
                              min={0}
                              step="0.5"
                              value={rm.jam_mengajar}
                              onChange={e => syncRincianForm(rincianMengajar.map((x, i) => i === idx ? { ...x, jam_mengajar: e.target.value } : x))}
                              placeholder="Jam"
                              title="Jam Mengajar"
                              className="h-9 text-xs font-mono text-right rounded-sm"
                            />
                          </div>
                          <div className="col-span-3">
                            <Input
                              type="number"
                              min={0}
                              value={rm.tarif_jam}
                              onChange={e => syncRincianForm(rincianMengajar.map((x, i) => i === idx ? { ...x, tarif_jam: e.target.value } : x))}
                              placeholder="Tarif/Jam"
                              title="Tarif/Jam"
                              className="h-9 text-xs font-mono text-right rounded-sm"
                            />
                          </div>
                          <div className="col-span-1 text-right font-mono text-xs font-semibold text-[#047857]">
                            {rupiah(subJam)}
                          </div>
                          <div className="col-span-1 flex justify-end">
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => syncRincianForm(rincianMengajar.filter((_, i) => i !== idx))}
                              className="h-9 w-9 p-0 text-[#DC2626] hover:bg-red-50"
                            >
                              <Trash size={14} weight="bold" />
                            </Button>
                          </div>
                        </div>
                        <div className="grid grid-cols-12 gap-2 items-center text-[11px] pt-1.5 border-t border-slate-100">
                          <span className="col-span-5 text-slate-500 font-mono pl-1">Kehadiran &amp; Transport Unit:</span>
                          <div className="col-span-2">
                            <Input
                              type="number"
                              min={0}
                              max={31}
                              step="0.5"
                              value={rm.hari_hadir || 0}
                              onChange={e => syncRincianForm(rincianMengajar.map((x, i) => i === idx ? { ...x, hari_hadir: e.target.value } : x))}
                              placeholder="Hari"
                              title="Jumlah Hari Hadir di unit ini"
                              className="h-8 text-xs font-mono text-right rounded-sm"
                            />
                          </div>
                          <div className="col-span-3">
                            <Input
                              type="number"
                              min={0}
                              value={rm.transport_harian || 0}
                              onChange={e => syncRincianForm(rincianMengajar.map((x, i) => i === idx ? { ...x, transport_harian: e.target.value } : x))}
                              placeholder="Transport/Hr"
                              title="Tarif Transport / Hari (0 = pakai tarif default)"
                              className="h-8 text-xs font-mono text-right rounded-sm"
                            />
                          </div>
                          <div className="col-span-2 text-right font-mono text-xs font-semibold text-[#0284c7]">
                            Rp {rupiah(subTrans)}
                          </div>
                        </div>
                      </div>
                    );
                    })}
                  </div>
                )}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4 p-4 rounded-sm border border-emerald-100 bg-emerald-50/30">
              <Field label="Tunjangan Jabatan"><Input data-testid="input-tunjangan-jabatan" type="number" value={form.tunjangan_jabatan} onChange={e => num("tunjangan_jabatan", e.target.value)} className="rounded-sm font-mono bg-white" /></Field>
              <Field label="Tunjangan Kesehatan"><Input data-testid="input-tunjangan-kesehatan" type="number" value={form.tunjangan_kesehatan} onChange={e => num("tunjangan_kesehatan", e.target.value)} className="rounded-sm font-mono bg-white" /></Field>
              <Field label="Tunjangan Keluarga"><Input data-testid="input-tunjangan-keluarga" type="number" value={form.tunjangan_keluarga} onChange={e => num("tunjangan_keluarga", e.target.value)} className="rounded-sm font-mono bg-white" /></Field>
              <Field label="TKJ (Tunjangan Kelebihan Jam)"><Input data-testid="input-tkj" type="number" value={form.tkj} onChange={e => num("tkj", e.target.value)} className="rounded-sm font-mono bg-white" /></Field>
              <Field label="TKY (Tunjangan Kebijakan Yayasan)"><Input data-testid="input-tky" type="number" value={form.tky} onChange={e => num("tky", e.target.value)} className="rounded-sm font-mono bg-white" /></Field>
            </div>
            {isBulanan && !isFreelance && (
              <>
                <div className={`mt-4 p-4 rounded-sm border ${sdmHasPresensi ? "border-slate-200 bg-slate-50/60" : "border-amber-200 bg-amber-50/40"}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-600">
                      Presensi / Kehadiran Periode Ini
                    </p>
                    <span className={`text-[10px] font-mono px-2 py-0.5 rounded-sm border ${sdmHasPresensi ? "bg-emerald-50 border-emerald-200 text-[#047857]" : "bg-amber-100 border-amber-300 text-amber-900"}`}>
                      {sdmHasPresensi
                        ? `Presensi SDM tersedia (${info.hari_presensi || 0} hari scan)`
                        : "Presensi SDM belum tersedia — silakan input manual"}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <Field label="Hari Hadir (0–31 hari)">
                      <Input
                        data-testid="input-hari-hadir"
                        type="number"
                        min={0}
                        max={31}
                        step="0.5"
                        value={form.hari_hadir}
                        onChange={e => num("hari_hadir", e.target.value)}
                        className="rounded-sm font-mono bg-white"
                      />
                    </Field>
                    {isTM && (
                      <Field label="Jam Mengajar (Tatap Muka PTTY)">
                        <Input
                          data-testid="input-jam-mengajar"
                          type="number"
                          min={0}
                          step="0.5"
                          value={form.jam_mengajar}
                          onChange={e => num("jam_mengajar", e.target.value)}
                          className="rounded-sm font-mono bg-white"
                        />
                      </Field>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
                  <Field label={`Tunjangan Transport / Hari (× ${effHari} hari hadir)`}><Input data-testid="input-transport-harian" type="number" value={form.transport_harian} onChange={e => num("transport_harian", e.target.value)} className="rounded-sm font-mono" /></Field>
                  <Field label="Total Transport"><Input data-testid="transport-total" readOnly value={`Rp ${rupiah(transport)}`} className="rounded-sm font-mono bg-slate-50" /></Field>
                </div>
                <p className="text-[10px] font-mono text-slate-400 mt-2">Hari hadir{isTM ? " & jam mengajar" : ""} terisi otomatis dari Presensi SDM jika tersedia, atau dapat diisi manual saat membuat slip gaji.</p>
              </>
            )}
          </div>

          {/* Pendapatan Dinamis */}
          <div className="pt-4 border-t border-slate-100">
            <ComponentSection
              title="Pendapatan Lain (Tidak Tetap / Insentif)"
              items={form.pendapatan_lain}
              setItems={(arr) => set("pendapatan_lain", arr)}
              presets={presets.insentif}
              testPrefix="pendapatan"
              colorClass="text-[#047857]"
            />
          </div>

          {/* Potongan Dinamis */}
          <div className="pt-4 border-t border-slate-100">
            <div className="flex items-center justify-between mb-3">
              <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-[#DC2626]">Potongan</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={applyPph21}
                className="rounded-sm h-8 text-[10px] font-mono tracking-wider"
                data-testid="apply-pph21-btn"
              >
                <Calculator size={12} weight="bold" className="mr-1.5" /> HITUNG PPh21 OTOMATIS
              </Button>
            </div>
            <ComponentSection
              title=""
              items={form.potongan}
              setItems={(arr) => set("potongan", arr)}
              presets={presets.potongan}
              testPrefix="potongan"
              colorClass="text-[#DC2626]"
            />
          </div>

          {/* Catatan */}
          <div className="pt-4 border-t border-slate-100">
            <Field label="Catatan">
              <Textarea value={form.catatan || ""} onChange={e => set("catatan", e.target.value)} className="rounded-sm" rows={2} />
            </Field>
          </div>
        </Card>

        {/* Summary Card */}
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 h-fit lg:sticky lg:top-6">
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-4">Ringkasan Real-time</p>
          <div className="space-y-3">
            <div className="flex justify-between text-sm">
              <span className="text-slate-600">{info.label_pokok || "Gaji/Tunjangan Pokok"}</span>
              <span className="font-mono tabular text-slate-900" data-testid="pokok-preview">Rp {rupiah(pokokEff)}</span>
            </div>
            {hasMultiUnit && rincianMengajar.map((rm, idx) => (
              <div key={idx} className="flex justify-between text-xs pl-3 text-slate-500">
                <span>• {rm.unit || "-"} ({rm.jam_mengajar}j × Rp {rupiah(rm.tarif_jam)})</span>
                <span className="font-mono tabular">Rp {rupiah((parseFloat(rm.jam_mengajar) || 0) * (parseFloat(rm.tarif_jam) || 0))}</span>
              </div>
            ))}
            <div className="flex justify-between text-sm">
              <span className="text-slate-600">Transport ({effHari} hari)</span>
              <span className="font-mono tabular text-slate-900">Rp {rupiah(transport)}</span>
            </div>
            {hasMultiUnitHari && rincianMengajar.filter(rm => (parseFloat(rm.hari_hadir) || 0) > 0).map((rm, idx) => {
              const effTr = (parseFloat(rm.transport_harian) || 0) > 0 ? (parseFloat(rm.transport_harian) || 0) : (parseFloat(form.transport_harian) || 0);
              return (
                <div key={`tr-${idx}`} className="flex justify-between text-xs pl-3 text-slate-500">
                  <span>• {rm.unit || "-"} ({rm.hari_hadir} hr × Rp {rupiah(effTr)})</span>
                  <span className="font-mono tabular">Rp {rupiah((parseFloat(rm.hari_hadir) || 0) * effTr)}</span>
                </div>
              );
            })}
            <div className="flex justify-between text-sm">
              <span className="text-slate-600">Tunjangan Tetap</span>
              <span className="font-mono tabular text-slate-900">Rp {rupiah(tetapBreakdownTotal)}</span>
            </div>
            {(parseFloat(form.tunjangan_jabatan) || 0) > 0 && (
              <div className="flex justify-between text-xs pl-3 text-slate-500">
                <span>• Tunj. Jabatan</span>
                <span className="font-mono tabular">Rp {rupiah(form.tunjangan_jabatan)}</span>
              </div>
            )}
            {(parseFloat(form.tunjangan_kesehatan) || 0) > 0 && (
              <div className="flex justify-between text-xs pl-3 text-slate-500">
                <span>• Tunj. Kesehatan</span>
                <span className="font-mono tabular">Rp {rupiah(form.tunjangan_kesehatan)}</span>
              </div>
            )}
            {(parseFloat(form.tunjangan_keluarga) || 0) > 0 && (
              <div className="flex justify-between text-xs pl-3 text-slate-500">
                <span>• Tunj. Keluarga</span>
                <span className="font-mono tabular">Rp {rupiah(form.tunjangan_keluarga)}</span>
              </div>
            )}
            {(parseFloat(form.tkj) || 0) > 0 && (
              <div className="flex justify-between text-xs pl-3 text-slate-500">
                <span>• TKJ (Kelebihan Jam)</span>
                <span className="font-mono tabular">Rp {rupiah(form.tkj)}</span>
              </div>
            )}
            {(parseFloat(form.tky) || 0) > 0 && (
              <div className="flex justify-between text-xs pl-3 text-slate-500">
                <span>• TKY (Kebijakan Yayasan)</span>
                <span className="font-mono tabular">Rp {rupiah(form.tky)}</span>
              </div>
            )}
            <div className="flex justify-between text-sm">
              <span className="text-slate-600">Pendapatan Lain ({form.pendapatan_lain.length})</span>
              <span className="font-mono tabular text-slate-900">Rp {rupiah(form.pendapatan_lain.reduce((s,i) => s + (parseFloat(i.jumlah)||0), 0))}</span>
            </div>
            <div className="flex justify-between text-sm pt-2 border-t border-slate-100">
              <span className="font-semibold">Total Pendapatan</span>
              <span className="font-mono tabular font-semibold text-slate-900">Rp {rupiah(totalPendapatan)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-slate-600">Total Potongan ({form.potongan.length})</span>
              <span className="font-mono tabular text-[#DC2626]">− Rp {rupiah(totalPotongan)}</span>
            </div>
            <div className="pt-3 border-t border-slate-200">
              <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Gaji Bersih</p>
              <p className="font-display text-3xl font-black text-[#047857] tabular" data-testid="gaji-bersih-preview">Rp {rupiah(gajiBersih)}</p>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
