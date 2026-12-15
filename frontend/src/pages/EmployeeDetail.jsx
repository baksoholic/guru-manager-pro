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
  Plus,
  Trash,
  FloppyDisk,
  Files,
  ArrowsClockwise,
  ArrowRight,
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

function toDisplayText(val, fallback = "") {
  if (val === null || val === undefined) return fallback;
  if (typeof val === "string") return val;
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  if (Array.isArray(val)) {
    return val.map((item) => toDisplayText(item)).filter(Boolean).join(", ") || fallback;
  }
  if (typeof val === "object") {
    return (
      toDisplayText(val.name) ||
      toDisplayText(val.nama) ||
      toDisplayText(val.title) ||
      toDisplayText(val.label) ||
      toDisplayText(val.code) ||
      toDisplayText(val.email) ||
      toDisplayText(val.id) ||
      fallback
    );
  }
  return fallback;
}

function formatDmsDate(rawDate) {
  const str = toDisplayText(rawDate).trim();
  if (!str) return "";
  const parsed = Date.parse(str);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }
  return str;
}

function SectionEditHeader({ title, sectionKey, canEdit, editing, saving, onEdit, onCancel, onSave }) {
  return (
    <div className="flex items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-100">
      <h3 className="text-[11px] font-mono tracking-[0.2em] uppercase text-slate-500">{title}</h3>
      {canEdit && (
        editing ? (
          <div className="flex items-center gap-2 no-print">
            <Button type="button" variant="outline" size="sm" onClick={onCancel} disabled={saving} className="rounded-sm h-8 text-xs">
              Batal
            </Button>
            <Button
              type="button"
              size="sm"
              data-testid={`save-${sectionKey}-btn`}
              onClick={onSave}
              disabled={saving}
              className="rounded-sm h-8 text-xs bg-[#047857] hover:bg-[#065F46] text-white"
            >
              <FloppyDisk size={13} weight="bold" className="mr-1.5" />
              {saving ? "Menyimpan..." : "Simpan"}
            </Button>
          </div>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid={`edit-${sectionKey}-btn`}
            onClick={onEdit}
            className="rounded-sm h-8 text-xs no-print"
          >
            <PencilSimple size={13} weight="bold" className="mr-1.5" /> Edit / Tambah
          </Button>
        )
      )}
    </div>
  );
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

  // Self-edit state for keluarga, pendidikan, karir, pelatihan
  const [editSection, setEditSection] = useState(null);
  const [draftList, setDraftList] = useState([]);
  const [savingSection, setSavingSection] = useState(false);

  // THI-Connect Surat & Dokumen Dinas
  const [dmsState, setDmsState] = useState({
    loaded: false,
    loading: false,
    configured: true,
    documents: [],
    error: "",
    message: "",
    dmsBaseUrl: "",
  });

  const loadDmsDocuments = async (targetId = emp?.id || id) => {
    setDmsState((prev) => ({ ...prev, loading: true, error: "" }));
    try {
      const { data } = await api.get(`/employees/${targetId}/dms-documents`);
      setDmsState({
        loaded: true,
        loading: false,
        configured: data.configured !== false,
        documents: Array.isArray(data.documents) ? data.documents.filter((d) => d && typeof d === "object") : [],
        error: toDisplayText(data.error),
        message: toDisplayText(data.message),
        dmsBaseUrl: typeof data.dms_base_url === "string" ? data.dms_base_url : "",
      });
    } catch (err) {
      setDmsState({
        loaded: true,
        loading: false,
        configured: true,
        documents: [],
        error: toDisplayText(err.response?.data?.detail, "Gagal memuat dokumen dinas dari THI-Connect"),
        message: "",
        dmsBaseUrl: "",
      });
    }
  };

  const startEditSection = (sec) => {
    const src = Array.isArray(emp?.[sec]) ? emp[sec] : [];
    setDraftList(src.map((item) => ({ ...item })));
    setEditSection(sec);
  };

  const cancelEditSection = () => {
    setEditSection(null);
    setDraftList([]);
  };

  const setDraftField = (idx, key, val) => {
    setDraftList((prev) => prev.map((row, i) => (i === idx ? { ...row, [key]: val } : row)));
  };

  const addDraftRow = (template) => {
    setDraftList((prev) => [...prev, template]);
  };

  const removeDraftRow = (idx) => {
    setDraftList((prev) => prev.filter((_, i) => i !== idx));
  };

  const saveEditSection = async (sec) => {
    if (sec === "keluarga" && draftList.some((k) => !k.hubungan?.trim() || !k.nama?.trim())) {
      toast.error("Hubungan dan Nama anggota keluarga wajib diisi");
      return;
    }
    if (sec === "pendidikan" && draftList.some((p) => !p.jenjang?.trim() || !p.nama_institusi?.trim())) {
      toast.error("Jenjang dan Institusi pendidikan wajib diisi");
      return;
    }
    if (sec === "karir" && draftList.some((k) => !k.jabatan?.trim() || !k.instansi?.trim())) {
      toast.error("Jabatan dan Instansi riwayat kerja wajib diisi");
      return;
    }
    if (sec === "pelatihan" && draftList.some((p) => !p.nama_pelatihan?.trim())) {
      toast.error("Nama Pelatihan wajib diisi");
      return;
    }
    setSavingSection(true);
    try {
      const { data } = await api.put(`/employees/${emp.id}/riwayat`, { [sec]: draftList });
      setEmp(data);
      setEditSection(null);
      setDraftList([]);
      toast.success("Data berhasil diperbarui");
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal menyimpan perubahan");
    } finally {
      setSavingSection(false);
    }
  };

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
    setDmsState({
      loaded: false,
      loading: false,
      configured: true,
      documents: [],
      error: "",
      message: "",
      dmsBaseUrl: "",
    });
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
  const canEditEmp =
    isAdmin ||
    (Boolean(user?.can_edit_employees) &&
      (user?.employee_scope !== "unit" || emp.unit === user?.unit));
  const isFinance = ["keuangan", "kabid_sdm"].includes(user?.role);
  const canViewTrend =
    ["keuangan", "kabid_sdm", "kabid_keuangan"].includes(user?.role) ||
    (user?.role === "pegawai" && user?.employee_id === emp.id);
  const isSelf = user?.employee_id === emp.id;
  const canEditSelf = isSelf || canEditEmp;
  const canViewPresensi = ["admin", "kabid_sdm"].includes(user?.role) || isSelf;
  const isResigned = emp.status_aktif === "resign";

  return (
    <div className="p-4 sm:p-8 lg:p-12 max-w-[1400px] print-page">
      {/* Header */}
      <div className="flex items-start justify-between mb-6 no-print gap-4 flex-wrap">
        <Button
          variant="ghost"
          onClick={() => navigate(user?.employee_scope && user.employee_scope !== "self" ? "/pegawai" : user?.role === "pegawai" ? "/dashboard" : "/pegawai")}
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

          {canEditEmp && (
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
          {canEditEmp && (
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
            {canEditEmp && (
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
      <Tabs
        defaultValue="pribadi"
        onValueChange={(val) => {
          if (editSection) cancelEditSection();
          if (val === "dokumen" && !dmsState.loaded && !dmsState.loading) {
            loadDmsDocuments(emp?.id || id);
          }
        }}
        className="w-full"
      >
        <TabsList className="w-full justify-start bg-transparent border-b border-[#E4E4E7] rounded-none h-auto p-0 gap-0 overflow-x-auto">
          {[
            { v: "pribadi", label: "Data Pribadi", icon: User },
            { v: "keluarga", label: "Keluarga", icon: UsersThree },
            { v: "pendidikan", label: "Riwayat Pendidikan", icon: GraduationCap },
            { v: "karir", label: "Riwayat Kerja / Karir", icon: Briefcase },
            { v: "pelatihan", label: "Pelatihan", icon: Certificate },
            { v: "dokumen", label: "Surat & Dokumen", icon: Files },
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
              <DataRow label="Tanggal Awal Masuk Kerja" value={emp.tanggal_masuk} />
              {(emp.status_kepegawaian === "PTY" || emp.tanggal_pengangkatan_pty) && (
                <DataRow label="Tanggal Pengangkatan PTY" value={emp.tanggal_pengangkatan_pty || "Belum diisi"} />
              )}
              <DataRow
                label="Masa Kerja (Total)"
                value={
                  <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-[#047857]">
                    <Calendar size={13} weight="bold" /> {masaKerja(emp.tanggal_masuk)}
                  </span>
                }
              />
              {(emp.status_kepegawaian === "PTY" || emp.tanggal_pengangkatan_pty) && emp.tanggal_pengangkatan_pty && (
                <DataRow
                  label="Masa Kerja PTY"
                  value={
                    <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-sky-700">
                      <Calendar size={13} weight="bold" /> {masaKerja(emp.tanggal_pengangkatan_pty)}
                    </span>
                  }
                />
              )}
              {settings.custom_employee_fields?.map((f) => (
                <DataRow key={f.key} label={f.label} value={emp.custom_fields?.[f.key] || "-"} />
              ))}
            </dl>
          </Card>
        </TabsContent>

        {/* Tab Keluarga */}
        <TabsContent value="keluarga" className="mt-6">
          <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
            <SectionEditHeader
              title="Data Keluarga"
              sectionKey="keluarga"
              canEdit={canEditSelf}
              editing={editSection === "keluarga"}
              saving={savingSection}
              onEdit={() => startEditSection("keluarga")}
              onCancel={cancelEditSection}
              onSave={() => saveEditSection("keluarga")}
            />
            {editSection === "keluarga" ? (
              <div className="space-y-3">
                {draftList.map((k, i) => (
                  <div key={i} className="p-3 border border-slate-200 rounded-sm grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    <div className="md:col-span-2">
                      <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Hubungan</Label>
                      <Select value={k.hubungan || undefined} onValueChange={(v) => setDraftField(i, "hubungan", v)}>
                        <SelectTrigger className="rounded-sm h-9"><SelectValue placeholder="Pilih" /></SelectTrigger>
                        <SelectContent>
                          {["Suami", "Istri", "Anak", "Ayah", "Ibu", "Saudara"].map((h) => (
                            <SelectItem key={h} value={h}>{h}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="md:col-span-4">
                      <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Nama *</Label>
                      <Input value={k.nama || ""} onChange={(e) => setDraftField(i, "nama", e.target.value)} className="rounded-sm h-9" placeholder="Nama lengkap" />
                    </div>
                    <div className="md:col-span-2">
                      <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Tgl Lahir</Label>
                      <Input type="date" value={k.tanggal_lahir || ""} onChange={(e) => setDraftField(i, "tanggal_lahir", e.target.value)} className="rounded-sm h-9" />
                    </div>
                    <div className="md:col-span-3">
                      <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Pekerjaan</Label>
                      <Input value={k.pekerjaan || ""} onChange={(e) => setDraftField(i, "pekerjaan", e.target.value)} className="rounded-sm h-9" placeholder="Pekerjaan" />
                    </div>
                    <div className="md:col-span-1">
                      <Button type="button" variant="outline" onClick={() => removeDraftRow(i)} className="rounded-sm h-9 w-full border-red-200 text-[#DC2626] hover:bg-red-50">
                        <Trash size={14} weight="bold" />
                      </Button>
                    </div>
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  data-testid="add-keluarga-row"
                  onClick={() => addDraftRow({ hubungan: "Anak", nama: "", tanggal_lahir: "", pekerjaan: "" })}
                  className="rounded-sm border-dashed w-full h-10"
                >
                  <Plus size={15} weight="bold" className="mr-2" /> Tambah Anggota Keluarga
                </Button>
              </div>
            ) : emp.keluarga?.length ? (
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
            <SectionEditHeader
              title="Riwayat Pendidikan"
              sectionKey="pendidikan"
              canEdit={canEditSelf}
              editing={editSection === "pendidikan"}
              saving={savingSection}
              onEdit={() => startEditSection("pendidikan")}
              onCancel={cancelEditSection}
              onSave={() => saveEditSection("pendidikan")}
            />
            {editSection === "pendidikan" ? (
              <div className="space-y-3">
                {draftList.map((p, i) => (
                  <div key={i} className="p-3 border border-slate-200 rounded-sm grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    <div className="md:col-span-2">
                      <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Jenjang</Label>
                      <Select value={p.jenjang || undefined} onValueChange={(v) => setDraftField(i, "jenjang", v)}>
                        <SelectTrigger className="rounded-sm h-9"><SelectValue placeholder="Pilih" /></SelectTrigger>
                        <SelectContent>
                          {["SD", "SMP", "SMA", "D3", "S1", "S2", "S3"].map((j) => (
                            <SelectItem key={j} value={j}>{j}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="md:col-span-3">
                      <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Institusi / Kampus *</Label>
                      <Input value={p.nama_institusi || ""} onChange={(e) => setDraftField(i, "nama_institusi", e.target.value)} className="rounded-sm h-9" placeholder="Nama Sekolah/Univ" />
                    </div>
                    <div className="md:col-span-2">
                      <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Jurusan</Label>
                      <Input value={p.jurusan || ""} onChange={(e) => setDraftField(i, "jurusan", e.target.value)} className="rounded-sm h-9" placeholder="Program Studi" />
                    </div>
                    <div className="md:col-span-2">
                      <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Awal Masuk</Label>
                      <Input value={p.tahun_masuk || ""} onChange={(e) => setDraftField(i, "tahun_masuk", e.target.value)} className="rounded-sm h-9 font-mono text-xs" placeholder="2018" />
                    </div>
                    <div className="md:col-span-2">
                      <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Akhir / Lulus</Label>
                      <Input value={p.tahun_lulus || ""} onChange={(e) => setDraftField(i, "tahun_lulus", e.target.value)} className="rounded-sm h-9 font-mono text-xs" placeholder="2022" />
                    </div>
                    <div className="md:col-span-1">
                      <Button type="button" variant="outline" onClick={() => removeDraftRow(i)} className="rounded-sm h-9 w-full border-red-200 text-[#DC2626] hover:bg-red-50">
                        <Trash size={14} weight="bold" />
                      </Button>
                    </div>
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  data-testid="add-pendidikan-row"
                  onClick={() => addDraftRow({ jenjang: "S1", nama_institusi: "", jurusan: "", tahun_masuk: "", tahun_lulus: "" })}
                  className="rounded-sm border-dashed w-full h-10"
                >
                  <Plus size={15} weight="bold" className="mr-2" /> Tambah Riwayat Pendidikan
                </Button>
              </div>
            ) : emp.pendidikan?.length ? (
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
            <SectionEditHeader
              title="Riwayat Kerja / Karir"
              sectionKey="karir"
              canEdit={canEditSelf}
              editing={editSection === "karir"}
              saving={savingSection}
              onEdit={() => startEditSection("karir")}
              onCancel={cancelEditSection}
              onSave={() => saveEditSection("karir")}
            />
            {editSection === "karir" ? (
              <div className="space-y-3">
                {draftList.map((k, i) => (
                  <div key={i} className="p-3 border border-slate-200 rounded-sm grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    <div className="md:col-span-3">
                      <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Jabatan / Posisi *</Label>
                      <Input value={k.jabatan || ""} onChange={(e) => setDraftField(i, "jabatan", e.target.value)} className="rounded-sm h-9" placeholder="Nama posisi/jabatan" />
                    </div>
                    <div className="md:col-span-3">
                      <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Instansi / Lembaga *</Label>
                      <Input value={k.instansi || ""} onChange={(e) => setDraftField(i, "instansi", e.target.value)} className="rounded-sm h-9" placeholder="Nama instansi" />
                    </div>
                    <div className="md:col-span-2">
                      <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Awal Mulai</Label>
                      <Input value={k.tahun_mulai || ""} onChange={(e) => setDraftField(i, "tahun_mulai", e.target.value)} className="rounded-sm h-9 font-mono text-xs" placeholder="2019" />
                    </div>
                    <div className="md:col-span-3">
                      <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Akhir / Selesai</Label>
                      <Input value={k.tahun_selesai || ""} onChange={(e) => setDraftField(i, "tahun_selesai", e.target.value)} className="rounded-sm h-9 font-mono text-xs" placeholder="2023 / Sekarang" />
                    </div>
                    <div className="md:col-span-1">
                      <Button type="button" variant="outline" onClick={() => removeDraftRow(i)} className="rounded-sm h-9 w-full border-red-200 text-[#DC2626] hover:bg-red-50">
                        <Trash size={14} weight="bold" />
                      </Button>
                    </div>
                    <div className="md:col-span-12">
                      <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Deskripsi Pekerjaan & Tanggung Jawab</Label>
                      <Textarea rows={2} value={k.deskripsi || ""} onChange={(e) => setDraftField(i, "deskripsi", e.target.value)} className="rounded-sm text-sm" placeholder="Uraian tugas atau tanggung jawab..." />
                    </div>
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  data-testid="add-karir-row"
                  onClick={() => addDraftRow({ jabatan: "", instansi: "", tahun_mulai: "", tahun_selesai: "", deskripsi: "" })}
                  className="rounded-sm border-dashed w-full h-10"
                >
                  <Plus size={15} weight="bold" className="mr-2" /> Tambah Riwayat Kerja
                </Button>
              </div>
            ) : emp.karir?.length ? (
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
            <SectionEditHeader
              title="Riwayat Pelatihan & Sertifikasi"
              sectionKey="pelatihan"
              canEdit={canEditSelf}
              editing={editSection === "pelatihan"}
              saving={savingSection}
              onEdit={() => startEditSection("pelatihan")}
              onCancel={cancelEditSection}
              onSave={() => saveEditSection("pelatihan")}
            />
            {editSection === "pelatihan" ? (
              <div className="space-y-3">
                {draftList.map((p, i) => (
                  <div key={i} className="p-3 border border-slate-200 rounded-sm grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    <div className="md:col-span-4">
                      <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Nama Pelatihan *</Label>
                      <Input value={p.nama_pelatihan || ""} onChange={(e) => setDraftField(i, "nama_pelatihan", e.target.value)} className="rounded-sm h-9" placeholder="Judul pelatihan / workshop" />
                    </div>
                    <div className="md:col-span-3">
                      <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Penyelenggara</Label>
                      <Input value={p.penyelenggara || ""} onChange={(e) => setDraftField(i, "penyelenggara", e.target.value)} className="rounded-sm h-9" placeholder="Lembaga penyelenggara" />
                    </div>
                    <div className="md:col-span-1">
                      <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Tahun</Label>
                      <Input value={p.tahun || ""} onChange={(e) => setDraftField(i, "tahun", e.target.value)} className="rounded-sm h-9 font-mono text-xs" placeholder="2025" />
                    </div>
                    <div className="md:col-span-2">
                      <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Durasi</Label>
                      <Input value={p.durasi || ""} onChange={(e) => setDraftField(i, "durasi", e.target.value)} className="rounded-sm h-9" placeholder="40 jam" />
                    </div>
                    <div className="md:col-span-1">
                      <Label className="text-[10px] font-mono uppercase text-slate-500 mb-1 block">Sertifikat</Label>
                      <Input value={p.sertifikat || ""} onChange={(e) => setDraftField(i, "sertifikat", e.target.value)} className="rounded-sm h-9" placeholder="No/Ada" />
                    </div>
                    <div className="md:col-span-1">
                      <Button type="button" variant="outline" onClick={() => removeDraftRow(i)} className="rounded-sm h-9 w-full border-red-200 text-[#DC2626] hover:bg-red-50">
                        <Trash size={14} weight="bold" />
                      </Button>
                    </div>
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  data-testid="add-pelatihan-row"
                  onClick={() => addDraftRow({ nama_pelatihan: "", penyelenggara: "", tahun: "", durasi: "", sertifikat: "" })}
                  className="rounded-sm border-dashed w-full h-10"
                >
                  <Plus size={15} weight="bold" className="mr-2" /> Tambah Pelatihan
                </Button>
              </div>
            ) : emp.pelatihan?.length ? (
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

        {/* Tab Surat & Dokumen Dinas (THI-Connect) */}
        <TabsContent value="dokumen" className="mt-6">
          <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-100">
              <div>
                <h3 className="text-[11px] font-mono tracking-[0.2em] uppercase text-slate-500">
                  Surat & Dokumen Dinas (THI-Connect)
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Daftar surat tugas, SK, dan dokumen dinas terkait pegawai ini dari aplikasi THI-Connect.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="refresh-dms-docs-btn"
                onClick={() => loadDmsDocuments(emp?.id || id)}
                disabled={dmsState.loading}
                className="rounded-sm h-8 text-xs no-print"
              >
                <ArrowsClockwise size={13} weight="bold" className={`mr-1.5 ${dmsState.loading ? "animate-spin" : ""}`} />
                {dmsState.loading ? "Memuat..." : "Muat Ulang"}
              </Button>
            </div>

            {dmsState.loading && !dmsState.loaded ? (
              <p className="text-sm text-slate-400 py-8 text-center font-mono">
                Mengambil data surat & dokumen dari THI-Connect...
              </p>
            ) : !dmsState.configured ? (
              <div className="p-4 rounded-sm bg-slate-50 border border-slate-200 text-sm text-slate-600">
                <p className="font-medium text-slate-800">Integrasi THI-Connect belum aktif</p>
                <p className="text-xs text-slate-500 mt-1">
                  {toDisplayText(dmsState.message, "Admin/Kabid SDM dapat mengaktifkan integrasi melalui menu Data Master → Integrasi THI-Connect.")}
                </p>
              </div>
            ) : dmsState.error ? (
              <div className="p-4 rounded-sm bg-red-50 border border-red-200 text-sm text-red-800 flex items-start gap-2.5">
                <WarningCircle size={18} weight="bold" className="text-red-700 mt-0.5 flex-shrink-0" />
                <div>
                  <p className="font-medium">Gagal mengambil dokumen dari THI-Connect</p>
                  <p className="text-xs mt-1">{toDisplayText(dmsState.error)}</p>
                </div>
              </div>
            ) : dmsState.documents.length === 0 ? (
              <p className="text-sm text-slate-400 py-8 text-center font-mono">
                {toDisplayText(dmsState.message, "Belum ada surat atau dokumen dinas yang terkait dengan pegawai ini di THI-Connect.")}
              </p>
            ) : (
              <div className="space-y-3">
                {dmsState.documents.map((doc, idx) => {
                  const title = toDisplayText(doc.title ?? doc.subject ?? doc.perihal ?? doc.judul ?? doc.name, "Dokumen Dinas");
                  const number = toDisplayText(doc.letterNumber ?? doc.nomorSurat ?? doc.nomor_surat ?? doc.number ?? doc.code);
                  const category = toDisplayText(doc.type ?? doc.category ?? doc.jenis ?? doc.classification);
                  const dateStr = formatDmsDate(doc.date ?? doc.letterDate ?? doc.tanggal ?? doc.issuedAt ?? doc.createdAt);
                  const docStatus = toDisplayText(doc.status ?? doc.state);
                  const unitOrSender = toDisplayText(doc.unit ?? doc.sender ?? doc.pengirim ?? doc.department);
                  const rawDocUrl = toDisplayText(doc.url ?? doc.fileUrl ?? doc.downloadUrl ?? doc.documentUrl ?? doc.link).trim();
                  const docUrl =
                    rawDocUrl && rawDocUrl.startsWith("/") && dmsState.dmsBaseUrl
                      ? `${dmsState.dmsBaseUrl.replace(/\/+$/, "")}${rawDocUrl}`
                      : rawDocUrl;
                  return (
                    <div
                      key={toDisplayText(doc.id ?? doc.externalId) || idx}
                      className="p-4 rounded-sm border border-slate-200 hover:border-emerald-300 transition-colors flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {number && (
                            <span className="px-2 py-0.5 text-[11px] font-mono bg-slate-100 text-slate-700 rounded-sm border border-slate-200">
                              {number}
                            </span>
                          )}
                          {category && (
                            <span className="px-2 py-0.5 text-[10px] font-mono uppercase bg-emerald-50 text-[#047857] rounded-sm border border-emerald-200">
                              {category}
                            </span>
                          )}
                          {docStatus && (
                            <span className="px-2 py-0.5 text-[10px] font-mono uppercase bg-slate-100 text-slate-600 rounded-sm">
                              {docStatus}
                            </span>
                          )}
                        </div>
                        <p className="font-medium text-slate-900">{title}</p>
                        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 font-mono">
                          {dateStr && <span>Tanggal: {dateStr}</span>}
                          {unitOrSender && <span>Asal/Unit: {unitOrSender}</span>}
                        </div>
                      </div>
                      {docUrl && (
                        <a
                          href={docUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-xs font-medium bg-emerald-50 text-[#047857] hover:bg-emerald-100 border border-emerald-200 whitespace-nowrap"
                        >
                          Buka Dokumen <ArrowRight size={13} weight="bold" />
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>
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
