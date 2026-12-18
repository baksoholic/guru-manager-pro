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
    <div className="flex justify-between py-2 print:py-1 border-b border-slate-100 text-sm print:text-xs gap-2">
      <span className="text-slate-600">{label}</span>
      <span className={`font-mono tabular whitespace-nowrap ${danger ? "text-[#DC2626]" : "text-slate-900"}`}>
        {danger && "− "}Rp {rupiah(value)}
      </span>
    </div>
  );
}

function TotalRow({ label, value, danger }) {
  return (
    <div className="flex justify-between py-3 print:py-1.5 mt-2 print:mt-1 border-t border-slate-900 text-sm print:text-xs">
      <span className="font-semibold">{label}</span>
      <span className={`font-mono tabular font-bold text-base print:text-sm whitespace-nowrap ${danger ? "text-[#DC2626]" : "text-slate-900"}`}>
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
  const canApprove = user?.role === "kabid_sdm";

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

      <Card className="slip-print-card rounded-sm border border-[#E4E4E7] shadow-none bg-white p-10 print:p-0">
        {/* Header */}
        <div className="flex items-start justify-between border-b-2 border-[#047857] pb-6 mb-8 print:pb-3 print:mb-4">
          <div className="flex items-center gap-3">
            {settings.logo_path ? (
              <img src={logoUrl(settings.logo_path)} alt="logo" className="h-12 w-12 print:h-10 print:w-10 rounded-sm object-contain bg-white border border-[#E4E4E7]" />
            ) : (
              <div className="h-10 w-10 print:h-9 print:w-9 bg-[#047857] rounded-sm text-white flex items-center justify-center">
                <Buildings size={20} weight="bold" />
              </div>
            )}
            <div>
              <p className="font-display text-xl print:text-lg font-bold">{settings.institution_name || "HRMS Institusi"}</p>
              <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">{settings.institution_subtitle || "Sistem Manajemen Pegawai"}</p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">
              {g.jenis === "thr" ? `Slip THR${g.judul_khusus ? ` — ${g.judul_khusus}` : ""}` : g.jenis === "bonus" ? `Slip Bonus${g.judul_khusus ? ` — ${g.judul_khusus}` : ""}` : "Slip Gaji"}
            </p>
            <p className="font-display text-2xl print:text-xl font-black tracking-tight">{BULAN[g.bulan - 1]} {g.tahun}</p>
            {g.periode_awal && g.periode_akhir && (
              <p className="text-[10px] font-mono text-slate-500 mt-0.5">Periode: {g.periode_awal} s/d {g.periode_akhir}</p>
            )}
            <p className="text-[10px] font-mono text-slate-400 mt-1 print:mt-0.5">#{g.id.slice(0, 8).toUpperCase()}</p>
            <div className={`inline-flex items-center gap-1 mt-2 print:mt-1 px-2 py-1 print:py-0.5 rounded-sm text-[10px] font-mono uppercase tracking-wider ${
              g.status === "approved" ? "bg-green-50 text-[#16A34A] border border-[#16A34A]" : "bg-amber-50 text-[#D97706] border border-[#D97706]"
            }`} data-testid="status-badge">
              {g.status === "approved" ? <><CheckCircle size={11} weight="bold" /> Disetujui</> : <><WarningCircle size={11} weight="bold" /> Menunggu Approval</>}
            </div>
          </div>
        </div>

        {/* Employee Info */}
        <div className="grid grid-cols-2 gap-6 print:gap-2.5 mb-8 print:mb-4 pb-6 print:pb-3 border-b border-slate-200">
          <div>
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1 print:mb-0.5">Nama Pegawai</p>
            <p className="font-display text-lg print:text-sm font-bold" data-testid="slip-name">{g.pegawai?.nama}</p>
          </div>
          <div>
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1 print:mb-0.5">NIP</p>
            <p className="font-mono print:text-xs">{g.pegawai?.nip}</p>
          </div>
          <div>
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1 print:mb-0.5">Jabatan</p>
            <p className="text-sm print:text-xs">{g.pegawai?.jabatan}</p>
          </div>
          <div>
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1 print:mb-0.5">Unit</p>
            <p className="text-sm print:text-xs">{g.pegawai?.unit}</p>
          </div>
        </div>

        {/* Breakdown */}
        <div className="grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-8 print:gap-5 mb-6 print:mb-3">
          <div>
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-[#047857] mb-3 print:mb-1.5 pb-2 print:pb-1 border-b border-[#047857]">Pendapatan</p>
            {!(g.label_pokok === "Freelance" && (g.gaji_pokok || 0) === 0) && (
              <LineRow
                label={
                  g.label_pokok === "Tunjangan Tatap Muka"
                    ? (Array.isArray(g.rincian_mengajar) && g.rincian_mengajar.length > 0
                        ? `Tunjangan Tatap Muka (Total ${g.jam_mengajar || 0} jam · ${g.rincian_mengajar.length} unit)`
                        : `Tunjangan Tatap Muka (${g.jam_mengajar || 0} jam × Rp ${rupiah(g.tarif_jam)})`)
                    : (g.label_pokok || "Gaji/Tunjangan Pokok")
                }
                value={g.gaji_pokok}
              />
            )}
            {Array.isArray(g.rincian_mengajar) && g.rincian_mengajar.map((rm, idx) => (
              <div key={`rm-${idx}`} className="flex justify-between py-1 pl-4 text-xs text-slate-600 border-b border-slate-100">
                <span>• {rm.unit} ({rm.jam_mengajar} jam × Rp {rupiah(rm.tarif_jam)})</span>
                <span className="font-mono tabular">Rp {rupiah(rm.jumlah)}</span>
              </div>
            ))}
            {(g.tunjangan_jabatan || 0) > 0 && <LineRow label="Tunjangan Jabatan" value={g.tunjangan_jabatan} />}
            {(g.tunjangan_kesehatan || 0) > 0 && <LineRow label="Tunjangan Kesehatan" value={g.tunjangan_kesehatan} />}
            {(g.tunjangan_keluarga || 0) > 0 && <LineRow label="Tunjangan Keluarga" value={g.tunjangan_keluarga} />}
            {(g.tkj || 0) > 0 && <LineRow label="TKJ (Tunjangan Kelebihan Jam)" value={g.tkj} />}
            {(g.tky || 0) > 0 && <LineRow label="TKY (Tunjangan Kebijakan Yayasan)" value={g.tky} />}
            {(g.tunjangan_jabatan || 0) === 0 && (g.tunjangan_kesehatan || 0) === 0 && (g.tunjangan_keluarga || 0) === 0 && (g.tkj || 0) === 0 && (g.tky || 0) === 0 && (g.tunjangan_tetap || 0) > 0 && (
              <LineRow label="Tunjangan Tetap" value={g.tunjangan_tetap} />
            )}
            {pendapatan_lain.map((k, i) => (
              <div key={i}>
                <LineRow label={k.qty && k.tarif ? `${k.nama} (${k.qty} × Rp ${rupiah(k.tarif)})` : k.nama} value={k.jumlah} />
                {(k.nama || "").startsWith("Tunjangan Transport (") && Array.isArray(g.rincian_mengajar) && g.rincian_mengajar.some(rm => (rm.hari_hadir || 0) > 0) && (
                  g.rincian_mengajar.filter(rm => (rm.hari_hadir || 0) > 0).map((rm, rIdx) => {
                    const trU = rm.transport_harian || g.transport_harian || 0;
                    return (
                      <div key={`rm-tr-${rIdx}`} className="flex justify-between py-1 pl-4 text-xs text-slate-600 border-b border-slate-100">
                        <span>• {rm.unit} ({rm.hari_hadir} hari × Rp {rupiah(trU)})</span>
                        <span className="font-mono tabular">Rp {rupiah(rm.jumlah_transport)}</span>
                      </div>
                    );
                  })
                )}
              </div>
            ))}
            {pendapatan_lain.length === 0 && (g.tunjangan_tetap || 0) === 0 && (g.tunjangan_jabatan || 0) === 0 && (g.tunjangan_kesehatan || 0) === 0 && (g.tunjangan_keluarga || 0) === 0 && (g.tkj || 0) === 0 && (g.tky || 0) === 0 && (
              <p className="text-xs text-slate-400 py-2 font-mono">Tidak ada tambahan</p>
            )}
            <TotalRow label="Total Pendapatan" value={g.total_pendapatan} />
          </div>
          <div>
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-[#DC2626] mb-3 print:mb-1.5 pb-2 print:pb-1 border-b border-[#DC2626]">Potongan</p>
            {potongan.length === 0 ? (
              <p className="text-xs text-slate-400 py-2 font-mono">Tidak ada potongan</p>
            ) : (
              potongan.map((k, i) => <LineRow key={i} label={k.nama} value={k.jumlah} danger />)
            )}
            <TotalRow label="Total Potongan" value={g.total_potongan} danger />
          </div>
        </div>

        {/* Net Salary */}
        <div className="mt-8 print:mt-3 p-6 print:p-3.5 bg-[#047857] text-white rounded-sm">
          <p className="text-[10px] font-mono tracking-[0.3em] uppercase opacity-70 mb-1 print:mb-0.5">
            {g.jenis === "thr" ? "Total THR Diterima" : g.jenis === "bonus" ? "Total Bonus Diterima" : "Gaji Bersih Diterima"}
          </p>
          <p className="font-display text-4xl print:text-2xl font-black tabular" data-testid="slip-gaji-bersih">Rp {rupiah(g.gaji_bersih)}</p>
        </div>

        {g.catatan && (
          <div className="mt-6 print:mt-3 pt-6 print:pt-2.5 border-t border-slate-200">
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Catatan</p>
            <p className="text-sm print:text-xs text-slate-700">{g.catatan}</p>
          </div>
        )}

        {(settings.qris_path || g.approver) && (
          <div className="mt-8 print:mt-4 pt-6 print:pt-3 border-t border-slate-200 flex items-end justify-between gap-6" data-testid="slip-qris">
            {g.approver ? (
              <div className="text-sm print:text-xs" data-testid="slip-signature">
                <p className="text-slate-500 mb-12 print:mb-8">Disetujui &amp; disahkan oleh,</p>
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
                <img src={logoUrl(settings.qris_path)} alt="QR Code pengesahan" className="h-28 w-28 print:h-20 print:w-20 rounded-sm border border-[#E4E4E7] object-contain bg-white" />
              </div>
            )}
          </div>
        )}

        <div className="mt-10 print:mt-4 text-[10px] font-mono text-slate-400 text-center">
          Slip gaji ini digenerate secara otomatis oleh sistem {settings.institution_name || "HRMS Institusi"}
        </div>
      </Card>

      <AuditTimeline gajiId={id} />
    </div>
  );
}
