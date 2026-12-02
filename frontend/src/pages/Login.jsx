import { useCallback, useEffect, useRef, useState } from "react";
import { api, fileUrl } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { useSettings, logoUrl } from "@/context/SettingsContext";
import { Button } from "@/components/ui/button";
import { GoogleLogo, ArrowRight, Buildings, ShieldCheck, EnvelopeSimple, ArrowLeft, Key } from "@phosphor-icons/react";

const DEFAULT_BG =
  "https://images.unsplash.com/photo-1541339907198-e08756dedf3f?crop=entropy&cs=srgb&fm=jpg&w=1920&q=85";

export default function Login() {
  const { user, loading, setUser } = useAuth();
  const { settings } = useSettings();
  const navigate = useNavigate();
  const [cred, setCred] = useState({ email: "", password: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  // Challenge steps: "credentials" | "verify_email" | "change_password" | "2fa"
  const [step, setStep] = useState("credentials");
  const [challengeToken, setChallengeToken] = useState("");
  const [challengeEmail, setChallengeEmail] = useState("");
  const [challengeInfo, setChallengeInfo] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [newPwd, setNewPwd] = useState({ password: "", confirm: "" });
  const gsiBtnRef = useRef(null);

  const instName = settings?.institution_name || "HRMS YPI Tunas Harapan Ilahi";
  const instSubtitle = settings?.institution_subtitle || "Guru & Pegawai";
  const bgImage = settings?.login_bg_path ? fileUrl(settings.login_bg_path) : DEFAULT_BG;
  const googleClientId = settings?.google_client_id || "";

  const handleAuthResponse = useCallback((data) => {
    if (data?.challenge === "email_verification" || data?.requires_email_verification) {
      setChallengeToken(data.challenge_token || "");
      setChallengeEmail(data.email || "");
      setChallengeInfo(
        data.dev_code
          ? `SMTP belum dikonfigurasi. Gunakan kode verifikasi sementara: ${data.dev_code}`
          : (data.message || `Masukkan kode 6 digit yang dikirim ke ${data.email || "email Anda"}.`)
      );
      setOtpCode("");
      setErr("");
      setStep("verify_email");
      return;
    }
    if (data?.challenge === "change_password" || data?.requires_password_change) {
      setChallengeToken(data.challenge_token || "");
      setChallengeEmail(data.email || "");
      setChallengeInfo(data.message || "Login pertama: Anda wajib mengganti kata sandi standar dengan kata sandi pribadi baru.");
      setNewPwd({ password: "", confirm: "" });
      setErr("");
      setStep("change_password");
      return;
    }
    if (data?.challenge === "2fa" || data?.requires_2fa) {
      setChallengeToken(data.challenge_token || "");
      setChallengeEmail(data.email || "");
      setChallengeInfo(data.message || "Masukkan kode 6 digit dari aplikasi Authenticator (atau backup code).");
      setOtpCode("");
      setErr("");
      setStep("2fa");
      return;
    }
    setUser(data);
    navigate("/dashboard", { replace: true });
  }, [navigate, setUser]);

  const passwordLogin = async (e) => {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const { data } = await api.post("/auth/login", cred);
      handleAuthResponse(data);
    } catch (ex) {
      const d = ex.response?.data?.detail;
      setErr(typeof d === "string" ? d : "Email atau kata sandi tidak sesuai.");
    } finally {
      setBusy(false);
    }
  };

  const verifyEmailStep = async (e) => {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const { data } = await api.post("/auth/login/verify-email", {
        challenge_token: challengeToken,
        code: otpCode.trim(),
      });
      handleAuthResponse(data);
    } catch (ex) {
      const d = ex.response?.data?.detail;
      setErr(typeof d === "string" ? d : "Kode verifikasi salah atau kedaluwarsa.");
    } finally {
      setBusy(false);
    }
  };

  const resendVerification = async () => {
    setErr("");
    setBusy(true);
    try {
      const { data } = await api.post("/auth/login/resend-verification", {
        challenge_token: challengeToken,
      });
      setChallengeInfo(
        data.dev_code
          ? `SMTP belum dikonfigurasi. Kode verifikasi baru: ${data.dev_code}`
          : `Kode verifikasi baru telah dikirim ke ${data.email || challengeEmail}.`
      );
    } catch (ex) {
      const d = ex.response?.data?.detail;
      setErr(typeof d === "string" ? d : "Gagal mengirim ulang kode verifikasi.");
    } finally {
      setBusy(false);
    }
  };

  const verify2faStep = async (e) => {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const { data } = await api.post("/auth/login/2fa", {
        challenge_token: challengeToken,
        code: otpCode.trim(),
      });
      handleAuthResponse(data);
    } catch (ex) {
      const d = ex.response?.data?.detail;
      setErr(typeof d === "string" ? d : "Kode 2FA tidak sesuai.");
    } finally {
      setBusy(false);
    }
  };

  const changePasswordStep = async (e) => {
    e.preventDefault();
    setErr("");
    if (newPwd.password.length < 6) {
      return setErr("Kata sandi baru minimal 6 karakter.");
    }
    if (newPwd.password !== newPwd.confirm) {
      return setErr("Konfirmasi kata sandi baru tidak cocok.");
    }
    setBusy(true);
    try {
      const { data } = await api.post("/auth/login/change-password", {
        challenge_token: challengeToken,
        new_password: newPwd.password,
        confirm_password: newPwd.confirm,
      });
      handleAuthResponse(data);
    } catch (ex) {
      const d = ex.response?.data?.detail;
      setErr(typeof d === "string" ? d : "Gagal memperbarui kata sandi.");
    } finally {
      setBusy(false);
    }
  };

  const resetToCredentials = () => {
    setStep("credentials");
    setChallengeToken("");
    setOtpCode("");
    setNewPwd({ password: "", confirm: "" });
    setErr("");
    setChallengeInfo("");
  };

  useEffect(() => {
    if (!loading && user) navigate("/dashboard", { replace: true });
  }, [user, loading, navigate]);

  // Load Google Identity Services button when Google Client ID is configured
  useEffect(() => {
    if (!googleClientId || step !== "credentials") return;
    let cancelled = false;
    const renderBtn = () => {
      if (cancelled || !window.google?.accounts?.id || !gsiBtnRef.current) return;
      gsiBtnRef.current.innerHTML = "";
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: async (response) => {
          if (!response?.credential) return;
          setErr("");
          setBusy(true);
          try {
            const { data } = await api.post("/auth/google", { credential: response.credential });
            handleAuthResponse(data);
          } catch (ex) {
            const d = ex.response?.data?.detail;
            setErr(typeof d === "string" ? d : "Login Google gagal. Pastikan email Google Anda sudah terdaftar di sistem.");
          } finally {
            setBusy(false);
          }
        },
      });
      window.google.accounts.id.renderButton(gsiBtnRef.current, {
        type: "standard",
        theme: "outline",
        size: "large",
        text: "signin_with",
        shape: "rectangular",
        width: gsiBtnRef.current.offsetWidth || 360,
      });
    };

    if (window.google?.accounts?.id) {
      renderBtn();
      return () => { cancelled = true; };
    }
    const existing = document.getElementById("google-gsi-script");
    if (existing) {
      existing.addEventListener("load", renderBtn);
      return () => { cancelled = true; existing.removeEventListener("load", renderBtn); };
    }
    const script = document.createElement("script");
    script.id = "google-gsi-script";
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = renderBtn;
    document.head.appendChild(script);
    return () => { cancelled = true; };
  }, [googleClientId, step, handleAuthResponse]);

  const handleLegacyGoogleLogin = () => {
    const redirectUrl = window.location.origin + "/dashboard";
    window.location.href = `https://auth.emergentagent.com/?redirect=${encodeURIComponent(redirectUrl)}`;
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-[#F8FAFC]">
      {/* Left: hero with dynamic background */}
      <div className="relative hidden lg:block overflow-hidden">
        <img
          alt={instName}
          src={bgImage}
          className="absolute inset-0 h-full w-full object-cover"
        />
        {/* Modern Emerald Overlay */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#064E3B] via-[#064E3B]/85 to-[#047857]/60 mix-blend-multiply" />
        <div className="relative z-10 h-full flex flex-col justify-between p-12 text-white">
          <div className="flex items-center gap-3">
            {settings?.logo_path ? (
              <img
                src={logoUrl(settings.logo_path)}
                alt="Logo"
                className="h-11 w-11 rounded-sm object-contain bg-white p-1 border border-white/20 shadow-sm"
              />
            ) : (
              <div className="h-11 w-11 rounded-sm bg-white text-[#047857] flex items-center justify-center shadow-sm">
                <Buildings size={24} weight="bold" />
              </div>
            )}
            <div>
              <div className="font-display text-xl font-bold tracking-tight">{instName}</div>
              <div className="text-xs opacity-90 tracking-[0.2em] uppercase font-mono">{instSubtitle}</div>
            </div>
          </div>

          <div className="max-w-md">
            <p className="text-xs tracking-[0.3em] uppercase font-mono opacity-80 mb-4">/ Portal Manajemen SDM</p>
            <h1 className="font-display text-5xl font-black leading-[1.08] mb-6" data-testid="login-headline">
              {settings?.login_headline || "Kelola data pegawai institusi Anda dengan presisi."}
            </h1>
            <p className="text-emerald-50/90 leading-relaxed text-sm" data-testid="login-description">
              {settings?.login_description || "Sistem informasi manajemen kepegawaian terintegrasi: data pribadi, presensi biometric, penilaian kinerja, dan penggajian."}
            </p>
          </div>

          <div className="font-mono text-[11px] tracking-wider opacity-75">
            © {new Date().getFullYear()} {instName}. Semua hak dilindungi.
          </div>
        </div>
      </div>

      {/* Right: form */}
      <div className="flex items-center justify-center p-8 lg:p-16">
        <div className="w-full max-w-md">
          <div className="mb-8 lg:hidden flex items-center gap-3">
            {settings?.logo_path ? (
              <img
                src={logoUrl(settings.logo_path)}
                alt="Logo"
                className="h-10 w-10 rounded-sm object-contain bg-white p-1 border border-slate-200"
              />
            ) : (
              <div className="h-10 w-10 rounded-sm bg-[#047857] text-white flex items-center justify-center">
                <Buildings size={22} weight="bold" />
              </div>
            )}
            <div>
              <div className="font-display text-lg font-bold text-slate-900 leading-tight">{instName}</div>
              <div className="text-[10px] font-mono tracking-wider uppercase text-slate-500">{instSubtitle}</div>
            </div>
          </div>

          <p className="text-xs tracking-[0.25em] uppercase font-mono text-[#047857] font-semibold mb-2">
            {step === "credentials"
              ? "Masuk / Sign In"
              : step === "verify_email"
              ? "Verifikasi Email"
              : step === "change_password"
              ? "Ganti Kata Sandi Wajib"
              : "Autentikasi 2FA"}
          </p>
          <h2 className="font-display text-3xl font-black tracking-tight text-slate-900 mb-2">
            {step === "credentials"
              ? "Selamat datang."
              : step === "verify_email"
              ? "Cek Email Anda."
              : step === "change_password"
              ? "Buat Sandi Baru."
              : "Kode Keamanan."}
          </h2>
          <p className="text-slate-600 mb-6 leading-relaxed text-sm">
            {step === "credentials"
              ? "Silakan masukkan email dan kata sandi akun Anda untuk mengakses sistem manajemen kepegawaian."
              : challengeInfo}
          </p>

          {step === "credentials" && (
            <>
              <form onSubmit={passwordLogin} className="space-y-4" data-testid="password-login-form">
                <div>
                  <Label className="text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5 block font-mono">Email</Label>
                  <Input
                    data-testid="login-email"
                    type="email"
                    required
                    placeholder="nama@tunas-harapan.sch.id"
                    value={cred.email}
                    onChange={(e) => setCred({ ...cred, email: e.target.value })}
                    className="rounded-sm h-11 border-slate-300 focus-visible:ring-[#047857]"
                  />
                </div>
                <div>
                  <Label className="text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5 block font-mono">Kata Sandi</Label>
                  <Input
                    data-testid="login-password"
                    type="password"
                    required
                    placeholder="••••••••"
                    value={cred.password}
                    onChange={(e) => setCred({ ...cred, password: e.target.value })}
                    className="rounded-sm h-11 border-slate-300 focus-visible:ring-[#047857]"
                  />
                </div>
                {err && (
                  <div className="p-3 rounded-sm bg-red-50 border border-red-200">
                    <p data-testid="login-error" className="text-xs text-red-600 font-medium">
                      {err}
                    </p>
                  </div>
                )}
                <Button
                  data-testid="login-submit"
                  type="submit"
                  disabled={busy}
                  className="w-full h-11 rounded-sm bg-[#047857] hover:bg-[#065F46] text-white font-medium text-sm group shadow-sm transition-all"
                >
                  {busy ? "Memproses..." : "Masuk ke Sistem"}
                  <ArrowRight size={16} weight="bold" className="ml-auto transition-transform group-hover:translate-x-1" />
                </Button>
              </form>

              {(googleClientId || process.env.REACT_APP_ENABLE_GOOGLE_AUTH === "true") && (
                <div className="mt-6 pt-6 border-t border-slate-200">
                  <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-3">
                    Atau masuk dengan akun Google
                  </p>
                  {googleClientId ? (
                    <div ref={gsiBtnRef} data-testid="google-gsi-container" className="w-full flex justify-center min-h-[44px]" />
                  ) : (
                    <Button
                      data-testid="google-login-btn"
                      onClick={handleLegacyGoogleLogin}
                      variant="outline"
                      className="w-full h-11 rounded-sm border-slate-300 text-slate-700 hover:bg-slate-50 font-medium text-sm"
                    >
                      <GoogleLogo size={18} weight="bold" className="mr-2 text-[#047857]" />
                      Masuk dengan Google
                    </Button>
                  )}
                </div>
              )}
            </>
          )}

          {step === "verify_email" && (
            <form onSubmit={verifyEmailStep} className="space-y-4" data-testid="email-verify-form">
              <div>
                <Label className="text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5 block font-mono flex items-center gap-1.5">
                  <EnvelopeSimple size={14} weight="bold" className="text-[#047857]" /> Kode OTP Email (6 Digit)
                </Label>
                <Input
                  data-testid="login-otp-code"
                  required
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="000000"
                  maxLength={6}
                  autoFocus
                  className="rounded-sm h-12 border-slate-300 font-mono text-center text-xl tracking-[0.4em]"
                />
              </div>
              {err && (
                <div className="p-3 rounded-sm bg-red-50 border border-red-200">
                  <p className="text-xs text-red-600 font-medium">{err}</p>
                </div>
              )}
              <Button type="submit" disabled={busy} className="w-full h-11 rounded-sm bg-[#047857] hover:bg-[#065F46] text-white font-medium text-sm">
                {busy ? "Memverifikasi..." : "Verifikasi & Lanjutkan"}
              </Button>
              <div className="flex items-center justify-between pt-2">
                <button type="button" onClick={resendVerification} disabled={busy} className="text-xs font-medium text-[#047857] hover:underline">
                  Kirim ulang kode
                </button>
                <button type="button" onClick={resetToCredentials} className="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1">
                  <ArrowLeft size={12} /> Kembali ke login
                </button>
              </div>
            </form>
          )}

          {step === "change_password" && (
            <form onSubmit={changePasswordStep} className="space-y-4" data-testid="force-change-password-form">
              <div className="p-3 rounded-sm bg-amber-50 border border-amber-200 text-xs text-amber-900">
                Akun: <strong className="font-mono">{challengeEmail}</strong>
              </div>
              <div>
                <Label className="text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5 block font-mono flex items-center gap-1.5">
                  <Key size={14} weight="bold" className="text-[#047857]" /> Kata Sandi Baru (Min. 6 Karakter)
                </Label>
                <Input
                  data-testid="force-new-password"
                  type="password"
                  required
                  minLength={6}
                  autoFocus
                  value={newPwd.password}
                  onChange={(e) => setNewPwd({ ...newPwd, password: e.target.value })}
                  placeholder="••••••••"
                  className="rounded-sm h-11 border-slate-300 focus-visible:ring-[#047857]"
                />
              </div>
              <div>
                <Label className="text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5 block font-mono">
                  Ulangi Kata Sandi Baru
                </Label>
                <Input
                  data-testid="force-confirm-password"
                  type="password"
                  required
                  minLength={6}
                  value={newPwd.confirm}
                  onChange={(e) => setNewPwd({ ...newPwd, confirm: e.target.value })}
                  placeholder="••••••••"
                  className="rounded-sm h-11 border-slate-300 focus-visible:ring-[#047857]"
                />
              </div>
              {err && (
                <div className="p-3 rounded-sm bg-red-50 border border-red-200">
                  <p className="text-xs text-red-600 font-medium">{err}</p>
                </div>
              )}
              <Button type="submit" disabled={busy} className="w-full h-11 rounded-sm bg-[#047857] hover:bg-[#065F46] text-white font-medium text-sm">
                {busy ? "Menyimpan..." : "Simpan Kata Sandi & Masuk"}
              </Button>
              <button type="button" onClick={resetToCredentials} className="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1">
                <ArrowLeft size={12} /> Kembali ke login
              </button>
            </form>
          )}

          {step === "2fa" && (
            <form onSubmit={verify2faStep} className="space-y-4" data-testid="2fa-verify-form">
              <div>
                <Label className="text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5 block font-mono flex items-center gap-1.5">
                  <ShieldCheck size={14} weight="bold" className="text-[#047857]" /> Kode Authenticator / Backup Code
                </Label>
                <Input
                  data-testid="login-2fa-code"
                  required
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="123456"
                  maxLength={12}
                  autoFocus
                  className="rounded-sm h-12 border-slate-300 font-mono text-center text-xl tracking-[0.35em]"
                />
              </div>
              {err && (
                <div className="p-3 rounded-sm bg-red-50 border border-red-200">
                  <p className="text-xs text-red-600 font-medium">{err}</p>
                </div>
              )}
              <Button type="submit" disabled={busy} className="w-full h-11 rounded-sm bg-[#047857] hover:bg-[#065F46] text-white font-medium text-sm">
                {busy ? "Memverifikasi..." : "Masuk dengan Kode 2FA"}
              </Button>
              <button type="button" onClick={resetToCredentials} className="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1">
                <ArrowLeft size={12} /> Kembali ke login
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
