import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Megaphone, Trash, PaperPlaneTilt, EnvelopeSimple } from "@phosphor-icons/react";
import { toast } from "sonner";

export default function AnnouncementsPage() {
  const { user } = useAuth();
  const isAdmin = ["admin", "kabid_sdm"].includes(user?.role);
  const [items, setItems] = useState([]);
  const [form, setForm] = useState({ title: "", message: "", level: "info", send_email: false });
  const load = async () => setItems((await api.get("/announcements")).data);
  useEffect(() => { load(); }, []);
  const submit = async () => {
    if (!form.title || !form.message) return toast.error("Judul & pesan wajib diisi");
    try {
      const { data } = await api.post("/announcements", form);
      if (form.send_email && data?.email_queued) {
        toast.success(`Pengumuman terkirim + antrian email ke ${data.email_recipients_count} penerima`);
      } else if (form.send_email && !data?.email_queued) {
        toast.warning("Pengumuman disimpan, tetapi email tidak terkirim (SMTP belum diatur di Data Master -> Institusi).");
      } else {
        toast.success("Pengumuman terkirim");
      }
      setForm({ title: "", message: "", level: "info", send_email: false });
      load();
    } catch (e) { toast.error(e.response?.data?.detail || "Gagal"); }
  };
  const resendEmail = async (id) => {
    try {
      const { data } = await api.post(`/announcements/${id}/send-email`);
      toast.success(`Email pengumuman dikirim ke ${data.queued} penerima`);
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal mengirim email");
    }
  };
  const del = async (id) => {
    if (!window.confirm("Hapus pengumuman ini?")) return;
    await api.delete(`/announcements/${id}`);
    toast.success("Dihapus"); load();
  };
  return (
    <div className="p-8 lg:p-12 max-w-[1200px]">
      <div className="mb-8">
        <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#047857] mb-2">/ 008 — Komunikasi</p>
        <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight">Pengumuman</h1>
      </div>
      {isAdmin && (
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 mb-8">
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-4">Buat Pengumuman Baru</p>
          <div className="space-y-3">
            <div><Label className="text-xs mb-1.5 block">Judul</Label><Input data-testid="ann-title" value={form.title} onChange={e => setForm({...form, title: e.target.value})} className="rounded-sm" /></div>
            <div><Label className="text-xs mb-1.5 block">Isi Pesan</Label><Textarea data-testid="ann-message" rows={4} value={form.message} onChange={e => setForm({...form, message: e.target.value})} className="rounded-sm" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs mb-1.5 block">Level</Label>
                <Select value={form.level} onValueChange={v => setForm({...form, level: v})}>
                  <SelectTrigger className="rounded-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="info">Informasi (biru)</SelectItem>
                    <SelectItem value="warning">Peringatan (oranye)</SelectItem>
                    <SelectItem value="success">Sukses (hijau)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-end gap-2 pb-1">
                <Checkbox data-testid="ann-email" id="send_email" checked={form.send_email} onCheckedChange={v => setForm({...form, send_email: !!v})} />
                <Label htmlFor="send_email" className="text-sm cursor-pointer">Kirim juga via email ke semua pegawai</Label>
              </div>
            </div>
            <Button data-testid="ann-submit" onClick={submit} className="rounded-sm bg-[#047857] hover:bg-[#065F46]">
              <PaperPlaneTilt size={14} weight="bold" className="mr-2" /> Publish
            </Button>
          </div>
        </Card>
      )}
      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white">
        <div className="p-4 border-b border-[#E4E4E7]"><h3 className="font-display text-lg font-bold flex items-center gap-2"><Megaphone size={18} weight="bold" /> Daftar Pengumuman</h3></div>
        <div className="divide-y divide-slate-100">
          {items.length === 0 && <p className="p-8 text-center text-slate-400 font-mono text-xs">Belum ada pengumuman.</p>}
          {items.map(a => (
            <div key={a.id} className="p-4 flex items-start justify-between gap-3" data-testid={`ann-item-${a.id}`}>
              <div className="flex-1 min-w-0">
                <p className="font-display font-bold text-lg">{a.title}</p>
                <p className="text-sm text-slate-600 whitespace-pre-wrap mt-1">{a.message}</p>
                <div className="flex items-center gap-3 mt-2 text-xs font-mono text-slate-500">
                  <span>{a.author_name}</span>
                  <span>{new Date(a.created_at).toLocaleDateString("id-ID")}</span>
                  <span className="uppercase">{a.level}</span>
                  {a.email_queued ? (
                    <span className="text-[#16A34A]">✓ email ({a.email_recipients_count || "terkirim"})</span>
                  ) : a.send_email ? (
                    <span className="text-amber-600">email belum terkirim (cek SMTP)</span>
                  ) : null}
                </div>
              </div>
              {isAdmin && (
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="icon" onClick={() => resendEmail(a.id)} title="Kirim / Kirim Ulang Email ke Pegawai" className="h-8 w-8 text-slate-500 hover:text-[#047857]">
                    <EnvelopeSimple size={15} weight="bold" />
                  </Button>
                  <Button variant="ghost" size="icon" onClick={() => del(a.id)} className="h-8 w-8 text-slate-400 hover:text-[#DC2626]">
                    <Trash size={14} weight="bold" />
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
