import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { Lightning, Calculator, CalendarBlank } from "@phosphor-icons/react";
import { toast } from "sonner";

const BULAN = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];

export default function BulkGajiDialog({ onDone }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [periodeInfo, setPeriodeInfo] = useState(null);
  const [form, setForm] = useState({
    bulan: new Date().getMonth() + 1,
    tahun: new Date().getFullYear(),
    use_jabatan_defaults: true,
    auto_pph21: true,
    send_email: false,
    template: {
      gaji_pokok: 4000000,
      tunjangan_tetap: 800000,
      tunjangan_jabatan: 800000,
      tunjangan_kesehatan: 0,
      tunjangan_keluarga: 0,
      tkj: 0,
      tky: 0,
      tunjangan_transport: 500000,
      potongan_bpjs: 160000,
      potongan_lainnya: 0,
    },
  });

  useEffect(() => {
    if (!open) return;
    api.get("/gaji/periode", { params: { bulan: form.bulan, tahun: form.tahun } })
      .then(({ data }) => setPeriodeInfo(data))
      .catch(() => setPeriodeInfo(null));
  }, [open, form.bulan, form.tahun]);

  const setT = (k, v) => setForm(f => ({ ...f, template: { ...f.template, [k]: parseFloat(v) || 0 } }));

  const submit = async () => {
    setBusy(true);
    try {
      const { data } = await api.post("/gaji/bulk", form);
      toast.success(`${data.created} slip dibuat, ${data.skipped} dilewati (sudah ada)`);
      if (data.email_queued) toast.info("Email notifikasi sedang dikirim");
      setOpen(false);
      onDone?.();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal generate bulk");
    } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button data-testid="bulk-gaji-btn" variant="outline" className="rounded-sm border-slate-200 h-10">
          <Lightning size={16} weight="bold" className="mr-2" /> Generate Massal
        </Button>
      </DialogTrigger>
      <DialogContent className="rounded-sm max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display flex items-center gap-2"><Lightning size={20} weight="bold" className="text-[#047857]" /> Generate Slip Massal</DialogTitle>
          <DialogDescription>Buat slip gaji untuk semua pegawai sekaligus. Pegawai yang sudah punya slip di periode ini akan dilewati.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-600 mb-1.5 block">Bulan</Label>
              <Select value={String(form.bulan)} onValueChange={v => setForm(f => ({ ...f, bulan: parseInt(v) }))}>
                <SelectTrigger className="rounded-sm"><SelectValue /></SelectTrigger>
                <SelectContent>{BULAN.map((b, i) => <SelectItem key={i} value={String(i+1)}>{b}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-600 mb-1.5 block">Tahun</Label>
              <Input type="number" value={form.tahun} onChange={e => setForm(f => ({ ...f, tahun: parseInt(e.target.value) || f.tahun }))} className="rounded-sm font-mono" />
            </div>
          </div>

          {periodeInfo && (
            <div className="p-2.5 rounded-sm border border-emerald-200 bg-emerald-50/60 text-xs flex items-center justify-between gap-2 text-emerald-950">
              <span className="flex items-center gap-1.5">
                <CalendarBlank size={14} weight="bold" className="text-[#047857]" />
                Periode Kehadiran: <strong className="font-mono">{periodeInfo.tanggal_mulai} s/d {periodeInfo.tanggal_selesai}</strong>
              </span>
              <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded-sm bg-white border border-emerald-200">
                {periodeInfo.is_custom ? "Kustom" : "Default"}
              </span>
            </div>
          )}

          <div className="rounded-sm border border-[#E4E4E7] p-3 space-y-3">
            <label className="flex items-start gap-3 cursor-pointer">
              <Checkbox data-testid="use-defaults-chk" checked={form.use_jabatan_defaults} onCheckedChange={v => setForm(f => ({ ...f, use_jabatan_defaults: !!v }))} className="mt-0.5 rounded-sm" />
              <span>
                <p className="text-sm font-medium">Gunakan gaji default per jabatan</p>
                <p className="text-xs text-slate-500 mt-0.5">Kepala Sekolah Rp 8jt, Wakil Rp 6.5jt, Guru Rp 5jt, Staf/Pustakawan Rp 3.5jt. Tunjangan jabatan 20% + Rp 500rb.</p>
              </span>
            </label>
            <label className="flex items-start gap-3 cursor-pointer">
              <Checkbox data-testid="auto-pph21-chk" checked={form.auto_pph21} onCheckedChange={v => setForm(f => ({ ...f, auto_pph21: !!v }))} className="mt-0.5 rounded-sm" />
              <span>
                <p className="text-sm font-medium flex items-center gap-2">PPh21 Otomatis <Calculator size={14} weight="bold" className="text-[#047857]" /></p>
                <p className="text-xs text-slate-500 mt-0.5">Progresif Indonesia (PTKP TK/0 Rp 54jt): 5% / 15% / 25% / 30% / 35%.</p>
              </span>
            </label>
            <label className="flex items-start gap-3 cursor-pointer">
              <Checkbox data-testid="send-email-chk" checked={form.send_email} onCheckedChange={v => setForm(f => ({ ...f, send_email: !!v }))} className="mt-0.5 rounded-sm" />
              <span>
                <p className="text-sm font-medium">Kirim notifikasi email ke setiap pegawai</p>
                <p className="text-xs text-slate-500 mt-0.5">Slip dikirim via email institusi. Pegawai tanpa email dilewati.</p>
              </span>
            </label>
          </div>

          {!form.use_jabatan_defaults && (
            <div className="rounded-sm border border-[#E4E4E7] p-3 space-y-2">
              <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">Template Manual (semua pegawai)</p>
              <div className="grid grid-cols-2 gap-2">
                <div><Label className="text-xs">Gaji Pokok</Label><Input type="number" value={form.template.gaji_pokok} onChange={e => setT("gaji_pokok", e.target.value)} className="rounded-sm font-mono h-9" /></div>
                <div><Label className="text-xs">Tunjangan Jabatan</Label><Input type="number" value={form.template.tunjangan_jabatan} onChange={e => setT("tunjangan_jabatan", e.target.value)} className="rounded-sm font-mono h-9" /></div>
                <div><Label className="text-xs">Tunjangan Kesehatan</Label><Input type="number" value={form.template.tunjangan_kesehatan} onChange={e => setT("tunjangan_kesehatan", e.target.value)} className="rounded-sm font-mono h-9" /></div>
                <div><Label className="text-xs">Tunjangan Keluarga</Label><Input type="number" value={form.template.tunjangan_keluarga} onChange={e => setT("tunjangan_keluarga", e.target.value)} className="rounded-sm font-mono h-9" /></div>
                <div><Label className="text-xs">TKJ (Kelebihan Jam)</Label><Input type="number" value={form.template.tkj} onChange={e => setT("tkj", e.target.value)} className="rounded-sm font-mono h-9" /></div>
                <div><Label className="text-xs">TKY (Kebijakan Yayasan)</Label><Input type="number" value={form.template.tky} onChange={e => setT("tky", e.target.value)} className="rounded-sm font-mono h-9" /></div>
                <div><Label className="text-xs">Tunjangan Transport</Label><Input type="number" value={form.template.tunjangan_transport} onChange={e => setT("tunjangan_transport", e.target.value)} className="rounded-sm font-mono h-9" /></div>
                <div><Label className="text-xs">BPJS</Label><Input type="number" value={form.template.potongan_bpjs} onChange={e => setT("potongan_bpjs", e.target.value)} className="rounded-sm font-mono h-9" /></div>
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} className="rounded-sm">Batal</Button>
          <Button data-testid="run-bulk-btn" onClick={submit} disabled={busy} className="rounded-sm bg-[#047857] hover:bg-[#065F46]">
            {busy ? "Memproses..." : "Generate Slip"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
