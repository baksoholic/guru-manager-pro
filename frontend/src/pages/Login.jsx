import { useEffect, useState } from "react";
import { api, fileUrl } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { useSettings, logoUrl } from "@/context/SettingsContext";
import { Button } from "@/components/ui/button";
import { GoogleLogo, ArrowRight, Buildings } from "@phosphor-icons/react";

const DEFAULT_BG =
  "https://images.unsplash.com/photo-1541339907198-e08756dedf3f?crop=entropy&cs=srgb&fm=jpg&w=1920&q=85";

export default function Login() {
  const { user, loading, setUser } = useAuth();
  const { settings } = useSettings();
  const navigate = useNavigate();
  const [cred, setCred] = useState({ email: "", password: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const instName = settings?.institution_name || "HRMS YPI Tunas Harapan Ilahi";
  const instSubtitle = settings?.institution_subtitle || "Guru & Pegawai";
  const bgImage = settings?.login_bg_path ? fileUrl(settings.login_bg_path) : DEFAULT_BG;

  const passwordLogin = async (e) => {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const { data } = await api.post("/auth/login", cred);
      setUser(data);
      navigate("/dashboard", { replace: true });
    } catch (ex) {
      const d = ex.response?.data?.detail;
      setErr(typeof d === "string" ? d : "Email atau kata sandi tidak sesuai.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!loading && user) navigate("/dashboard", { replace: true });
  }, [user, loading, navigate]);

  const handleLogin = () => {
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
            <h1 className="font-display text-5xl font-black leading-[1.08] mb-6">
              Kelola data pegawai institusi Anda dengan presisi.
            </h1>
            <p className="text-emerald-50/90 leading-relaxed text-sm">
              Sistem informasi manajemen kepegawaian terintegrasi: data pribadi, presensi biometric, penilaian kinerja, dan penggajian.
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

          <p className="text-xs tracking-[0.25em] uppercase font-mono text-[#047857] font-semibold mb-2">Masuk / Sign In</p>
          <h2 className="font-display text-3xl font-black tracking-tight text-slate-900 mb-2">Selamat datang.</h2>
          <p className="text-slate-600 mb-8 leading-relaxed text-sm">
            Silakan masukkan email dan kata sandi akun Anda untuk mengakses sistem manajemen kepegawaian.
          </p>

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

          {process.env.REACT_APP_ENABLE_GOOGLE_AUTH === "true" && (
            <div className="mt-6 pt-6 border-t border-slate-200">
              <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-3">
                Atau masuk dengan akun Google
              </p>
              <Button
                data-testid="google-login-btn"
                onClick={handleLogin}
                variant="outline"
                className="w-full h-11 rounded-sm border-slate-300 text-slate-700 hover:bg-slate-50 font-medium text-sm"
              >
                <GoogleLogo size={18} weight="bold" className="mr-2 text-[#047857]" />
                Masuk dengan Google
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
