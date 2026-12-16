import { useCallback, useEffect, useRef, useState } from "react";
import { api, fileUrl } from "@/lib/api";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { useSettings, logoUrl } from "@/context/SettingsContext";
import {
  GoogleLogo,
  ArrowRight,
  Buildings,
  ShieldCheck,
  EnvelopeSimple,
  ArrowLeft,
  Key,
  Lock,
  Eye,
  CheckCircle,
} from "@phosphor-icons/react";

const DEFAULT_BG =
  "https://images.unsplash.com/photo-1541339907198-e08756dedf3f?crop=entropy&cs=srgb&fm=jpg&w=1920&q=85";

const REMEMBER_EMAIL_KEY = "hris_remember_email";

function EyeOffIcon({ className = "w-5 h-5" }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21"
      />
    </svg>
  );
}

export default function Login() {
  const { user, loading, setUser } = useAuth();
  const { settings } = useSettings();
  const navigate = useNavigate();

  const savedRememberedEmail = (() => {
    try {
      return localStorage.getItem(REMEMBER_EMAIL_KEY) || "";
    } catch {
      return "";
    }
  })();

  const [cred, setCred] = useState({ email: savedRememberedEmail, password: "" });
  const [rememberMe, setRememberMe] = useState(Boolean(savedRememberedEmail));
  const [showPassword, setShowPassword] = useState(false);
  const [err, setErr] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [busy, setBusy] = useState(false);

  // Steps: "credentials" | "verify_email" | "change_password" | "2fa" | "forgot_password" | "reset_password"
  const [step, setStep] = useState("credentials");
  const [challengeToken, setChallengeToken] = useState("");
  const [challengeEmail, setChallengeEmail] = useState("");
  const [challengeInfo, setChallengeInfo] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [newPwd, setNewPwd] = useState({ password: "", confirm: "" });

  // Forgot Password states
  const [forgotEmail, setForgotEmail] = useState(savedRememberedEmail);
  const [resetForm, setResetForm] = useState({ code: "", new_password: "", confirm_password: "" });
  const [showResetPwd, setShowResetPwd] = useState(false);

  const gsiBtnRef = useRef(null);

  const instName = settings?.institution_name || "HRMS YPI Tunas Harapan Ilahi";
  const instSubtitle = settings?.institution_subtitle || "Guru & Pegawai";
  const bgImage = settings?.login_bg_path ? fileUrl(settings.login_bg_path) : DEFAULT_BG;
  const googleClientId = settings?.google_client_id || "";

  const handleAuthResponse = useCallback(
    (data) => {
      if (data?.challenge === "email_verification" || data?.requires_email_verification) {
        setChallengeToken(data.challenge_token || "");
        setChallengeEmail(data.email || "");
        setChallengeInfo(
          data.dev_code
            ? `SMTP belum dikonfigurasi. Gunakan kode verifikasi sementara: ${data.dev_code}`
            : data.message || `Masukkan kode 6 digit yang dikirim ke ${data.email || "email Anda"}.`
        );
        setOtpCode("");
        setErr("");
        setSuccessMsg("");
        setStep("verify_email");
        return;
      }
      if (data?.challenge === "change_password" || data?.requires_password_change) {
        setChallengeToken(data.challenge_token || "");
        setChallengeEmail(data.email || "");
        setChallengeInfo(
          data.message || "Login pertama: Anda wajib mengganti kata sandi standar dengan kata sandi pribadi baru."
        );
        setNewPwd({ password: "", confirm: "" });
        setErr("");
        setSuccessMsg("");
        setStep("change_password");
        return;
      }
      if (data?.challenge === "2fa" || data?.requires_2fa) {
        setChallengeToken(data.challenge_token || "");
        setChallengeEmail(data.email || "");
        setChallengeInfo(data.message || "Masukkan kode 6 digit dari aplikasi Authenticator (atau backup code).");
        setOtpCode("");
        setErr("");
        setSuccessMsg("");
        setStep("2fa");
        return;
      }
      setUser(data);
      navigate("/dashboard", { replace: true });
    },
    [navigate, setUser]
  );

  const passwordLogin = async (e) => {
    e.preventDefault();
    setErr("");
    setSuccessMsg("");
    setBusy(true);
    try {
      try {
        if (rememberMe && cred.email.trim()) {
          localStorage.setItem(REMEMBER_EMAIL_KEY, cred.email.trim().toLowerCase());
        } else {
          localStorage.removeItem(REMEMBER_EMAIL_KEY);
        }
      } catch {
        /* ignore storage error */
      }
      const { data } = await api.post("/auth/login", {
        ...cred,
        remember_me: rememberMe,
      });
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

  const requestForgotPassword = async (e) => {
    e.preventDefault();
    setErr("");
    setSuccessMsg("");
    const cleanEmail = forgotEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      return setErr("Masukkan alamat email yang valid.");
    }
    setBusy(true);
    try {
      const { data } = await api.post("/auth/forgot-password", { email: cleanEmail });
      setChallengeInfo(data.message || `Kode OTP reset kata sandi telah dikirim ke ${cleanEmail}.`);
      setResetForm({ code: "", new_password: "", confirm_password: "" });
      setStep("reset_password");
    } catch (ex) {
      const d = ex.response?.data?.detail;
      setErr(typeof d === "string" ? d : "Gagal mengirim permintaan reset kata sandi.");
    } finally {
      setBusy(false);
    }
  };

  const submitResetPassword = async (e) => {
    e.preventDefault();
    setErr("");
    setSuccessMsg("");
    if (resetForm.new_password.length < 6) {
      return setErr("Kata sandi baru minimal 6 karakter.");
    }
    if (resetForm.new_password !== resetForm.confirm_password) {
      return setErr("Konfirmasi kata sandi baru tidak cocok.");
    }
    setBusy(true);
    try {
      const { data } = await api.post("/auth/reset-password", {
        email: forgotEmail.trim().toLowerCase(),
        code: resetForm.code.trim(),
        new_password: resetForm.new_password,
        confirm_password: resetForm.confirm_password,
      });
      setCred((prev) => ({ ...prev, email: forgotEmail.trim().toLowerCase(), password: "" }));
      setSuccessMsg(data.message || "Kata sandi berhasil diperbarui. Silakan masuk dengan kata sandi baru.");
      setStep("credentials");
    } catch (ex) {
      const d = ex.response?.data?.detail;
      setErr(typeof d === "string" ? d : "Gagal mengatur ulang kata sandi.");
    } finally {
      setBusy(false);
    }
  };

  const resetToCredentials = () => {
    setStep("credentials");
    setChallengeToken("");
    setOtpCode("");
    setNewPwd({ password: "", confirm: "" });
    setResetForm({ code: "", new_password: "", confirm_password: "" });
    setErr("");
    setChallengeInfo("");
  };

  useEffect(() => {
    if (!loading && user) navigate("/dashboard", { replace: true });
  }, [user, loading, navigate]);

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
          setSuccessMsg("");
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

  const stepEyebrow =
    step === "credentials"
      ? "Masuk / Sign In"
      : step === "forgot_password"
      ? "Pemulihan Akun"
      : step === "reset_password"
      ? "Atur Ulang Kata Sandi"
      : step === "verify_email"
      ? "Verifikasi Email"
      : step === "change_password"
      ? "Ganti Kata Sandi Wajib"
      : "Autentikasi 2FA";

  const stepTitle =
    step === "credentials"
      ? "Selamat Datang Kembali"
      : step === "forgot_password"
      ? "Lupa Kata Sandi?"
      : step === "reset_password"
      ? "Buat Sandi Baru"
      : step === "verify_email"
      ? "Cek Email Anda"
      : step === "change_password"
      ? "Buat Sandi Baru"
      : "Kode Keamanan";

  const stepSubtitle =
    step === "credentials"
      ? "Silakan masuk ke akun Anda untuk mengakses sistem kepegawaian."
      : step === "forgot_password"
      ? "Masukkan email terdaftar Anda untuk menerima kode OTP reset kata sandi."
      : challengeInfo;

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#022c22] text-white flex items-center justify-center p-4 sm:p-8 lg:p-12 selection:bg-emerald-500 selection:text-white">
      <style>{`
        @keyframes thiBlob {
          0% { transform: translate(0px, 0px) scale(1); }
          33% { transform: translate(30px, -40px) scale(1.08); }
          66% { transform: translate(-20px, 25px) scale(0.94); }
          100% { transform: translate(12px, -12px) scale(1.04); }
        }
        .thi-blob-slow { animation: thiBlob 14s infinite alternate ease-in-out; }
        .thi-blob-med { animation: thiBlob 10s infinite alternate-reverse ease-in-out; }
      `}</style>

      {/* Full-bleed Institution Photo Background */}
      <img
        alt={instName}
        src={bgImage}
        className="fixed inset-0 h-full w-full object-cover z-0"
      />

      {/* THI Emerald Gradient Overlay over Photo */}
      <div className="fixed inset-0 z-0 bg-gradient-to-br from-[#022c22]/85 via-[#064E3B]/75 to-slate-950/88" />

      {/* Subtle Floating THI Brand Blobs for Glassmorphism Refraction */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none z-0">
        <div className="thi-blob-slow absolute -top-24 -left-20 w-80 h-80 sm:w-[26rem] sm:h-[26rem] bg-gradient-to-tr from-[#047857] via-[#10B981] to-amber-400/80 rounded-full mix-blend-screen filter blur-3xl opacity-35" />
        <div className="thi-blob-med absolute top-1/3 -right-24 w-80 h-80 sm:w-[28rem] sm:h-[28rem] bg-gradient-to-bl from-emerald-400 via-[#047857] to-teal-700 rounded-full mix-blend-screen filter blur-3xl opacity-30" />
        <div className="thi-blob-slow absolute -bottom-24 left-1/3 w-72 h-72 sm:w-96 sm:h-96 bg-gradient-to-r from-[#D97706]/70 via-[#059669] to-teal-500 rounded-full mix-blend-screen filter blur-3xl opacity-25" />
      </div>

      {/* Main Content Container: Hero Left + Glass Card Right */}
      <div className="relative z-10 w-full max-w-6xl mx-auto grid lg:grid-cols-12 gap-8 lg:gap-12 items-center">
        {/* Left: THI Branding & Headline */}
        <div className="hidden lg:flex lg:col-span-6 flex-col justify-between min-h-[540px] py-4 pr-6">
          <div className="flex items-center gap-3.5">
            {settings?.logo_path ? (
              <img
                src={logoUrl(settings.logo_path)}
                alt="Logo"
                className="h-12 w-12 rounded-xl object-contain bg-white/95 p-1.5 border border-white/30 shadow-lg"
              />
            ) : (
              <div className="h-12 w-12 rounded-xl bg-white/15 backdrop-blur-md border border-white/30 text-emerald-300 flex items-center justify-center shadow-lg">
                <Buildings size={26} weight="bold" />
              </div>
            )}
            <div>
              <div className="font-display text-xl font-bold tracking-tight text-white">{instName}</div>
              <div className="text-xs text-emerald-200/90 tracking-[0.2em] uppercase font-mono">{instSubtitle}</div>
            </div>
          </div>

          <div className="max-w-lg">
            <p className="text-xs tracking-[0.3em] uppercase font-mono text-emerald-300/90 mb-4">
              / Portal Manajemen SDM
            </p>
            <h1 className="font-display text-5xl font-black leading-[1.08] mb-5 text-white drop-shadow-sm" data-testid="login-headline">
              {settings?.login_headline || "Kelola data pegawai institusi Anda dengan presisi."}
            </h1>
            <p className="text-emerald-50/85 leading-relaxed text-sm" data-testid="login-description">
              {settings?.login_description ||
                "Sistem informasi manajemen kepegawaian terintegrasi: data pribadi, presensi biometric, penilaian kinerja, dan penggajian."}
            </p>
          </div>

          <div className="font-mono text-[11px] tracking-wider text-white/65">
            © {new Date().getFullYear()} {instName}. Semua hak dilindungi.
          </div>
        </div>

        {/* Right: Glassmorphism Login Card */}
        <div className="lg:col-span-6 flex justify-center lg:justify-end">
          <main className="relative w-full max-w-md rounded-3xl bg-white/10 backdrop-blur-2xl border border-white/25 shadow-[0_12px_40px_0_rgba(2,44,34,0.55)] p-6 sm:p-9 transition-all duration-300">
            {/* Top Specular Glass Edge */}
            <div className="absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-emerald-200/70 to-transparent" />

            {/* Mobile Institution Header */}
            <div className="mb-6 lg:hidden flex items-center gap-3 pb-4 border-b border-white/15">
              {settings?.logo_path ? (
                <img
                  src={logoUrl(settings.logo_path)}
                  alt="Logo"
                  className="h-10 w-10 rounded-xl object-contain bg-white/95 p-1 border border-white/30"
                />
              ) : (
                <div className="h-10 w-10 rounded-xl bg-[#047857]/80 border border-emerald-300/40 text-white flex items-center justify-center">
                  <Buildings size={20} weight="bold" />
                </div>
              )}
              <div className="min-w-0">
                <div className="font-display text-base font-bold text-white leading-tight truncate">{instName}</div>
                <div className="text-[10px] font-mono tracking-wider uppercase text-emerald-200/85 truncate">{instSubtitle}</div>
              </div>
            </div>

            {/* Card Header */}
            <div className="text-center mb-7">
              <div className="inline-flex items-center justify-center w-13 h-13 p-3 rounded-2xl bg-[#047857]/40 border border-emerald-300/35 shadow-inner mb-3.5 backdrop-blur-md">
                {step === "forgot_password" || step === "reset_password" || step === "change_password" ? (
                  <Key size={26} weight="bold" className="text-emerald-200" />
                ) : step === "2fa" ? (
                  <ShieldCheck size={26} weight="bold" className="text-emerald-200" />
                ) : step === "verify_email" ? (
                  <EnvelopeSimple size={26} weight="bold" className="text-emerald-200" />
                ) : (
                  <Lock size={26} weight="bold" className="text-emerald-200" />
                )}
              </div>
              <p className="text-[10px] tracking-[0.25em] uppercase font-mono text-emerald-300 font-semibold mb-1">
                {stepEyebrow}
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                {stepTitle}
              </h2>
              <p className="mt-1.5 text-xs sm:text-sm text-white/75 leading-relaxed">
                {stepSubtitle}
              </p>
            </div>

            {successMsg && (
              <div className="mb-4 p-3 rounded-xl bg-emerald-500/20 border border-emerald-300/40 flex items-start gap-2.5 text-xs text-emerald-100">
                <CheckCircle size={16} weight="bold" className="text-emerald-300 shrink-0 mt-0.5" />
                <span>{successMsg}</span>
              </div>
            )}

            {/* Step 1: Credentials */}
            {step === "credentials" && (
              <>
                <form onSubmit={passwordLogin} className="space-y-4" data-testid="password-login-form">
                  <div>
                    <label htmlFor="login-email-input" className="block text-[11px] font-mono font-medium uppercase tracking-wider text-white/85 mb-1.5">
                      Alamat Email
                    </label>
                    <div className="relative group">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-white/60 group-focus-within:text-emerald-200 transition-colors">
                        <EnvelopeSimple size={18} weight="bold" />
                      </div>
                      <input
                        id="login-email-input"
                        data-testid="login-email"
                        type="email"
                        required
                        autoComplete="email"
                        placeholder="nama@tunas-harapan.sch.id"
                        value={cred.email}
                        onChange={(e) => setCred({ ...cred, email: e.target.value })}
                        className="w-full pl-11 pr-4 py-3 rounded-xl bg-white/10 border border-white/20 text-white placeholder-white/45 text-sm focus:outline-none focus:bg-white/15 focus:border-emerald-300/60 focus:ring-2 focus:ring-emerald-400/25 transition-all"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="login-password-input" className="block text-[11px] font-mono font-medium uppercase tracking-wider text-white/85 mb-1.5">
                      Kata Sandi
                    </label>
                    <div className="relative group">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-white/60 group-focus-within:text-emerald-200 transition-colors">
                        <Lock size={18} weight="bold" />
                      </div>
                      <input
                        id="login-password-input"
                        data-testid="login-password"
                        type={showPassword ? "text" : "password"}
                        required
                        autoComplete="current-password"
                        placeholder="••••••••"
                        value={cred.password}
                        onChange={(e) => setCred({ ...cred, password: e.target.value })}
                        className="w-full pl-11 pr-11 py-3 rounded-xl bg-white/10 border border-white/20 text-white placeholder-white/45 text-sm focus:outline-none focus:bg-white/15 focus:border-emerald-300/60 focus:ring-2 focus:ring-emerald-400/25 transition-all"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        aria-label="Tampilkan atau sembunyikan kata sandi"
                        className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-white/60 hover:text-white focus:outline-none transition-colors"
                      >
                        {showPassword ? <EyeOffIcon className="w-5 h-5" /> : <Eye size={19} weight="bold" />}
                      </button>
                    </div>
                  </div>

                  {/* Ingat Saya & Lupa Kata Sandi */}
                  <div className="flex items-center justify-between text-xs pt-0.5">
                    <label className="inline-flex items-center gap-2 cursor-pointer select-none group">
                      <input
                        type="checkbox"
                        data-testid="remember-me-checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="w-4 h-4 rounded border-white/30 bg-white/10 accent-[#10B981] cursor-pointer"
                      />
                      <span className="text-white/80 group-hover:text-white transition-colors">Ingat saya</span>
                    </label>

                    <button
                      type="button"
                      data-testid="forgot-password-btn"
                      onClick={() => {
                        setForgotEmail(cred.email || "");
                        setErr("");
                        setSuccessMsg("");
                        setStep("forgot_password");
                      }}
                      className="font-medium text-emerald-200 hover:text-white underline-offset-4 hover:underline transition-colors"
                    >
                      Lupa kata sandi?
                    </button>
                  </div>

                  {err && (
                    <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-300/40">
                      <p data-testid="login-error" className="text-xs text-rose-100 font-medium">
                        {err}
                      </p>
                    </div>
                  )}

                  <button
                    data-testid="login-submit"
                    type="submit"
                    disabled={busy}
                    className="w-full py-3.5 px-4 rounded-xl font-semibold text-sm text-white bg-gradient-to-r from-[#047857] via-[#059669] to-[#0D9488] hover:from-[#059669] hover:via-[#10B981] hover:to-[#14B8A6] shadow-[0_6px_22px_rgba(4,120,87,0.45)] hover:shadow-[0_8px_26px_rgba(16,185,129,0.55)] active:scale-[0.99] transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
                  >
                    <span>{busy ? "Memproses..." : "Masuk ke Sistem"}</span>
                    <ArrowRight size={16} weight="bold" className="ml-1" />
                  </button>
                </form>

                {(googleClientId || process.env.REACT_APP_ENABLE_GOOGLE_AUTH === "true") && (
                  <div className="mt-6">
                    <div className="relative my-5">
                      <div className="absolute inset-0 flex items-center">
                        <div className="w-full border-t border-white/20" />
                      </div>
                      <div className="relative flex justify-center text-[11px]">
                        <span className="px-3 rounded-full bg-white/10 backdrop-blur-md border border-white/15 text-white/75 py-0.5 font-mono uppercase tracking-wider">
                          Atau lanjutkan dengan
                        </span>
                      </div>
                    </div>
                    {googleClientId ? (
                      <div ref={gsiBtnRef} data-testid="google-gsi-container" className="w-full flex justify-center min-h-[44px]" />
                    ) : (
                      <button
                        type="button"
                        data-testid="google-login-btn"
                        onClick={handleLegacyGoogleLogin}
                        className="w-full flex items-center justify-center gap-3 py-3 px-4 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 hover:border-white/35 text-sm font-medium text-white backdrop-blur-md shadow-sm transition-all duration-200 cursor-pointer"
                      >
                        <GoogleLogo size={18} weight="bold" className="text-emerald-300" />
                        <span>Masuk dengan Google</span>
                      </button>
                    )}
                  </div>
                )}
              </>
            )}

            {/* Forgot Password Step 1: Request OTP */}
            {step === "forgot_password" && (
              <form onSubmit={requestForgotPassword} className="space-y-4" data-testid="forgot-password-form">
                <div>
                  <label className="block text-[11px] font-mono font-medium uppercase tracking-wider text-white/85 mb-1.5">
                    Alamat Email Akun *
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-white/60">
                      <EnvelopeSimple size={18} weight="bold" />
                    </div>
                    <input
                      data-testid="forgot-email-input"
                      type="email"
                      required
                      autoFocus
                      placeholder="nama@tunas-harapan.sch.id"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      className="w-full pl-11 pr-4 py-3 rounded-xl bg-white/10 border border-white/20 text-white placeholder-white/45 text-sm focus:outline-none focus:bg-white/15 focus:border-emerald-300/60 focus:ring-2 focus:ring-emerald-400/25"
                    />
                  </div>
                </div>
                {err && (
                  <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-300/40">
                    <p className="text-xs text-rose-100 font-medium">{err}</p>
                  </div>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  data-testid="forgot-submit-btn"
                  className="w-full py-3.5 px-4 rounded-xl font-semibold text-sm text-white bg-gradient-to-r from-[#047857] to-[#0D9488] hover:from-[#059669] hover:to-[#10B981] shadow-[0_6px_20px_rgba(4,120,87,0.45)] transition-all disabled:opacity-70"
                >
                  {busy ? "Mengirim Kode OTP..." : "Kirim Kode Reset ke Email"}
                </button>
                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setErr("");
                      setChallengeInfo("Masukkan kode OTP 6 digit yang sudah Anda terima melalui email.");
                      setStep("reset_password");
                    }}
                    className="text-xs text-emerald-200 hover:text-white underline-offset-4 hover:underline"
                  >
                    Sudah punya kode OTP?
                  </button>
                  <button type="button" onClick={resetToCredentials} className="text-xs text-white/70 hover:text-white flex items-center gap-1">
                    <ArrowLeft size={12} /> Kembali ke login
                  </button>
                </div>
              </form>
            )}

            {/* Forgot Password Step 2: Verify OTP & Set New Password */}
            {step === "reset_password" && (
              <form onSubmit={submitResetPassword} className="space-y-4" data-testid="reset-password-form">
                <div className="p-3 rounded-xl bg-white/10 border border-white/20 text-xs text-emerald-100">
                  Akun: <strong className="font-mono">{forgotEmail}</strong>
                </div>
                <div>
                  <label className="block text-[11px] font-mono font-medium uppercase tracking-wider text-white/85 mb-1.5">
                    Kode OTP Reset (6 Digit) *
                  </label>
                  <input
                    data-testid="reset-otp-input"
                    required
                    maxLength={6}
                    autoFocus
                    placeholder="000000"
                    value={resetForm.code}
                    onChange={(e) => setResetForm({ ...resetForm, code: e.target.value })}
                    className="w-full px-4 py-3 rounded-xl bg-white/10 border border-white/20 text-white placeholder-white/35 font-mono text-center text-xl tracking-[0.4em] focus:outline-none focus:bg-white/15 focus:border-emerald-300/60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono font-medium uppercase tracking-wider text-white/85 mb-1.5">
                    Kata Sandi Baru (Min. 6 Karakter) *
                  </label>
                  <div className="relative">
                    <input
                      data-testid="reset-new-password"
                      type={showResetPwd ? "text" : "password"}
                      required
                      minLength={6}
                      placeholder="••••••••"
                      value={resetForm.new_password}
                      onChange={(e) => setResetForm({ ...resetForm, new_password: e.target.value })}
                      className="w-full pl-4 pr-11 py-3 rounded-xl bg-white/10 border border-white/20 text-white placeholder-white/45 text-sm focus:outline-none focus:bg-white/15 focus:border-emerald-300/60"
                    />
                    <button
                      type="button"
                      onClick={() => setShowResetPwd((s) => !s)}
                      className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-white/60 hover:text-white"
                    >
                      {showResetPwd ? <EyeOffIcon className="w-5 h-5" /> : <Eye size={19} weight="bold" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-mono font-medium uppercase tracking-wider text-white/85 mb-1.5">
                    Ulangi Kata Sandi Baru *
                  </label>
                  <input
                    data-testid="reset-confirm-password"
                    type={showResetPwd ? "text" : "password"}
                    required
                    minLength={6}
                    placeholder="••••••••"
                    value={resetForm.confirm_password}
                    onChange={(e) => setResetForm({ ...resetForm, confirm_password: e.target.value })}
                    className="w-full px-4 py-3 rounded-xl bg-white/10 border border-white/20 text-white placeholder-white/45 text-sm focus:outline-none focus:bg-white/15 focus:border-emerald-300/60"
                  />
                </div>
                {err && (
                  <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-300/40">
                    <p className="text-xs text-rose-100 font-medium">{err}</p>
                  </div>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  data-testid="reset-submit-btn"
                  className="w-full py-3.5 px-4 rounded-xl font-semibold text-sm text-white bg-gradient-to-r from-[#047857] to-[#0D9488] hover:from-[#059669] hover:to-[#10B981] shadow-[0_6px_20px_rgba(4,120,87,0.45)] transition-all disabled:opacity-70"
                >
                  {busy ? "Menyimpan..." : "Simpan Kata Sandi Baru"}
                </button>
                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setErr("");
                      setStep("forgot_password");
                    }}
                    className="text-xs text-emerald-200 hover:text-white hover:underline"
                  >
                    Kirim ulang kode
                  </button>
                  <button type="button" onClick={resetToCredentials} className="text-xs text-white/70 hover:text-white flex items-center gap-1">
                    <ArrowLeft size={12} /> Kembali ke login
                  </button>
                </div>
              </form>
            )}

            {/* Existing Challenge: Email Verification */}
            {step === "verify_email" && (
              <form onSubmit={verifyEmailStep} className="space-y-4" data-testid="email-verify-form">
                <div>
                  <label className="block text-[11px] font-mono font-medium uppercase tracking-wider text-white/85 mb-1.5">
                    Kode OTP Email (6 Digit)
                  </label>
                  <input
                    data-testid="login-otp-code"
                    required
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="000000"
                    maxLength={6}
                    autoFocus
                    className="w-full px-4 py-3 rounded-xl bg-white/10 border border-white/20 text-white placeholder-white/35 font-mono text-center text-xl tracking-[0.4em] focus:outline-none focus:bg-white/15 focus:border-emerald-300/60"
                  />
                </div>
                {err && (
                  <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-300/40">
                    <p className="text-xs text-rose-100 font-medium">{err}</p>
                  </div>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-3.5 px-4 rounded-xl font-semibold text-sm text-white bg-gradient-to-r from-[#047857] to-[#0D9488] hover:from-[#059669] hover:to-[#10B981] shadow-[0_6px_20px_rgba(4,120,87,0.45)] transition-all disabled:opacity-70"
                >
                  {busy ? "Memverifikasi..." : "Verifikasi & Lanjutkan"}
                </button>
                <div className="flex items-center justify-between pt-2">
                  <button type="button" onClick={resendVerification} disabled={busy} className="text-xs font-medium text-emerald-200 hover:underline">
                    Kirim ulang kode
                  </button>
                  <button type="button" onClick={resetToCredentials} className="text-xs text-white/70 hover:text-white flex items-center gap-1">
                    <ArrowLeft size={12} /> Kembali ke login
                  </button>
                </div>
              </form>
            )}

            {/* Existing Challenge: Forced Change Password */}
            {step === "change_password" && (
              <form onSubmit={changePasswordStep} className="space-y-4" data-testid="force-change-password-form">
                <div className="p-3 rounded-xl bg-amber-500/20 border border-amber-300/40 text-xs text-amber-100">
                  Akun: <strong className="font-mono">{challengeEmail}</strong>
                </div>
                <div>
                  <label className="block text-[11px] font-mono font-medium uppercase tracking-wider text-white/85 mb-1.5">
                    Kata Sandi Baru (Min. 6 Karakter)
                  </label>
                  <input
                    data-testid="force-new-password"
                    type="password"
                    required
                    minLength={6}
                    autoFocus
                    value={newPwd.password}
                    onChange={(e) => setNewPwd({ ...newPwd, password: e.target.value })}
                    placeholder="••••••••"
                    className="w-full px-4 py-3 rounded-xl bg-white/10 border border-white/20 text-white placeholder-white/45 text-sm focus:outline-none focus:bg-white/15 focus:border-emerald-300/60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono font-medium uppercase tracking-wider text-white/85 mb-1.5">
                    Ulangi Kata Sandi Baru
                  </label>
                  <input
                    data-testid="force-confirm-password"
                    type="password"
                    required
                    minLength={6}
                    value={newPwd.confirm}
                    onChange={(e) => setNewPwd({ ...newPwd, confirm: e.target.value })}
                    placeholder="••••••••"
                    className="w-full px-4 py-3 rounded-xl bg-white/10 border border-white/20 text-white placeholder-white/45 text-sm focus:outline-none focus:bg-white/15 focus:border-emerald-300/60"
                  />
                </div>
                {err && (
                  <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-300/40">
                    <p className="text-xs text-rose-100 font-medium">{err}</p>
                  </div>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-3.5 px-4 rounded-xl font-semibold text-sm text-white bg-gradient-to-r from-[#047857] to-[#0D9488] hover:from-[#059669] hover:to-[#10B981] shadow-[0_6px_20px_rgba(4,120,87,0.45)] transition-all disabled:opacity-70"
                >
                  {busy ? "Menyimpan..." : "Simpan Kata Sandi & Masuk"}
                </button>
                <button type="button" onClick={resetToCredentials} className="text-xs text-white/70 hover:text-white flex items-center gap-1">
                  <ArrowLeft size={12} /> Kembali ke login
                </button>
              </form>
            )}

            {/* Existing Challenge: 2FA */}
            {step === "2fa" && (
              <form onSubmit={verify2faStep} className="space-y-4" data-testid="2fa-verify-form">
                <div>
                  <label className="block text-[11px] font-mono font-medium uppercase tracking-wider text-white/85 mb-1.5">
                    Kode Authenticator / Backup Code
                  </label>
                  <input
                    data-testid="login-2fa-code"
                    required
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="123456"
                    maxLength={12}
                    autoFocus
                    className="w-full px-4 py-3 rounded-xl bg-white/10 border border-white/20 text-white placeholder-white/35 font-mono text-center text-xl tracking-[0.35em] focus:outline-none focus:bg-white/15 focus:border-emerald-300/60"
                  />
                </div>
                {err && (
                  <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-300/40">
                    <p className="text-xs text-rose-100 font-medium">{err}</p>
                  </div>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-3.5 px-4 rounded-xl font-semibold text-sm text-white bg-gradient-to-r from-[#047857] to-[#0D9488] hover:from-[#059669] hover:to-[#10B981] shadow-[0_6px_20px_rgba(4,120,87,0.45)] transition-all disabled:opacity-70"
                >
                  {busy ? "Memverifikasi..." : "Masuk dengan Kode 2FA"}
                </button>
                <button type="button" onClick={resetToCredentials} className="text-xs text-white/70 hover:text-white flex items-center gap-1">
                  <ArrowLeft size={12} /> Kembali ke login
                </button>
              </form>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
