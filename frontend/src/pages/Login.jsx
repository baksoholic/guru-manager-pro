import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { GoogleLogo, ArrowRight, Buildings } from "@phosphor-icons/react";

export default function Login() {
  const { user, loading, setUser } = useAuth();
  const navigate = useNavigate();
  const [cred, setCred] = useState({ email: "", password: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const passwordLogin = async (e) => {
    e.preventDefault();
    setErr(""); setBusy(true);
    try {
      const { data } = await api.post("/auth/login", cred);
      setUser(data);
      navigate("/dashboard", { replace: true });
    } catch (ex) {
      const d = ex.response?.data?.detail;
      setErr(typeof d === "string" ? d : "Gagal masuk");
    } finally { setBusy(false); }
  };

  useEffect(() => {
    if (!loading && user) navigate("/dashboard", { replace: true });
  }, [user, loading, navigate]);

  const handleLogin = () => {
    // REMINDER: DO NOT HARDCODE THE URL, OR ADD ANY FALLBACKS OR REDIRECT URLS, THIS BREAKS THE AUTH
    const redirectUrl = window.location.origin + "/dashboard";
    window.location.href = `https://auth.emergentagent.com/?redirect=${encodeURIComponent(redirectUrl)}`;
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-[#F4F4F5]">
      {/* Left: hero */}
      <div className="relative hidden lg:block overflow-hidden">
        <img
          alt="Institusi"
          src="https://images.unsplash.com/photo-1614595737766-4d7e1fd1406f?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjA2MDV8MHwxfHNlYXJjaHwzfHxtb2Rlcm4lMjBzY2hvb2wlMjBidWlsZGluZyUyMGFyY2hpdGVjdHVyZXxlbnwwfHx8fDE3ODUxOTcwMjJ8MA&ixlib=rb-4.1.0&q=85"
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-[#002FA7]/70 mix-blend-multiply" />
        <div className="relative z-10 h-full flex flex-col justify-between p-12 text-white">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-sm bg-white text-[#002FA7] flex items-center justify-center">
              <Buildings size={22} weight="bold" />
            </div>
            <div>
              <div className="font-display text-xl font-bold tracking-tight">HRMS Institusi</div>
              <div className="text-xs opacity-80 tracking-[0.2em] uppercase font-mono">Sistem Data Guru & Pegawai</div>
            </div>
          </div>
          <div className="max-w-md">
            <p className="text-xs tracking-[0.3em] uppercase font-mono opacity-80 mb-4">/ 001 — Portal Manajemen</p>
            <h1 className="font-display text-5xl font-black leading-[1.05] mb-6">Kelola data pegawai institusi Anda dengan presisi.</h1>
            <p className="text-white/85 leading-relaxed">Data pribadi, keluarga, pendidikan, karir, dan pelatihan — dalam satu platform terintegrasi.</p>
          </div>
          <div className="font-mono text-[11px] tracking-wider opacity-70">
            © {new Date().getFullYear()} — Semua data disimpan aman.
          </div>
        </div>
      </div>

      {/* Right: form */}
      <div className="flex items-center justify-center p-8 lg:p-16">
        <div className="w-full max-w-md">
          <div className="mb-10 lg:hidden flex items-center gap-3">
            <div className="h-10 w-10 rounded-sm bg-[#002FA7] text-white flex items-center justify-center">
              <Buildings size={22} weight="bold" />
            </div>
            <div className="font-display text-lg font-bold">HRMS Institusi</div>
          </div>
          <p className="text-xs tracking-[0.3em] uppercase font-mono text-[#002FA7] mb-4">Masuk / Sign In</p>
          <h2 className="font-display text-4xl font-black tracking-tight mb-3">Selamat datang.</h2>
          <p className="text-slate-600 mb-8 leading-relaxed">Silakan masukkan email dan kata sandi akun Anda untuk mengakses sistem manajemen data pegawai.</p>

          <form onSubmit={passwordLogin} className="space-y-4" data-testid="password-login-form">
            <div>
              <Label className="text-xs font-medium mb-1.5 block">Email</Label>
              <Input
                data-testid="login-email"
                type="email"
                required
                placeholder="nama@institusi.sch.id"
                value={cred.email}
                onChange={e => setCred({ ...cred, email: e.target.value })}
                className="rounded-sm h-11"
              />
            </div>
            <div>
              <Label className="text-xs font-medium mb-1.5 block">Kata Sandi</Label>
              <Input
                data-testid="login-password"
                type="password"
                required
                placeholder="••••••••"
                value={cred.password}
                onChange={e => setCred({ ...cred, password: e.target.value })}
                className="rounded-sm h-11"
              />
            </div>
            {err && <p data-testid="login-error" className="text-sm text-[#DC2626]">{err}</p>}
            <Button
              data-testid="login-submit"
              type="submit"
              disabled={busy}
              className="w-full h-12 rounded-sm bg-[#002FA7] hover:bg-[#001d70] text-white font-medium text-base group"
            >
              {busy ? "Memproses..." : "Masuk ke Sistem"}
              <ArrowRight size={18} weight="bold" className="ml-auto transition-transform group-hover:translate-x-1" />
            </Button>
          </form>

          {process.env.REACT_APP_ENABLE_GOOGLE_AUTH === "true" && (
            <div className="mt-6 pt-6 border-t border-slate-200">
              <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-3">Atau masuk dengan akun Google</p>
              <Button
                data-testid="google-login-btn"
                onClick={handleLogin}
                variant="outline"
                className="w-full h-11 rounded-sm border-slate-300 text-slate-700 hover:bg-slate-50 font-medium text-sm"
              >
                <GoogleLogo size={18} weight="bold" className="mr-2 text-[#002FA7]" />
                Masuk dengan Google
              </Button>
            </div>
          )}

          <div className="mt-8 pt-6 border-t border-slate-200">
            <p className="text-xs font-mono text-slate-500 tracking-wide">
              Default Super Admin: <span className="text-[#002FA7] font-semibold">admin@hrms.local</span> / <span className="font-semibold text-slate-700">Admin@123</span> (dapat diubah di konfigurasi .env).
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
