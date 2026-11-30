import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, fileUrl } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ArrowLeft, PencilSimple, Printer, Camera, User, UsersThree, GraduationCap, Briefcase, Certificate, ChartLine, Calendar } from "@phosphor-icons/react";
import { toast } from "sonner";
import GajiTrendChart from "@/components/GajiTrendChart";
import EmployeeTemplateDialog from "@/components/EmployeeTemplateDialog";
import PenilaianRadar from "@/components/PenilaianRadar";
import KuotaCutiCard from "@/components/KuotaCutiCard";
import StrukturCard from "@/components/StrukturCard";
import PresensiCard from "@/components/PresensiCard";
import { masaKerja } from "@/lib/date";
import { useSettings } from "@/context/SettingsContext";

function DataRow({ label, value }) {
  return (
    <div className="grid grid-cols-3 gap-4 py-2.5 border-b border-slate-100">
      <dt className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 col-span-1">{label}</dt>
      <dd className="col-span-2 text-sm text-slate-900">{value || <span className="text-slate-400">—</span>}</dd>
    </div>
  );
}

function SectionEmpty({ label }) {
  return <p className="text-sm text-slate-400 py-8 text-center font-mono">Belum ada data {label}.</p>;
}

export default function EmployeeDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { settings } = useSettings();
  const [emp, setEmp] = useState(null);
  const [photoUrl, setPhotoUrl] = useState(null);
  const fileRef = useRef(null);

  const load = async () => {
    const { data } = await api.get(`/employees/${id}`);
    setEmp(data);
    if (data.foto_path) {
      try {
        const res = await api.get(`/files/${data.foto_path}`, { responseType: "blob" });
        setPhotoUrl(URL.createObjectURL(res.data));
      } catch { /* ignore */ }
    } else { setPhotoUrl(null); }
  };

  useEffect(() => { load(); return () => { if (photoUrl) URL.revokeObjectURL(photoUrl); }; }, [id]);

  const onFile = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const fd = new FormData();
    fd.append("file", f);
    try {
      await api.post(`/employees/${id}/photo`, fd, { headers: { "Content-Type": "multipart/form-data" } });
      toast.success("Foto berhasil diunggah");
      load();
    } catch { toast.error("Gagal mengunggah foto"); }
  };

  if (!emp) return <div className="p-10 font-mono text-sm text-slate-500">Memuat...</div>;

  const isAdmin = ["admin", "kabid_sdm"].includes(user?.role);
  const isFinance = ["keuangan", "kabid_sdm"].includes(user?.role);
  const canViewTrend = ["keuangan", "kabid_sdm", "kabid_keuangan"].includes(user?.role) ||
    (user?.role === "pegawai" && user?.employee_id === emp.id);
  const isSelf = user?.employee_id === emp.id;
  const canViewPresensi = ["admin", "kabid_sdm"].includes(user?.role) || isSelf;

  return (
    <div className="p-4 sm:p-8 lg:p-12 max-w-[1400px] print-page">
      {/* Header */}
      <div className="flex items-start justify-between mb-8 no-print gap-4 flex-wrap">
        <Button variant="ghost" onClick={() => navigate(user?.role === "pegawai" ? "/dashboard" : "/pegawai")} className="rounded-sm -ml-3">
          <ArrowLeft size={16} weight="bold" className="mr-2" /> Kembali
        </Button>
        <div className="flex items-center gap-2">
          <Button data-testid="print-btn" variant="outline" onClick={() => window.print()} className="rounded-sm border-slate-200">
            <Printer size={16} weight="bold" className="mr-2" /> Cetak PDF
          </Button>
          {isFinance && <EmployeeTemplateDialog empId={emp.id} empName={emp.nama} status={emp.status_kepegawaian} />}
          {isAdmin && (
            <Button data-testid="edit-btn" onClick={() => navigate(`/pegawai/${id}/edit`)} className="rounded-sm bg-[#047857] hover:bg-[#065F46]">
              <PencilSimple size={16} weight="bold" className="mr-2" /> Edit
            </Button>
          )}
        </div>
      </div>

      {/* Profile Card */}
      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-8 mb-6">
        <div className="flex items-start gap-6 flex-wrap">
          <div className="relative">
            <Avatar className="h-28 w-28 rounded-sm">
              <AvatarImage src={photoUrl} alt={emp.nama} />
              <AvatarFallback className="rounded-sm bg-[#047857] text-white font-display text-3xl font-black">
                {emp.nama?.slice(0, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            {isAdmin && (
              <>
                <input ref={fileRef} type="file" accept="image/*" onChange={onFile} className="hidden" data-testid="photo-input" />
                <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}
                  className="absolute -bottom-2 -right-2 h-8 w-8 p-0 rounded-sm border-slate-200 bg-white no-print" data-testid="upload-photo-btn">
                  <Camera size={14} weight="bold" />
                </Button>
              </>
            )}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#047857] mb-1">NIP {emp.nip}</p>
            <h1 className="font-display text-4xl font-black tracking-tight" data-testid="emp-name">{emp.nama}</h1>
            <div className="flex flex-wrap items-center gap-2 mt-3">
              <Badge className="rounded-sm bg-slate-900 hover:bg-slate-900 text-white text-[10px] font-mono uppercase tracking-wider">{emp.jabatan}</Badge>
              <Badge variant="outline" className="rounded-sm border-slate-300 text-slate-700 text-[10px] font-mono uppercase tracking-wider">{emp.unit}</Badge>
              <Badge variant="outline" className={`rounded-sm text-[10px] font-mono uppercase tracking-wider ${emp.gender === "L" ? "border-[#047857] text-[#047857]" : "border-[#D97706] text-[#D97706]"}`}>
                {emp.gender === "L" ? "Laki-laki" : "Perempuan"}
              </Badge>
              {emp.status_kepegawaian && (
                <Badge variant="outline" className="rounded-sm border-slate-300 text-slate-700 text-[10px] font-mono uppercase tracking-wider">{emp.status_kepegawaian}</Badge>
              )}
              {emp.pin_presensi && (
                <Badge variant="outline" className="rounded-sm border-emerald-200 bg-emerald-50 text-[#047857] text-[10px] font-mono">
                  PIN Presensi: {emp.pin_presensi}
                </Badge>
              )}
            </div>
          </div>
        </div>
      </Card>

      {/* Tabs */}
      <Tabs defaultValue="pribadi" className="w-full">
        <TabsList className="w-full justify-start bg-transparent border-b border-[#E4E4E7] rounded-none h-auto p-0 gap-0 no-print">
          {[
            { v: "pribadi", label: "Data Pribadi", icon: User },
            { v: "keluarga", label: "Keluarga", icon: UsersThree },
            { v: "pendidikan", label: "Riwayat Pendidikan", icon: GraduationCap },
            { v: "karir", label: "Riwayat Karir", icon: Briefcase },
            { v: "pelatihan", label: "Pelatihan", icon: Certificate },
          ].map(t => {
            const Ic = t.icon;
            return (
              <TabsTrigger key={t.v} value={t.v} data-testid={`tab-${t.v}`}
                className="rounded-none border-b-2 border-transparent data-[state=active]:border-[#047857] data-[state=active]:text-[#047857] data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4 py-3 text-sm font-medium">
                <Ic size={16} weight="bold" className="mr-2" /> {t.label}
              </TabsTrigger>
            );
          })}
        </TabsList>

        <TabsContent value="pribadi" className="mt-6">
          <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
            <dl>
              <DataRow label="Nama Lengkap" value={emp.nama} />
              <DataRow label="NIP" value={<span className="font-mono">{emp.nip}</span>} />
              <DataRow label="Gender" value={emp.gender === "L" ? "Laki-laki" : "Perempuan"} />
              <DataRow label="Tempat, Tgl Lahir" value={`${emp.tempat_lahir || "-"}, ${emp.tanggal_lahir || "-"}`} />
              <DataRow label="Agama" value={emp.agama} />
              <DataRow label="Alamat" value={emp.alamat} />
              <DataRow label="No. HP" value={<span className="font-mono">{emp.no_hp}</span>} />
              <DataRow label="Email" value={emp.email} />
              <DataRow label="Status Pernikahan" value={emp.status_pernikahan} />
              <DataRow label="Jabatan" value={emp.jabatan} />
              <DataRow label="Unit" value={emp.unit} />
              <DataRow label="Status Kepegawaian" value={emp.status_kepegawaian} />
              <DataRow label="PIN Presensi (Fingerspot)" value={<span className="font-mono font-semibold text-slate-800">{emp.pin_presensi || "Belum diatur"}</span>} />
              <DataRow label="Tanggal Masuk" value={emp.tanggal_masuk} />
              <DataRow label="Masa Kerja" value={<span className="inline-flex items-center gap-1.5 font-mono font-semibold text-[#047857]"><Calendar size={13} weight="bold" /> {masaKerja(emp.tanggal_masuk)}</span>} />
              {settings.custom_employee_fields?.map(f => (
                <DataRow key={f.key} label={f.label} value={emp.custom_fields?.[f.key] || "-"} />
              ))}
            </dl>
          </Card>
        </TabsContent>

        <TabsContent value="keluarga" className="mt-6">
          <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
            {emp.keluarga?.length ? (
              <div className="divide-y divide-slate-100">
                {emp.keluarga.map((k, i) => (
                  <div key={i} className="py-4 grid grid-cols-1 md:grid-cols-4 gap-4">
                    <div><p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Hubungan</p><p className="text-sm">{k.hubungan}</p></div>
                    <div><p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Nama</p><p className="text-sm">{k.nama}</p></div>
                    <div><p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Tgl Lahir</p><p className="text-sm">{k.tanggal_lahir || "-"}</p></div>
                    <div><p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Pekerjaan</p><p className="text-sm">{k.pekerjaan || "-"}</p></div>
                  </div>
                ))}
              </div>
            ) : <SectionEmpty label="keluarga" />}
          </Card>
        </TabsContent>

        <TabsContent value="pendidikan" className="mt-6">
          <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
            {emp.pendidikan?.length ? emp.pendidikan.map((p, i) => (
              <div key={i} className="py-4 border-b border-slate-100 last:border-0">
                <div className="flex items-baseline gap-3 mb-1">
                  <Badge className="rounded-sm bg-[#047857] hover:bg-[#047857] text-[10px] font-mono">{p.jenjang}</Badge>
                  <p className="font-display text-lg font-bold">{p.nama_institusi}</p>
                </div>
                <p className="text-sm text-slate-600">{p.jurusan}</p>
                <p className="text-xs font-mono text-slate-500 mt-1">{p.tahun_masuk} — {p.tahun_lulus}</p>
              </div>
            )) : <SectionEmpty label="pendidikan" />}
          </Card>
        </TabsContent>

        <TabsContent value="karir" className="mt-6">
          <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
            {emp.karir?.length ? emp.karir.map((k, i) => (
              <div key={i} className="py-4 border-b border-slate-100 last:border-0">
                <p className="font-display text-lg font-bold">{k.jabatan}</p>
                <p className="text-sm text-slate-600">{k.instansi}</p>
                <p className="text-xs font-mono text-slate-500 mt-1">{k.tahun_mulai} — {k.tahun_selesai || "Sekarang"}</p>
                {k.deskripsi && <p className="text-sm text-slate-700 mt-2">{k.deskripsi}</p>}
              </div>
            )) : <SectionEmpty label="karir" />}
          </Card>
        </TabsContent>

        <TabsContent value="pelatihan" className="mt-6">
          <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
            {emp.pelatihan?.length ? emp.pelatihan.map((p, i) => (
              <div key={i} className="py-4 border-b border-slate-100 last:border-0">
                <p className="font-display text-lg font-bold">{p.nama_pelatihan}</p>
                <p className="text-sm text-slate-600">{p.penyelenggara}</p>
                <div className="flex items-center gap-4 text-xs font-mono text-slate-500 mt-1">
                  <span>Tahun: {p.tahun || "-"}</span>
                  <span>Durasi: {p.durasi || "-"}</span>
                  {p.sertifikat && <span>Sertifikat: {p.sertifikat}</span>}
                </div>
              </div>
            )) : <SectionEmpty label="pelatihan" />}
          </Card>
        </TabsContent>
      </Tabs>

      {/* Gaji Trend Chart */}
      {canViewTrend && (
        <div className="mt-6 no-print">
          <GajiTrendChart empId={emp.id} />
        </div>
      )}

      <div className="no-print">
        <StrukturCard empId={emp.id} />
      </div>

      {/* Kuota Cuti */}
      {canViewPresensi && (
        <div className="no-print">
          <PresensiCard empId={emp.id} />
        </div>
      )}
      <div className="no-print">
        <KuotaCutiCard empId={emp.id} />
      </div>

      {/* Penilaian Radar */}
      <div className="no-print">
        <PenilaianRadar empId={emp.id} />
      </div>
    </div>
  );
}
