import { Link } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import KuotaCutiCard from "@/components/KuotaCutiCard";
import PresensiCard from "@/components/PresensiCard";
import { IdentificationCard, CalendarPlus, ArrowRight } from "@phosphor-icons/react";

export default function PegawaiDashboard() {
  const { user } = useAuth();
  const empId = user?.employee_id;

  return (
    <div className="p-4 sm:p-8 lg:p-12 max-w-[1400px]" data-testid="pegawai-dashboard">
      <div className="mb-8">
        <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#002FA7] mb-2">/ 001 — Beranda Saya</p>
        <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight">Dashboard</h1>
        <p className="text-slate-600 mt-2">Selamat datang, <span className="text-slate-900 font-medium">{user?.name?.split(" ")[0]}</span>. Berikut ringkasan data Anda.</p>
      </div>
      {!empId ? (
        <Card className="rounded-sm border border-[#D97706] bg-amber-50 shadow-none p-6 text-sm text-[#78350F]" data-testid="no-employee-link">
          Akun Anda belum terhubung ke data pegawai. Hubungi Admin untuk menghubungkannya.
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap gap-3">
            <Button asChild className="rounded-sm bg-[#002FA7] hover:bg-[#001d70]" data-testid="dash-profil-btn">
              <Link to={`/pegawai/${empId}`}><IdentificationCard size={16} weight="bold" className="mr-2" /> Profil Saya <ArrowRight size={14} weight="bold" className="ml-2" /></Link>
            </Button>
            <Button asChild variant="outline" className="rounded-sm border-[#002FA7] text-[#002FA7]" data-testid="dash-cuti-btn">
              <Link to="/cuti"><CalendarPlus size={16} weight="bold" className="mr-2" /> Ajukan Cuti</Link>
            </Button>
          </div>
          <KuotaCutiCard empId={empId} />
          <PresensiCard empId={empId} />
        </>
      )}
    </div>
  );
}
