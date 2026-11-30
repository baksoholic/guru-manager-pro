import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ArrowLeft,
  PencilSimple,
  Printer,
  Camera,
  User,
  UsersThree,
  GraduationCap,
  Briefcase,
  Certificate,
  ChartLine,
  Calendar,
  SignOut,
  CheckCircle,
  WarningCircle,
} from "@phosphor-icons/react";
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

  // Dialog Resign
  const [openResign, setOpenResign] = useState(false);
  const [resignData, setResignData] = useState({
    tanggal_resign: new Date().toISOString().split("T")[0],
    alasan_resign: "Mengundurkan Diri Sendiri",
    keterangan_resign: "",
  });
  const [busyResign, setBusyResign] = useState(false);

  const load = async () => {
    try {
      const { data } = await api.get(`/employees/${id}`);
      setEmp(data);
      if (data.foto_path) {
        try {
          const res = await api.get(`/files/${data.foto_path}`, { responseType: "blob" });
          setPhotoUrl(URL.createObjectURL(res.data));
        } catch {
          /* ignore */
        }
      } else {
        setPhotoUrl(null);
      }
    } catch {
      toast.error("Gagal memuat data pegawai");
    }
  };

  useEffect(() => {
    load();
    return () => {
      if (photoUrl) URL.revokeObjectURL(photoUrl);
    };
  }, [id]);

  const onFile = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const fd = new FormData();
    fd.append("file", f);
    try {
      await api.post(`/employees/${id}/photo`, fd, { headers: { "Content-Type": "multipart/form-data" } });
      toast.success("Foto berhasil diunggah");
      load();
    } catch {
      toast.error("Gagal mengunggah foto");
    }
  };

  const handleResignSubmit = async (e) => {
    e.preventDefault();
    if (!resignData.tanggal_resign) return toast.error("Tanggal efektif resign wajib diisi");
    if (!resignData.alasan_resign) return toast.error("Alasan resign wajib dipilih");

    setBusyResign(true);
    try {
      await api.post(`/employees/${id}/resign`, resignData);
      toast.success("Status pegawai berhasil diubah menjadi Resign");
      setOpenResign(false);
      load();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal memproses resign");
    } finally {
      setBusyResign(false);
    }
  };

  const handleActivate = async () => {
    const ok = window.confirm(`Aktifkan kembali pegawai ${emp.nama} ke status Aktif Bekerja?`);
    if (!ok) return;

    try {
      await api.post(`/employees/${id}/activate`);
      toast.success(`Pegawai ${emp.nama} berhasil diaktifkan kembali`);
      load();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal mengaktifkan pegawai");
    }
  };

  if (!emp) return <div className="p-10 font-mono text-sm text-slate-500">Memuat...</div>;

  const isAdmin = ["admin", "kabid_sdm"].includes(user?.role);
  const isFinance = ["keuangan", "kabid_sdm"].includes(user?.role);
  const canViewTrend =
    ["keuangan", "kabid_sdm", "kabid_keuangan"].includes(user?.role) ||
    (user?.role === "pegawai" && user?.employee_id === emp.id);
  const isSelf = user?.employee_id === emp.id;
  const canViewPresensi = ["admin", "kabid_sdm"].includes(user?.role) || isSelf;
  const isResigned = emp.status_aktif === "resign";

  return (
    <div className="p-4 sm:p-8 lg:p-12 max-w-[1400px] print-page">
      {/* Header */}
      <div className="flex items-start justify-between mb-6 no-print gap-4 flex-wrap">
        <Button
          variant="ghost"
          onClick={() => navigate(user?.role === "pegawai" ? "/dashboard" : "/pegawai")}
          className="rounded-sm -ml-3"
        >
          <ArrowLeft size={16} weight="bold" className="mr-2" /> Kembali
        </Button>
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            data-testid="print-btn"
            variant="outline"
            onClick={() => window.print()}
            className="rounded-sm border-slate-200"
          >
            <Printer size={16} weight="bold" className="mr-2" /> Cetak PDF
          </Button>

          {isFinance && (
            <EmployeeTemplateDialog empId={emp.id} empName={emp.nama} status={emp.status_kepegawaian} />
          )}

          {isAdmin && (
            <>
              {!isResigned ? (
                <Button
                  variant="outline"
                  onClick={() => setOpenResign(true)}
                  className="rounded-sm border-amber-300 text-amber-800 hover:bg-amber-50"
                  title="Tandai pegawai telah mengundurkan diri / resign"
                >
                  <SignOut size={16} weight="bold" className="mr-1.5 text-amber-700" /> Proses Resign
                </Button>
              ) : (
                <Button
                  variant="outline"
                  onClick={handleActivate}
                  className="rounded-sm border-emerald-300 text-emerald-800 hover:bg-emerald-50"
                  title="Kembalikan status pegawai menjadi aktif bekerja"
                >
                  <CheckCircle size={16} weight="bold" className="mr-1.5 text-emerald-700" /> Aktifkan Kembali
                </Button>
              )}

              <Button
                data-testid="edit-btn"
                onClick={() => navigate(`/pegawai/${id}/edit`)}
                className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white"
              >
                <PencilSimple size={16} weight="bold" className="mr-2" /> Edit
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Resign Alert Banner */}
      {isResigned && (
        <div className="mb-6 p-4 rounded-sm border border-amber-300 bg-amber-50/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-start gap-3">
            <WarningCircle size={22} weight="fill" className="text-amber-600 flex-shrink-0 mt-0.5" />
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded bg-amber-600 text-white font-mono text-[10px] font-bold uppercase tracking-wider">
                  Status: Resign
                </span>
                <span className="text-xs font-semibold text-amber-900">
                  Efektif per: {emp.tanggal_resign || "—"}
                </span>
              </div>
              <p className="text-sm text-amber-900 mt-1">
                <strong>Alasan Resign:</strong> {emp.alasan_resign || "Tidak ada keterangan alasan."}
              </p>
              {emp.keterangan_resign && (
                <p className="text-xs text-amber-800 mt-0.5 italic">Catatan: "{emp.keterangan_resign}"</p>
              )}
            </div>
          </div>
          {isAdmin && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleActivate}
              className="rounded-sm border-amber-400 bg-white text-amber-900 hover:bg-amber-100 self-start sm:self-auto flex-shrink-0"
            >
              <CheckCircle size={14} weight="bold" className="mr-1.5 text-emerald-700" /> Aktifkan Kembali
            </Button>
          )}
        </div>
      )}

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
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  onChange={onFile}
                  className="hidden"
                  data-testid="photo-input"
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => fileRef.current?.click()}
                  className="absolute -bottom-2 -right-2 h-8 w-8 p-0 rounded-sm border-slate-200 bg-white no-print"
                  data-testid="upload-photo-btn"
                >
                  <Camera size={14} weight="bold" />
                </Button>
              </>
            )}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#047857] mb-1">NIP {emp.nip}</p>
            <h1 className="font-display text-4xl font-black tracking-tight" data-testid="emp-name">
              {emp.nama}
            </h1>
            <div className="flex flex-wrap items-center gap-2 mt-3">
              <Badge className="rounded-sm bg-slate-900 hover:bg-slate-900 text-white text-[10px] font-mono uppercase tracking-wider">
                {emp.jabatan}
              </Badge>
              <Badge
                variant="outline"
                className="rounded-sm border-slate-300 text-slate-700 text-[10px] font-mono uppercase tracking-wider"
              >
                {emp.unit}
              </Badge>
              <Badge
                variant="outline"
                className={`rounded-sm text-[10px] font-mono uppercase tracking-wider ${
                  emp.gender === "L" ? "border-[#047857] text-[#047857]" : "border-[#D97706] text-[#D97706]"
                }`}
              >
                {emp.gender === "L" ? "Laki-laki" : "Perempuan"}
              </Badge>
              {emp.status_kepegawaian && (
                <Badge
                  variant="outline"
                  className="rounded-sm border-slate-300 text-slate-700 text-[10px] font-mono uppercase tracking-wider"
                >
                  {emp.status_kepegawaian}
                </Badge>
              )}
              {isResigned ? (
                <Badge
                  variant="outline"
                  className="rounded-sm border-amber-400 bg-amber-50 text-amber-800 text-[10px] font-mono uppercase tracking-wider font-semibold"
                >
                  ● Resign
                </Badge>
              ) : (
                <Badge
                  variant="outline"
                  className="rounded-sm border-emerald-300 bg-emerald-50 text-emerald-800 text-[10px] font-mono uppercase tracking-wider font-semibold"
                >
                  ● Aktif
                </Badge>
              )}
              {emp.pin_presensi && (
                <Badge
                  variant="outline"
                  className="rounded-sm border-emerald-200 bg-emerald-50 text-[#047857] text-[10px] font-mono"
                >
                  PIN Presensi: {emp.pin_presensi}
                </Badge>
              )}
            </div>
          </div>
        </div>
      </Card>

      {/* Tabs */}
      <Tabs defaultValue="pribadi" className="w-full">
        <TabsList className="w-full justify-start bg-transparent border-b border-[#E4E4E7] rounded-none h-auto p-0 gap-0 overflow-x-auto">
          {[
            { v: "pribadi", label: "Data Pribadi", icon: User },
            { v: "keluarga", label: "Keluarga", icon: UsersThree },
            { v: "pendidikan", label: "Riwayat Pendidikan", icon: GraduationCap },
            { v: "karir", label: "Riwayat Karir", icon: Briefcase },
            { v: "pelatihan", label: "Pelatihan", icon: Certificate },
          ].map((t) => {
            const Ic = t.icon;
            return (
              <TabsTrigger
                key={t.v}
                value={t.v}
                data-testid={`tab-${t.v}`}
                className="rounded-none border-b-2 border-transparent data-[state=active]:border-[#047857] data-[state=active]:text-[#047857] data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4 py-3 text-sm font-medium whitespace-nowrap"
              >
                <Ic size={16} weight="bold" className="mr-2" /> {t.label}
              </TabsTrigger>
            );
          })}
        </TabsList>

        {/* Tab Data Pribadi */}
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
              <DataRow
                label="Status Keaktifan"
                value={
                  isResigned ? (
                    <span className="font-semibold text-amber-700">Resign / Nonaktif</span>
                  ) : (
                    <span className="font-semibold text-emerald-700">Aktif Bekerja</span>
                  )
                }
              />
              {isResigned && (
                <>
                  <DataRow label="Tanggal Resign" value={emp.tanggal_resign || "-"} />
                  <DataRow label="Alasan Resign" value={emp.alasan_resign || "-"} />
                  {emp.keterangan_resign && <DataRow label="Catatan Resign" value={emp.keterangan_resign} />}
                </>
              )}
              <DataRow
                label="PIN Presensi (Fingerspot)"
                value={<span className="font-mono font-semibold text-slate-800">{emp.pin_presensi || "Belum diatur"}</span>}
              />
              <DataRow label="Tanggal Masuk" value={emp.tanggal_masuk} />
              <DataRow
                label="Masa Kerja"
                value={
                  <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-[#047857]">
                    <Calendar size={13} weight="bold" /> {masaKerja(emp.tanggal_masuk)}
                  </span>
                }
              />
              {settings.custom_employee_fields?.map((f) => (
                <DataRow key={f.key} label={f.label} value={emp.custom_fields?.[f.key] || "-"} />
              ))}
            </dl>
          </Card>
        </TabsContent>

        {/* Tab Keluarga */}
        <TabsContent value="keluarga" className="mt-6">
          <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
            {emp.keluarga?.length ? (
              <div className="divide-y divide-slate-100">
                {emp.keluarga.map((k, i) => (
                  <div key={i} className="py-4 grid grid-cols-1 md:grid-cols-4 gap-4">
                    <div>
                      <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Hubungan</p>
                      <p className="text-sm font-medium">{k.hubungan}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Nama</p>
                      <p className="text-sm">{k.nama}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Tgl Lahir</p>
                      <p className="text-sm">{k.tanggal_lahir || "-"}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Pekerjaan</p>
                      <p className="text-sm">{k.pekerjaan || "-"}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <SectionEmpty label="keluarga" />
            )}
          </Card>
        </TabsContent>

        {/* Tab Pendidikan */}
        <TabsContent value="pendidikan" className="mt-6">
          <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
            {emp.pendidikan?.length ? (
              emp.pendidikan.map((p, i) => (
                <div key={i} className="py-4 border-b border-slate-100 last:border-0">
                  <div className="flex items-baseline gap-3 mb-1">
                    <Badge className="rounded-sm bg-[#047857] hover:bg-[#047857] text-[10px] font-mono">
                      {p.jenjang}
                    </Badge>
                    <p className="font-display text-lg font-bold">{p.nama_institusi}</p>
                  </div>
                  {p.jurusan && <p className="text-sm text-slate-600">{p.jurusan}</p>}
                  <p className="text-xs font-mono text-slate-500 mt-1">
                    Periode:{" "}
                    {p.tahun_masuk || p.tahun_lulus ? (
                      <strong className="text-slate-700">
                        {p.tahun_masuk || "—"} s/d {p.tahun_lulus || "Selesai"}
                      </strong>
                    ) : (
                      "Tahun tidak dicatat"
                    )}
                  </p>
                </div>
              ))
            ) : (
              <SectionEmpty label="pendidikan" />
            )}
          </Card>
        </TabsContent>

        {/* Tab Karir */}
        <TabsContent value="karir" className="mt-6">
          <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
            {emp.karir?.length ? (
              emp.karir.map((k, i) => (
                <div key={i} className="py-4 border-b border-slate-100 last:border-0">
                  <p className="font-display text-lg font-bold">{k.jabatan}</p>
                  <p className="text-sm text-slate-600 font-medium">{k.instansi}</p>
                  <p className="text-xs font-mono text-slate-500 mt-1">
                    Periode:{" "}
                    {k.tahun_mulai || k.tahun_selesai ? (
                      <strong className="text-slate-700">
                        {k.tahun_mulai || "—"} s/d {k.tahun_selesai || "Sekarang"}
                      </strong>
                    ) : (
                      "Periode tidak dicatat"
                    )}
                  </p>
                  {k.deskripsi && <p className="text-sm text-slate-700 mt-2 bg-slate-50 p-2.5 rounded-sm">{k.deskripsi}</p>}
                </div>
              ))
            ) : (
              <SectionEmpty label="karir" />
            )}
          </Card>
        </TabsContent>

        {/* Tab Pelatihan */}
        <TabsContent value="pelatihan" className="mt-6">
          <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
            {emp.pelatihan?.length ? (
              emp.pelatihan.map((p, i) => (
                <div key={i} className="py-4 border-b border-slate-100 last:border-0">
                  <p className="font-display text-lg font-bold">{p.nama_pelatihan}</p>
                  <p className="text-sm text-slate-600">{p.penyelenggara}</p>
                  <div className="flex items-center gap-4 text-xs font-mono text-slate-500 mt-1">
                    <span>Tahun: {p.tahun || "-"}</span>
                    <span>Durasi: {p.durasi || "-"}</span>
                    {p.sertifikat && <span>Sertifikat: {p.sertifikat}</span>}
                  </div>
                </div>
              ))
            ) : (
              <SectionEmpty label="pelatihan" />
            )}
          </Card>
        </TabsContent>
      </Tabs>

      {/* Cuti & Struktur */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-8">
        <KuotaCutiCard empId={emp.id} kuota={emp.kuota_cuti_tahunan ?? 12} />
        <StrukturCard empId={emp.id} atasanId={emp.atasan_langsung} penilaiTier2Id={emp.penilai_tier2} />
      </div>

      {/* Presensi */}
      {canViewPresensi && (
        <div className="mt-8">
          <PresensiCard empId={emp.id} />
        </div>
      )}

      {/* Trend Gaji & Penilaian */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-8">
        {canViewTrend && <GajiTrendChart empId={emp.id} />}
        <PenilaianRadar empId={emp.id} />
      </div>

      {/* Dialog Proses Resign */}
      <Dialog open={openResign} onOpenChange={setOpenResign}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-bold text-amber-900">
              <SignOut size={20} weight="bold" className="text-amber-600" />
              Proses Resign Pegawai
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleResignSubmit} className="space-y-4 py-2">
            <p className="text-xs text-slate-600">
              Menandai pegawai <strong>{emp.nama}</strong> ({emp.nip}) sebagai <strong>Resign / Nonaktif</strong>.
            </p>

            <div>
              <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">
                Tanggal Efektif Resign *
              </Label>
              <Input
                required
                type="date"
                value={resignData.tanggal_resign}
                onChange={(e) => setResignData({ ...resignData, tanggal_resign: e.target.value })}
                className="rounded-sm"
              />
            </div>

            <div>
              <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">
                Alasan Resign *
              </Label>
              <Select
                value={resignData.alasan_resign}
                onValueChange={(v) => setResignData({ ...resignData, alasan_resign: v })}
              >
                <SelectTrigger className="rounded-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Mengundurkan Diri Sendiri">Mengundurkan Diri Sendiri</SelectItem>
                  <SelectItem value="Mendapat Pekerjaan di Tempat Lain">Mendapat Pekerjaan di Tempat Lain</SelectItem>
                  <SelectItem value="Pindah Domisili / Mengikuti Keluarga">Pindah Domisili / Mengikuti Keluarga</SelectItem>
                  <SelectItem value="Melanjutkan Pendidikan / Studi">Melanjutkan Pendidikan / Studi</SelectItem>
                  <SelectItem value="Pensiun / Usia Lanjut">Pensiun / Usia Lanjut</SelectItem>
                  <SelectItem value="Faktor Kesehatan / Medis">Faktor Kesehatan / Medis</SelectItem>
                  <SelectItem value="Masa Kontrak Kerja Berakhir">Masa Kontrak Kerja Berakhir</SelectItem>
                  <SelectItem value="Wiraswasta / Usaha Mandiri">Wiraswasta / Usaha Mandiri</SelectItem>
                  <SelectItem value="Lainnya">Lainnya</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">
                Keterangan / Catatan Tambahan (Opsional)
              </Label>
              <Textarea
                rows={3}
                value={resignData.keterangan_resign}
                onChange={(e) => setResignData({ ...resignData, keterangan_resign: e.target.value })}
                placeholder="Tuliskan catatan tambahan mengenai serah terima tugas atau alasan pengunduran diri..."
                className="rounded-sm text-sm"
              />
            </div>

            <DialogFooter className="pt-4 border-t border-slate-100 flex gap-2">
              <Button type="button" variant="outline" onClick={() => setOpenResign(false)} className="rounded-sm">
                Batal
              </Button>
              <Button
                type="submit"
                disabled={busyResign}
                className="rounded-sm bg-amber-600 hover:bg-amber-700 text-white"
              >
                {busyResign ? "Memproses..." : "Konfirmasi Resign"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
