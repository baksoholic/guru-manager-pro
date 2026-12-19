import { useEffect, useRef, useState } from "react";
import { api, BACKEND_URL } from "@/lib/api";
import { useSettings } from "@/context/SettingsContext";
import { useAuth } from "@/context/AuthContext";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { UploadSimple, Trash, Fingerprint, PencilSimple, FloppyDisk, X, Plus, DownloadSimple, ArrowsClockwise, CloudCheck, MapPin, WarningCircle } from "@phosphor-icons/react";
import { toast } from "sonner";
import KehadiranBulananCard from "@/components/KehadiranBulananCard";

const err = (e, d) => toast.error(e.response?.data?.detail || d);

function RekapTerlambatCard({ bulan }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    let on = true;
    api.get("/reports/lateness-monthly", { params: { bulan } })
      .then(r => { if (on) setData(r.data); })
      .catch(() => { if (on) setData(null); });
    return () => { on = false; };
  }, [bulan]);
  if (!data) return null;
  return (
    <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 mb-6" data-testid="rekap-terlambat-card">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">Rekap Terlambat Bulanan per Unit — {bulan}</p>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="rounded-sm text-[10px] font-mono border-[#DC2626] text-[#DC2626]">{data.total_terlambat} keterlambatan</Badge>
          <Button variant="outline" size="sm" data-testid="export-terlambat-btn" onClick={() => window.open(`${BACKEND_URL}/api/reports/lateness-monthly/export?bulan=${bulan}`, "_blank")} className="rounded-sm h-8 text-xs"><DownloadSimple size={13} weight="bold" className="mr-1.5" />Excel</Button>
        </div>
      </div>
      {data.per_unit.length === 0 ? (
        <p className="text-slate-400 font-mono text-xs py-4 text-center">Belum ada data presensi di bulan ini.</p>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div>
            <p className="text-xs font-semibold text-slate-700 mb-2">Ranking Unit</p>
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50/80">
                  <TableHead className="w-8">#</TableHead><TableHead>Unit</TableHead>
                  <TableHead className="text-right">Terlambat</TableHead><TableHead className="text-right">% Telat</TableHead><TableHead className="text-right">Menit</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.per_unit.map((u, i) => (
                  <TableRow key={u.unit} data-testid={`rekap-unit-${i}`}>
                    <TableCell className="font-mono text-xs text-slate-400">{i + 1}</TableCell>
                    <TableCell className="font-medium">{u.unit}</TableCell>
                    <TableCell className="text-right font-mono">{u.terlambat}</TableCell>
                    <TableCell className="text-right font-mono text-[#D97706]">{u.persen_terlambat}%</TableCell>
                    <TableCell className="text-right font-mono text-slate-500">{u.menit_terlambat}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div>
            <p className="text-xs font-semibold text-slate-700 mb-2">Pegawai Paling Sering Terlambat</p>
            {data.per_pegawai.length === 0 ? (
              <p className="text-slate-400 font-mono text-xs py-4">Tidak ada keterlambatan bulan ini. 🎉</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="bg-slate-50/80">
                    <TableHead className="w-8">#</TableHead><TableHead>Nama</TableHead><TableHead>Unit</TableHead>
                    <TableHead className="text-right">Terlambat</TableHead><TableHead className="text-right">Menit</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.per_pegawai.map((e, i) => (
                    <TableRow key={e.pegawai_id} data-testid={`rekap-pegawai-${i}`}>
                      <TableCell className="font-mono text-xs text-slate-400">{i + 1}</TableCell>
                      <TableCell className="font-medium">{e.nama}</TableCell>
                      <TableCell className="text-sm text-slate-600">{e.unit}</TableCell>
                      <TableCell className="text-right font-mono text-[#DC2626]">{e.terlambat}</TableCell>
                      <TableCell className="text-right font-mono text-slate-500">{e.menit_terlambat}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

function Time24Input({ value, onChange, disabled, testid, placeholder = "07:30" }) {
  const handleChange = (e) => {
    let raw = e.target.value.replace(/[^\d:]/g, "");
    if (/^\d{4}$/.test(raw)) {
      raw = `${raw.slice(0, 2)}:${raw.slice(2, 4)}`;
    }
    onChange(raw.slice(0, 5));
  };

  const handleBlur = () => {
    const s = String(value || "").trim();
    if (!s) return;
    let h = "";
    let m = "";
    const colon = /^(\d{1,2}):(\d{1,2})$/.exec(s);
    const digits = s.replace(/\D/g, "");
    if (colon) {
      h = colon[1];
      m = colon[2];
    } else if (digits.length === 3) {
      h = digits.slice(0, 1);
      m = digits.slice(1, 3);
    } else if (digits.length === 4) {
      h = digits.slice(0, 2);
      m = digits.slice(2, 4);
    } else {
      return;
    }
    const hn = parseInt(h, 10);
    const mn = parseInt(m, 10);
    if (hn >= 0 && hn <= 23 && mn >= 0 && mn <= 59) {
      onChange(`${String(hn).padStart(2, "0")}:${String(mn).padStart(2, "0")}`);
    }
  };

  return (
    <Input
      type="text"
      inputMode="numeric"
      maxLength={5}
      data-testid={testid}
      value={value || ""}
      onChange={handleChange}
      onBlur={handleBlur}
      disabled={disabled}
      placeholder={placeholder}
      className="rounded-sm h-9 font-mono text-center"
    />
  );
}

function JamMasukCard() {
  const { refresh: refreshSettings } = useSettings();
  const [jabatans, setJabatans] = useState([]);
  const [aturan, setAturan] = useState({});
  const [sabtuRule, setSabtuRule] = useState({ enabled: true, jam_masuk: "07:30", libur_tanggal: [] });
  const [newSabtuDate, setNewSabtuDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const normalizeKey = (k) => String(k || "").trim();

  const mergeAturanData = (jm = {}, atr = {}) => {
    const merged = {};
    Object.entries(atr || {}).forEach(([k, v]) => {
      const nk = normalizeKey(k);
      if (nk && v && typeof v === "object") merged[nk] = { ...v };
    });
    Object.entries(jm || {}).forEach(([k, v]) => {
      const nk = normalizeKey(k);
      if (!nk || !v) return;
      if (!merged[nk]) merged[nk] = { jam_masuk: v };
      else if (!merged[nk].jam_masuk) merged[nk] = { ...merged[nk], jam_masuk: v };
    });
    return merged;
  };

  const loadAturan = async () => {
    setLoading(true);
    try {
      const [j, a] = await Promise.all([
        api.get("/master/jabatans", { params: { _t: Date.now() } }),
        api.get("/presensi-aturan", { params: { _t: Date.now() } }),
      ]);
      setJabatans(j.data || []);
      setAturan(mergeAturanData(a.data?.jam_masuk_jabatan, a.data?.aturan_presensi_jabatan));
      if (a.data?.sabtu_rule) {
        setSabtuRule({
          enabled: a.data.sabtu_rule.enabled !== false,
          jam_masuk: a.data.sabtu_rule.jam_masuk || "07:30",
          libur_tanggal: Array.isArray(a.data.sabtu_rule.libur_tanggal) ? a.data.sabtu_rule.libur_tanggal : [],
        });
      }
    } catch (e) {
      err(e, "Gagal memuat aturan jam masuk");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAturan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const getRule = (jab) => {
    const nk = normalizeKey(jab);
    if (aturan[nk]) return aturan[nk];
    const found = Object.entries(aturan).find(([k]) => normalizeKey(k).toLowerCase() === nk.toLowerCase());
    return found ? found[1] : {};
  };

  const setField = (jab, field, val) => {
    const nk = normalizeKey(jab);
    setAturan((prev) => ({
      ...prev,
      [nk]: { ...(prev[nk] || {}), [field]: val },
    }));
  };

  const normalizeTimeStr = (raw) => {
    const s = String(raw || "").trim();
    if (!s) return "";
    const colon = /^(\d{1,2}):(\d{1,2})/.exec(s);
    const digits = s.replace(/\D/g, "");
    let h = -1;
    let m = -1;
    if (colon) {
      h = parseInt(colon[1], 10);
      m = parseInt(colon[2], 10);
    } else if (digits.length === 3) {
      h = parseInt(digits.slice(0, 1), 10);
      m = parseInt(digits.slice(1, 3), 10);
    } else if (digits.length === 4) {
      h = parseInt(digits.slice(0, 2), 10);
      m = parseInt(digits.slice(2, 4), 10);
    }
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    }
    return null;
  };

  const save = async () => {
    const jamMasukMap = {};
    const cleanedAturan = {};
    for (const [k, v] of Object.entries(aturan)) {
      const nk = normalizeKey(k);
      if (!nk || !v || typeof v !== "object") continue;
      const row = {};
      for (const [fld, lbl] of [["jam_masuk", "Jam Masuk"], ["batas_cutoff", "Batas Cutoff"], ["jam_pulang", "Jam Pulang"]]) {
        if (v[fld]) {
          const norm = normalizeTimeStr(v[fld]);
          if (norm === null) {
            toast.error(`Format ${lbl} pada "${nk === "__default__" ? "Default Umum" : nk}" harus HH:MM 24 jam (mis. 07:30)`);
            return;
          }
          if (norm) row[fld] = norm;
        }
      }
      if (Object.keys(row).length > 0) {
        cleanedAturan[nk] = row;
        if (nk !== "__default__" && row.jam_masuk) jamMasukMap[nk] = row.jam_masuk;
      }
    }
    setSaving(true);
    try {
      const { data } = await api.put("/presensi-aturan", {
        jam_masuk_jabatan: jamMasukMap,
        aturan_presensi_jabatan: cleanedAturan,
        sabtu_rule: { ...sabtuRule, libur_pekan: [] },
      });
      setAturan(mergeAturanData(data?.jam_masuk_jabatan, data?.aturan_presensi_jabatan));
      if (data?.sabtu_rule) {
        setSabtuRule({
          enabled: data.sabtu_rule.enabled !== false,
          jam_masuk: data.sabtu_rule.jam_masuk || "07:30",
          libur_tanggal: Array.isArray(data.sabtu_rule.libur_tanggal) ? data.sabtu_rule.libur_tanggal : [],
        });
      }
      refreshSettings?.();
      toast.success("Aturan jam masuk, batas tengah hari & jam pulang per jabatan tersimpan");
    } catch (e) {
      err(e, "Gagal menyimpan");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 mb-6" data-testid="jam-masuk-card">
      <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Aturan Jam Masuk, Batas Cutoff & Jam Pulang per Jabatan (Format 24 Jam HH:MM)</p>
      <p className="text-xs text-slate-500 mb-2">
        Ketik dalam format 24 jam (contoh: <span className="font-mono">07:30</span>, <span className="font-mono">12:00</span>, <span className="font-mono">15:30</span>). Scan presensi yang melewati <strong>Batas Cutoff</strong> otomatis dikenali sebagai <strong>Presensi Pulang</strong>.
      </p>
      <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-sm px-3 py-1.5 mb-4">
        <strong>Security / Satpam (2 Shift Otomatis):</strong> Jabatan Security/Satpam otomatis diproses dengan <strong>Shift 1 (06:30–19:00)</strong> dan <strong>Shift 2 (19:00–07:00 lintas hari)</strong>, sehingga scan pulang pagi pukul ~07:00 otomatis dipasangkan ke shift malam hari sebelumnya.
      </p>
      <div className="overflow-x-auto border border-slate-100 rounded-sm">
        <Table>
          <TableHeader>
            <TableRow className="bg-slate-50/70">
              <TableHead className="text-xs">Jabatan / Aturan</TableHead>
              <TableHead className="text-xs w-36 text-center">Jam Masuk</TableHead>
              <TableHead className="text-xs w-40 text-center">Batas Cutoff (→ Pulang)</TableHead>
              <TableHead className="text-xs w-36 text-center">Jam Pulang</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell className="font-medium text-xs text-[#047857]">Default Umum (Fallback)</TableCell>
              <TableCell><Time24Input value={getRule("__default__").jam_masuk || ""} onChange={val => setField("__default__", "jam_masuk", val)} disabled={loading} placeholder="07:30" /></TableCell>
              <TableCell><Time24Input value={getRule("__default__").batas_cutoff || ""} onChange={val => setField("__default__", "batas_cutoff", val)} disabled={loading} placeholder="12:00" /></TableCell>
              <TableCell><Time24Input value={getRule("__default__").jam_pulang || ""} onChange={val => setField("__default__", "jam_pulang", val)} disabled={loading} placeholder="15:30" /></TableCell>
            </TableRow>
            {jabatans.map(j => {
              const rule = getRule(j.nama);
              return (
                <TableRow key={j.id}>
                  <TableCell className="font-medium text-xs">{j.nama}</TableCell>
                  <TableCell><Time24Input testid={`jam-masuk-${j.nama}`} value={rule.jam_masuk || ""} onChange={val => setField(j.nama, "jam_masuk", val)} disabled={loading} placeholder="07:30" /></TableCell>
                  <TableCell><Time24Input testid={`cutoff-${j.nama}`} value={rule.batas_cutoff || ""} onChange={val => setField(j.nama, "batas_cutoff", val)} disabled={loading} placeholder="12:00" /></TableCell>
                  <TableCell><Time24Input testid={`jam-pulang-${j.nama}`} value={rule.jam_pulang || ""} onChange={val => setField(j.nama, "jam_pulang", val)} disabled={loading} placeholder="15:30" /></TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <div className="mt-5 p-4 rounded-sm border border-emerald-200 bg-emerald-50/40 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="font-semibold text-sm text-slate-800">Aturan Khusus Hari Sabtu</h4>
            <p className="text-xs text-slate-500">Sabtu yang dicentang libur tidak dihitung terlambat. Sabtu masuk menggunakan jam masuk khusus (berlaku untuk semua pegawai non-shift).</p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={sabtuRule.enabled}
              onChange={(e) => setSabtuRule(s => ({ ...s, enabled: e.target.checked }))}
              className="rounded-sm accent-emerald-700"
            />
            Aktifkan Aturan Sabtu
          </label>
        </div>
        {sabtuRule.enabled && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-emerald-200/70">
            <div>
              <Label className="text-xs text-slate-600">Jam Masuk Sabtu Aktif</Label>
              <Input
                type="time"
                value={sabtuRule.jam_masuk || "07:30"}
                onChange={(e) => setSabtuRule(s => ({ ...s, jam_masuk: e.target.value }))}
                className="rounded-sm h-9 w-36 font-mono mt-1 bg-white"
              />
            </div>
            <div>
              <Label className="text-xs text-slate-600 block mb-1.5">Tanggal Sabtu Libur (Spesifik)</Label>
              <div className="flex items-center gap-2 mb-2">
                <Input
                  type="date"
                  value={newSabtuDate}
                  onChange={(e) => setNewSabtuDate(e.target.value)}
                  className="rounded-sm h-9 w-44 font-mono bg-white"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (!newSabtuDate) return;
                    const day = new Date(`${newSabtuDate}T00:00:00`).getDay();
                    if (day !== 6) {
                      toast.error("Tanggal yang dipilih bukan hari Sabtu");
                      return;
                    }
                    setSabtuRule(s => {
                      const cur = Array.isArray(s.libur_tanggal) ? s.libur_tanggal : [];
                      if (cur.includes(newSabtuDate)) return s;
                      return { ...s, libur_tanggal: [...cur, newSabtuDate].sort() };
                    });
                    setNewSabtuDate("");
                  }}
                  className="rounded-sm h-9 text-xs bg-white"
                >
                  + Tambah Tanggal
                </Button>
              </div>
              <div className="flex flex-wrap gap-2">
                {(sabtuRule.libur_tanggal || []).length === 0 ? (
                  <span className="text-xs text-slate-400 font-mono">Belum ada tanggal Sabtu libur. Semua Sabtu memakai jam masuk khusus.</span>
                ) : (sabtuRule.libur_tanggal || []).map(tgl => (
                  <span key={tgl} className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-700 bg-white px-2.5 py-1 rounded-sm border border-slate-200">
                    {tgl}
                    <button
                      type="button"
                      onClick={() => setSabtuRule(s => ({ ...s, libur_tanggal: (s.libur_tanggal || []).filter(x => x !== tgl) }))}
                      className="text-slate-400 hover:text-[#DC2626] font-bold leading-none"
                      title="Hapus tanggal"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
      <Button data-testid="jam-masuk-save" onClick={save} disabled={saving || loading} variant="outline" className="rounded-sm h-10 mt-4">
        <FloppyDisk size={14} weight="bold" className="mr-2" />
        {saving ? "Menyimpan..." : "Simpan Aturan Jam"}
      </Button>
    </Card>
  );
}

function FingerspotPushCard({ onSynced, refreshKey }) {
  const [cfg, setCfg] = useState({
    api_key: "",
    enabled: true,
    auto_ack: true,
    sync_interval: 60,
    jam_masuk_default: "07:30",
    device_port: 8010,
    company_id: "",
    company_name: "",
    last_sync_at: "",
    last_sync_status: "",
    last_sync_message: "",
    dev_api_token: "",
    dev_cloud_id: "",
    total_logs: 0,
    gps_logs_count: 0,
    latest_gps_attlog: "",
    unmatched_logs: 0,
    unmatched_pins: [],
  });
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [ackingStuck, setAckingStuck] = useState(false);
  const [pullingDev, setPullingDev] = useState(false);
  const [showDevPanel, setShowDevPanel] = useState(false);
  const [devRange, setDevRange] = useState(() => {
    const today = new Date();
    const weekAgo = new Date(today.getTime() - 7 * 86400000);
    const fmt = (d) => d.toISOString().slice(0, 10);
    return { start: fmt(weekAgo), end: fmt(today) };
  });
  const [diag, setDiag] = useState(null);
  const [reprocessing, setReprocessing] = useState(false);
  const [showLogs, setShowLogs] = useState(false);
  const [logs, setLogs] = useState([]);
  const [logFilter, setLogFilter] = useState("all");
  const [loadingLogs, setLoadingLogs] = useState(false);

  const testDiagnosa = async () => {
    setTesting(true);
    try {
      const { data } = await api.post("/presensi/fingerspot/test-pull");
      setDiag(data);
      await loadConfig();
      toast.info(data.fps_message || "Diagnosa selesai");
    } catch (e) {
      err(e, "Gagal menguji koneksi Push Server Fingerspot.io");
    } finally { setTesting(false); }
  };

  const ackStuckQueue = async (overrideQid) => {
    const qid = overrideQid ?? diag?.quee_id ?? cfg?.last_skipped_quee_id;
    if (qid === null || qid === undefined || String(qid).trim() === "") return;
    setAckingStuck(true);
    try {
      const { data } = await api.post("/presensi/fingerspot/ack-stuck", { quee_id: String(qid) });
      toast.success(data.sync?.message || "Antrean macet di-ACK dan sinkronisasi lanjutan dijalankan");
      setDiag(null);
      await loadConfig();
      if (showLogs) await loadLogs();
      onSynced?.();
    } catch (e) {
      err(e, "Gagal melewati antrean Fingerspot");
    } finally { setAckingStuck(false); }
  };

  const loadConfig = async () => {
    try {
      const { data } = await api.get("/presensi/fingerspot/config");
      setCfg(data);
    } catch { /* ignore */ }
  };

  const loadLogs = async (sourceFilter = logFilter) => {
    setLoadingLogs(true);
    try {
      const { data } = await api.get("/presensi/fingerspot/logs", { params: { limit: 200, source: sourceFilter } });
      setLogs(data || []);
    } catch (e) { err(e, "Gagal memuat log Push Server"); }
    finally { setLoadingLogs(false); }
  };

  useEffect(() => {
    loadConfig();
    if (showLogs) loadLogs(logFilter);
  }, [refreshKey, logFilter]);

  const saveConfig = async () => {
    const hasPush = Boolean(cfg.api_key?.trim());
    const hasDev = Boolean(cfg.dev_api_token?.trim() && cfg.dev_cloud_id?.trim());
    if (!hasPush && !hasDev) return toast.error("API Key Fingerspot.io atau API Token & Cloud ID Developer wajib diisi");
    setSaving(true);
    try {
      const { data } = await api.put("/presensi/fingerspot/config", {
        api_key: (cfg.api_key || "").trim(),
        enabled: cfg.enabled,
        auto_ack: cfg.auto_ack,
        sync_interval: Number(cfg.sync_interval) || 60,
        jam_masuk_default: cfg.jam_masuk_default || "07:30",
        dev_api_token: (cfg.dev_api_token || "").trim(),
        dev_cloud_id: (cfg.dev_cloud_id || "").trim(),
      });
      setCfg(data);
      toast.success(data.company_name ? `Terhubung ke ${data.company_name} (Port ${data.device_port})` : "Konfigurasi Fingerspot tersimpan");
    } catch (e) { err(e, "Gagal menyimpan konfigurasi Fingerspot.io"); }
    finally { setSaving(false); }
  };

  const pullDeveloperAttlog = async () => {
    if (!cfg.dev_api_token?.trim() || !cfg.dev_cloud_id?.trim()) {
      return toast.error("Isi API Token dan Cloud ID dari developer.fingerspot.io terlebih dahulu");
    }
    setPullingDev(true);
    try {
      const { data } = await api.post("/presensi/fingerspot/pull-attlog", {
        dev_api_token: cfg.dev_api_token.trim(),
        dev_cloud_id: cfg.dev_cloud_id.trim(),
        start_date: devRange.start,
        end_date: devRange.end,
      });
      toast.success(`Tarik ${data.saved || 0} log scan (${data.start_date} s/d ${data.end_date}), ${data.processed_days || 0} hari presensi diperbarui`);
      await loadConfig();
      if (showLogs) await loadLogs();
      onSynced?.();
    } catch (e) {
      err(e, "Gagal menarik data dari developer.fingerspot.io");
    } finally { setPullingDev(false); }
  };

  const syncNow = async () => {
    setSyncing(true);
    try {
      const { data } = await api.post("/presensi/fingerspot/sync");
      toast.success(data.message || "Sinkronisasi Fingerspot selesai");
      await loadConfig();
      if (showLogs) await loadLogs();
      onSynced?.();
    } catch (e) {
      await loadConfig();
      err(e, "Gagal menarik data dari Fingerspot.io");
    } finally { setSyncing(false); }
  };

  const reprocessLogs = async () => {
    setReprocessing(true);
    try {
      const { data } = await api.post("/presensi/fingerspot/reprocess");
      toast.success(`Diproses ulang: ${data.processed_days} hari presensi diperbarui`);
      await loadConfig();
      if (showLogs) await loadLogs();
      onSynced?.();
    } catch (e) { err(e, "Gagal memproses ulang log"); }
    finally { setReprocessing(false); }
  };

  const toggleLogs = () => {
    const next = !showLogs;
    setShowLogs(next);
    if (next) loadLogs();
  };

  const connected = Boolean(cfg.api_key && cfg.company_id);

  return (
    <Card className="rounded-sm border border-emerald-200 shadow-none bg-white p-6 mb-6" data-testid="fingerspot-push-card">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <div className="flex items-center gap-2">
            <CloudCheck size={18} weight="bold" className="text-[#047857]" />
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-[#047857] font-semibold">
              Integrasi Langsung Fingerspot.io Push Server (Tanpa Export Excel/CSV)
            </p>
          </div>
          <p className="text-xs text-slate-600 mt-1">
            Tarik data scan mesin absensi & GPS app Fingerspot.io secara otomatis & berkala langsung dari cloud Fingerspot ke HRMS.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {connected ? (
            <Badge variant="outline" className="rounded-sm text-[10px] font-mono border-emerald-300 bg-emerald-50 text-[#047857]">
              ● Terhubung: {cfg.company_name} (Port {cfg.device_port})
            </Badge>
          ) : (
            <Badge variant="outline" className="rounded-sm text-[10px] font-mono border-slate-300 text-slate-500">
              ○ Belum Terhubung
            </Badge>
          )}
          <Badge variant="outline" className="rounded-sm text-[10px] font-mono border-slate-200 text-slate-600">
            {cfg.total_logs || 0} Log Tersimpan
          </Badge>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end mb-4">
        <div className="md:col-span-4">
          <Label className="text-xs mb-1.5 block font-medium">API Key Push Server (fingerspot.io)</Label>
          <Input
            data-testid="fps-api-key"
            value={cfg.api_key || ""}
            onChange={e => setCfg({ ...cfg, api_key: e.target.value })}
            placeholder="Contoh: 5TJWU89Z"
            className="rounded-sm h-10 font-mono uppercase"
          />
        </div>
        <div className="md:col-span-2">
          <Label className="text-xs mb-1.5 block font-medium">Interval Auto-Sync</Label>
          <Select value={String(cfg.sync_interval || 60)} onValueChange={v => setCfg({ ...cfg, sync_interval: Number(v) })}>
            <SelectTrigger className="rounded-sm h-10 font-mono text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="15">Setiap 15 detik</SelectItem>
              <SelectItem value="30">Setiap 30 detik</SelectItem>
              <SelectItem value="60">Setiap 1 menit</SelectItem>
              <SelectItem value="300">Setiap 5 menit</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="md:col-span-2">
          <Label className="text-xs mb-1.5 block font-medium">Batas Masuk Default (24 Jam)</Label>
          <Time24Input
            value={cfg.jam_masuk_default || "07:30"}
            onChange={val => setCfg({ ...cfg, jam_masuk_default: val })}
            placeholder="07:30"
          />
        </div>
        <div className="md:col-span-4 flex flex-wrap gap-2">
          <Button onClick={saveConfig} disabled={saving} variant="outline" className="rounded-sm h-10 border-[#047857] text-[#047857] hover:bg-emerald-50">
            <FloppyDisk size={14} weight="bold" className="mr-1.5" />
            {saving ? "Menguji..." : "Simpan & Uji Koneksi"}
          </Button>
          <Button onClick={syncNow} disabled={syncing || (!cfg.api_key && !(cfg.dev_api_token && cfg.dev_cloud_id))} className="rounded-sm h-10 bg-[#047857] hover:bg-[#065F46] text-white" data-testid="fps-sync-now-btn">
            <ArrowsClockwise size={14} weight="bold" className={`mr-1.5 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "Menarik..." : "Sinkronkan Sekarang"}
          </Button>
          <Button onClick={testDiagnosa} disabled={testing || !cfg.api_key} variant="outline" className="rounded-sm h-10 border-sky-300 text-sky-800 hover:bg-sky-50" data-testid="fps-diag-btn">
            {testing ? "Menguji..." : "Diagnosa Koneksi"}
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-6 text-xs text-slate-700 mb-3 pb-3 border-b border-slate-100">
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(cfg.enabled)}
            onChange={e => setCfg({ ...cfg, enabled: e.target.checked })}
            className="rounded border-slate-300 text-[#047857] focus:ring-[#047857]"
          />
          <span>Aktifkan Sinkronisasi Otomatis di Latar Belakang</span>
        </label>
        <label className="inline-flex items-center gap-2 cursor-pointer" title="Kirim konfirmasi fps_response ke Fingerspot setelah scan disimpan di HRMS">
          <input
            type="checkbox"
            checked={Boolean(cfg.auto_ack)}
            onChange={e => setCfg({ ...cfg, auto_ack: e.target.checked })}
            className="rounded border-slate-300 text-[#047857] focus:ring-[#047857]"
          />
          <span>Auto-Ack Antrean Fingerspot (Hapus dari antrean setelah tersimpan)</span>
        </label>
      </div>

      {cfg.last_sync_at && (
        <p className={`text-xs font-mono mb-2 ${cfg.last_sync_status === "error" ? "text-[#DC2626]" : "text-slate-600"}`}>
          Sinkron terakhir ({new Date(cfg.last_sync_at).toLocaleString("id-ID")}): <strong>{cfg.last_sync_message}</strong>
        </p>
      )}

      {connected && (
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-slate-600 bg-slate-50 border border-slate-200 rounded-sm px-3 py-2">
          <span>Masa Aktif API: <strong className="text-slate-900">{cfg.due_date || "—"}</strong></span>
          <span>·</span>
          <span>Limit Push: <strong className="text-slate-900">{cfg.limit_push_server ?? "—"}</strong></span>
          <span>·</span>
          <span>Limit GPS: <strong className="text-slate-900">{cfg.limit_push_server_gps ?? "—"}</strong></span>
          <span>·</span>
          <span>
            Log GPS masuk:{" "}
            <strong className={(cfg.gps_logs_count || 0) > 0 ? "text-emerald-700" : "text-amber-700"}>
              {cfg.gps_logs_count ?? 0}{cfg.latest_gps_attlog ? ` (terakhir ${cfg.latest_gps_attlog})` : ""}
            </strong>
          </span>
        </div>
      )}

      {diag && (
        <div className="mb-3 p-3 rounded-sm border border-sky-200 bg-sky-50/70 text-xs font-mono space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-sky-900">
                Hasil Diagnosa Server Fingerspot (Port {diag.used_port}):{" "}
                <span className={diag.fps_success ? "text-emerald-700" : "text-amber-700"}>
                  {diag.fps_message || (diag.fps_success ? "OK" : "Gagal / Antrean Kosong")}
                </span>
              </p>
              <p className="text-slate-700 mt-0.5">
                Jumlah di antrean Push Server: <strong>{diag.attlog_count}</strong> · Due Date: <strong>{diag.api_info?.due_date || "—"}</strong> · Limit Push: <strong>{diag.api_info?.limit_push_server ?? "—"}</strong> · Limit GPS: <strong>{diag.api_info?.limit_push_server_gps ?? "—"}</strong>
                {diag.quee_id !== null && diag.quee_id !== undefined && String(diag.quee_id) !== "" ? <> · Queue ID: <strong>{String(diag.quee_id)}</strong></> : null}
              </p>
              {diag.probes?.length > 0 && (
                <p className="text-slate-600 mt-0.5">
                  Probe Port:{" "}
                  {diag.probes.map((pr, idx) => (
                    <span key={pr.port || idx}>
                      {idx > 0 ? " · " : ""}
                      Port {pr.port}: {pr.error ? `error (${pr.error})` : `attlog=${pr.attlog_count}`}
                    </span>
                  ))}
                  {diag.latest_saved_attlog ? <> · Scan terakhir di HRMS: <strong>{diag.latest_saved_attlog}</strong></> : null}
                </p>
              )}
              {diag.raw_payload_keys?.length > 0 && (
                <p className="text-slate-600 mt-0.5">Payload Keys: {diag.raw_payload_keys.join(", ")}</p>
              )}
            </div>
            {diag.quee_id !== null && diag.quee_id !== undefined && String(diag.quee_id) !== "" && diag.attlog_count > 0 && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => ackStuckQueue(diag.quee_id)}
                disabled={ackingStuck}
                className="rounded-sm h-8 border-amber-400 bg-white text-amber-900 hover:bg-amber-100 text-[11px]"
              >
                {ackingStuck ? "Memproses..." : "Lewati & Ack Antrean Ini"}
              </Button>
            )}
          </div>
          {(diag.sample_item !== null && diag.sample_item !== undefined) ? (
            <pre className="p-2 rounded-sm bg-white border border-sky-200 text-[11px] text-slate-700 overflow-x-auto max-h-40">
              {JSON.stringify(diag.sample_item, null, 2)}
            </pre>
          ) : diag.raw_payload ? (
            <pre className="p-2 rounded-sm bg-white border border-sky-200 text-[11px] text-slate-700 overflow-x-auto max-h-40">
              {JSON.stringify(diag.raw_payload, null, 2)}
            </pre>
          ) : null}
        </div>
      )}

      {cfg.last_skipped_sample && (
        <div className="mb-3 p-3 rounded-sm border border-amber-200 bg-amber-50/60 text-xs font-mono space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-amber-900">Sampel data antrean terakhir yang formatnya dilewati:</p>
              <p className="text-[11px] text-amber-800 mt-0.5">
                {cfg.last_skipped_quee_id ? <>Queue ID: <strong>{cfg.last_skipped_quee_id}</strong></> : "Queue ID tidak ditemukan di payload"}
                {cfg.last_skipped_payload_keys ? <> · Keys: {cfg.last_skipped_payload_keys}</> : null}
                {cfg.last_ack_error ? <> · ACK: <span className="text-red-700">{cfg.last_ack_error}</span></> : null}
              </p>
            </div>
            {cfg.last_skipped_quee_id && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => ackStuckQueue(cfg.last_skipped_quee_id)}
                disabled={ackingStuck}
                className="rounded-sm h-8 border-amber-400 bg-white text-amber-900 hover:bg-amber-100 text-[11px]"
              >
                {ackingStuck ? "Memproses..." : "Lewati & Ack Antrean Ini"}
              </Button>
            )}
          </div>
          <pre className="p-2 rounded-sm bg-white border border-amber-200 text-[11px] text-slate-700 overflow-x-auto max-h-32">
            {cfg.last_skipped_sample}
          </pre>
        </div>
      )}

      {diag && diag.attlog_count === 0 && diag.fps_success && (
        <div className="mb-3 p-3 rounded-sm border border-amber-200 bg-amber-50/70 text-xs text-amber-950 space-y-1">
          <p className="font-semibold">Mengapa antrean Push Server kosong (<code className="font-mono">attlog: []</code>) meski ada scan baru setelah 1 Desember?</p>
          <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-amber-900">
            <li>Server Push Fingerspot (<code className="font-mono">fdevice.com:{diag.used_port}</code>) hanya mengirim scan baru saat fitur <strong>Push Server / Auto Push GPS</strong> di dashboard <code className="font-mono">fingerspot.io</code> aktif dan masih dalam kuota (saat ini Limit Push: {diag.api_info?.limit_push_server ?? 1}, Limit GPS: {diag.api_info?.limit_push_server_gps ?? 0}). Scan lama yang sudah lewat tidak masuk ulang ke antrean Push.</li>
            <li>Untuk menarik langsung data tanggal <strong>2 Desember s/d hari ini</strong>, gunakan panel <strong>Tarik Data Rentang Tanggal (API Developer Fingerspot)</strong> di bawah ini dengan API Token &amp; Cloud ID.</li>
          </ul>
        </div>
      )}

      <div className="mb-3 border border-slate-200 rounded-sm bg-slate-50/60">
        <button
          type="button"
          onClick={() => setShowDevPanel(v => !v)}
          className="w-full px-3 py-2 flex items-center justify-between text-xs font-medium text-slate-700 hover:bg-slate-100/70"
        >
          <span>
            Tarik Data Rentang Tanggal / Backfill via API Developer (<code className="font-mono">developer.fingerspot.io/api/get_attlog</code>)
            {cfg.dev_api_token && cfg.dev_cloud_id ? <span className="ml-2 font-mono text-[10px] text-[#047857]">● Terkonfigurasi</span> : null}
          </span>
          <span className="font-mono text-[11px] text-slate-500">{showDevPanel ? "▲ Tutup" : "▼ Buka"}</span>
        </button>
        {showDevPanel && (
          <div className="p-3 pt-2 border-t border-slate-200 grid grid-cols-1 md:grid-cols-12 gap-3 items-end bg-white">
            <div className="md:col-span-4">
              <Label className="text-xs mb-1 block">API Token (dari portal developer.fingerspot.io — bukan API Key Push)</Label>
              <Input
                value={cfg.dev_api_token || ""}
                onChange={e => setCfg({ ...cfg, dev_api_token: e.target.value })}
                placeholder="Bearer API Token dari developer.fingerspot.io (kosongkan jika tidak punya)"
                className="rounded-sm h-9 font-mono text-xs"
              />
            </div>
            <div className="md:col-span-3">
              <Label className="text-xs mb-1 block">Cloud ID Perangkat (pisahkan koma jika &gt;1)</Label>
              <Input
                value={cfg.dev_cloud_id || ""}
                onChange={e => setCfg({ ...cfg, dev_cloud_id: e.target.value })}
                placeholder="Contoh: C263045..."
                className="rounded-sm h-9 font-mono text-xs"
              />
            </div>
            <div className="md:col-span-2">
              <Label className="text-xs mb-1 block">Dari Tanggal</Label>
              <Input
                type="date"
                value={devRange.start}
                onChange={e => setDevRange({ ...devRange, start: e.target.value })}
                className="rounded-sm h-9 font-mono text-xs"
              />
            </div>
            <div className="md:col-span-2">
              <Label className="text-xs mb-1 block">Sampai Tanggal</Label>
              <Input
                type="date"
                value={devRange.end}
                onChange={e => setDevRange({ ...devRange, end: e.target.value })}
                className="rounded-sm h-9 font-mono text-xs"
              />
            </div>
            <div className="md:col-span-1">
              <Button
                type="button"
                onClick={pullDeveloperAttlog}
                disabled={pullingDev}
                className="w-full rounded-sm h-9 bg-[#047857] hover:bg-[#065F46] text-white text-xs"
              >
                {pullingDev ? "..." : "Tarik"}
              </Button>
            </div>
          </div>
        )}
      </div>

      {cfg.unmatched_pins?.length > 0 && (
        <div className="mt-3 p-3 rounded-sm border border-amber-300 bg-amber-50/70 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2 text-xs text-amber-900">
            <WarningCircle size={16} weight="fill" className="text-amber-600 shrink-0 mt-0.5" />
            <div>
              <strong>{cfg.unmatched_logs} log scan belum terpetakan ke pegawai.</strong>{" "}
              PIN belum terdaftar di profil pegawai:{" "}
              <span className="font-mono font-semibold">{cfg.unmatched_pins.join(", ")}</span>.
              <span className="block text-amber-800 mt-0.5">
                Silakan isi PIN Presensi pada tabel Pemetaan PIN di bawah, data scan akan otomatis masuk ke rekap presensi.
              </span>
            </div>
          </div>
          <Button size="sm" variant="outline" onClick={reprocessLogs} disabled={reprocessing} className="rounded-sm h-8 border-amber-400 bg-white text-amber-900 hover:bg-amber-100 text-xs">
            <ArrowsClockwise size={13} weight="bold" className={`mr-1.5 ${reprocessing ? "animate-spin" : ""}`} />
            {reprocessing ? "Memproses..." : "Proses Ulang Log"}
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
        <Button variant="ghost" size="sm" onClick={toggleLogs} className="text-xs text-[#047857] hover:bg-emerald-50 font-medium p-0 h-auto">
          {showLogs ? "▲ Sembunyikan Log Scan Mentah Push Server" : `▼ Lihat Log Scan Mentah Push Server (${cfg.total_logs || 0} total · ${cfg.gps_logs_count || 0} GPS)`}
        </Button>
        {showLogs && (
          <div className="flex items-center gap-1.5 text-[11px] font-mono">
            {[
              ["all", "Semua"],
              ["gps", `GPS (${cfg.gps_logs_count || 0})`],
              ["unmatched", `Belum Dipetakan (${cfg.unmatched_logs || 0})`],
            ].map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => { setLogFilter(k); loadLogs(k); }}
                className={`px-2 py-0.5 rounded-sm border ${
                  logFilter === k ? "bg-[#047857] text-white border-[#047857]" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        )}
      </div>

      {showLogs && (
        <div className="mt-3 border border-slate-200 rounded-sm max-h-80 overflow-y-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-slate-50/80">
                <TableHead className="text-[10px] font-mono uppercase">Waktu Scan</TableHead>
                <TableHead className="text-[10px] font-mono uppercase">PIN</TableHead>
                <TableHead className="text-[10px] font-mono uppercase">Pegawai</TableHead>
                <TableHead className="text-[10px] font-mono uppercase">Tipe</TableHead>
                <TableHead className="text-[10px] font-mono uppercase">Perangkat / Lokasi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loadingLogs ? (
                <TableRow><TableCell colSpan={5} className="text-center py-6 text-xs font-mono text-slate-400">Memuat log scan...</TableCell></TableRow>
              ) : logs.length === 0 ? (
                <TableRow><TableCell colSpan={5} className="text-center py-6 text-xs font-mono text-slate-400">Belum ada log dari Push Server untuk filter ini.</TableCell></TableRow>
              ) : logs.map((lg, idx) => (
                <TableRow key={lg.id || idx} className="text-xs">
                  <TableCell className="font-mono whitespace-nowrap">{lg.attlog}</TableCell>
                  <TableCell className="font-mono font-semibold">{lg.pin}</TableCell>
                  <TableCell>
                    {lg.matched ? (
                      <span className="font-medium text-slate-900">{lg.pegawai_nama}</span>
                    ) : (
                      <Badge variant="outline" className="rounded-sm text-[9px] font-mono border-amber-300 bg-amber-50 text-amber-800">PIN Belum Dipetakan</Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className={`rounded-sm text-[9px] font-mono ${lg.status_scan === 0 ? "border-emerald-300 text-emerald-700 bg-emerald-50" : "border-slate-300 text-slate-700"}`}>
                      {lg.status_label} · {lg.verify_label}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-slate-600 max-w-xs">
                    <span className="font-mono text-[11px] block">{lg.cloud_id || "-"}</span>
                    {(lg.address || (lg.latitude && lg.longitude)) && (
                      <span className="text-[10px] text-slate-500 flex items-start gap-1 mt-0.5">
                        <MapPin size={11} className="shrink-0 mt-0.5 text-[#047857]" />
                        <span>{lg.address || `${lg.latitude}, ${lg.longitude}`}</span>
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </Card>
  );
}


function ImportCard({ onDone }) {
  const ref = useRef(null);
  const [jam, setJam] = useState("07:30");
  const [cutoff, setCutoff] = useState("12:00");
  const [jamPulang, setJamPulang] = useState("16:00");
  const [koreksiPulang, setKoreksiPulang] = useState(true);
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const upload = async () => {
    const f = ref.current?.files?.[0];
    if (!f) return toast.error("Pilih file Excel/CSV dari Fingerspot.io");
    const fd = new FormData();
    fd.append("file", f);
    setBusy(true);
    try {
      const { data } = await api.post("/presensi/import", fd, {
        params: {
          jam_masuk: jam,
          batas_cutoff: cutoff,
          jam_pulang: jamPulang,
          koreksi_pulang: koreksiPulang,
          replace_existing: replaceExisting,
        },
        headers: { "Content-Type": "multipart/form-data" },
      });
      setResult(data);
      toast.success(`${data.imported} hari presensi diimport${data.corrected_out ? ` (${data.corrected_out} scan pulang dikoreksi)` : ""}`);
      onDone();
    } catch (e) { err(e, "Gagal import"); }
    finally { setBusy(false); }
  };

  return (
    <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 mb-6">
      <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-4">Import Presensi Fingerspot.io (Excel / CSV)</p>
      <div className="grid grid-cols-1 md:grid-cols-[1fr_140px_150px_140px_auto] gap-3 items-end">
        <div><Label className="text-xs mb-1.5 block">File .xlsx / .csv</Label><Input ref={ref} data-testid="presensi-file" type="file" accept=".xlsx,.csv,text/csv" className="rounded-sm h-10" /></div>
        <div><Label className="text-xs mb-1.5 block">Jam Masuk Default</Label><Input data-testid="presensi-jam-masuk" type="time" value={jam} onChange={e => setJam(e.target.value)} className="rounded-sm h-10 font-mono" /></div>
        <div><Label className="text-xs mb-1.5 block">Cutoff (→ Pulang)</Label><Input data-testid="presensi-cutoff" type="time" value={cutoff} onChange={e => setCutoff(e.target.value)} className="rounded-sm h-10 font-mono" /></div>
        <div><Label className="text-xs mb-1.5 block">Jam Pulang Default</Label><Input data-testid="presensi-jam-pulang" type="time" value={jamPulang} onChange={e => setJamPulang(e.target.value)} className="rounded-sm h-10 font-mono" /></div>
        <Button data-testid="presensi-import-btn" onClick={upload} disabled={busy} className="rounded-sm h-10 bg-[#047857] hover:bg-[#065F46]"><UploadSimple size={14} weight="bold" className="mr-2" />{busy ? "Mengimport..." : "Import"}</Button>
      </div>
      <div className="flex flex-wrap gap-6 mt-4 pt-3 border-t border-slate-100">
        <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={koreksiPulang}
            onChange={(e) => setKoreksiPulang(e.target.checked)}
            className="h-4 w-4 rounded-sm border-slate-300 text-[#047857] focus:ring-[#047857]"
          />
          Koreksi otomatis: scan ≥ batas cutoff yang tercatat "Masuk" atau tanpa tipe dipindah ke <strong>Jam Pulang</strong>
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={replaceExisting}
            onChange={(e) => setReplaceExisting(e.target.checked)}
            className="h-4 w-4 rounded-sm border-slate-300 text-[#047857] focus:ring-[#047857]"
          />
          Timpa ulang data presensi di tanggal yang sama (untuk perbaiki import lama yang salah)
        </label>
      </div>
      <p className="text-xs text-slate-500 mt-2">Aturan jam per jabatan di kartu atas tetap diprioritaskan. Scan berulang dalam 15 menit tidak dijadikan jam pulang.</p>
      {result && (
        <div data-testid="presensi-import-result" className="mt-4 border border-slate-200 rounded-sm p-3 text-sm">
          <p>
            <strong>{result.imported}</strong> hari presensi tersimpan.
            {result.corrected_out > 0 && <span className="text-[#047857] ml-2"><strong>{result.corrected_out}</strong> scan sore otomatis diklasifikasi sebagai Pulang.</span>}
          </p>
          {result.unmatched_count > 0 && <p className="text-[#D97706] mt-1">Tidak cocok dengan pegawai ({result.unmatched_count}): {result.unmatched.join(", ")}{result.unmatched_count > result.unmatched.length ? ", …" : ""}</p>}
          {result.errors.length > 0 && <p className="text-[#DC2626] mt-1">{result.errors.join("; ")}</p>}
        </div>
      )}
    </Card>
  );
}

function PinPresensiCard({ onPinSaved }) {
  const fileRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [employees, setEmployees] = useState([]);
  const [pins, setPins] = useState({});
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState(null);

  const loadPins = async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/employees-pins");
      setEmployees(data || []);
      const initial = {};
      (data || []).forEach(e => { initial[e.id] = e.pin_presensi || ""; });
      setPins(initial);
    } catch (e) {
      err(e, "Gagal memuat daftar PIN");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPins();
  }, []);

  const handleImport = async () => {
    const f = fileRef.current?.files?.[0];
    if (!f) return toast.error("Pilih file Excel (.xlsx) atau CSV mapping PIN");
    const fd = new FormData();
    fd.append("file", f);
    setImporting(true);
    try {
      const { data } = await api.post("/employees/import-pin", fd, {
        headers: { "Content-Type": "multipart/form-data" }
      });
      setImportResult(data);
      toast.success(`${data.updated} PIN pegawai berhasil diperbarui`);
      if (fileRef.current) fileRef.current.value = "";
      loadPins();
      onPinSaved?.();
    } catch (e) {
      err(e, "Gagal mengimpor PIN");
    } finally {
      setImporting(false);
    }
  };

  const handleBulkSave = async () => {
    setSaving(true);
    try {
      const updates = employees
        .filter(e => (pins[e.id] || "") !== (e.pin_presensi || ""))
        .map(e => ({ id: e.id, pin_presensi: pins[e.id] || "" }));

      if (updates.length === 0) {
        toast.info("Tidak ada perubahan PIN untuk disimpan.");
        return;
      }

      const { data } = await api.post("/employees/bulk-pin", { items: updates });
      toast.success(`${data.updated} PIN pegawai tersimpan`);
      loadPins();
      onPinSaved?.();
    } catch (e) {
      err(e, "Gagal menyimpan perubahan PIN");
    } finally {
      setSaving(false);
    }
  };

  const total = employees.length;
  const withPin = employees.filter(e => Boolean(e.pin_presensi)).length;
  const withoutPin = total - withPin;

  const filtered = employees.filter(e => {
    const s = search.toLowerCase();
    const matchSearch = e.nama.toLowerCase().includes(s) || (e.nip && e.nip.includes(s)) || (e.unit && e.unit.toLowerCase().includes(s));
    if (!matchSearch) return false;
    const currentPin = pins[e.id] !== undefined ? pins[e.id] : e.pin_presensi;
    if (filter === "missing") return !currentPin;
    if (filter === "set") return Boolean(currentPin);
    return true;
  });

  const changedCount = employees.filter(e => (pins[e.id] || "") !== (e.pin_presensi || "")).length;

  return (
    <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 mb-6" data-testid="pin-presensi-card">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">Pemetaan PIN Mesin Presensi (Fingerspot)</p>
          <p className="text-xs text-slate-600 mt-1">
            Petakan ID/PIN pada mesin fingerprint ke pegawai agar proses import scan log Fingerspot langsung cocok otomatis.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="rounded-sm text-[10px] font-mono border-green-600 text-green-700 bg-green-50">
            {withPin} / {total} Terpetakan
          </Badge>
          {withoutPin > 0 && (
            <Badge variant="outline" className="rounded-sm text-[10px] font-mono border-amber-600 text-amber-700 bg-amber-50">
              {withoutPin} Belum Ada PIN
            </Badge>
          )}
        </div>
      </div>

      <div className="bg-slate-50 border border-slate-200 rounded-sm p-4 mb-4">
        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_auto] gap-3 items-end">
          <div>
            <Label className="text-xs font-medium mb-1.5 block">Import Massal File Mapping PIN (Excel / CSV)</Label>
            <Input ref={fileRef} type="file" accept=".xlsx,.csv,text/csv" className="rounded-sm h-10 bg-white" data-testid="pin-import-file" />
          </div>
          <Button
            onClick={handleImport}
            disabled={importing}
            className="rounded-sm h-10 bg-[#047857] hover:bg-[#065F46]"
            data-testid="pin-import-btn"
          >
            <UploadSimple size={14} weight="bold" className="mr-2" />
            {importing ? "Mengimpor..." : "Upload PIN"}
          </Button>
          <Button
            variant="outline"
            onClick={() => window.open(`${BACKEND_URL || ""}/api/employees/pin-template`, "_blank")}
            className="rounded-sm h-10 border-slate-300 text-slate-700 hover:bg-white"
            data-testid="pin-template-btn"
          >
            <DownloadSimple size={14} weight="bold" className="mr-2" />
            Download Template Excel
          </Button>
        </div>
        {importResult && (
          <div className="mt-3 p-3 bg-white border border-slate-200 rounded-sm text-xs">
            <p className="text-green-700 font-medium">✓ <strong>{importResult.updated}</strong> PIN pegawai berhasil diperbarui.</p>
            {importResult.unmatched_count > 0 && (
              <p className="text-amber-700 mt-1">Data tidak cocok ({importResult.unmatched_count}): {importResult.unmatched.join(", ")}</p>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between pt-1">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setOpen(!open)}
          className="text-xs text-[#047857] hover:bg-emerald-50 font-medium p-0 h-auto"
        >
          {open ? "▲ Sembunyikan Tabel Edit PIN Pegawai" : `▼ Lihat & Edit Cepat PIN Pegawai (${total})`}
        </Button>
        {open && changedCount > 0 && (
          <Button
            size="sm"
            onClick={handleBulkSave}
            disabled={saving}
            className="rounded-sm h-8 bg-green-600 hover:bg-green-700 text-white text-xs"
            data-testid="save-all-pins-btn"
          >
            <FloppyDisk size={13} weight="bold" className="mr-1.5" />
            {saving ? "Menyimpan..." : `Simpan ${changedCount} Perubahan PIN`}
          </Button>
        )}
      </div>

      {open && (
        <div className="mt-4 border-t border-slate-200 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div className="w-full sm:w-64">
              <Input
                placeholder="Cari nama, NIP, atau unit..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="rounded-sm h-9 text-xs font-mono"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                variant={filter === "all" ? "default" : "outline"}
                size="sm"
                onClick={() => setFilter("all")}
                className="rounded-sm h-8 text-xs"
              >
                Semua ({total})
              </Button>
              <Button
                variant={filter === "missing" ? "default" : "outline"}
                size="sm"
                onClick={() => setFilter("missing")}
                className="rounded-sm h-8 text-xs"
              >
                Belum Ada PIN ({withoutPin})
              </Button>
              <Button
                variant={filter === "set" ? "default" : "outline"}
                size="sm"
                onClick={() => setFilter("set")}
                className="rounded-sm h-8 text-xs"
              >
                Sudah Ada PIN ({withPin})
              </Button>
            </div>
          </div>

          <div className="max-h-96 overflow-y-auto border border-slate-200 rounded-sm">
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50/90 text-xs">
                  <TableHead className="w-32">NIP</TableHead>
                  <TableHead>Nama Pegawai</TableHead>
                  <TableHead>Jabatan / Unit</TableHead>
                  <TableHead className="w-40 text-right">PIN Mesin Fingerspot</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow><TableCell colSpan={4} className="text-center py-6 text-slate-400 font-mono text-xs">Memuat data pegawai...</TableCell></TableRow>
                ) : filtered.length === 0 ? (
                  <TableRow><TableCell colSpan={4} className="text-center py-6 text-slate-400 font-mono text-xs">Tidak ada data pegawai yang sesuai.</TableCell></TableRow>
                ) : (
                  filtered.map(emp => {
                    const isChanged = (pins[emp.id] || "") !== (emp.pin_presensi || "");
                    return (
                      <TableRow key={emp.id} className={isChanged ? "bg-amber-50/50" : ""}>
                        <TableCell className="font-mono text-xs text-slate-600">{emp.nip}</TableCell>
                        <TableCell className="font-medium text-xs">
                          {emp.nama}
                          {isChanged && <span className="ml-2 text-[10px] text-amber-600 font-mono">*berubah</span>}
                        </TableCell>
                        <TableCell className="text-xs text-slate-500">
                          {emp.jabatan} <span className="opacity-50">·</span> {emp.unit}
                        </TableCell>
                        <TableCell className="text-right">
                          <Input
                            type="text"
                            placeholder="PIN (misal: 101)"
                            value={pins[emp.id] !== undefined ? pins[emp.id] : (emp.pin_presensi || "")}
                            onChange={e => setPins({ ...pins, [emp.id]: e.target.value })}
                            className="rounded-sm h-8 w-36 ml-auto font-mono text-xs text-right"
                            data-testid={`pin-input-${emp.id}`}
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
          {changedCount > 0 && (
            <div className="mt-3 flex justify-end">
              <Button
                size="sm"
                onClick={handleBulkSave}
                disabled={saving}
                className="rounded-sm h-9 bg-green-600 hover:bg-green-700 text-white text-xs"
              >
                <FloppyDisk size={14} weight="bold" className="mr-1.5" />
                {saving ? "Menyimpan..." : `Simpan Semua (${changedCount} Pegawai)`}
              </Button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function ManualCard({ onDone }) {
  const [emps, setEmps] = useState([]);
  const [f, setF] = useState({ pegawai_id: "", tanggal: new Date().toISOString().slice(0, 10), jam_masuk: "", jam_pulang: "" });
  useEffect(() => { api.get("/employees").then(r => setEmps(r.data)); }, []);
  const save = async () => {
    if (!f.pegawai_id) return toast.error("Pilih pegawai");
    try { await api.post("/presensi", f); toast.success("Presensi tersimpan"); setF({ ...f, jam_masuk: "", jam_pulang: "" }); onDone(); }
    catch (e) { err(e, "Gagal menyimpan"); }
  };
  return (
    <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 mb-6" data-testid="presensi-manual-card">
      <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-4">Input Manual Presensi</p>
      <div className="grid grid-cols-1 md:grid-cols-[1fr_160px_130px_130px_auto] gap-3 items-end">
        <div>
          <Label className="text-xs mb-1.5 block">Pegawai</Label>
          <Select value={f.pegawai_id} onValueChange={v => setF({ ...f, pegawai_id: v })}>
            <SelectTrigger data-testid="manual-pegawai" className="rounded-sm h-10"><SelectValue placeholder="Pilih pegawai" /></SelectTrigger>
            <SelectContent>{emps.map(e => <SelectItem key={e.id} value={e.id}>{e.nama} — {e.nip}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div><Label className="text-xs mb-1.5 block">Tanggal</Label><Input data-testid="manual-tanggal" type="date" value={f.tanggal} onChange={e => setF({ ...f, tanggal: e.target.value })} className="rounded-sm h-10 font-mono" /></div>
        <div><Label className="text-xs mb-1.5 block">Jam Masuk</Label><Input data-testid="manual-masuk" type="time" value={f.jam_masuk} onChange={e => setF({ ...f, jam_masuk: e.target.value })} className="rounded-sm h-10 font-mono" /></div>
        <div><Label className="text-xs mb-1.5 block">Jam Pulang</Label><Input data-testid="manual-pulang" type="time" value={f.jam_pulang} onChange={e => setF({ ...f, jam_pulang: e.target.value })} className="rounded-sm h-10 font-mono" /></div>
        <Button data-testid="manual-save" onClick={save} className="rounded-sm h-10 bg-[#047857] hover:bg-[#065F46]"><Plus size={14} weight="bold" className="mr-2" />Simpan</Button>
      </div>
    </Card>
  );
}

export default function PresensiPage() {
  const { user } = useAuth();
  const isViewer = user?.role === "viewer";
  const [bulan, setBulan] = useState(new Date().toISOString().slice(0, 7));
  const [items, setItems] = useState([]);
  const [edit, setEdit] = useState(null);
  const [tick, setTick] = useState(0);

  const load = async () => {
    const { data } = await api.get("/presensi", { params: { bulan } });
    setItems(data); setTick(t => t + 1);
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [bulan]);

  const remove = async (id) => {
    if (!window.confirm("Hapus data presensi ini?")) return;
    await api.delete(`/presensi/${id}`);
    load();
  };
  const saveEdit = async () => {
    try { await api.put(`/presensi/${edit.id}`, edit); toast.success("Presensi diperbarui"); setEdit(null); load(); }
    catch (e) { err(e, "Gagal menyimpan"); }
  };

  return (
    <div className="p-4 sm:p-8 lg:p-12 max-w-[1400px]">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#047857] mb-2">/ 012 — Presensi</p>
          <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight">Presensi</h1>
        </div>
        <Input data-testid="presensi-bulan" type="month" value={bulan} onChange={e => e.target.value && setBulan(e.target.value)} className="rounded-sm h-10 w-44 font-mono bg-white" />
      </div>
      {!isViewer && (
        <>
          <FingerspotPushCard onSynced={load} refreshKey={tick} />
          <PinPresensiCard onPinSaved={load} />
          <ImportCard onDone={load} />
          <JamMasukCard />
          <ManualCard onDone={load} />
        </>
      )}
      <KehadiranBulananCard bulan={bulan} reloadKey={tick} />
      <RekapTerlambatCard bulan={bulan} />
      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-x-auto">
        <div className="p-4 border-b border-[#E4E4E7]">
          <h3 className="font-display text-lg font-bold flex items-center gap-2"><Fingerprint size={18} weight="bold" /> Data Presensi {bulan} ({items.length})</h3>
        </div>
        <Table>
          <TableHeader>
            <TableRow className="bg-slate-50/80">
              <TableHead>Tanggal</TableHead><TableHead>Pegawai</TableHead><TableHead>Unit</TableHead>
              <TableHead>Masuk</TableHead><TableHead>Pulang</TableHead><TableHead>Status</TableHead>
              {!isViewer && <TableHead className="text-right">Aksi</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.length === 0 ? (
              <TableRow><TableCell colSpan={isViewer ? 6 : 7} className="text-center py-8 text-slate-400 font-mono text-xs">Belum ada data presensi di bulan ini.</TableCell></TableRow>
            ) : items.map(p => {
              const ed = edit?.id === p.id;
              return (
                <TableRow key={p.id} data-testid={`presensi-row-${p.id}`}>
                  <TableCell className="font-mono text-sm">{p.tanggal}</TableCell>
                  <TableCell className="font-medium">{p.pegawai?.nama || "-"}</TableCell>
                  <TableCell className="text-sm">{p.pegawai?.unit || "-"}</TableCell>
                  <TableCell className="font-mono text-sm">{ed ? <Input data-testid="edit-masuk" type="time" value={edit.jam_masuk || ""} onChange={e => setEdit({ ...edit, jam_masuk: e.target.value })} className="rounded-sm h-8 w-28 font-mono" /> : (p.jam_masuk || "—")}</TableCell>
                  <TableCell className="font-mono text-sm">{ed ? <Input data-testid="edit-pulang" type="time" value={edit.jam_pulang || ""} onChange={e => setEdit({ ...edit, jam_pulang: e.target.value })} className="rounded-sm h-8 w-28 font-mono" /> : (p.jam_pulang || "—")}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className={`rounded-sm text-[9px] font-mono uppercase ${p.terlambat ? "border-[#DC2626] text-[#DC2626] bg-red-50" : "border-[#16A34A] text-[#16A34A] bg-green-50"}`}>{p.terlambat ? `Terlambat ${p.menit_terlambat} mnt` : "Tepat Waktu"}</Badge>
                    <span className="block text-[9px] font-mono text-slate-400 mt-0.5">
                      batas {p.batas_masuk || "-"}
                      {p.shift ? ` · ${p.shift}` : ""}
                      {p.sumber === "manual" ? " · manual" : p.sumber === "fingerspot_push" ? " · push server" : ""}
                    </span>
                    {p.lokasi && <span className="block text-[9px] text-slate-500 truncate max-w-[200px]" title={p.lokasi}>{p.lokasi}</span>}
                  </TableCell>
                  {!isViewer && (
                    <TableCell className="text-right whitespace-nowrap">
                      {ed ? (
                        <>
                          <Button size="sm" variant="ghost" onClick={saveEdit} data-testid="edit-save" className="h-7 text-[#16A34A]"><FloppyDisk size={12} weight="bold" /></Button>
                          <Button size="sm" variant="ghost" onClick={() => setEdit(null)} data-testid="edit-cancel" className="h-7 text-slate-500"><X size={12} weight="bold" /></Button>
                        </>
                      ) : (
                        <>
                          <Button size="sm" variant="ghost" onClick={() => setEdit({ id: p.id, jam_masuk: p.jam_masuk, jam_pulang: p.jam_pulang })} data-testid={`presensi-edit-${p.id}`} className="h-7 text-slate-500 hover:text-[#047857]"><PencilSimple size={12} weight="bold" /></Button>
                          <Button size="sm" variant="ghost" onClick={() => remove(p.id)} data-testid={`presensi-delete-${p.id}`} className="h-7 text-slate-500 hover:text-[#DC2626]"><Trash size={12} weight="bold" /></Button>
                        </>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
