import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useSettings, logoUrl } from "@/context/SettingsContext";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ArrowLeft, Printer, PencilSimple, Buildings, EnvelopeSimple, CheckCircle, WarningCircle, ArrowCounterClockwise } from "@phosphor-icons/react";
import { toast } from "sonner";
import AuditTimeline from "@/components/AuditTimeline";

const BULAN = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];
const rupiah = (n) => new Intl.NumberFormat("id-ID").format(Math.round(n || 0));

function LineRow({ label, value, danger }) {
  return (
    <div className="flex justify-between py-2 border-b border-slate-100 text-sm">
      <span className="text-slate-600">{label}</span>
      <span className={`font-mono tabular ${danger ? "text-[#DC2626]" : "text-slate-900"}`}>
        {danger && "− "}Rp {rupiah(value)}
      </span>
    </div>
  );
}

function TotalRow({ label, value, danger }) {
  return (
    <div className="flex justify-between py-3 mt-2 border-t border-slate-900 text-sm">
      <span className="font-semibold">{label}</span>
      <span className={`font-mono tabular font-bold text-base ${danger ? "text-[#DC2626]" : "text-slate-900"}`}>
        {danger && "− "}Rp {rupiah(value)}
      </span>
    </div>
  );
}

export default function GajiDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { settings } = useSettings();
  const [g, setG] = useState(null);
  const isFinance = ["keuangan", "kabid_sdm"].includes(user?.role);
  const canApprove = ["kabid_keuangan", "kabid_sdm"].includes(user?.role);

  const load = async () => {
    const { data } = await api.get(`/gaji/${id}`);
    setG(data);
  };

  useEffect(() => {
    (async () => {
      const { data } = await api.get(`/gaji/${id}`);
      setG(data);
    })();
  }, [id]);

  const sendEmail = async () => {
    try {
      const { data } = await api.post(`/gaji/${id}/send-email`);
      toast.success(`Email slip dikirim ke ${data.to}`);
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal mengirim email");
    }
  };

  const approve = async () => {
    try {
      await api.post(`/gaji/${id}/approve`);
      toast.success("Slip disetujui. Email otomatis dikirim ke pegawai.");
      load();
    } catch (e) { toast.error(e.response?.data?.detail || "Gagal approve"); }
  };
  const unapprove = async () => {
    try {
      await api.post(`/gaji/${id}/unapprove`);
      toast.info("Approval dibatalkan, slip kembali ke draft.");
      load();
    } catch (e) { toast.error(e.response?.data?.detail || "Gagal"); }
  };

  if (!g) return <div className="p-10 font-mono text-sm text-slate-500">Memuat...</div>;

  const pendapatan_lain = g.pendapatan_lain || [];
  const potongan = g.potongan || [];

  return (
    <div className="p-8 lg:p-12 max-w-[900px] print-page">
      <div className="flex items-center justify-between mb-8 no-print gap-3 flex-wrap">
        <Button variant="ghost" onClick={() => navigate(-1)} className="rounded-sm -ml-3">
          <ArrowLeft size={16} weight="bold" className="mr-2" /> Kembali
        </Button>
        <div className="flex items-center gap-2">
          <Button data-testid="print-slip-btn" variant="outline" onClick={() => window.print()} className="rounded-sm border-slate-200">
            <Printer size={16} weight="bold" className="mr-2" /> Cetak Slip
          </Button>
          {canApprove && g.status !== "approved" && (
            <Button data-testid="approve-btn" onClick={approve} className="rounded-sm bg-[#16A34A] hover:bg-[#15803d]">
              <CheckCircle size={16} weight="bold" className="mr-2" /> Setujui
            </Button>
          )}
          {canApprove && g.status === "approved" && (
            <Button variant="outline" onClick={unapprove} className="rounded-sm border-[#D97706] text-[#D97706] hover:bg-amber-50">
              <ArrowCounterClockwise size={16} weight="bold" className="mr-2" /> Batalkan Approval
            </Button>
          )}
          {isFinance && g.status === "approved" && (
            <Button data-testid="send-email-btn" variant="outline" onClick={sendEmail} className="rounded-sm border-slate-200">
              <EnvelopeSimple size={16} weight="bold" className="mr-2" /> Kirim Ulang Email
            </Button>
          )}
          <Button variant="outline" onClick={() => window.open(`${window.location.origin.replace(':3000','')}/api/gaji/${id}/pdf?auth=${document.cookie.split('session_token=')[1]?.split(';')[0] || ''}`, "_blank")} className="rounded-sm border-slate-200" data-testid="download-pdf-btn">
            <Printer size={16} weight="bold" className="mr-2" /> Download PDF
          </Button>
          {isFinance && g.status !== "approved" && (
            <Button onClick={() => navigate(`/gaji/${id}/edit`)} className="rounded-sm bg-[#047857] hover:bg-[#065F46]">
              <PencilSimple size={16} weight="bold" className="mr-2" /> Edit
            </Button>
          )}
        </div>
      </div>

      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-10">
        {/* Header */}
        <div className="flex items-start justify-between border-b-2 border-[#047857] pb-6 mb-8">
          <div className="flex items-center gap-3">
            {settings.logo_path ? (
              <img src={logoUrl(settings.logo_path)} alt="logo" className="h-12 w-12 rounded-sm object-contain bg-white border border-[#E4E4E7]" />
            ) : (
              <div className="h-10 w-10 bg-[#047857] rounded-sm text-white flex items-center justify-center">
                <Buildings size={20} weight="bold" />
              </div>
            )}
            <div>
              <p className="font-display text-xl font-bold">{settings.institution_name || "HRMS Institusi"}</p>
              <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">{settings.institution_subtitle || "Sistem Manajemen Pegawai"}</p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">
              {g.jenis === "thr" ? `Slip THR${g.judul_khusus ? ` — ${g.judul_khusus}` : ""}` : g.jenis === "bonus" ? `Slip Bonus${g.judul_khusus ? ` — ${g.judul_khusus}` : ""}` : "Slip Gaji"}
            </p>
            <p className="font-display text-2xl font-black tracking-tight">{BULAN[g.bulan - 1]} {g.tahun}</p>
            {g.periode_awal && g.periode_akhir && (
              <p className="text-[10px] font-mono text-slate-500 mt-0.5">Periode: {g.periode_awal} s/d {g.periode_akhir}</p>
            )}
            <p className="text-[10px] font-mono text-slate-400 mt-1">#{g.id.slice(0, 8).toUpperCase()}</p>
            <div className={`inline-flex items-center gap-1 mt-2 px-2 py-1 rounded-sm text-[10px] font-mono uppercase tracking-wider ${
              g.status === "approved" ? "bg-green-50 text-[#16A34A] border border-[#16A34A]" : "bg-amber-50 text-[#D97706] border border-[#D97706]"
            }`} data-testid="status-badge">
              {g.status === "approved" ? <><CheckCircle size={11} weight="bold" /> Disetujui</> : <><WarningCircle size={11} weight="bold" /> Menunggu Approval</>}
            </div>
          </div>
        </div>

        {/* Employee Info */}
        <div className="grid grid-cols-2 gap-6 mb-8 pb-6 border-b border-slate-200">
          <div>
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Nama Pegawai</p>
            <p className="font-display text-lg font-bold" data-testid="slip-name">{g.pegawai?.nama}</p>
          </div>
          <div>
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">NIP</p>
            <p className="font-mono">{g.pegawai?.nip}</p>
          </div>
          <div>
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Jabatan</p>
            <p className="text-sm">{g.pegawai?.jabatan}</p>
          </div>
          <div>
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Unit</p>
            <p className="text-sm">{g.pegawai?.unit}</p>
          </div>
        </div>

        {/* Breakdown */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mb-6">
          <div>
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-[#047857] mb-3 pb-2 border-b border-[#047857]">Pendapatan</p>
            <LineRow label={g.label_pokok === "Tunjangan Tatap Muka" ? `Tunjangan Tatap Muka (${g.jam_mengajar || 0} jam × Rp ${rupiah(g.tarif_jam)})` : (g.label_pokok || "Gaji Pokok")} value={g.gaji_pokok} />
            {(g.tunjangan_jabatan || 0) > 0 && <LineRow label="Tunjangan Jabatan" value={g.tunjangan_jabatan} />}
            {(g.tunjangan_kesehatan || 0) > 0 && <LineRow label="Tunjangan Kesehatan" value={g.tunjangan_kesehatan} />}
            {(g.tunjangan_keluarga || 0) > 0 && <LineRow label="Tunjangan Keluarga" value={g.tunjangan_keluarga} />}
            {(g.tkj || 0) > 0 && <LineRow label="TKJ (Tunjangan Kelebihan Jabatan)" value={g.tkj} />}
            {(g.tunjangan_jabatan || 0) === 0 && (g.tunjangan_kesehatan || 0) === 0 && (g.tunjangan_keluarga || 0) === 0 && (g.tkj || 0) === 0 && (g.tunjangan_tetap || 0) > 0 && (
              <LineRow label="Tunjangan Tetap" value={g.tunjangan_tetap} />
            )}
            {pendapatan_lain.map((k, i) => (
              <LineRow key={i} label={k.nama} value={k.jumlah} />
            ))}
            {pendapatan_lain.length === 0 && (g.tunjangan_tetap || 0) === 0 && (g.tunjangan_jabatan || 0) === 0 && (g.tunjangan_kesehatan || 0) === 0 && (g.tunjangan_keluarga || 0) === 0 && (g.tkj || 0) === 0 && (
              <p className="text-xs text-slate-400 py-2 font-mono">Tidak ada tambahan</p>
            )}
            <TotalRow label="Total Pendapatan" value={g.total_pendapatan} />
          </div>
          <div>
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-[#DC2626] mb-3 pb-2 border-b border-[#DC2626]">Potongan</p>
            {potongan.length === 0 ? (
              <p className="text-xs text-slate-400 py-2 font-mono">Tidak ada potongan</p>
            ) : (
              potongan.map((k, i) => <LineRow key={i} label={k.nama} value={k.jumlah} danger />)
            )}
            <TotalRow label="Total Potongan" value={g.total_potongan} danger />
          </div>
        </div>

        {/* Net Salary */}
        <div className="mt-8 p-6 bg-[#047857] text-white rounded-sm">
          <p className="text-[10px] font-mono tracking-[0.3em] uppercase opacity-70 mb-1">
            {g.jenis === "thr" ? "Total THR Diterima" : g.jenis === "bonus" ? "Total Bonus Diterima" : "Gaji Bersih Diterima"}
          </p>
          <p className="font-display text-4xl font-black tabular" data-testid="slip-gaji-bersih">Rp {rupiah(g.gaji_bersih)}</p>
        </div>

        {g.catatan && (
          <div className="mt-6 pt-6 border-t border-slate-200">
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Catatan</p>
            <p className="text-sm text-slate-700">{g.catatan}</p>
          </div>
        )}

        {(settings.qris_path || g.approver) && (
          <div className="mt-8 pt-6 border-t border-slate-200 flex items-end justify-between gap-6" data-testid="slip-qris">
            {g.approver ? (
              <div className="text-sm" data-testid="slip-signature">
                <p className="text-slate-500 mb-12">Disetujui oleh,</p>
                <p className="font-bold text-slate-900 border-t border-slate-400 pt-1 inline-block min-w-[160px]">{g.approver.nama}</p>
                <p className="text-xs text-slate-500 mt-0.5">{g.approver.jabatan}</p>
              </div>
            ) : <div />}
            {settings.qris_path && (
              <div className="flex items-center gap-3">
                <div className="text-right">
                  <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Pengesahan</p>
                  <p className="text-xs text-slate-600">Scan QR Code untuk verifikasi slip</p>
                </div>
                <img src={logoUrl(settings.qris_path)} alt="QR Code pengesahan" className="h-28 w-28 rounded-sm border border-[#E4E4E7] object-contain bg-white" />
              </div>
            )}
          </div>
        )}

        <div className="mt-10 text-[10px] font-mono text-slate-400 text-center">
          Slip gaji ini digenerate secara otomatis oleh sistem {settings.institution_name || "HRMS Institusi"}
        </div>
      </Card>

      <AuditTimeline gajiId={id} />
    </div>
  );
}
