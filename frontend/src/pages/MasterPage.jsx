import { useEffect, useRef, useState } from "react";
import { api, BACKEND_URL } from "@/lib/api";
import { useSettings, logoUrl } from "@/context/SettingsContext";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Plus, Trash, FloppyDisk, Buildings, Briefcase, ListPlus, Gear, Image as ImageIcon, ShieldCheck, EnvelopeSimple, CalendarBlank, PaperPlaneTilt } from "@phosphor-icons/react";
import { toast } from "sonner";

export default function MasterPage() {
  return (
    <div className="p-8 lg:p-12 max-w-[1400px]">
      <div className="mb-8">
        <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#047857] mb-2">/ 007 — Konfigurasi</p>
        <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight">Data Master</h1>
        <p className="text-slate-600 mt-2">Kelola data referensi, kolom kustom pegawai, dan identitas institusi.</p>
      </div>
      <Tabs defaultValue="institution" className="w-full">
        <TabsList className="bg-white rounded-sm border border-[#E4E4E7] p-1 h-auto flex-wrap">
          <TabsTrigger value="institution" data-testid="tab-institution" className="rounded-sm text-xs font-mono tracking-wider uppercase data-[state=active]:bg-[#047857] data-[state=active]:text-white">
            <Gear size={13} weight="bold" className="mr-1.5" /> Institusi
          </TabsTrigger>
          <TabsTrigger value="units" data-testid="tab-units" className="rounded-sm text-xs font-mono tracking-wider uppercase data-[state=active]:bg-[#047857] data-[state=active]:text-white">
            <Buildings size={13} weight="bold" className="mr-1.5" /> Unit Kerja
          </TabsTrigger>
          <TabsTrigger value="jabatans" data-testid="tab-jabatans" className="rounded-sm text-xs font-mono tracking-wider uppercase data-[state=active]:bg-[#047857] data-[state=active]:text-white">
            <Briefcase size={13} weight="bold" className="mr-1.5" /> Jabatan
          </TabsTrigger>
          <TabsTrigger value="fields" data-testid="tab-fields" className="rounded-sm text-xs font-mono tracking-wider uppercase data-[state=active]:bg-[#047857] data-[state=active]:text-white">
            <ListPlus size={13} weight="bold" className="mr-1.5" /> Kolom Kustom
          </TabsTrigger>
        </TabsList>
        <TabsContent value="institution" className="mt-6"><InstitutionSettings /></TabsContent>
        <TabsContent value="units" className="mt-6"><MasterCRUD kind="units" label="Unit Kerja" /></TabsContent>
        <TabsContent value="jabatans" className="mt-6"><MasterCRUD kind="jabatans" label="Jabatan" /></TabsContent>
        <TabsContent value="fields" className="mt-6"><CustomFieldsEditor /></TabsContent>
      </Tabs>
    </div>
  );
}

function InstitutionSettings() {
  const { settings, refresh } = useSettings();
  const [form, setForm] = useState(settings);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const qrisRef = useRef(null);
  const bgRef = useRef(null);
  const [uploadingBg, setUploadingBg] = useState(false);
  const [testEmailTo, setTestEmailTo] = useState("");
  const [testingEmail, setTestingEmail] = useState(false);
  const [smtpTestMsg, setSmtpTestMsg] = useState(null);

  useEffect(() => { setForm(settings); }, [settings]);
  const save = async () => {
    setBusy(true);
    try {
      await api.put("/settings", { ...form, smtp_use_tls: form.smtp_use_tls !== false });
      toast.success("Pengaturan institusi disimpan");
      refresh();
    } catch (e) { toast.error(e.response?.data?.detail || "Gagal menyimpan"); }
    finally { setBusy(false); }
  };
  const sendTestEmail = async () => {
    setTestingEmail(true);
    setSmtpTestMsg(null);
    try {
      await api.put("/settings", { ...form, smtp_use_tls: form.smtp_use_tls !== false });
      refresh();
      const { data } = await api.post("/settings/test-email", { to: testEmailTo.trim() });
      if (!data?.ok) {
        const errMsg = data?.detail || "Pengiriman email uji coba gagal";
        setSmtpTestMsg({ ok: false, text: errMsg });
        toast.error(errMsg, { duration: 10000 });
        return;
      }
      const msg = `Email uji coba berhasil dikirim ke ${data.to} (${data.transport})`;
      setSmtpTestMsg({ ok: true, text: msg });
      toast.success(msg);
    } catch (e) {
      const msg = e.response?.data?.detail || (typeof e.response?.data === "string" ? e.response.data.slice(0, 200) : "") || "Pengiriman email uji coba gagal";
      setSmtpTestMsg({ ok: false, text: msg });
      toast.error(msg, { duration: 10000 });
    } finally {
      setTestingEmail(false);
    }
  };
  const uploadLogo = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const fd = new FormData();
    fd.append("file", f);
    try {
      const { data } = await api.post("/settings/logo", fd, { headers: { "Content-Type": "multipart/form-data" } });
      toast.success("Logo diupload");
      refresh();
    } catch { toast.error("Gagal upload logo"); }
  };
  const uploadQris = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const fd = new FormData();
    fd.append("file", f);
    try {
      await api.post("/settings/qris", fd, { headers: { "Content-Type": "multipart/form-data" } });
      toast.success("QR Code pengesahan diupload");
      refresh();
    } catch { toast.error("Gagal upload QR Code"); }
  };
  const removeQris = async () => {
    try { await api.put("/settings", { qris_path: "" }); toast.success("QR Code dihapus"); refresh(); }
    catch { toast.error("Gagal menghapus"); }
  };
  const uploadBg = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const fd = new FormData();
    fd.append("file", f);
    setUploadingBg(true);
    try {
      await api.post("/settings/login-bg", fd, { headers: { "Content-Type": "multipart/form-data" } });
      toast.success("Foto background login berhasil diperbarui");
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal upload background");
    } finally {
      setUploadingBg(false);
      if (bgRef.current) bgRef.current.value = "";
    }
  };
  const removeBg = async () => {
    if (!window.confirm("Kembalikan foto background login ke default sistem?")) return;
    try {
      await api.delete("/settings/login-bg");
      toast.success("Background login dikembalikan ke default");
      refresh();
    } catch {
      toast.error("Gagal mereset background");
    }
  };
  return (
    <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
      <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-4">Identitas Institusi</p>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
        <div>
          <Label className="text-xs font-mono uppercase tracking-wider text-slate-500 mb-1.5 block">Nama Institusi</Label>
          <Input data-testid="inst-name" value={form.institution_name || ""} onChange={e => setForm({...form, institution_name: e.target.value})} className="rounded-sm" />
        </div>
        <div>
          <Label className="text-xs font-mono uppercase tracking-wider text-slate-500 mb-1.5 block">Subtitle</Label>
          <Input value={form.institution_subtitle || ""} onChange={e => setForm({...form, institution_subtitle: e.target.value})} className="rounded-sm" placeholder="Guru & Pegawai" />
        </div>
      </div>
      <div className="mb-6">
        <Label className="text-xs font-mono uppercase tracking-wider text-slate-500 mb-2 block">Logo Institusi</Label>
        <div className="flex items-center gap-4">
          {settings.logo_path ? (
            <img src={logoUrl(settings.logo_path)} alt="logo" className="h-16 w-16 rounded-sm border border-[#E4E4E7] object-contain bg-slate-50" />
          ) : (
            <div className="h-16 w-16 rounded-sm border border-dashed border-slate-300 flex items-center justify-center bg-slate-50">
              <ImageIcon size={24} weight="thin" className="text-slate-400" />
            </div>
          )}
          <div>
            <input ref={fileRef} type="file" accept="image/*" onChange={uploadLogo} className="hidden" data-testid="logo-file" />
            <Button variant="outline" onClick={() => fileRef.current?.click()} className="rounded-sm">
              <ImageIcon size={14} weight="bold" className="mr-2" /> Upload Logo
            </Button>
            <p className="text-xs font-mono text-slate-500 mt-1.5">PNG/JPG/SVG, disarankan 512×512px</p>
          </div>
        </div>
      </div>
      <div className="mb-6">
        <Label className="text-xs font-mono uppercase tracking-wider text-slate-500 mb-2 block">QR Code Pengesahan Slip Gaji</Label>
        <div className="flex items-center gap-4">
          {settings.qris_path ? (
            <img src={logoUrl(settings.qris_path)} alt="qr code" className="h-16 w-16 rounded-sm border border-[#E4E4E7] object-contain bg-slate-50" data-testid="qris-preview" />
          ) : (
            <div className="h-16 w-16 rounded-sm border border-dashed border-slate-300 flex items-center justify-center bg-slate-50">
              <ImageIcon size={24} weight="thin" className="text-slate-400" />
            </div>
          )}
          <div>
            <input ref={qrisRef} type="file" accept="image/*" onChange={uploadQris} className="hidden" data-testid="qris-file" />
            <Button variant="outline" onClick={() => qrisRef.current?.click()} className="rounded-sm" data-testid="qris-upload-btn">
              <ImageIcon size={14} weight="bold" className="mr-2" /> Upload QR Code
            </Button>
            {settings.qris_path && <Button variant="ghost" onClick={removeQris} data-testid="qris-remove-btn" className="rounded-sm ml-2 text-[#DC2626] hover:bg-red-50"><Trash size={14} weight="bold" className="mr-1.5" />Hapus</Button>}
            <p className="text-xs font-mono text-slate-500 mt-1.5">Tampil di slip gaji sebagai tanda pengesahan</p>
          </div>
        </div>
      </div>

      {/* Foto Background Depan Aplikasi (Halaman Login) */}
      <div className="mb-8 p-5 rounded-sm border border-emerald-200/80 bg-emerald-50/20">
        <div className="flex items-center justify-between mb-3">
          <div>
            <Label className="text-sm font-semibold text-emerald-950 flex items-center gap-2">
              <ImageIcon size={18} weight="bold" className="text-emerald-700" />
              Foto Background Halaman Login
            </Label>
            <p className="text-xs text-slate-500 mt-0.5">
              Ganti latar belakang layar login dengan foto gedung, sekolah, atau suasana kampus institusi.
            </p>
          </div>
          {settings.login_bg_path ? (
            <span className="px-2.5 py-1 text-[11px] font-mono uppercase rounded-full bg-emerald-100 text-emerald-800 font-semibold border border-emerald-200">
              Kustom Aktif
            </span>
          ) : (
            <span className="px-2.5 py-1 text-[11px] font-mono uppercase rounded-full bg-slate-100 text-slate-600 font-medium border border-slate-200">
              Default Sistem
            </span>
          )}
        </div>

        <div className="flex flex-col lg:flex-row gap-5 items-start mt-4">
          {/* Preview Card */}
          <div className="relative w-full lg:w-72 h-40 rounded-sm overflow-hidden border border-slate-200 bg-slate-100 shadow-xs flex-shrink-0">
            {settings.login_bg_path ? (
              <img
                src={logoUrl(settings.login_bg_path)}
                alt="Login Background Preview"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full relative">
                <img
                  src="https://images.unsplash.com/photo-1580582932707-520aed937b7b?auto=format&fit=crop&w=800&q=80"
                  alt="Default Login Background"
                  className="w-full h-full object-cover opacity-80"
                />
                <div className="absolute inset-0 bg-emerald-950/40 flex items-center justify-center">
                  <span className="text-[11px] font-mono text-white px-2.5 py-1 rounded bg-black/60 backdrop-blur-xs">
                    Default Sistem
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Action & Guidance */}
          <div className="flex-1 space-y-3 w-full">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={bgRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={uploadBg}
                className="hidden"
                data-testid="bg-file-input"
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => bgRef.current?.click()}
                disabled={uploadingBg}
                className="rounded-sm border-emerald-700 text-emerald-800 hover:bg-emerald-50"
              >
                <ImageIcon size={14} weight="bold" className="mr-2 text-emerald-700" />
                {uploadingBg ? "Mengunggah..." : settings.login_bg_path ? "Ganti Foto Background" : "Upload Foto Background"}
              </Button>

              {settings.login_bg_path && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={removeBg}
                  className="rounded-sm text-[#DC2626] hover:bg-red-50 hover:text-red-700"
                >
                  <Trash size={14} weight="bold" className="mr-1.5" /> Reset ke Default
                </Button>
              )}
            </div>

            {/* Keterangan Ukuran Foto Ideal */}
            <div className="p-3.5 bg-white rounded-sm border border-emerald-200/90 text-slate-700 space-y-2">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-600"></span>
                <p className="font-mono text-xs font-bold uppercase tracking-wider text-emerald-900">
                  Keterangan & Spesifikasi Ukuran Foto Ideal
                </p>
              </div>
              <ul className="text-xs space-y-1.5 text-slate-600 pl-4 list-disc leading-relaxed">
                <li>
                  <strong className="text-slate-800">Resolusi Ideal:</strong> <strong>1920 × 1080 piksel</strong> (Rasio 16:9 Full HD) atau <strong>2560 × 1440 piksel</strong> (2K Widescreen).
                </li>
                <li>
                  <strong className="text-slate-800">Orientasi:</strong> <strong>Landscape (Mendatar)</strong>. Sangat disarankan tidak memakai foto vertikal/potret agar tidak terpotong saat dibuka di monitor komputer / laptop.
                </li>
                <li>
                  <strong className="text-slate-800">Format File:</strong> JPG, JPEG, PNG, atau WebP.
                </li>
                <li>
                  <strong className="text-slate-800">Ukuran File:</strong> Maksimal 10 MB (Direkomendasikan berkisar antara <strong>500 KB – 2 MB</strong> untuk pemuatan halaman cepat).
                </li>
                <li>
                  <strong className="text-slate-800">Catatan Visual:</strong> Foto akan otomatis dilapisi filter gradasi hijau modern <em>(Emerald Overlay)</em> di halaman login sehingga teks dan formulir login tetap terbaca jelas dan elegan.
                </li>
              </ul>
            </div>
          </div>
        </div>

        {/* Pengaturan Teks Sambutan Halaman Login */}
        <div className="mt-6 pt-5 border-t border-emerald-200/70 space-y-4">
          <div>
            <Label className="text-xs font-mono uppercase tracking-wider text-emerald-950 mb-1.5 block">
              Judul Utama Halaman Login
            </Label>
            <Input
              data-testid="login-headline-input"
              value={form.login_headline || ""}
              onChange={e => setForm({ ...form, login_headline: e.target.value })}
              placeholder="Kelola data pegawai institusi Anda dengan presisi."
              className="rounded-sm bg-white"
            />
          </div>
          <div>
            <Label className="text-xs font-mono uppercase tracking-wider text-emerald-950 mb-1.5 block">
              Deskripsi Halaman Login
            </Label>
            <Textarea
              data-testid="login-description-input"
              rows={2}
              value={form.login_description || ""}
              onChange={e => setForm({ ...form, login_description: e.target.value })}
              placeholder="Sistem informasi manajemen kepegawaian terintegrasi: data pribadi, presensi biometric, penilaian kinerja, dan penggajian."
              className="rounded-sm bg-white text-sm"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Tampil di panel kiri halaman Login. Klik <strong>Simpan Perubahan</strong> di bawah setelah mengubah teks.
            </p>
          </div>
        </div>
      </div>

      {/* Login Google & Kebijakan Keamanan */}
      <div className="mb-8 p-5 rounded-sm border border-[#E4E4E7] bg-slate-50/50 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck size={18} weight="bold" className="text-[#047857]" />
          <p className="font-mono text-xs font-bold uppercase tracking-wider text-slate-800">
            Login Google & Keamanan Akun
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <Label className="text-xs font-mono uppercase tracking-wider text-slate-500 mb-1.5 block">Google OAuth Client ID</Label>
            <Input
              data-testid="google-client-id"
              value={form.google_client_id || ""}
              onChange={e => setForm({ ...form, google_client_id: e.target.value })}
              placeholder="1234567890-xxx.apps.googleusercontent.com"
              className="rounded-sm bg-white font-mono text-xs"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Isi Google Web Client ID agar tombol "Sign in with Google" muncul di halaman login (domain Anda harus terdaftar di Authorized JavaScript Origins).
            </p>
          </div>
          <div className="flex items-start gap-3 pt-6">
            <input
              id="req-email-verif"
              type="checkbox"
              checked={Boolean(form.require_email_verification)}
              onChange={e => setForm({ ...form, require_email_verification: e.target.checked })}
              className="mt-0.5 h-4 w-4 rounded-sm border-slate-300 text-[#047857] focus:ring-[#047857]"
            />
            <label htmlFor="req-email-verif" className="text-sm text-slate-700 cursor-pointer leading-snug">
              <strong>Wajibkan Verifikasi Email (OTP)</strong> saat login pertama kali
              <span className="block text-xs text-slate-500 mt-0.5">
                Pengguna dengan status Unverified akan diminta kode OTP 6 digit saat login. Pastikan SMTP di bawah sudah dikonfigurasi.
              </span>
            </label>
          </div>
        </div>
      </div>

      {/* Konfigurasi SMTP Email Notifikasi */}
      <div className="mb-8 p-5 rounded-sm border border-[#E4E4E7] bg-slate-50/50 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <EnvelopeSimple size={18} weight="bold" className="text-[#047857]" />
            <p className="font-mono text-xs font-bold uppercase tracking-wider text-slate-800">
              Server Email Notifikasi (SMTP)
            </p>
          </div>
          <span className={`px-2 py-0.5 rounded-sm text-[10px] font-mono uppercase ${settings.smtp_configured ? "bg-emerald-100 text-[#047857]" : "bg-amber-100 text-amber-800"}`}>
            {settings.smtp_configured ? "Email Aktif" : "Belum Dikonfigurasi"}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <Label className="text-xs font-mono uppercase tracking-wider text-slate-500 mb-1.5 block">SMTP Host</Label>
            <Input
              value={form.smtp_host || ""}
              onChange={e => setForm({ ...form, smtp_host: e.target.value })}
              placeholder="smtp.gmail.com"
              className="rounded-sm bg-white font-mono text-xs"
            />
          </div>
          <div>
            <Label className="text-xs font-mono uppercase tracking-wider text-slate-500 mb-1.5 block">SMTP Port</Label>
            <Input
              type="number"
              value={form.smtp_port ?? 587}
              onChange={e => setForm({ ...form, smtp_port: Number(e.target.value || 587) })}
              placeholder="587 (TLS) / 465 (SSL)"
              className="rounded-sm bg-white font-mono text-xs"
            />
          </div>
          <div className="flex items-center gap-2.5 pt-6">
            <input
              id="smtp-use-tls"
              type="checkbox"
              checked={form.smtp_use_tls !== false}
              onChange={e => setForm({ ...form, smtp_use_tls: e.target.checked })}
              className="h-4 w-4 rounded-sm border-slate-300 text-[#047857] focus:ring-[#047857]"
            />
            <label htmlFor="smtp-use-tls" className="text-xs font-medium text-slate-700 cursor-pointer">
              Gunakan STARTTLS (Port 587)
            </label>
          </div>
          <div>
            <Label className="text-xs font-mono uppercase tracking-wider text-slate-500 mb-1.5 block">SMTP Username / Email</Label>
            <Input
              value={form.smtp_user || ""}
              onChange={e => setForm({ ...form, smtp_user: e.target.value })}
              placeholder="hrd@sekolah.sch.id"
              className="rounded-sm bg-white font-mono text-xs"
            />
          </div>
          <div>
            <Label className="text-xs font-mono uppercase tracking-wider text-slate-500 mb-1.5 block">SMTP Password / App Password</Label>
            <Input
              type="password"
              value={form.smtp_pass || ""}
              onChange={e => setForm({ ...form, smtp_pass: e.target.value })}
              placeholder={settings.smtp_pass_set ? "Kosongkan / biarkan untuk mempertahankan" : "App password 16 karakter"}
              className="rounded-sm bg-white font-mono text-xs"
            />
          </div>
          <div>
            <Label className="text-xs font-mono uppercase tracking-wider text-slate-500 mb-1.5 block">Alamat Pengirim (From)</Label>
            <Input
              value={form.smtp_from_email || ""}
              onChange={e => setForm({ ...form, smtp_from_email: e.target.value })}
              placeholder="Kosong = sama dengan SMTP Username"
              className="rounded-sm bg-white font-mono text-xs"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-200">
          <Input
            type="email"
            value={testEmailTo}
            onChange={e => setTestEmailTo(e.target.value)}
            placeholder="Email tujuan uji coba (kosong = email Anda)"
            className="max-w-xs rounded-sm bg-white text-xs h-9"
          />
          <Button type="button" variant="outline" size="sm" onClick={sendTestEmail} disabled={testingEmail} className="rounded-sm h-9">
            <PaperPlaneTilt size={14} weight="bold" className="mr-1.5 text-[#047857]" />
            {testingEmail ? "Mengirim..." : "Simpan & Uji Kirim Email"}
          </Button>
          <span className="text-[11px] text-slate-500">Pengaturan SMTP akan otomatis disimpan sebelum mengirim email uji coba.</span>
        </div>
        {smtpTestMsg && (
          <div className={`p-3 rounded-sm text-xs border ${smtpTestMsg.ok ? "bg-emerald-50 border-emerald-200 text-emerald-900" : "bg-red-50 border-red-200 text-red-800"}`}>
            <strong>{smtpTestMsg.ok ? "Berhasil: " : "Detail Error SMTP: "}</strong>{smtpTestMsg.text}
          </div>
        )}
      </div>

      {/* Aturan Default Periode Penghitungan Gaji */}
      <div className="mb-8 p-5 rounded-sm border border-[#E4E4E7] bg-slate-50/50 space-y-4">
        <div className="flex items-center gap-2">
          <CalendarBlank size={18} weight="bold" className="text-[#047857]" />
          <p className="font-mono text-xs font-bold uppercase tracking-wider text-slate-800">
            Aturan Default Periode Penghitungan Gaji
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <Label className="text-xs font-mono uppercase tracking-wider text-slate-500 mb-1.5 block">Pola Cutoff Bulanan</Label>
            <Select
              value={form.payroll_cutoff_mode || "prev_to_curr"}
              onValueChange={(v) => setForm({ ...form, payroll_cutoff_mode: v })}
            >
              <SelectTrigger className="rounded-sm bg-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="prev_to_curr">Tgl Awal Bulan Lalu s/d Tgl Akhir Bulan Ini (Contoh Nov: 21 Okt → 20 Nov)</SelectItem>
                <SelectItem value="curr_to_next">Tgl Awal Bulan Ini s/d Tgl Akhir Bulan Berikutnya (Contoh Nov: 21 Nov → 20 Des)</SelectItem>
                <SelectItem value="calendar_month">Bulan Kalender Penuh (Tgl 1 s/d Akhir Bulan)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs font-mono uppercase tracking-wider text-slate-500 mb-1.5 block">Tanggal Mulai Default</Label>
            <Input
              type="number"
              min={1}
              max={31}
              value={form.payroll_cutoff_start_day ?? 21}
              onChange={e => setForm({ ...form, payroll_cutoff_start_day: Number(e.target.value || 21) })}
              className="rounded-sm bg-white font-mono"
            />
          </div>
          <div>
            <Label className="text-xs font-mono uppercase tracking-wider text-slate-500 mb-1.5 block">Tanggal Akhir Default</Label>
            <Input
              type="number"
              min={1}
              max={31}
              value={form.payroll_cutoff_end_day ?? 20}
              onChange={e => setForm({ ...form, payroll_cutoff_end_day: Number(e.target.value || 20) })}
              className="rounded-sm bg-white font-mono"
            />
          </div>
        </div>
        <p className="text-xs text-slate-500">
          Untuk bulan khusus (misalnya menjelang <strong>Idul Fitri</strong>), tanggal periode dapat disesuaikan per bulan langsung dari halaman <strong>Data Gaji</strong>.
        </p>
      </div>

      <Button data-testid="save-settings" onClick={save} disabled={busy} className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white">
        <FloppyDisk size={14} weight="bold" className="mr-2" /> {busy ? "Menyimpan..." : "Simpan Perubahan"}
      </Button>
    </Card>
  );
}

function MasterCRUD({ kind, label }) {
  const [items, setItems] = useState([]);
  const [nama, setNama] = useState("");
  const [ket, setKet] = useState("");
  const load = async () => {
    const { data } = await api.get(`/master/${kind}`);
    setItems(data);
  };
  useEffect(() => { load(); }, [kind]);
  const add = async () => {
    if (!nama.trim()) return toast.error("Nama wajib diisi");
    try {
      await api.post(`/master/${kind}`, { nama, keterangan: ket });
      toast.success(`${label} ditambahkan`);
      setNama(""); setKet(""); load();
    } catch (e) { toast.error(e.response?.data?.detail || "Gagal"); }
  };
  const del = async (id) => {
    if (!window.confirm(`Hapus ${label.toLowerCase()} ini?`)) return;
    try {
      await api.delete(`/master/${kind}/${id}`);
      toast.success("Dihapus");
      load();
    } catch { toast.error("Gagal menghapus"); }
  };
  return (
    <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
      <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-4">{label}</p>
      <div className="flex items-end gap-2 mb-6 pb-6 border-b border-slate-100">
        <div className="flex-1">
          <Label className="text-xs font-mono uppercase tracking-wider text-slate-500 mb-1.5 block">Nama {label}</Label>
          <Input data-testid={`${kind}-nama`} value={nama} onChange={e => setNama(e.target.value)} className="rounded-sm h-10" placeholder={`Contoh: ${kind === "units" ? "MIPA" : "Guru Matematika"}`} />
        </div>
        <div className="flex-1">
          <Label className="text-xs font-mono uppercase tracking-wider text-slate-500 mb-1.5 block">Keterangan</Label>
          <Input value={ket} onChange={e => setKet(e.target.value)} className="rounded-sm h-10" placeholder="opsional" />
        </div>
        <Button data-testid={`${kind}-add`} onClick={add} className="rounded-sm bg-[#047857] hover:bg-[#065F46] h-10">
          <Plus size={14} weight="bold" className="mr-1.5" /> Tambah
        </Button>
      </div>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="border-[#E4E4E7] bg-slate-50/80 hover:bg-slate-50/80">
              <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Nama</TableHead>
              <TableHead className="font-mono text-[10px] tracking-[0.2em] uppercase text-slate-500">Keterangan</TableHead>
              <TableHead className="w-16"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.length === 0 ? (
              <TableRow><TableCell colSpan={3} className="text-center py-8 text-slate-400 font-mono text-xs">Belum ada {label.toLowerCase()}. Tambahkan di form di atas.</TableCell></TableRow>
            ) : items.map(it => (
              <TableRow key={it.id} className="border-[#E4E4E7]">
                <TableCell className="font-medium">{it.nama}</TableCell>
                <TableCell className="text-sm text-slate-500">{it.keterangan || "-"}</TableCell>
                <TableCell><Button variant="ghost" size="icon" onClick={() => del(it.id)} className="h-8 w-8 text-slate-400 hover:text-[#DC2626]"><Trash size={14} weight="bold" /></Button></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Card>
  );
}

function CustomFieldsEditor() {
  const { settings, refresh } = useSettings();
  const [fields, setFields] = useState(settings.custom_employee_fields || []);
  useEffect(() => { setFields(settings.custom_employee_fields || []); }, [settings]);
  const add = () => setFields([...fields, { key: "", label: "", type: "text" }]);
  const upd = (i, k, v) => setFields(fields.map((f, idx) => idx === i ? { ...f, [k]: v } : f));
  const del = (i) => setFields(fields.filter((_, idx) => idx !== i));
  const save = async () => {
    const clean = fields.filter(f => f.key && f.label).map(f => ({
      key: f.key.trim().toLowerCase().replace(/[^a-z0-9_]/g, "_"),
      label: f.label.trim(),
      type: f.type || "text",
    }));
    try {
      await api.put("/settings", { custom_employee_fields: clean });
      toast.success("Kolom kustom disimpan");
      refresh();
    } catch { toast.error("Gagal menyimpan"); }
  };
  return (
    <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
      <div className="flex items-start justify-between mb-4">
        <div>
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">Kolom Kustom Pegawai</p>
          <p className="text-xs text-slate-500 mt-1">Tambahkan kolom isian khusus yang akan muncul di form data pegawai.</p>
        </div>
        <Button variant="outline" onClick={add} className="rounded-sm" data-testid="add-field-btn"><Plus size={14} weight="bold" className="mr-1.5" /> Tambah Kolom</Button>
      </div>
      <div className="space-y-2 mb-4">
        {fields.length === 0 && <p className="text-xs text-slate-400 font-mono py-6 text-center">Belum ada kolom kustom. Klik "Tambah Kolom".</p>}
        {fields.map((f, i) => (
          <div key={i} className="grid grid-cols-12 gap-2 items-end p-3 border border-slate-100 rounded-sm">
            <div className="col-span-3">
              <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Key (id)</Label>
              <Input value={f.key} onChange={e => upd(i, "key", e.target.value)} className="rounded-sm h-9 font-mono text-sm" placeholder="nik_ktp" />
            </div>
            <div className="col-span-5">
              <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Label Tampilan</Label>
              <Input value={f.label} onChange={e => upd(i, "label", e.target.value)} className="rounded-sm h-9" placeholder="NIK KTP" />
            </div>
            <div className="col-span-3">
              <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Tipe</Label>
              <Select value={f.type || "text"} onValueChange={v => upd(i, "type", v)}>
                <SelectTrigger className="rounded-sm h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="text">Teks</SelectItem>
                  <SelectItem value="number">Angka</SelectItem>
                  <SelectItem value="date">Tanggal</SelectItem>
                  <SelectItem value="textarea">Teks Panjang</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="col-span-1">
              <Button variant="ghost" size="icon" onClick={() => del(i)} className="h-9 w-9 text-slate-400 hover:text-[#DC2626]"><Trash size={14} weight="bold" /></Button>
            </div>
          </div>
        ))}
      </div>
      <Button data-testid="save-fields" onClick={save} className="rounded-sm bg-[#047857] hover:bg-[#065F46]">
        <FloppyDisk size={14} weight="bold" className="mr-2" /> Simpan Kolom Kustom
      </Button>
    </Card>
  );
}
