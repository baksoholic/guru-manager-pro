import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Plus, Trash, FloppyDisk, ArrowCounterClockwise } from "@phosphor-icons/react";
import { toast } from "sonner";

const DEFAULT_PRESETS = {
  insentif: [
    "Tunjangan Transport", "Tunjangan Makan", "Tunjangan Kehadiran",
    "Honor Mengajar (JP)", "Honor Piket", "Honor Wali Kelas",
    "Honor Ekskul", "Honor Ekstrakurikuler", "Honor Lembur", "Insentif Kinerja",
    "Tunjangan Hari Raya",
  ].map((nama) => ({ nama, default_jumlah: 0 })),
  potongan: [
    "BPJS Kesehatan", "BPJS Ketenagakerjaan", "PPh21",
    "Pinjaman Koperasi", "Iuran Koperasi", "Kas Yayasan",
    "Potongan Absensi", "Zakat/Infak",
  ].map((nama) => ({ nama, default_jumlah: 0 })),
};

const isEkskulPreset = (nama) => /honor\s*ekskul|honor\s*ekstrakurikuler/i.test(nama || "");
const rupiah = (n) => new Intl.NumberFormat("id-ID").format(Math.round(n || 0));

export default function GajiPresetManager({ kind }) {
  const { user } = useAuth();
  const isViewer = user?.role === "viewer";
  const isInsentif = kind === "insentif";
  const [items, setItems] = useState([]);
  const [newNama, setNewNama] = useState("");
  const [newNominal, setNewNominal] = useState("");
  const [newQty, setNewQty] = useState("1");
  const [newTarif, setNewTarif] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/gaji/presets");
      setItems((data?.[kind] || DEFAULT_PRESETS[kind]).map((x) => ({ ...x })));
    } catch {
      setItems(DEFAULT_PRESETS[kind].map((x) => ({ ...x })));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [kind]);

  const addItem = (e) => {
    e.preventDefault();
    const nama = newNama.trim();
    if (!nama) return toast.error("Nama komponen preset wajib diisi");
    if (items.some((it) => it.nama.trim().toLowerCase() === nama.toLowerCase())) {
      return toast.error("Nama preset tersebut sudah ada");
    }
    if (isInsentif && isEkskulPreset(nama)) {
      const qty = Math.max(0, parseFloat(newQty) || 0);
      const tarif = Math.max(0, parseFloat(newTarif) || 0);
      setItems([...items, { nama, qty, tarif, default_jumlah: Math.round(qty * tarif) }]);
      setNewQty("1");
      setNewTarif("");
    } else {
      const nominal = Math.max(0, parseFloat(newNominal) || 0);
      setItems([...items, { nama, default_jumlah: nominal }]);
    }
    setNewNama("");
    setNewNominal("");
  };

  const updateItem = (idx, field, val) => {
    setItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        if (field === "qty" || field === "tarif") {
          const next = { ...row, [field]: Math.max(0, parseFloat(val) || 0) };
          const q = parseFloat(next.qty) || 0;
          const t = parseFloat(next.tarif) || 0;
          next.default_jumlah = Math.round(q * t);
          return next;
        }
        if (field === "nama") {
          const next = { ...row, nama: val };
          if (isInsentif && isEkskulPreset(val) && next.qty === undefined) {
            next.qty = 1;
            next.tarif = Math.max(0, parseFloat(next.default_jumlah) || 0);
          }
          return next;
        }
        return { ...row, [field]: field === "default_jumlah" ? Math.max(0, parseFloat(val) || 0) : val };
      })
    );
  };

  const removeItem = (idx) => {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const save = async (nextItems = items) => {
    const cleaned = nextItems
      .map((x) => {
        const nama = (x.nama || "").trim();
        if (isInsentif && isEkskulPreset(nama) && (x.qty !== undefined || x.tarif !== undefined)) {
          const qty = Math.max(0, parseFloat(x.qty) || 0);
          const tarif = Math.max(0, parseFloat(x.tarif) || 0);
          return { nama, qty, tarif, default_jumlah: Math.round(qty * tarif) };
        }
        return { nama, default_jumlah: Math.max(0, parseFloat(x.default_jumlah) || 0) };
      })
      .filter((x) => x.nama);
    if (cleaned.length === 0) return toast.error("Minimal harus ada satu komponen preset");
    const lowerSet = new Set();
    for (const row of cleaned) {
      const k = row.nama.toLowerCase();
      if (lowerSet.has(k)) return toast.error(`Duplikat nama preset: "${row.nama}"`);
      lowerSet.add(k);
    }
    setSaving(true);
    try {
      const { data } = await api.put("/gaji/presets", { [kind]: cleaned });
      setItems((data?.[kind] || cleaned).map((x) => ({ ...x })));
      toast.success(
        isInsentif
          ? "Preset Gaji Tidak Tetap (Insentif) tersimpan"
          : "Preset Potongan tersimpan"
      );
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal menyimpan preset");
    } finally {
      setSaving(false);
    }
  };

  const resetDefault = async () => {
    const def = DEFAULT_PRESETS[kind].map((x) => ({ ...x }));
    await save(def);
  };

  return (
    <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6" data-testid={`preset-manager-${kind}`}>
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 mb-5 border-b border-slate-100">
        <div>
          <p className={`text-[10px] font-mono tracking-[0.2em] uppercase mb-1 ${isInsentif ? "text-[#047857]" : "text-[#DC2626]"}`}>
            {isInsentif ? "Komponen Gaji Tidak Tetap" : "Komponen Pengurang Gaji"}
          </p>
          <h2 className="font-display text-2xl font-bold">
            {isInsentif ? "Preset Gaji Tidak Tetap (Insentif)" : "Preset Potongan"}
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Preset di sini akan muncul otomatis pada pilihan dropdown saat Input/Edit Slip Gaji maupun Template Gaji Pegawai.
            Nominal default bersifat opsional (isi 0 jika nominal ditentukan manual per slip).
          </p>
        </div>
        {!isViewer && (
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={resetDefault}
              disabled={saving}
              className="rounded-sm h-9 text-xs"
              data-testid={`preset-reset-${kind}`}
            >
              <ArrowCounterClockwise size={14} weight="bold" className="mr-1.5" /> Reset Default
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => save()}
              disabled={saving || loading}
              className="rounded-sm h-9 text-xs bg-[#047857] hover:bg-[#065F46] text-white"
              data-testid={`preset-save-${kind}`}
            >
              <FloppyDisk size={14} weight="bold" className="mr-1.5" />
              {saving ? "Menyimpan..." : "Simpan Preset"}
            </Button>
          </div>
        )}
      </div>

      {/* Form Tambah Preset */}
      {!isViewer && (
      <form onSubmit={addItem} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end p-4 rounded-sm bg-slate-50/70 border border-slate-200 mb-5">
        <div className="sm:col-span-6">
          <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">
            {isInsentif ? "Nama Komponen Insentif *" : "Nama Komponen Potongan *"}
          </Label>
          <Input
            data-testid={`preset-new-nama-${kind}`}
            value={newNama}
            onChange={(e) => setNewNama(e.target.value)}
            placeholder={isInsentif ? "Mis. Insentif Pembina OSIS, Honor Piket" : "Mis. Simpanan Wajib Koperasi, Cicilan"}
            className="rounded-sm h-9 bg-white"
          />
        </div>
        {isInsentif && isEkskulPreset(newNama) ? (
          <>
            <div className="sm:col-span-2">
              <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Jml Hadir</Label>
              <Input
                type="number"
                min={0}
                value={newQty}
                onChange={(e) => setNewQty(e.target.value)}
                className="rounded-sm h-9 bg-white font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Honor / Hadir (Rp)</Label>
              <Input
                type="number"
                min={0}
                value={newTarif}
                onChange={(e) => setNewTarif(e.target.value)}
                placeholder="50000"
                className="rounded-sm h-9 bg-white font-mono"
              />
            </div>
          </>
        ) : (
          <div className="sm:col-span-4">
            <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Default Nominal Rp (Opsional)</Label>
            <Input
              data-testid={`preset-new-nominal-${kind}`}
              type="number"
              min={0}
              value={newNominal}
              onChange={(e) => setNewNominal(e.target.value)}
              placeholder="0"
              className="rounded-sm h-9 bg-white font-mono"
            />
          </div>
        )}
        <div className="sm:col-span-2">
          <Button type="submit" data-testid={`preset-add-${kind}`} className="rounded-sm h-9 w-full bg-[#047857] hover:bg-[#065F46] text-white text-xs">
            <Plus size={14} weight="bold" className="mr-1.5" /> Tambah
          </Button>
        </div>
      </form>
      )}

      {/* List Preset */}
      {loading ? (
        <p className="text-xs font-mono text-slate-400 py-8 text-center">Memuat preset...</p>
      ) : items.length === 0 ? (
        <p className="text-xs font-mono text-slate-400 py-8 text-center border border-dashed border-slate-200 rounded-sm">
          Belum ada preset. Tambahkan di form atas.
        </p>
      ) : (
        <div className="space-y-2">
          <div className="hidden sm:grid sm:grid-cols-12 gap-2 px-2 text-[10px] font-mono uppercase tracking-wider text-slate-400">
            <span className="col-span-1">#</span>
            <span className="col-span-6">Nama Komponen</span>
            <span className="col-span-4 text-right">Default Nominal (Rp)</span>
            {!isViewer && <span className="col-span-1 text-right">Hapus</span>}
          </div>
          {items.map((it, idx) => {
            const ekskul = isInsentif && isEkskulPreset(it.nama);
            const qtyVal = it.qty ?? 1;
            const tarifVal = it.tarif ?? (parseFloat(it.default_jumlah) || 0);
            return (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2 border border-slate-100 rounded-sm hover:bg-slate-50/50">
                <span className="hidden sm:block sm:col-span-1 font-mono text-xs text-slate-400">{String(idx + 1).padStart(2, "0")}</span>
                <div className={ekskul ? "sm:col-span-4" : "sm:col-span-6"}>
                  <Input
                    disabled={isViewer}
                    value={it.nama}
                    onChange={(e) => updateItem(idx, "nama", e.target.value)}
                    className="rounded-sm h-9 text-sm"
                    data-testid={`preset-item-nama-${kind}-${idx}`}
                  />
                </div>
                {ekskul ? (
                  <>
                    <div className="sm:col-span-2">
                      <Input
                        disabled={isViewer}
                        type="number"
                        min={0}
                        value={qtyVal}
                        onChange={(e) => updateItem(idx, "qty", e.target.value)}
                        placeholder="Hadir"
                        title="Jumlah Kehadiran Ekskul"
                        className="rounded-sm h-9 font-mono text-right text-sm"
                        data-testid={`preset-item-qty-${kind}-${idx}`}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <Input
                        disabled={isViewer}
                        type="number"
                        min={0}
                        value={tarifVal}
                        onChange={(e) => updateItem(idx, "tarif", e.target.value)}
                        placeholder="Honor/Hadir"
                        title="Honor per Kehadiran (Rp)"
                        className="rounded-sm h-9 font-mono text-right text-sm"
                        data-testid={`preset-item-tarif-${kind}-${idx}`}
                      />
                    </div>
                    <div className="sm:col-span-2 text-right font-mono text-xs font-semibold text-[#047857] pr-1">
                      Rp {rupiah(it.default_jumlah)}
                    </div>
                  </>
                ) : (
                  <div className="sm:col-span-4">
                    <Input
                      disabled={isViewer}
                      type="number"
                      min={0}
                      value={it.default_jumlah}
                      onChange={(e) => updateItem(idx, "default_jumlah", e.target.value)}
                      className="rounded-sm h-9 font-mono text-right text-sm"
                      data-testid={`preset-item-nominal-${kind}-${idx}`}
                    />
                  </div>
                )}
                {!isViewer && (
                  <div className="sm:col-span-1 flex justify-end">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => removeItem(idx)}
                      className="rounded-sm h-9 w-9 p-0 text-[#DC2626] hover:bg-red-50"
                      data-testid={`preset-del-${kind}-${idx}`}
                    >
                      <Trash size={14} weight="bold" />
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
