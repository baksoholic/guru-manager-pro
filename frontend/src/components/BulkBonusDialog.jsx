import { useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { Gift } from "@phosphor-icons/react";
import { toast } from "sonner";

const BULAN = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];

export default function BulkBonusDialog({ onDone }) {
  const now = new Date();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    bulan: now.getMonth() + 1,
    tahun: now.getFullYear(),
    jenis: "thr",
    judul_khusus: "THR Keagamaan",
    formula: "pokok_tetap",
    multiplier: 1,
    nominal: 2000000,
    prorata_masa_kerja: true,
    tanggal_patokan: now.toISOString().slice(0, 10),
    catatan: "",
  });

  const handleJenisChange = (val) => {
    setForm((f) => ({
      ...f,
      jenis: val,
      judul_khusus: val === "thr" ? "THR Keagamaan" : "Bonus Kinerja",
      prorata_masa_kerja: val === "thr",
    }));
  };

  const submit = async () => {
    if (!form.judul_khusus.trim()) return toast.error("Judul THR/Bonus wajib diisi");
    setBusy(true);
    try {
      const { data } = await api.post("/gaji/bulk-bonus", form);
      toast.success(`${data.created} slip ${data.judul_khusus} dibuat (Draft), ${data.skipped} dilewati`);
      setOpen(false);
      onDone?.();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal generate THR/Bonus");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button data-testid="bulk-bonus-btn" variant="outline" className="rounded-sm border-amber-300 text-amber-800 hover:bg-amber-50 h-10">
          <Gift size={16} weight="bold" className="mr-2" /> Generate THR / Bonus
        </Button>
      </DialogTrigger>
      <DialogContent className="rounded-sm max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display flex items-center gap-2">
            <Gift size={20} weight="bold" className="text-amber-600" />
            Generate THR / Bonus Non-Gaji Bulanan
          </DialogTitle>
          <DialogDescription>
            Buat slip THR atau Bonus terpisah tanpa menimpa slip gaji bulanan pegawai pada bulan yang sama.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-600 mb-1.5 block">Jenis</Label>
              <Select value={form.jenis} onValueChange={handleJenisChange}>
                <SelectTrigger className="rounded-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="thr">THR (Tunjangan Hari Raya)</SelectItem>
                  <SelectItem value="bonus">Bonus / Insentif Khusus</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-600 mb-1.5 block">Judul / Keterangan Slip</Label>
              <Input
                value={form.judul_khusus}
                onChange={(e) => setForm((f) => ({ ...f, judul_khusus: e.target.value }))}
                placeholder="Mis. THR Idul Fitri 1447 H"
                className="rounded-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-600 mb-1.5 block">Bulan Pembayaran</Label>
              <Select value={String(form.bulan)} onValueChange={(v) => setForm((f) => ({ ...f, bulan: parseInt(v) }))}>
                <SelectTrigger className="rounded-sm"><SelectValue /></SelectTrigger>
                <SelectContent>{BULAN.map((b, i) => <SelectItem key={i} value={String(i + 1)}>{b}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-600 mb-1.5 block">Tahun</Label>
              <Input
                type="number"
                value={form.tahun}
                onChange={(e) => setForm((f) => ({ ...f, tahun: parseInt(e.target.value) || f.tahun }))}
                className="rounded-sm font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-600 mb-1.5 block">Dasar Perhitungan</Label>
              <Select value={form.formula} onValueChange={(v) => setForm((f) => ({ ...f, formula: v }))}>
                <SelectTrigger className="rounded-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="pokok_tetap">Gaji Pokok + Tunj. Tetap</SelectItem>
                  <SelectItem value="pokok">Gaji Pokok Saja</SelectItem>
                  <SelectItem value="nominal">Nominal Sama Rata (Rp)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {form.formula === "nominal" ? (
              <div>
                <Label className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-600 mb-1.5 block">Nominal (Rp)</Label>
                <Input
                  type="number"
                  value={form.nominal}
                  onChange={(e) => setForm((f) => ({ ...f, nominal: parseFloat(e.target.value) || 0 }))}
                  className="rounded-sm font-mono"
                />
              </div>
            ) : (
              <div>
                <Label className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-600 mb-1.5 block">Pengali (1 = 100%)</Label>
                <Input
                  type="number"
                  step="0.1"
                  value={form.multiplier}
                  onChange={(e) => setForm((f) => ({ ...f, multiplier: parseFloat(e.target.value) || 0 }))}
                  className="rounded-sm font-mono"
                />
              </div>
            )}
          </div>

          <div className="rounded-sm border border-[#E4E4E7] p-3 space-y-3">
            <label className="flex items-start gap-3 cursor-pointer">
              <Checkbox
                checked={form.prorata_masa_kerja}
                onCheckedChange={(v) => setForm((f) => ({ ...f, prorata_masa_kerja: !!v }))}
                className="mt-0.5 rounded-sm"
              />
              <span>
                <p className="text-sm font-medium">Hitung pro-rata masa kerja (&lt; 12 bulan)</p>
                <p className="text-xs text-slate-500 mt-0.5">Masa kerja ≥ 12 bln mendapat penuh (100%), 1–11 bln mendapat bulan/12.</p>
              </span>
            </label>
            {form.prorata_masa_kerja && (
              <div>
                <Label className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-600 mb-1 block">Tanggal Patokan Masa Kerja</Label>
                <Input
                  type="date"
                  value={form.tanggal_patokan}
                  onChange={(e) => setForm((f) => ({ ...f, tanggal_patokan: e.target.value }))}
                  className="rounded-sm h-9 font-mono text-xs"
                />
              </div>
            )}
          </div>

          <div>
            <Label className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-600 mb-1.5 block">Catatan Slip (Opsional)</Label>
            <Input
              value={form.catatan}
              onChange={(e) => setForm((f) => ({ ...f, catatan: e.target.value }))}
              placeholder="Mis. Selamat Hari Raya Idul Fitri"
              className="rounded-sm"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} className="rounded-sm">Batal</Button>
          <Button data-testid="run-bulk-bonus-btn" onClick={submit} disabled={busy} className="rounded-sm bg-amber-600 hover:bg-amber-700 text-white">
            {busy ? "Memproses..." : "Generate THR / Bonus"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
