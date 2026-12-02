import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { ShieldCheck, EnvelopeSimple, QrCode, Key, Copy, CheckCircle, WarningCircle, ArrowCounterClockwise } from "@phosphor-icons/react";
import { toast } from "sonner";

export default function SecurityPage() {
  const { user, refresh: refreshAuth } = useAuth();
  const [sec, setSec] = useState(null);
  const [loading, setLoading] = useState(true);

  // Email verification state
  const [otpSent, setOtpSent] = useState(false);
  const [emailOtp, setEmailOtp] = useState("");
  const [devCode, setDevCode] = useState("");
  const [busyEmail, setBusyEmail] = useState(false);

  // 2FA setup & disable state
  const [setupData, setSetupData] = useState(null);
  const [totpCode, setTotpCode] = useState("");
  const [backupCodes, setBackupCodes] = useState([]);
  const [busy2fa, setBusy2fa] = useState(false);

  const [disableForm, setDisableForm] = useState({ password: "", code: "" });
  const [busyDisable, setBusyDisable] = useState(false);

  // Self-service password change state
  const [pwdForm, setPwdForm] = useState({ current_password: "", new_password: "", confirm_password: "" });
  const [busyPwd, setBusyPwd] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/auth/security");
      setSec(data);
    } catch {
      toast.error("Gagal memuat status keamanan akun");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const sendEmailOtp = async () => {
    setBusyEmail(true);
    try {
      const { data } = await api.post("/auth/send-verification");
      setOtpSent(true);
      setDevCode(data.dev_code || "");
      if (data.email_sent) {
        toast.success(`Kode verifikasi 6 digit dikirim ke ${data.email}`);
      } else {
        toast.warning("SMTP belum dikonfigurasi. Gunakan kode sementara yang ditampilkan.");
      }
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal mengirim kode verifikasi");
    } finally {
      setBusyEmail(false);
    }
  };

  const confirmEmailOtp = async (e) => {
    e.preventDefault();
    if (!emailOtp.trim()) return;
    setBusyEmail(true);
    try {
      await api.post("/auth/verify-email", { code: emailOtp.trim() });
      toast.success("Alamat email Anda berhasil diverifikasi!");
      setOtpSent(false);
      setEmailOtp("");
      setDevCode("");
      await load();
      refreshAuth?.();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Kode verifikasi salah atau kedaluwarsa");
    } finally {
      setBusyEmail(false);
    }
  };

  const start2faSetup = async () => {
    setBusy2fa(true);
    setBackupCodes([]);
    try {
      const { data } = await api.post("/auth/2fa/setup");
      setSetupData(data);
      setTotpCode("");
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal memulai setup 2FA");
    } finally {
      setBusy2fa(false);
    }
  };

  const enable2fa = async (e) => {
    e.preventDefault();
    if (!totpCode.trim()) return;
    setBusy2fa(true);
    try {
      const { data } = await api.post("/auth/2fa/enable", { code: totpCode.trim() });
      setBackupCodes(data.backup_codes || []);
      setSetupData(null);
      setTotpCode("");
      toast.success("Autentikasi Dua Faktor (2FA) berhasil diaktifkan!");
      await load();
      refreshAuth?.();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Kode 6 digit tidak sesuai");
    } finally {
      setBusy2fa(false);
    }
  };

  const disable2fa = async (e) => {
    e.preventDefault();
    setBusyDisable(true);
    try {
      await api.post("/auth/2fa/disable", disableForm);
      toast.success("2FA Authenticator telah dinonaktifkan");
      setDisableForm({ password: "", code: "" });
      setBackupCodes([]);
      await load();
      refreshAuth?.();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal menonaktifkan 2FA");
    } finally {
      setBusyDisable(false);
    }
  };

  const copyText = async (txt, label) => {
    try {
      await navigator.clipboard.writeText(txt);
      toast.success(`${label} disalin ke clipboard`);
    } catch {
      toast.error("Gagal menyalin");
    }
  };

  const changeSelfPassword = async (e) => {
    e.preventDefault();
    if (pwdForm.new_password.length < 6) {
      return toast.error("Kata sandi baru minimal 6 karakter");
    }
    if (pwdForm.new_password !== pwdForm.confirm_password) {
      return toast.error("Konfirmasi kata sandi baru tidak cocok");
    }
    setBusyPwd(true);
    try {
      await api.post("/auth/change-password", {
        current_password: pwdForm.current_password,
        new_password: pwdForm.new_password,
      });
      toast.success("Kata sandi akun berhasil diperbarui");
      setPwdForm({ current_password: "", new_password: "", confirm_password: "" });
      await load();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal mengubah kata sandi");
    } finally {
      setBusyPwd(false);
    }
  };

  return (
    <div className="p-8 lg:p-12 max-w-[1000px]">
      <div className="mb-8">
        <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#047857] mb-2">/ Keamanan Akun</p>
        <h1 className="font-display text-3xl sm:text-4xl font-black tracking-tight flex items-center gap-3">
          <ShieldCheck size={34} weight="duotone" className="text-[#047857]" />
          Verifikasi Email & 2FA
        </h1>
        <p className="text-slate-600 mt-2 text-sm">
          Lindungi akun <strong>{user?.email}</strong> dengan verifikasi alamat email dan Authenticator (TOTP).
        </p>
      </div>

      {loading ? (
        <div className="py-12 text-center font-mono text-xs text-slate-400">Memuat informasi keamanan...</div>
      ) : (
        <div className="space-y-6">
          {/* 1. Email Verification */}
          <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="h-10 w-10 rounded-sm bg-emerald-50 text-[#047857] flex items-center justify-center shrink-0">
                  <EnvelopeSimple size={20} weight="bold" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-display text-lg font-bold text-slate-900">Verifikasi Alamat Email</h2>
                    {sec?.email_verified ? (
                      <Badge className="rounded-sm bg-emerald-100 text-[#047857] border-emerald-200 hover:bg-emerald-100 text-[10px] font-mono uppercase">
                        <CheckCircle size={12} weight="bold" className="mr-1" /> Terverifikasi
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="rounded-sm border-amber-300 bg-amber-50 text-amber-800 text-[10px] font-mono uppercase">
                        <WarningCircle size={12} weight="bold" className="mr-1" /> Belum Diverifikasi
                      </Badge>
                    )}
                  </div>
                  <p className="text-sm text-slate-600 mt-1">
                    Email terdaftar: <span className="font-mono font-medium text-slate-800">{sec?.email}</span>
                    {sec?.require_email_verification && !sec?.email_verified && (
                      <span className="text-amber-700 font-medium"> — Kebijakan institusi mewajibkan verifikasi email saat login.</span>
                    )}
                  </p>
                </div>
              </div>
              {!sec?.email_verified && (
                <Button
                  type="button"
                  onClick={sendEmailOtp}
                  disabled={busyEmail}
                  data-testid="send-email-otp-btn"
                  className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white"
                >
                  {busyEmail ? "Mengirim..." : otpSent ? "Kirim Ulang Kode" : "Kirim Kode Verifikasi"}
                </Button>
              )}
            </div>

            {otpSent && !sec?.email_verified && (
              <form onSubmit={confirmEmailOtp} className="mt-5 pt-5 border-t border-slate-100 flex flex-col sm:flex-row sm:items-end gap-3">
                <div className="flex-1 max-w-xs">
                  <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">Kode OTP 6 Digit</Label>
                  <Input
                    required
                    value={emailOtp}
                    onChange={(e) => setEmailOtp(e.target.value)}
                    placeholder="123456"
                    maxLength={6}
                    className="rounded-sm font-mono tracking-[0.25em] text-center text-base"
                    data-testid="email-otp-input"
                  />
                </div>
                <Button type="submit" disabled={busyEmail} className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white">
                  Verifikasi Sekarang
                </Button>
                {devCode && (
                  <p className="text-xs font-mono text-amber-700 bg-amber-50 border border-amber-200 px-3 py-2 rounded-sm">
                    Kode dev (SMTP off): <strong>{devCode}</strong>
                  </p>
                )}
              </form>
            )}
          </Card>

          {/* 2. 2FA Authenticator */}
          <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="h-10 w-10 rounded-sm bg-emerald-50 text-[#047857] flex items-center justify-center shrink-0">
                  <QrCode size={20} weight="bold" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-display text-lg font-bold text-slate-900">2FA / Aplikasi Authenticator</h2>
                    {sec?.totp_enabled ? (
                      <Badge className="rounded-sm bg-emerald-100 text-[#047857] border-emerald-200 hover:bg-emerald-100 text-[10px] font-mono uppercase">
                        <CheckCircle size={12} weight="bold" className="mr-1" /> Aktif
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="rounded-sm border-slate-300 text-slate-600 text-[10px] font-mono uppercase">
                        Nonaktif
                      </Badge>
                    )}
                  </div>
                  <p className="text-sm text-slate-600 mt-1">
                    Tambahkan kode 6 digit dari Google Authenticator, Microsoft Authenticator, atau Authy setiap kali masuk.
                  </p>
                  {sec?.totp_enabled && (
                    <p className="text-xs font-mono text-slate-500 mt-1">
                      Sisa kode cadangan (backup codes): <strong>{sec?.backup_codes_remaining || 0}</strong>
                    </p>
                  )}
                </div>
              </div>

              {!sec?.totp_enabled && !setupData && (
                <Button
                  type="button"
                  onClick={start2faSetup}
                  disabled={busy2fa}
                  data-testid="setup-2fa-btn"
                  className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white"
                >
                  {busy2fa ? "Menyiapkan..." : "Aktifkan 2FA"}
                </Button>
              )}
            </div>

            {/* Setup Wizard */}
            {setupData && !sec?.totp_enabled && (
              <div className="mt-6 pt-6 border-t border-slate-100 grid md:grid-cols-[220px_1fr] gap-6 items-start">
                <div className="p-3 bg-white border border-slate-200 rounded-sm flex flex-col items-center">
                  {setupData.qr_svg ? (
                    <img
                      src={`data:image/svg+xml;utf8,${encodeURIComponent(setupData.qr_svg)}`}
                      alt="QR Code Authenticator"
                      className="w-44 h-44 object-contain"
                    />
                  ) : (
                    <div className="w-44 h-44 flex items-center justify-center text-xs text-slate-400 text-center p-2">
                      Gunakan kunci manual di sebelah kanan pada aplikasi Authenticator Anda.
                    </div>
                  )}
                </div>

                <div className="space-y-4">
                  <div>
                    <p className="text-xs font-mono uppercase tracking-wider text-slate-500 mb-1">1. Pindai QR atau Salin Kunci Manual</p>
                    <p className="text-sm text-slate-600 mb-2">
                      Buka Google / Microsoft Authenticator, pilih <strong>Pindai kode QR</strong> atau masukkan kunci berikut:
                    </p>
                    <div className="flex items-center gap-2">
                      <code className="px-3 py-2 bg-slate-100 border border-slate-200 rounded-sm font-mono text-sm tracking-widest select-all">
                        {setupData.secret}
                      </code>
                      <Button type="button" size="sm" variant="outline" onClick={() => copyText(setupData.secret, "Kunci secret 2FA")} className="rounded-sm">
                        <Copy size={14} className="mr-1.5" /> Salin
                      </Button>
                    </div>
                  </div>

                  <form onSubmit={enable2fa} className="space-y-3 pt-2 border-t border-slate-100">
                    <div>
                      <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">
                        2. Masukkan Kode 6 Digit dari Authenticator untuk Mengaktifkan
                      </Label>
                      <div className="flex flex-wrap items-center gap-2">
                        <Input
                          required
                          value={totpCode}
                          onChange={(e) => setTotpCode(e.target.value)}
                          placeholder="000000"
                          maxLength={6}
                          className="w-44 rounded-sm font-mono tracking-[0.3em] text-center text-base"
                          data-testid="enable-2fa-code"
                        />
                        <Button type="submit" disabled={busy2fa} className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white">
                          {busy2fa ? "Memverifikasi..." : "Aktifkan 2FA"}
                        </Button>
                        <Button type="button" variant="ghost" onClick={() => setSetupData(null)} className="rounded-sm text-slate-500">
                          Batal
                        </Button>
                      </div>
                    </div>
                  </form>
                </div>
              </div>
            )}

            {/* Newly Issued Backup Codes */}
            {backupCodes.length > 0 && (
              <div className="mt-6 p-4 rounded-sm border border-amber-300 bg-amber-50">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <p className="text-sm font-bold text-amber-950 flex items-center gap-2">
                    <Key size={16} weight="bold" />
                    Simpan Kode Cadangan (Backup Codes) Ini!
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => copyText(backupCodes.join("\n"), "Backup codes")}
                    className="rounded-sm bg-white h-8"
                  >
                    <Copy size={13} className="mr-1.5" /> Salin Semua
                  </Button>
                </div>
                <p className="text-xs text-amber-900 mb-3">
                  Gunakan salah satu kode berikut jika Anda kehilangan akses ke aplikasi Authenticator. Setiap kode hanya dapat dipakai satu kali.
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {backupCodes.map((c) => (
                    <div key={c} className="px-3 py-1.5 bg-white border border-amber-200 rounded-sm font-mono text-sm text-center font-bold tracking-wider">
                      {c}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Disable 2FA Form */}
            {sec?.totp_enabled && (
              <form onSubmit={disable2fa} className="mt-6 pt-5 border-t border-slate-100">
                <p className="text-xs font-mono uppercase tracking-wider text-slate-500 mb-3">Nonaktifkan 2FA</p>
                <div className="grid sm:grid-cols-3 gap-3 items-end">
                  <div>
                    <Label className="text-xs text-slate-600 block mb-1">Kata Sandi Akun (jika ada)</Label>
                    <Input
                      type="password"
                      value={disableForm.password}
                      onChange={(e) => setDisableForm({ ...disableForm, password: e.target.value })}
                      placeholder="Kata sandi"
                      className="rounded-sm"
                    />
                  </div>
                  <div>
                    <Label className="text-xs text-slate-600 block mb-1">Kode Authenticator (6 digit)</Label>
                    <Input
                      value={disableForm.code}
                      onChange={(e) => setDisableForm({ ...disableForm, code: e.target.value })}
                      placeholder="123456"
                      className="rounded-sm font-mono"
                    />
                  </div>
                  <Button
                    type="submit"
                    variant="outline"
                    disabled={busyDisable}
                    className="rounded-sm border-red-200 text-[#DC2626] hover:bg-red-50"
                  >
                    <ArrowCounterClockwise size={15} className="mr-1.5" />
                    {busyDisable ? "Memproses..." : "Nonaktifkan 2FA"}
                  </Button>
                </div>
              </form>
            )}
          </Card>

          {/* 3. Ubah Kata Sandi Akun */}
          <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
            <div className="flex items-start gap-3 mb-4">
              <div className="h-10 w-10 rounded-sm bg-emerald-50 text-[#047857] flex items-center justify-center shrink-0">
                <Key size={20} weight="bold" />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">Ubah Kata Sandi Akun</h2>
                <p className="text-sm text-slate-600 mt-0.5">
                  {sec?.has_password
                    ? "Perbarui kata sandi akun Anda secara berkala demi keamanan."
                    : "Akun Anda belum memiliki kata sandi lokal (login via Google). Anda dapat membuat kata sandi lokal di sini."}
                </p>
              </div>
            </div>
            <form onSubmit={changeSelfPassword} className="grid sm:grid-cols-3 gap-3 items-end">
              {sec?.has_password && (
                <div>
                  <Label className="text-xs text-slate-600 block mb-1">Kata Sandi Saat Ini</Label>
                  <Input
                    type="password"
                    required
                    value={pwdForm.current_password}
                    onChange={(e) => setPwdForm({ ...pwdForm, current_password: e.target.value })}
                    className="rounded-sm"
                  />
                </div>
              )}
              <div>
                <Label className="text-xs text-slate-600 block mb-1">Kata Sandi Baru (min. 6)</Label>
                <Input
                  type="password"
                  required
                  minLength={6}
                  value={pwdForm.new_password}
                  onChange={(e) => setPwdForm({ ...pwdForm, new_password: e.target.value })}
                  className="rounded-sm"
                />
              </div>
              <div>
                <Label className="text-xs text-slate-600 block mb-1">Ulangi Kata Sandi Baru</Label>
                <Input
                  type="password"
                  required
                  minLength={6}
                  value={pwdForm.confirm_password}
                  onChange={(e) => setPwdForm({ ...pwdForm, confirm_password: e.target.value })}
                  className="rounded-sm"
                />
              </div>
              <div className="sm:col-span-3 pt-1">
                <Button type="submit" disabled={busyPwd} className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white">
                  {busyPwd ? "Menyimpan..." : "Simpan Kata Sandi Baru"}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
}
