import { useEffect, useState } from "react";
import { api } from "@/lib/api";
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
    "Honor Ekstrakurikuler", "Honor Lembur", "Insentif Kinerja",
    "Tunjangan Hari Raya",
  ].map((nama) => ({ nama, default_jumlah: 0 })),
  potongan: [
    "BPJS Kesehatan", "BPJS Ketenagakerjaan", "PPh21",
    "Pinjaman Koperasi", "Iuran Koperasi", "Kas Yayasan",
    "Potongan Absensi", "Zakat/Infak",
  ].map((nama) => ({ nama, default_jumlah: 0 })),
};

export default function GajiPresetManager({ kind }) {
  const isInsentif = kind === "insentif";
  const [items, setItems] = useState([]);
  const [newNama, setNewNama] = useState("");
  const [newNominal, setNewNominal] = useState("");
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
    const nominal = Math.max(0, parseFloat(newNominal) || 0);
    setItems([...items, { nama, default_jumlah: nominal }]);
    setNewNama("");
    setNewNominal("");
  };

  const updateItem = (idx, field, val) => {
    setItems((prev) =>
      prev.map((row, i) =>
        i === idx
          ? { ...row, [field]: field === "default_jumlah" ? Math.max(0, parseFloat(val) || 0) : val }
          : row
      )
    );
  };

  const removeItem = (idx) => {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const save = async (nextItems = items) => {
    const cleaned = nextItems
      .map((x) => ({ nama: (x.nama || "").trim(), default_jumlah: Math.max(0, parseFloat(x.default_jumlah) || 0) }))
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
      </div>

      {/* Form Tambah Preset */}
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
        <div className="sm:col-span-2">
          <Button type="submit" data-testid={`preset-add-${kind}`} className="rounded-sm h-9 w-full bg-[#047857] hover:bg-[#065F46] text-white text-xs">
            <Plus size={14} weight="bold" className="mr-1.5" /> Tambah
          </Button>
        </div>
      </form>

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
            <span className="col-span-1 text-right">Hapus</span>
          </div>
          {items.map((it, idx) => (
            <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2 border border-slate-100 rounded-sm hover:bg-slate-50/50">
              <span className="hidden sm:block sm:col-span-1 font-mono text-xs text-slate-400">{String(idx + 1).padStart(2, "0")}</span>
              <div className="sm:col-span-6">
                <Input
                  value={it.nama}
                  onChange={(e) => updateItem(idx, "nama", e.target.value)}
                  className="rounded-sm h-9 text-sm"
                  data-testid={`preset-item-nama-${kind}-${idx}`}
                />
              </div>
              <div className="sm:col-span-4">
                <Input
                  type="number"
                  min={0}
                  value={it.default_jumlah}
                  onChange={(e) => updateItem(idx, "default_jumlah", e.target.value)}
                  className="rounded-sm h-9 font-mono text-right text-sm"
                  data-testid={`preset-item-nominal-${kind}-${idx}`}
                />
              </div>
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
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
