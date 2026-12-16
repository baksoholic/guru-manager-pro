import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Star, Plus, Trash, FloppyDisk, ClockCounterClockwise, ShieldCheck, CalendarCheck, Lock, LockOpen, PencilSimple, CheckCircle, XCircle, Table as TableIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import KegiatanYayasanTab from "@/components/KegiatanYayasanTab";
import PenilaianBatchGrid from "@/components/PenilaianBatchGrid";

const isDisiplinAspek = (nama = "", kategori = "") => {
  if (String(kategori || "").trim().toLowerCase() === "khusus") return false;
  const s = String(nama || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!s || /kesiapsiagaan/.test(s)) return false;
  if (/kehadiran|keterlambatan/.test(s)) return true;
  return ["disiplin", "kedisiplinan", "disiplin pegawai", "kedisiplinan pegawai"].includes(s);
};

function RekapPenilaianCard({ reloadKey }) {
  const [rec, setRec] = useState({ scope: "", data: [] });
  useEffect(() => { api.get("/reports/penilaian-recap").then(r => setRec(r.data)).catch(() => {}); }, [reloadKey]);
  if (!rec.data?.length) return null;
  return (
    <Card data-testid="rekap-penilaian-card" className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-x-auto mb-6">
      <div className="p-4 border-b border-[#E4E4E7] flex items-center justify-between">
        <h3 className="font-display text-lg font-bold flex items-center gap-2">
          <Star size={18} weight="bold" /> Rekap Nilai Pegawai {rec.scope === "all" ? "— Seluruh Pegawai" : "— Bawahan & Penilaian Anda"}
        </h3>
        <Badge variant="outline" className="rounded-sm text-[10px] font-mono">{rec.data.length} pegawai</Badge>
      </div>
      <Table>
        <TableHeader>
          <TableRow className="bg-slate-50/80">
            <TableHead className="w-8">#</TableHead>
            <TableHead>Pegawai</TableHead>
            <TableHead>Unit</TableHead>
            <TableHead className="text-right">Disiplin (Kabid)</TableHead>
            <TableHead className="text-right">Kegiatan Yayasan</TableHead>
            <TableHead className="text-right">Rata Akhir</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rec.data.map((e, i) => (
            <TableRow key={e.id} data-testid={`rekap-nilai-${i}`}>
              <TableCell className="font-mono text-xs text-slate-400">{i + 1}</TableCell>
              <TableCell className="font-medium">
                {e.nama}
                <span className="block text-xs font-mono text-slate-500">{e.nip}</span>
              </TableCell>
              <TableCell className="text-sm text-slate-600">{e.unit}</TableCell>
              <TableCell className="text-right font-mono text-slate-700">
                {e.nilai_disiplin_kabid > 0 ? Number(e.nilai_disiplin_kabid).toFixed(1) : "—"}
              </TableCell>
              <TableCell className="text-right font-mono text-xs">
                {e.kegiatan_yayasan?.total > 0 ? (
                  <span title={`${e.kegiatan_yayasan.hadir} dari ${e.kegiatan_yayasan.total} kegiatan (${e.kegiatan_yayasan.persen}%)`}>
                    {e.kegiatan_yayasan.hadir}/{e.kegiatan_yayasan.total}{" "}
                    <span className="text-[#047857] font-semibold">({Number(e.kegiatan_yayasan.nilai).toFixed(2)})</span>
                  </span>
                ) : "—"}
              </TableCell>
              <TableCell className="text-right font-mono font-bold text-[#047857]">
                {e.rata_akhir != null ? e.rata_akhir.toFixed(2) : "—"}
                {e.rata_khusus > 0 && (
                  <span className="block text-[9px] font-normal text-slate-500">
                    U({e.bobot_umum ?? 60}%): {Number(e.rata_umum || 0).toFixed(2)} · K({e.bobot_khusus ?? 40}%): {Number(e.rata_khusus || 0).toFixed(2)}
                  </span>
                )}
              </TableCell>
              <TableCell>
                <Badge
                  variant="outline"
                  className={`rounded-sm text-[9px] font-mono uppercase ${
                    e.is_approved || e.status === "approved" || e.status === "disetujui"
                      ? "border-[#047857] text-[#047857] bg-emerald-50"
                      : e.status === "selesai"
                      ? "border-[#16A34A] text-[#16A34A] bg-green-50"
                      : e.status === "menunggu_tier_1"
                      ? "border-[#0EA5E9] text-[#0284c7] bg-sky-50"
                      : e.status
                      ? "border-[#D97706] text-[#D97706] bg-amber-50"
                      : "border-slate-300 text-slate-400"
                  }`}
                >
                  {e.is_approved || e.status === "approved" || e.status === "disetujui"
                    ? "Approved"
                    : e.status === "selesai"
                    ? "Selesai"
                    : e.status === "menunggu_tier_1"
                    ? "Menunggu Tier 1"
                    : e.status
                    ? "Menunggu Tier 2"
                    : "Belum dinilai"}
                </Badge>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}

function getTriwulanDates(tw, tahun) {
  const y = Number(tahun) || defaultAcademicYear();
  if (tw === "TW1") return { start: `${y}-07-01`, end: `${y}-09-30`, label: `TA ${y}/${y + 1} - TW1` };
  if (tw === "TW2") return { start: `${y}-10-01`, end: `${y}-12-31`, label: `TA ${y}/${y + 1} - TW2` };
  if (tw === "TW3") return { start: `${y + 1}-01-01`, end: `${y + 1}-03-31`, label: `TA ${y}/${y + 1} - TW3` };
  if (tw === "TW4") return { start: `${y + 1}-04-01`, end: `${y + 1}-06-30`, label: `TA ${y}/${y + 1} - TW4` };
  return { start: `${y}-07-01`, end: `${y + 1}-06-30`, label: `TA ${y}/${y + 1}` };
}

function defaultAcademicYear() {
  const now = new Date();
  return now.getMonth() + 1 >= 7 ? now.getFullYear() : now.getFullYear() - 1;
}

function defaultTriwulan() {
  const m = new Date().getMonth() + 1;
  if (m >= 7 && m <= 9) return "TW1";
  if (m >= 10) return "TW2";
  if (m <= 3) return "TW3";
  return "TW4";
}

export default function PenilaianPage() {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [employees, setEmployees] = useState([]);
  const curYear = defaultAcademicYear();
  const initTw = defaultTriwulan();
  const initDates = getTriwulanDates(initTw, curYear);
  const [form, setForm] = useState({
    pegawai_id: "",
    tahun: curYear,
    triwulan: initTw,
    tanggal_mulai: initDates.start,
    tanggal_selesai: initDates.end,
    periode: initDates.label,
    aspek: [],
    catatan: "",
  });
  const [filterTw, setFilterTw] = useState("ALL");
  const [filterTahun, setFilterTahun] = useState("ALL");
  const [master, setMaster] = useState([]);
  const [khususMap, setKhususMap] = useState({});
  const [bobotUmum, setBobotUmum] = useState(60);
  const [bobotKhusus, setBobotKhusus] = useState(40);
  const [bobotTier1, setBobotTier1] = useState(70);
  const [bobotTier2, setBobotTier2] = useState(30);
  const [jabatans, setJabatans] = useState([]);
  const [selectedJabatan, setSelectedJabatan] = useState("");
  const [tier2Form, setTier2Form] = useState({
    id: null,
    pegawai_id: "",
    tahun: curYear,
    triwulan: initTw,
    tanggal_mulai: initDates.start,
    tanggal_selesai: initDates.end,
    periode: initDates.label,
    aspek: [],
    catatan: "",
    presensi_ringkas: null,
  });
  const [disiplinModal, setDisiplinModal] = useState(null);
  const [disiplinForm, setDisiplinForm] = useState({ nilai_disiplin: "", catatan: "" });
  const [empPresensi, setEmpPresensi] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [locks, setLocks] = useState([]);
  const [allItems, setAllItems] = useState([]);
  const [lockControl, setLockControl] = useState({ tahun: curYear, triwulan: initTw });
  const [editingTier1Id, setEditingTier1Id] = useState(null);
  const [tier1LockedDoc, setTier1LockedDoc] = useState(null);
  const [kabidFullTier1, setKabidFullTier1] = useState(false);

  const isKabidSDM = user?.role === "kabid_sdm";
  const isAdminSDM = ["admin", "kabid_sdm"].includes(user?.role);
  const isViewer = user?.role === "viewer";

  const isPeriodLocked = (yr, tw) => {
    const tStr = String(tw || "CUSTOM").trim().toUpperCase();
    return locks.some(l => Number(l.tahun) === Number(yr) && String(l.triwulan).trim().toUpperCase() === tStr);
  };

  const findMatchingAppraisal = (list, pegawaiId, tahunVal, twVal, periodeLabel) => {
    if (!pegawaiId) return null;
    const twUpper = String(twVal || "CUSTOM").trim().toUpperCase();
    return (
      list.find(x => x.pegawai_id === pegawaiId && x.periode === periodeLabel) ||
      (twUpper !== "CUSTOM"
        ? list.find(x => x.pegawai_id === pegawaiId && Number(x.tahun) === Number(tahunVal) && String(x.triwulan || "").toUpperCase() === twUpper)
        : null) ||
      null
    );
  };

  const getEmployeeJabatan = (pegawaiId, fallbackJab = "", empList = employees) => {
    const found = empList.find(e => e.id === pegawaiId);
    return String(found?.jabatan || fallbackJab || "").trim();
  };

  const getAspectsForJabatan = (jabatanName, umumList = master, kMap = khususMap) => {
    const umum = (umumList || []).map(x => String(x || "").trim()).filter(Boolean);
    const umumLow = new Set(umum.map(u => u.toLowerCase()));
    const target = String(jabatanName || "").trim();
    let rawK = [];
    if (target && kMap && typeof kMap === "object") {
      if (Array.isArray(kMap[target])) {
        rawK = kMap[target];
      } else {
        const tLow = target.toLowerCase();
        const matchKey = Object.keys(kMap).find(k => String(k || "").trim().toLowerCase() === tLow);
        if (matchKey && Array.isArray(kMap[matchKey])) rawK = kMap[matchKey];
      }
    }
    const khusus = [];
    const seenK = new Set();
    for (const raw of rawK) {
      const s = String(raw || "").trim();
      if (!s) continue;
      const low = s.toLowerCase();
      if (umumLow.has(low) || seenK.has(low)) continue;
      seenK.add(low);
      khusus.push(s);
    }
    return [
      ...umum.map(nama => ({ nama, kategori: "umum" })),
      ...khusus.map(nama => ({ nama, kategori: "khusus" })),
    ];
  };

  const buildFormAspects = (pegawaiId, existingAspek = [], fallbackJab = "", umumList = master, kMap = khususMap, empList = employees) => {
    const existingMap = Object.fromEntries((existingAspek || []).map(a => [a.nama, Number(a.nilai) || 0]));
    const jab = getEmployeeJabatan(pegawaiId, fallbackJab, empList);
    const defs = getAspectsForJabatan(jab, umumList, kMap);
    if (defs.length) {
      return defs.map(d => ({ nama: d.nama, kategori: d.kategori, nilai: existingMap[d.nama] || 0 }));
    }
    return (existingAspek || []).map(a => ({ nama: a.nama, kategori: a.kategori || "umum", nilai: Number(a.nilai) || 0 }));
  };

  const applyTier1Match = (
    pegawaiId, nextTahun, nextTw, nextPeriode, nextMulai, nextSelesai,
    sourceList = allItems, aspekMaster = master, kMap = khususMap, empList = employees
  ) => {
    const d = getTriwulanDates(nextTw, nextTahun);
    const m = findMatchingAppraisal(sourceList, pegawaiId, nextTahun, nextTw, nextPeriode);
    const empObj = (empList || []).find(e => e.id === pegawaiId);
    const isDirectTarget = Boolean(empObj && (empObj.is_direct || (user?.employee_id && empObj.atasan_langsung === user.employee_id)));
    const hasT1 = Boolean(m?.aspek_atasan?.length);
    const isFrozen = Boolean(m?.is_locked || m?.is_approved);
    if (m && hasT1 && (isDirectTarget || !isKabidSDM || m.atasan_by === user?.user_id)) {
      setEditingTier1Id(isFrozen ? null : m.id);
      setTier1LockedDoc(isFrozen ? m : null);
      setForm({
        pegawai_id: pegawaiId,
        tahun: nextTahun,
        triwulan: nextTw,
        tanggal_mulai: m.tanggal_mulai || nextMulai || d.start,
        tanggal_selesai: m.tanggal_selesai || nextSelesai || d.end,
        periode: m.periode || nextPeriode,
        aspek: buildFormAspects(pegawaiId, m.aspek_atasan || [], m.pegawai?.jabatan, aspekMaster, kMap, empList),
        catatan: m.catatan_atasan || "",
      });
    } else {
      setEditingTier1Id(null);
      setTier1LockedDoc(isFrozen ? m : null);
      const baseAspek = buildFormAspects(pegawaiId, [], m?.pegawai?.jabatan, aspekMaster, kMap, empList);
      const existingDisc = Number(m?.nilai_disiplin_kabid || 0);
      const nextAspek = (isKabidSDM && existingDisc > 0)
        ? baseAspek.map(a => (isDisiplinAspek(a.nama, a.kategori) ? { ...a, nilai: existingDisc } : a))
        : baseAspek;
      setForm({
        pegawai_id: pegawaiId,
        tahun: nextTahun,
        triwulan: nextTw,
        tanggal_mulai: m?.tanggal_mulai || nextMulai || d.start,
        tanggal_selesai: m?.tanggal_selesai || nextSelesai || d.end,
        periode: m?.periode || nextPeriode,
        aspek: nextAspek,
        catatan: isKabidSDM ? (m?.catatan_disiplin_kabid || "") : "",
      });
    }
  };

  const applyKabidDisiplinToAspek = (aspekList, kabidNilai) => {
    const dk = Number(kabidNilai || 0);
    if (!dk || dk <= 0) return aspekList;
    return (aspekList || []).map(a => (isDisiplinAspek(a.nama, a.kategori) ? { ...a, nilai: dk } : a));
  };

  const applyTier2Match = (
    pegawaiId, nextTahun, nextTw, nextPeriode, nextMulai, nextSelesai,
    sourceList = allItems, aspekMaster = master, kMap = khususMap, empList = employees
  ) => {
    const d = getTriwulanDates(nextTw, nextTahun);
    const m = findMatchingAppraisal(sourceList, pegawaiId, nextTahun, nextTw, nextPeriode);
    const hasT2 = Boolean(m?.aspek_atasan_tidak_langsung?.length);
    const kabidDisc = Number(m?.nilai_disiplin_kabid || 0);
    const isFrozen = Boolean(m?.is_locked || m?.is_approved);
    if (m && hasT2) {
      const merged = buildFormAspects(pegawaiId, m.aspek_atasan_tidak_langsung || [], m.pegawai?.jabatan, aspekMaster, kMap, empList);
      setTier2Form({
        id: m.id,
        pegawai_id: pegawaiId,
        tahun: nextTahun,
        triwulan: nextTw,
        tanggal_mulai: m.tanggal_mulai || nextMulai || d.start,
        tanggal_selesai: m.tanggal_selesai || nextSelesai || d.end,
        periode: m.periode || nextPeriode,
        aspek: applyKabidDisiplinToAspek(merged, kabidDisc),
        catatan: m.catatan_atasan_tidak_langsung || "",
        presensi_ringkas: m.presensi_ringkas || null,
        kabidDisiplin: kabidDisc,
        isEditingExisting: true,
        isLocked: isFrozen,
      });
    } else {
      const fresh = buildFormAspects(pegawaiId, [], m?.pegawai?.jabatan, aspekMaster, kMap, empList);
      setTier2Form({
        id: m?.id || null,
        pegawai_id: pegawaiId,
        tahun: nextTahun,
        triwulan: nextTw,
        tanggal_mulai: m?.tanggal_mulai || nextMulai || d.start,
        tanggal_selesai: m?.tanggal_selesai || nextSelesai || d.end,
        periode: m?.periode || nextPeriode,
        aspek: applyKabidDisiplinToAspek(fresh, kabidDisc),
        catatan: "",
        presensi_ringkas: m?.presensi_ringkas || null,
        kabidDisiplin: kabidDisc,
        isEditingExisting: false,
        isLocked: isFrozen,
      });
    }
  };

  const updatePeriodSelection = (nextTahun, nextTw) => {
    const d = getTriwulanDates(nextTw, nextTahun);
    const nextPeriode = nextTw === "CUSTOM" ? `${nextTahun} (Kustom)` : d.label;
    const nextMulai = nextTw === "CUSTOM" ? form.tanggal_mulai : d.start;
    const nextSelesai = nextTw === "CUSTOM" ? form.tanggal_selesai : d.end;
    applyTier1Match(form.pegawai_id, nextTahun, nextTw, nextPeriode, nextMulai, nextSelesai);
  };

  const updateTier2PeriodSelection = (nextTahun, nextTw) => {
    const d = getTriwulanDates(nextTw, nextTahun);
    const nextPeriode = nextTw === "CUSTOM" ? `${nextTahun} (Kustom)` : d.label;
    const nextMulai = nextTw === "CUSTOM" ? tier2Form.tanggal_mulai : d.start;
    const nextSelesai = nextTw === "CUSTOM" ? tier2Form.tanggal_selesai : d.end;
    applyTier2Match(tier2Form.pegawai_id, nextTahun, nextTw, nextPeriode, nextMulai, nextSelesai);
  };

  const load = async () => {
    const params = {};
    if (filterTw !== "ALL") params.triwulan = filterTw;
    if (filterTahun !== "ALL") params.tahun = Number(filterTahun);
    const [p, pAll, e, lk, stRes, jabRes] = await Promise.all([
      api.get("/penilaian", { params }),
      (filterTw !== "ALL" || filterTahun !== "ALL") ? api.get("/penilaian") : Promise.resolve(null),
      api.get("/penilaian/targets").catch(() => ({ data: [] })),
      api.get("/penilaian/locks").catch(() => ({ data: [] })),
      api.get("/settings"),
      api.get("/master/jabatans").catch(() => ({ data: [] })),
    ]);
    const allList = pAll ? (pAll.data || []) : (p.data || []);
    const empList = e.data || [];
    const st = stRes.data || {};
    const aspekNames = st.aspek_penilaian || [];
    const kMap = st.aspek_khusus_jabatan || {};
    const jabSet = new Set([
      ...(jabRes.data || []).map(j => String(j.nama || "").trim()).filter(Boolean),
      ...empList.map(emp => String(emp.jabatan || "").trim()).filter(Boolean),
      ...Object.keys(kMap).map(k => String(k || "").trim()).filter(Boolean),
    ]);
    const jabSorted = Array.from(jabSet).sort((a, b) => a.localeCompare(b));

    setItems(p.data || []);
    setAllItems(allList);
    setEmployees(empList);
    setLocks(lk.data || []);
    setMaster(aspekNames);
    setKhususMap(kMap);
    setBobotUmum(Number(st.bobot_umum ?? 60));
    setBobotKhusus(Number(st.bobot_khusus ?? 40));
    setBobotTier1(Number(st.bobot_tier1 ?? 70));
    setBobotTier2(Number(st.bobot_tier2 ?? 30));
    setJabatans(jabSorted);
    setSelectedJabatan(prev => (prev && jabSorted.includes(prev)) ? prev : (jabSorted[0] || ""));

    if (form.pegawai_id) {
      applyTier1Match(form.pegawai_id, form.tahun, form.triwulan, form.periode, form.tanggal_mulai, form.tanggal_selesai, allList, aspekNames, kMap, empList);
    } else {
      setForm(f => ({ ...f, aspek: aspekNames.map(nama => ({ nama, kategori: "umum", nilai: 0 })) }));
    }
    if (tier2Form.pegawai_id) {
      applyTier2Match(tier2Form.pegawai_id, tier2Form.tahun, tier2Form.triwulan, tier2Form.periode, tier2Form.tanggal_mulai, tier2Form.tanggal_selesai, allList, aspekNames, kMap, empList);
    } else {
      setTier2Form(f => ({ ...f, aspek: aspekNames.map(nama => ({ nama, kategori: "umum", nilai: 0 })) }));
    }
    setReloadKey(k => k + 1);
  };

  const saveMaster = async () => {
    const bU = Number(bobotUmum);
    const bK = Number(bobotKhusus);
    const bT1 = Number(bobotTier1);
    const bT2 = Number(bobotTier2);
    if (Number.isNaN(bU) || Number.isNaN(bK) || bU < 0 || bK < 0 || Math.abs((bU + bK) - 100) > 0.05) {
      return toast.error("Total bobot Aspek Umum + Aspek Khusus harus 100%");
    }
    if (Number.isNaN(bT1) || Number.isNaN(bT2) || bT1 < 0 || bT2 < 0 || Math.abs((bT1 + bT2) - 100) > 0.05) {
      return toast.error("Total bobot Penilai Tier 1 + Tier 2 harus 100%");
    }
    try {
      await api.put("/penilaian-aspek", {
        aspek: master,
        aspek_umum: master,
        aspek_khusus_jabatan: khususMap,
        bobot_umum: bU,
        bobot_khusus: bK,
        bobot_tier1: bT1,
        bobot_tier2: bT2,
      });
      toast.success(`Aspek & bobot (Umum ${bU}% / Khusus ${bK}%, Tier 1 ${bT1}% / Tier 2 ${bT2}%) tersimpan`);
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal");
    }
  };

  useEffect(() => { load(); }, [filterTw, filterTahun]);

  // Load presensi summary when Kabid SDM selects an employee in Penilaian Baru
  useEffect(() => {
    if (!isKabidSDM || !form.pegawai_id) {
      setEmpPresensi(null);
      return;
    }
    api.get(`/employees/${form.pegawai_id}/presensi-summary`, {
      params: {
        tahun: Number(form.tahun) || curYear,
        tanggal_mulai: form.tanggal_mulai || undefined,
        tanggal_selesai: form.tanggal_selesai || undefined,
      },
    })
      .then(r => setEmpPresensi(r.data))
      .catch(() => setEmpPresensi(null));
  }, [form.pegawai_id, form.tahun, form.tanggal_mulai, form.tanggal_selesai, isKabidSDM, curYear]);

  const setAspek = (i, k, v) =>
    setForm(f => ({
      ...f,
      aspek: f.aspek.map((a, idx) =>
        idx === i ? { ...a, [k]: k === "nilai" ? (v === "" ? 0 : Math.max(1, Math.min(10, parseFloat(v) || 0))) : v } : a
      ),
    }));

  const submit = async () => {
    if (!form.pegawai_id) return toast.error("Pilih pegawai");
    if (form.tanggal_mulai && form.tanggal_selesai && form.tanggal_mulai > form.tanggal_selesai) {
      return toast.error("Tanggal awal masa penilaian tidak boleh melebihi tanggal akhir");
    }
    const discAspek = form.aspek.filter(a => isDisiplinAspek(a.nama, a.kategori));
    const nonDiscAspek = form.aspek.filter(a => !isDisiplinAspek(a.nama, a.kategori));
    const hasDiscFilled = discAspek.some(a => Number(a.nilai) > 0);
    const hasNonDiscFilled = nonDiscAspek.some(a => Number(a.nilai) > 0);
    const saveAsDisiplinOnly = Boolean(
      isKabidSDM && !editingTier1Id && (isKabidDisiplinOnly || (hasDiscFilled && !hasNonDiscFilled))
    );

    if (saveAsDisiplinOnly) {
      if (!hasDiscFilled) return toast.error("Nilai Kedisiplinan & Kehadiran wajib diisi (skala 1-10)");
    } else {
      const missingRequired = form.aspek.some(a => {
        if (!isKabidSDM && isDisiplinAspek(a.nama, a.kategori)) return false;
        return !a.nilai;
      });
      if (missingRequired) return toast.error("Semua aspek wajib dinilai (skala 1-10)");
    }
    try {
      if (editingTier1Id) {
        await api.put(`/penilaian/${editingTier1Id}/atasan`, { aspek: form.aspek, catatan: form.catatan });
        toast.success("Nilai Tier 1 berhasil diperbarui");
      } else if (saveAsDisiplinOnly) {
        const firstDisc = discAspek.find(a => Number(a.nilai) > 0);
        await api.post("/penilaian", {
          ...form,
          mode: "disiplin_only",
          nilai_disiplin: Number(firstDisc?.nilai || 0),
          catatan_disiplin: form.catatan || "",
        });
        toast.success("Nilai Kedisiplinan & Kehadiran (Kabid SDM) tersimpan");
      } else {
        await api.post("/penilaian", form);
        toast.success("Penilaian tersimpan");
      }
      setEditingTier1Id(null);
      setKabidFullTier1(false);
      const resetTw = defaultTriwulan();
      const resetDates = getTriwulanDates(resetTw, curYear);
      setForm({
        pegawai_id: "",
        tahun: curYear,
        triwulan: resetTw,
        tanggal_mulai: resetDates.start,
        tanggal_selesai: resetDates.end,
        periode: resetDates.label,
        aspek: master.map(nama => ({ nama, kategori: "umum", nilai: 0 })),
        catatan: "",
      });
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal");
    }
  };

  const togglePeriodLock = async (tahunVal, twVal, shouldLock) => {
    try {
      await api.post("/penilaian/locks", { tahun: Number(tahunVal), triwulan: twVal, locked: shouldLock });
      toast.success(shouldLock ? `Masa penilaian TA ${tahunVal}/${Number(tahunVal) + 1} (${twVal}) dikunci` : `Kunci masa penilaian TA ${tahunVal}/${Number(tahunVal) + 1} (${twVal}) dibuka`);
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal mengubah status kunci periode");
    }
  };

  const toggleRowLock = async (p) => {
    try {
      const next = !p.is_locked;
      await api.put(`/penilaian/${p.id}/lock`, { locked: next });
      toast.success(next ? "Penilaian dikunci" : "Kunci penilaian dibuka");
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal mengubah kunci penilaian");
    }
  };

  const toggleApprove = async (p) => {
    const next = !p.is_approved;
    if (!next && !window.confirm(`Batalkan status Approved untuk penilaian ${p.pegawai?.nama || ""} (${p.periode})? Pegawai ybs tidak akan dapat melihat penilaiannya lagi sampai disetujui kembali.`)) {
      return;
    }
    try {
      await api.put(`/penilaian/${p.id}/approve`, { approved: next });
      toast.success(next ? "Penilaian disetujui (Approved) dan kini dapat dilihat oleh pegawai ybs" : "Persetujuan penilaian dibatalkan");
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal mengubah status persetujuan penilaian");
    }
  };

  const bulkApproveSelesai = async () => {
    const readyCount = items.filter(x => !x.is_approved && x.status === "selesai").length;
    if (!readyCount) return toast.info("Tidak ada penilaian berstatus Selesai yang menunggu persetujuan");
    if (!window.confirm(`Setujui (Approve) ${readyCount} penilaian berstatus Selesai agar dapat dilihat oleh masing-masing pegawai?`)) return;
    try {
      const payload = { approved: true, only_selesai: true };
      if (filterTahun !== "ALL") payload.tahun = Number(filterTahun);
      if (filterTw !== "ALL") payload.triwulan = filterTw;
      const res = await api.post("/penilaian/bulk-approve", payload);
      toast.success(`${res.data?.updated ?? readyCount} penilaian disetujui (Approved)`);
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal menyetujui massal");
    }
  };

  const submitTier2 = async () => {
    if (!tier2Form.pegawai_id && !tier2Form.id) return toast.error("Pilih pegawai target Tier 2");
    if (tier2Form.tanggal_mulai && tier2Form.tanggal_selesai && tier2Form.tanggal_mulai > tier2Form.tanggal_selesai) {
      return toast.error("Tanggal awal masa penilaian tidak boleh melebihi tanggal akhir");
    }
    if (tier2Form.aspek.some(a => !a.nama)) return toast.error("Aspek wajib diisi");
    const missingReq = tier2Form.aspek.some(a => {
      if (!isKabidSDM && isDisiplinAspek(a.nama, a.kategori)) return false;
      return !a.nilai;
    });
    if (missingReq) return toast.error("Semua aspek wajib dinilai (skala 1-10)");
    try {
      const matchedPending =
        (tier2Form.id && items.find(x => x.id === tier2Form.id)) ||
        items.find(x => x.pegawai_id === tier2Form.pegawai_id && x.periode === tier2Form.periode && x.can_tier2);
      if (matchedPending) {
        await api.put(`/penilaian/${matchedPending.id}/atasan-tidak-langsung`, {
          aspek: tier2Form.aspek,
          catatan: tier2Form.catatan,
        });
      } else {
        await api.post("/penilaian/tier2", {
          penilaian_id: tier2Form.id || undefined,
          pegawai_id: tier2Form.pegawai_id,
          tahun: tier2Form.tahun,
          triwulan: tier2Form.triwulan,
          tanggal_mulai: tier2Form.tanggal_mulai,
          tanggal_selesai: tier2Form.tanggal_selesai,
          periode: tier2Form.periode,
          aspek: tier2Form.aspek,
          catatan: tier2Form.catatan,
        });
      }
      toast.success("Penilaian Tier 2 tersimpan");
      const resetTw = defaultTriwulan();
      const resetDates = getTriwulanDates(resetTw, curYear);
      setTier2Form({
        id: null,
        pegawai_id: "",
        tahun: curYear,
        triwulan: resetTw,
        tanggal_mulai: resetDates.start,
        tanggal_selesai: resetDates.end,
        periode: resetDates.label,
        aspek: master.map(nama => ({ nama, kategori: "umum", nilai: 0 })),
        catatan: "",
        presensi_ringkas: null,
        kabidDisiplin: 0,
        isEditingExisting: false,
        isLocked: false,
      });
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal");
    }
  };

  const submitDisiplin = async (e) => {
    e.preventDefault();
    if (!disiplinModal) return;
    const val = parseFloat(disiplinForm.nilai_disiplin);
    if (!val || val < 1 || val > 10) return toast.error("Nilai kedisiplinan wajib diisi (1–10)");
    try {
      await api.put(`/penilaian/${disiplinModal.id}/disiplin-kabid`, {
        nilai_disiplin: val,
        catatan: disiplinForm.catatan,
      });
      toast.success("Nilai kedisiplinan Kabid SDM tersimpan");
      setDisiplinModal(null);
      load();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal menyimpan nilai kedisiplinan");
    }
  };

  const removePenilaian = async (p) => {
    if (!window.confirm(`Hapus penilaian ${p.pegawai?.nama || ""} periode ${p.periode}?`)) return;
    try {
      await api.delete(`/penilaian/${p.id}`);
      toast.success("Penilaian dihapus");
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal");
    }
  };

  const directSubs = employees.filter(e => e.is_direct || (user?.employee_id && e.atasan_langsung === user.employee_id));
  const otherEmps = isKabidSDM ? employees.filter(e => !user?.employee_id || e.atasan_langsung !== user.employee_id) : [];
  const ratees = [...directSubs, ...otherEmps];
  const selectedRatee = employees.find(e => e.id === form.pegawai_id) || null;
  const isDirectRatee = Boolean(selectedRatee && (selectedRatee.is_direct || (user?.employee_id && selectedRatee.atasan_langsung === user.employee_id)));
  const isKabidDisiplinOnly = Boolean(
    isKabidSDM && form.pegawai_id && !isDirectRatee && !editingTier1Id && !kabidFullTier1 && form.aspek.some(a => isDisiplinAspek(a.nama, a.kategori))
  );
  const tier2Targets = isKabidSDM ? employees : employees.filter(e => e.is_tier2);
  const selectedTier2Row =
    (tier2Form.id && items.find(x => x.id === tier2Form.id)) ||
    items.find(x => x.pegawai_id === tier2Form.pegawai_id && x.periode === tier2Form.periode && x.can_tier2) ||
    null;

  const set2Aspek = (i, k, v) =>
    setTier2Form(t => ({
      ...t,
      aspek: t.aspek.map((a, idx) =>
        idx === i ? { ...a, [k]: k === "nilai" ? (v === "" ? 0 : Math.max(1, Math.min(10, parseFloat(v) || 0))) : v } : a
      ),
    }));

  const computeWeightedFormStats = (aspekList) => {
    const uVals = (aspekList || []).filter(a => (a.kategori || "umum") !== "khusus" && a.nilai > 0).map(a => Number(a.nilai));
    const kVals = (aspekList || []).filter(a => a.kategori === "khusus" && a.nilai > 0).map(a => Number(a.nilai));
    const rU = uVals.length ? uVals.reduce((s, x) => s + x, 0) / uVals.length : 0;
    const rK = kVals.length ? kVals.reduce((s, x) => s + x, 0) / kVals.length : 0;
    let total = 0;
    if (uVals.length && kVals.length) {
      total = rU * (Number(bobotUmum) / 100) + rK * (Number(bobotKhusus) / 100);
    } else if (uVals.length) {
      total = rU;
    } else if (kVals.length) {
      total = rK;
    }
    return {
      total: total.toFixed(2),
      umum: rU.toFixed(2),
      khusus: rK.toFixed(2),
      hasKhusus: kVals.length > 0,
      hasUmum: uVals.length > 0,
    };
  };

  const tier2Stats = computeWeightedFormStats(tier2Form.aspek);
  const tier1Stats = computeWeightedFormStats(
    isKabidDisiplinOnly ? form.aspek.filter(a => isDisiplinAspek(a.nama, a.kategori)) : form.aspek
  );

  return (
    <div className="p-4 sm:p-8 lg:p-12 max-w-[1400px]">
      <div className="mb-6">
        <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#047857] mb-2">/ 011 — Penilaian</p>
        <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight">Penilaian Pegawai</h1>
        <p className="text-slate-600 mt-2 text-sm">
          Penilaian reguler oleh Atasan Langsung & Tier 2, penilaian Kedisiplinan oleh Kabid SDM, serta kehadiran kegiatan Yayasan.
        </p>
      </div>

      <Tabs defaultValue="penilaian" className="w-full">
        <TabsList className="w-full justify-start bg-transparent border-b border-[#E4E4E7] rounded-none h-auto p-0 gap-0 overflow-x-auto mb-6">
          <TabsTrigger
            value="penilaian"
            data-testid="tab-penilaian-kinerja"
            className="rounded-none border-b-2 border-transparent data-[state=active]:border-[#047857] data-[state=active]:text-[#047857] data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4 py-3 text-sm font-medium whitespace-nowrap"
          >
            <Star size={16} weight="bold" className="mr-2" /> Penilaian Kinerja
          </TabsTrigger>
          {(ratees.length > 0 || tier2Targets.length > 0 || isKabidSDM || user?.role === "viewer") && (
            <TabsTrigger
              value="grid"
              data-testid="tab-penilaian-grid"
              className="rounded-none border-b-2 border-transparent data-[state=active]:border-[#047857] data-[state=active]:text-[#047857] data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4 py-3 text-sm font-medium whitespace-nowrap"
            >
              <TableIcon size={16} weight="bold" className="mr-2" /> Input Grid (Excel)
            </TabsTrigger>
          )}
          <TabsTrigger
            value="kegiatan"
            data-testid="tab-kegiatan-yayasan"
            className="rounded-none border-b-2 border-transparent data-[state=active]:border-[#047857] data-[state=active]:text-[#047857] data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4 py-3 text-sm font-medium whitespace-nowrap"
          >
            <CalendarCheck size={16} weight="bold" className="mr-2" /> Kehadiran Kegiatan Yayasan
          </TabsTrigger>
        </TabsList>

        <TabsContent value="grid" className="mt-0">
          <PenilaianBatchGrid onSaved={load} />
        </TabsContent>

        <TabsContent value="kegiatan" className="mt-0">
          <KegiatanYayasanTab isAdminSDM={isAdminSDM} onAttendanceSaved={load} />
        </TabsContent>

        <TabsContent value="penilaian" className="mt-0">

      {isKabidSDM && (
        <Card className="rounded-sm border border-amber-300 shadow-none bg-amber-50/40 p-5 mb-6" data-testid="penilaian-lock-card">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-amber-800 mb-1 flex items-center gap-1.5">
                <Lock size={13} weight="bold" /> Penguncian Masa Penilaian (Kabid SDM)
              </p>
              <p className="text-xs text-slate-600">
                Kunci masa penilaian yang telah selesai agar nilai tidak dapat diubah lagi oleh penilai.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Select value={String(lockControl.tahun)} onValueChange={v => setLockControl(c => ({ ...c, tahun: Number(v) }))}>
                <SelectTrigger className="w-32 rounded-sm h-9 bg-white font-mono text-xs" data-testid="lock-tahun-select"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {[curYear - 1, curYear, curYear + 1].map(y => (
                    <SelectItem key={y} value={String(y)}>TA {y}/{y + 1}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={lockControl.triwulan} onValueChange={v => setLockControl(c => ({ ...c, triwulan: v }))}>
                <SelectTrigger className="w-32 rounded-sm h-9 bg-white text-xs" data-testid="lock-tw-select"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="TW1">TW1 (Jul–Sep)</SelectItem>
                  <SelectItem value="TW2">TW2 (Okt–Des)</SelectItem>
                  <SelectItem value="TW3">TW3 (Jan–Mar)</SelectItem>
                  <SelectItem value="TW4">TW4 (Apr–Jun)</SelectItem>
                  <SelectItem value="CUSTOM">Kustom</SelectItem>
                </SelectContent>
              </Select>
              {isPeriodLocked(lockControl.tahun, lockControl.triwulan) ? (
                <Button
                  size="sm"
                  variant="outline"
                  data-testid="unlock-period-btn"
                  onClick={() => togglePeriodLock(lockControl.tahun, lockControl.triwulan, false)}
                  className="rounded-sm h-9 border-emerald-400 bg-white text-[#047857] hover:bg-emerald-50"
                >
                  <LockOpen size={14} weight="bold" className="mr-1.5" /> Buka Kunci Periode
                </Button>
              ) : (
                <Button
                  size="sm"
                  data-testid="lock-period-btn"
                  onClick={() => togglePeriodLock(lockControl.tahun, lockControl.triwulan, true)}
                  className="rounded-sm h-9 bg-[#D97706] hover:bg-[#b45309] text-white"
                >
                  <Lock size={14} weight="bold" className="mr-1.5" /> Kunci Masa Penilaian
                </Button>
              )}
            </div>
          </div>
          {locks.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-amber-200/70">
              <span className="text-[11px] font-mono text-slate-600">Periode dikunci:</span>
              {locks.map(l => (
                <Badge key={`${l.tahun}-${l.triwulan}`} variant="outline" className="rounded-sm font-mono text-[10px] border-red-300 bg-red-50 text-[#DC2626] flex items-center gap-1.5">
                  <Lock size={11} weight="bold" /> TA {l.tahun}/{Number(l.tahun) + 1} · {l.triwulan}
                  <button
                    type="button"
                    onClick={() => togglePeriodLock(l.tahun, l.triwulan, false)}
                    className="ml-1 underline hover:text-red-900"
                    title="Buka kunci periode ini"
                  >
                    Buka
                  </button>
                </Badge>
              ))}
            </div>
          )}
        </Card>
      )}

      {!isKabidSDM && locks.length > 0 && (
        <div className="mb-4 p-3 rounded-sm border border-amber-300 bg-amber-50/70 text-xs text-amber-900 flex flex-wrap items-center gap-2">
          <Lock size={15} weight="bold" className="text-amber-700 shrink-0" />
          <span>Masa penilaian dikunci oleh Kabid SDM untuk:</span>
          {locks.map(l => (
            <Badge key={`${l.tahun}-${l.triwulan}`} variant="outline" className="rounded-sm font-mono text-[10px] border-amber-300 bg-white text-amber-900">
              TA {l.tahun}/{Number(l.tahun) + 1} ({l.triwulan})
            </Badge>
          ))}
        </div>
      )}

      {isKabidSDM && (
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 mb-6" data-testid="aspek-master-card">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-100">
            <div>
              <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">Aspek Penilaian (hanya Kabid SDM)</p>
              <p className="text-xs text-slate-600 mt-0.5">
                Pisahkan aspek yang berlaku untuk semua pegawai (<strong>Aspek Umum + Kehadiran Agenda Yayasan</strong>) dan aspek khusus yang dapat dikustomisasi per <strong>Jabatan</strong>.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex flex-wrap items-center gap-2 bg-slate-50 border border-slate-200 rounded-sm px-3 py-1.5 text-xs">
                <span className="font-mono text-slate-600">Aspek Umum:</span>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={bobotUmum}
                  onChange={e => {
                    const v = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                    setBobotUmum(v);
                    setBobotKhusus(Math.round((100 - v) * 100) / 100);
                  }}
                  className="w-14 h-7 text-center font-mono rounded-sm bg-white"
                  data-testid="bobot-umum-input"
                />
                <span className="font-mono text-slate-500">%</span>
                <span className="font-mono text-[#047857]">Khusus:</span>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={bobotKhusus}
                  onChange={e => {
                    const v = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                    setBobotKhusus(v);
                    setBobotUmum(Math.round((100 - v) * 100) / 100);
                  }}
                  className="w-14 h-7 text-center font-mono rounded-sm bg-white"
                  data-testid="bobot-khusus-input"
                />
                <span className="font-mono text-[#047857]">%</span>
                <span className="text-slate-300">|</span>
                <span className="font-mono text-slate-600">Tier 1:</span>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={bobotTier1}
                  onChange={e => {
                    const v = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                    setBobotTier1(v);
                    setBobotTier2(Math.round((100 - v) * 100) / 100);
                  }}
                  className="w-14 h-7 text-center font-mono rounded-sm bg-white"
                  data-testid="bobot-tier1-input"
                />
                <span className="font-mono text-slate-500">%</span>
                <span className="font-mono text-[#0284c7]">Tier 2:</span>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={bobotTier2}
                  onChange={e => {
                    const v = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                    setBobotTier2(v);
                    setBobotTier1(Math.round((100 - v) * 100) / 100);
                  }}
                  className="w-14 h-7 text-center font-mono rounded-sm bg-white"
                  data-testid="bobot-tier2-input"
                />
                <span className="font-mono text-[#0284c7]">%</span>
              </div>
              <Button
                size="sm"
                data-testid="master-aspek-save"
                onClick={saveMaster}
                className="rounded-sm h-9 bg-[#047857] hover:bg-[#065F46] text-white"
              >
                <FloppyDisk size={13} weight="bold" className="mr-1.5" /> Simpan Semua Aspek
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Bagian 1: Aspek Umum */}
            <div data-testid="aspek-umum-section" className="p-4 rounded-sm border border-slate-200 bg-slate-50/40">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-800">1. Aspek Umum ({bobotUmum}%)</p>
                  <p className="text-[11px] text-slate-500">Sama untuk semua jabatan (+ Kehadiran Agenda Yayasan)</p>
                </div>
                <Badge variant="outline" className="rounded-sm text-[10px] font-mono bg-white">
                  {master.filter(x => String(x || "").trim()).length} aspek
                </Badge>
              </div>
              {master.map((n, i) => (
                <div key={i} className="flex gap-2 mb-2">
                  <Input
                    data-testid={`master-aspek-${i}`}
                    value={n}
                    onChange={e => setMaster(master.map((x, idx) => idx === i ? e.target.value : x))}
                    className="rounded-sm h-9 bg-white"
                    placeholder="Nama aspek umum"
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    data-testid={`master-aspek-del-${i}`}
                    onClick={() => setMaster(master.filter((_, idx) => idx !== i))}
                    className="h-9 w-9 text-slate-400 hover:text-[#DC2626]"
                  >
                    <Trash size={14} weight="bold" />
                  </Button>
                </div>
              ))}
              <Button
                variant="outline"
                size="sm"
                data-testid="master-aspek-add"
                onClick={() => setMaster([...master, ""])}
                className="rounded-sm border-dashed h-9 mt-2 bg-white"
              >
                <Plus size={12} weight="bold" className="mr-1.5" /> Tambah Aspek Umum
              </Button>
            </div>

            {/* Bagian 2: Aspek Khusus per Jabatan */}
            <div data-testid="aspek-khusus-section" className="p-4 rounded-sm border border-emerald-200 bg-emerald-50/20">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#047857]">2. Aspek Khusus ({bobotKhusus}%)</p>
                  <p className="text-[11px] text-slate-500">Kustomisasi aspek tambahan khusus jabatan tertentu</p>
                </div>
                <Badge variant="outline" className="rounded-sm text-[10px] font-mono border-emerald-300 bg-white text-[#047857]">
                  {Object.values(khususMap).filter(arr => Array.isArray(arr) && arr.some(x => String(x || "").trim())).length} jabatan dikustom
                </Badge>
              </div>

              <div className="mb-3">
                <Label className="text-xs mb-1.5 block">Pilih Jabatan</Label>
                <Select value={selectedJabatan} onValueChange={setSelectedJabatan}>
                  <SelectTrigger data-testid="khusus-jabatan-select" className="rounded-sm h-9 bg-white">
                    <SelectValue placeholder="Pilih jabatan..." />
                  </SelectTrigger>
                  <SelectContent>
                    {jabatans.map(j => {
                      const cnt = (khususMap[j] || []).filter(x => String(x || "").trim()).length;
                      return (
                        <SelectItem key={j} value={j}>
                          {j}{cnt > 0 ? ` (${cnt} aspek khusus)` : ""}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </div>

              {Object.entries(khususMap).some(([, arr]) => Array.isArray(arr) && arr.some(x => String(x || "").trim())) && (
                <div className="flex flex-wrap gap-1.5 mb-3">
                  {Object.entries(khususMap).map(([jab, arr]) => {
                    const cnt = (arr || []).filter(x => String(x || "").trim()).length;
                    if (!cnt) return null;
                    const active = jab === selectedJabatan;
                    return (
                      <button
                        key={jab}
                        type="button"
                        onClick={() => setSelectedJabatan(jab)}
                        className={`px-2 py-0.5 rounded-sm border text-[10px] font-mono transition ${
                          active
                            ? "border-[#047857] bg-[#047857] text-white"
                            : "border-emerald-300 bg-white text-[#047857] hover:bg-emerald-50"
                        }`}
                      >
                        {jab} ({cnt})
                      </button>
                    );
                  })}
                </div>
              )}

              {selectedJabatan ? (
                <>
                  {(khususMap[selectedJabatan] || []).length === 0 ? (
                    <p className="text-xs text-slate-500 italic py-2">
                      Belum ada aspek khusus untuk jabatan <strong>{selectedJabatan}</strong>. Klik tombol di bawah untuk menambah.
                    </p>
                  ) : (
                    (khususMap[selectedJabatan] || []).map((n, i) => (
                      <div key={i} className="flex gap-2 mb-2">
                        <Input
                          data-testid={`khusus-aspek-${i}`}
                          value={n}
                          onChange={e =>
                            setKhususMap(prev => ({
                              ...prev,
                              [selectedJabatan]: (prev[selectedJabatan] || []).map((x, idx) => idx === i ? e.target.value : x),
                            }))
                          }
                          className="rounded-sm h-9 bg-white"
                          placeholder={`Aspek khusus untuk ${selectedJabatan}`}
                        />
                        <Button
                          variant="ghost"
                          size="icon"
                          data-testid={`khusus-aspek-del-${i}`}
                          onClick={() =>
                            setKhususMap(prev => ({
                              ...prev,
                              [selectedJabatan]: (prev[selectedJabatan] || []).filter((_, idx) => idx !== i),
                            }))
                          }
                          className="h-9 w-9 text-slate-400 hover:text-[#DC2626]"
                        >
                          <Trash size={14} weight="bold" />
                        </Button>
                      </div>
                    ))
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    data-testid="khusus-aspek-add"
                    onClick={() =>
                      setKhususMap(prev => ({
                        ...prev,
                        [selectedJabatan]: [...(prev[selectedJabatan] || []), ""],
                      }))
                    }
                    className="rounded-sm border-dashed border-emerald-400 text-[#047857] hover:bg-emerald-50 h-9 mt-2 bg-white"
                  >
                    <Plus size={12} weight="bold" className="mr-1.5" /> Tambah Aspek Khusus ({selectedJabatan})
                  </Button>
                </>
              ) : (
                <p className="text-xs text-slate-400 font-mono">Belum ada data master jabatan.</p>
              )}
            </div>
          </div>
        </Card>
      )}

      {!isViewer && (isKabidSDM || ratees.length > 0 || editingTier1Id) && (
        <Card id="penilaian-tier1-card" className={`rounded-sm border shadow-none bg-white p-6 mb-6 ${editingTier1Id ? "border-[#047857] bg-emerald-50/30" : tier1LockedDoc ? "border-red-300 bg-red-50/20" : "border-[#E4E4E7]"}`}>
          <div className="flex items-center justify-between gap-2 flex-wrap mb-4">
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500">
              {editingTier1Id
                ? `Edit Nilai Tier 1 — ${form.periode}`
                : `Penilaian Reguler Baru ${isKabidSDM ? "(Kabid SDM — Bawahan Langsung & Pegawai)" : "(sebagai Atasan Langsung)"}`}
            </p>
            {(tier1LockedDoc || isPeriodLocked(form.tahun, form.triwulan)) && (
              <Badge variant="outline" className="rounded-sm text-[10px] font-mono border-red-300 bg-red-50 text-[#DC2626]">
                <Lock size={11} weight="bold" className="mr-1" /> Penilaian Dikunci Kabid SDM
              </Badge>
            )}
          </div>
          {editingTier1Id && !tier1LockedDoc && (
            <div className="mb-4 p-2.5 rounded-sm border border-emerald-300 bg-emerald-50/80 text-xs text-emerald-900 font-mono">
              Menampilkan penilaian Tier 1 terdahulu untuk periode <strong>{form.periode}</strong>. Anda dapat langsung mengubah nilai lalu klik <strong>Simpan Perubahan Tier 1</strong>.
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-4">
            <div className="md:col-span-2">
              <Label className="text-xs mb-1.5 block">Pegawai</Label>
              <Select
                value={form.pegawai_id}
                onValueChange={v => {
                  setKabidFullTier1(false);
                  applyTier1Match(v, form.tahun, form.triwulan, form.periode, form.tanggal_mulai, form.tanggal_selesai);
                }}
              >
                <SelectTrigger data-testid="p-pegawai" className="rounded-sm h-9">
                  <SelectValue placeholder="Pilih pegawai" />
                </SelectTrigger>
                <SelectContent>
                  {directSubs.map(e => (
                    <SelectItem key={e.id} value={e.id}>
                      ★ {e.nama} — {e.jabatan} (Bawahan Langsung)
                    </SelectItem>
                  ))}
                  {otherEmps.map(e => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.nama} — {e.jabatan} (Kedisiplinan &amp; Kehadiran)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs mb-1.5 block">Triwulan (Tahun Pelajaran)</Label>
              <Select value={form.triwulan} onValueChange={v => updatePeriodSelection(form.tahun, v)}>
                <SelectTrigger className="rounded-sm h-9" data-testid="p-triwulan">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="TW1">Triwulan 1 (Jul–Sep)</SelectItem>
                  <SelectItem value="TW2">Triwulan 2 (Okt–Des)</SelectItem>
                  <SelectItem value="TW3">Triwulan 3 (Jan–Mar)</SelectItem>
                  <SelectItem value="TW4">Triwulan 4 (Apr–Jun)</SelectItem>
                  <SelectItem value="CUSTOM">Kustom / Lainnya</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs mb-1.5 block">Awal TA ({form.tahun}/{Number(form.tahun) + 1})</Label>
              <Input
                type="number"
                min={2020}
                max={2099}
                value={form.tahun}
                onChange={e => updatePeriodSelection(Number(e.target.value) || curYear, form.triwulan)}
                className="rounded-sm h-9 font-mono"
                data-testid="p-tahun"
              />
            </div>
            <div>
              <Label className="text-xs mb-1.5 block">Awal Masa Penilaian</Label>
              <Input
                type="date"
                value={form.tanggal_mulai || ""}
                onChange={e => setForm({ ...form, tanggal_mulai: e.target.value })}
                className="rounded-sm h-9 font-mono text-xs"
                data-testid="p-tgl-mulai"
              />
            </div>
            <div>
              <Label className="text-xs mb-1.5 block">Akhir Masa Penilaian</Label>
              <Input
                type="date"
                value={form.tanggal_selesai || ""}
                onChange={e => setForm({ ...form, tanggal_selesai: e.target.value })}
                className="rounded-sm h-9 font-mono text-xs"
                data-testid="p-tgl-selesai"
              />
            </div>
            <div className="md:col-span-2">
              <Label className="text-xs mb-1.5 block">Label Periode</Label>
              <Input value={form.periode} onChange={e => setForm({ ...form, periode: e.target.value })} className="rounded-sm h-9" />
            </div>
          </div>

          {isKabidSDM && empPresensi && (
            <div className="mb-4 p-3 rounded-sm border border-emerald-200 bg-emerald-50/60 flex flex-wrap items-center gap-4 text-xs text-emerald-950">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#047857]">
                <ClockCounterClockwise size={15} weight="bold" />
                Presensi ({empPresensi.tanggal_mulai} s/d {empPresensi.tanggal_selesai}):
              </span>
              <span className="font-mono">Hadir: <strong>{empPresensi.total_hadir} hari</strong></span>
              <span className="font-mono">Terlambat: <strong className={empPresensi.total_terlambat > 0 ? "text-amber-700" : "text-emerald-700"}>{empPresensi.total_terlambat}×</strong></span>
              <span className="font-mono">Total Menit Telat: <strong>{empPresensi.total_menit_terlambat} mnt</strong></span>
            </div>
          )}

          {isKabidSDM && form.pegawai_id && !isDirectRatee && !editingTier1Id && (
            <div className="mb-4 p-3 rounded-sm border border-purple-200 bg-purple-50/70 flex flex-wrap items-center justify-between gap-2 text-xs text-purple-950" data-testid="kabid-disiplin-only-banner">
              <span>
                <strong>Mode Penilaian Kedisiplinan &amp; Kehadiran (Kabid SDM):</strong> Pegawai ini bukan bawahan langsung Anda, sehingga Anda cukup menilai aspek <strong>Kedisiplinan &amp; Kehadiran</strong> saja.
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setKabidFullTier1(v => !v)}
                className="rounded-sm h-7 text-[11px] border-purple-300 bg-white text-purple-800 hover:bg-purple-100"
              >
                {kabidFullTier1 ? "Kembali ke Kedisiplinan Saja" : "Isi Semua Aspek (Wakil Tier 1)"}
              </Button>
            </div>
          )}

          {(() => {
            const tier1Jab = getEmployeeJabatan(form.pegawai_id);
            const discIndices = form.aspek.map((a, idx) => ({ a, idx })).filter(({ a }) => isDisiplinAspek(a.nama, a.kategori));
            const umumIndices = form.aspek.map((a, idx) => ({ a, idx })).filter(({ a }) => (a.kategori || "umum") !== "khusus");
            const khususIndices = form.aspek.map((a, idx) => ({ a, idx })).filter(({ a }) => a.kategori === "khusus");
            const renderRow = ({ a, idx }) => {
              const isDisc = isDisiplinAspek(a.nama, a.kategori);
              return (
                <div key={idx} className="grid grid-cols-12 gap-2 mb-2 items-center">
                  <div className="col-span-8 sm:col-span-9 flex items-center gap-2">
                    <Input value={a.nama} readOnly className={`rounded-sm h-9 ${a.kategori === "khusus" ? "bg-emerald-50/50 border-emerald-200" : "bg-slate-50"}`} data-testid={`aspek-nama-${idx}`} />
                    {a.kategori === "khusus" && (
                      <Badge variant="outline" className="hidden sm:inline-flex shrink-0 rounded-sm text-[9px] font-mono border-emerald-300 bg-emerald-50 text-[#047857]">
                        Khusus Jabatan
                      </Badge>
                    )}
                    {isDisc && (
                      <Badge variant="outline" className="hidden sm:inline-flex shrink-0 rounded-sm text-[9px] font-mono border-purple-300 bg-purple-50 text-purple-800">
                        {isKabidSDM ? "Dinilai Kabid SDM" : "Opsional (Dinilai Kabid SDM)"}
                      </Badge>
                    )}
                  </div>
                  <div className="col-span-4 sm:col-span-3">
                    <Input
                      type="number"
                      min={1}
                      max={10}
                      step="0.5"
                      disabled={Boolean(tier1LockedDoc) || (isPeriodLocked(form.tahun, form.triwulan) && !editingTier1Id)}
                      value={a.nilai || ""}
                      onChange={e => setAspek(idx, "nilai", e.target.value)}
                      className="rounded-sm h-9 font-mono text-center"
                      placeholder={!isKabidSDM && isDisc ? "Opsional" : "1-10"}
                      data-testid={`aspek-nilai-${idx}`}
                    />
                  </div>
                </div>
              );
            };
            if (isKabidDisiplinOnly) {
              return (
                <>
                  <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-purple-800 mb-2">
                    Penilaian Kedisiplinan &amp; Kehadiran — Kabid SDM (Skala 1-10)
                  </p>
                  {discIndices.map(renderRow)}
                </>
              );
            }
            return (
              <>
                <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-2">
                  Aspek Umum — Semua Jabatan (Skala 1-10)
                </p>
                {umumIndices.map(renderRow)}
                {khususIndices.length > 0 ? (
                  <div className="mt-4 pt-3 border-t border-emerald-100">
                    <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-[#047857] font-semibold mb-2">
                      Aspek Khusus Jabatan: {tier1Jab || "Terpilih"} (Skala 1-10)
                    </p>
                    {khususIndices.map(renderRow)}
                  </div>
                ) : tier1Jab ? (
                  <p className="text-[11px] font-mono text-slate-400 mt-2 mb-2">
                    Tidak ada aspek khusus tambahan untuk jabatan {tier1Jab}.
                  </p>
                ) : null}
              </>
            );
          })()}
          <div className="mb-3">
            <Label className="text-xs mb-1.5 block">Catatan</Label>
            <Textarea rows={2} disabled={Boolean(tier1LockedDoc) || (isPeriodLocked(form.tahun, form.triwulan) && !editingTier1Id)} value={form.catatan} onChange={e => setForm({ ...form, catatan: e.target.value })} className="rounded-sm" />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
            <div className="text-sm">
              Rata-rata Terbobot: <span className="font-mono font-bold text-lg text-[#047857]">{tier1Stats.total}</span>
              {tier1Stats.hasKhusus && (
                <span className="block text-[11px] font-mono text-slate-500">
                  Umum ({bobotUmum}%): {tier1Stats.umum} · Khusus ({bobotKhusus}%): {tier1Stats.khusus}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {editingTier1Id && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setEditingTier1Id(null);
                    setTier1LockedDoc(null);
                    const resetTw = defaultTriwulan();
                    const resetDates = getTriwulanDates(resetTw, curYear);
                    setForm({
                      pegawai_id: "",
                      tahun: curYear,
                      triwulan: resetTw,
                      tanggal_mulai: resetDates.start,
                      tanggal_selesai: resetDates.end,
                      periode: resetDates.label,
                      aspek: master.map(nama => ({ nama, kategori: "umum", nilai: 0 })),
                      catatan: "",
                    });
                  }}
                >
                  Batal Edit
                </Button>
              )}
              <Button data-testid="p-submit" onClick={submit} disabled={Boolean(tier1LockedDoc) || (isPeriodLocked(form.tahun, form.triwulan) && !editingTier1Id)} className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white">
                <FloppyDisk size={14} weight="bold" className="mr-2" />
                {editingTier1Id ? "Simpan Perubahan Tier 1" : isKabidDisiplinOnly ? "Simpan Nilai Kedisiplinan" : "Simpan Penilaian"}
              </Button>
            </div>
          </div>
        </Card>
      )}

      {!isViewer && (isKabidSDM || tier2Targets.length > 0 || tier2Form.id) && (
        <Card id="penilaian-tier2-card" data-testid="tier2-card" className="rounded-sm border border-[#0EA5E9] shadow-none bg-sky-50/70 p-6 mb-6">
          <div className="flex items-center justify-between gap-2 flex-wrap mb-4">
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-[#0284c7]">
              Menu Penilaian Tier 2 {isKabidSDM ? "(Kabid SDM / Penilai Tier 2)" : "(Atasan Tidak Langsung / Penilai Tier 2)"}
            </p>
            <Badge variant="outline" className="rounded-sm text-[10px] font-mono border-[#0EA5E9] text-[#0284c7] bg-white">
              {tier2Targets.length} Pegawai Target Tier 2
            </Badge>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-4">
            <div className="md:col-span-2">
              <Label className="text-xs mb-1.5 block">Pegawai (Target Penilai Tier 2)</Label>
              <Select
                value={tier2Form.pegawai_id}
                onValueChange={v => applyTier2Match(v, tier2Form.tahun, tier2Form.triwulan, tier2Form.periode, tier2Form.tanggal_mulai, tier2Form.tanggal_selesai)}
              >
                <SelectTrigger data-testid="tier2-pegawai" className="rounded-sm h-9 bg-white">
                  <SelectValue placeholder="Pilih pegawai untuk dinilai Tier 2" />
                </SelectTrigger>
                <SelectContent>
                  {tier2Targets.map(e => {
                    const existingRow = findMatchingAppraisal(allItems, e.id, tier2Form.tahun, tier2Form.triwulan, tier2Form.periode);
                    const tag = existingRow?.aspek_atasan_tidak_langsung?.length
                      ? " • Sudah Dinilai Tier 2"
                      : existingRow?.can_tier2
                      ? " • Tier 1 Selesai"
                      : "";
                    return (
                      <SelectItem key={e.id} value={e.id}>
                        {e.nama} — {e.jabatan} ({e.unit}){tag}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs mb-1.5 block">Triwulan (Tahun Pelajaran)</Label>
              <Select value={tier2Form.triwulan} onValueChange={v => updateTier2PeriodSelection(tier2Form.tahun, v)}>
                <SelectTrigger className="rounded-sm h-9 bg-white" data-testid="tier2-triwulan">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="TW1">Triwulan 1 (Jul–Sep)</SelectItem>
                  <SelectItem value="TW2">Triwulan 2 (Okt–Des)</SelectItem>
                  <SelectItem value="TW3">Triwulan 3 (Jan–Mar)</SelectItem>
                  <SelectItem value="TW4">Triwulan 4 (Apr–Jun)</SelectItem>
                  <SelectItem value="CUSTOM">Kustom / Lainnya</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs mb-1.5 block">Awal TA ({tier2Form.tahun}/{Number(tier2Form.tahun) + 1})</Label>
              <Input
                type="number"
                min={2020}
                max={2099}
                value={tier2Form.tahun}
                onChange={e => updateTier2PeriodSelection(Number(e.target.value) || curYear, tier2Form.triwulan)}
                className="rounded-sm h-9 font-mono bg-white"
              />
            </div>
            <div>
              <Label className="text-xs mb-1.5 block">Awal Masa Penilaian</Label>
              <Input
                type="date"
                value={tier2Form.tanggal_mulai || ""}
                onChange={e => setTier2Form({ ...tier2Form, tanggal_mulai: e.target.value })}
                className="rounded-sm h-9 font-mono text-xs bg-white"
              />
            </div>
            <div>
              <Label className="text-xs mb-1.5 block">Akhir Masa Penilaian</Label>
              <Input
                type="date"
                value={tier2Form.tanggal_selesai || ""}
                onChange={e => setTier2Form({ ...tier2Form, tanggal_selesai: e.target.value })}
                className="rounded-sm h-9 font-mono text-xs bg-white"
              />
            </div>
            <div className="md:col-span-2">
              <Label className="text-xs mb-1.5 block">Label Periode</Label>
              <Input value={tier2Form.periode} onChange={e => setTier2Form({ ...tier2Form, periode: e.target.value })} className="rounded-sm h-9 bg-white" />
            </div>
          </div>

          {tier2Form.isLocked && (
            <div className="mb-4 p-2.5 rounded-sm border border-red-300 bg-red-50 text-xs text-[#DC2626] font-mono flex items-center gap-2">
              <Lock size={14} weight="bold" /> Penilaian Tier 2 periode ini sudah dikunci oleh Kabid SDM dan tidak dapat diubah.
            </div>
          )}
          {tier2Form.isEditingExisting && !tier2Form.isLocked && (
            <div className="mb-4 p-2.5 rounded-sm border border-sky-300 bg-white text-xs text-sky-900 font-mono">
              Menampilkan nilai Tier 2 terdahulu (<strong>{tier2Form.periode}</strong>) — Anda dapat mengedit dan menyimpan perubahan.
            </div>
          )}
          {selectedTier2Row && (
            <div className="mb-4 p-2.5 rounded-sm border border-sky-200 bg-white/90 flex flex-wrap items-center gap-4 text-xs text-slate-700">
              <span className="font-semibold text-sky-900">
                {selectedTier2Row.aspek_atasan?.length
                  ? <>Melanjutkan Penilaian Tier 1 ({selectedTier2Row.periode}) · Nilai Atasan: <strong>{Number(selectedTier2Row.rata_atasan || 0).toFixed(2)}</strong></>
                  : <>Data Penilaian ({selectedTier2Row.periode})</>}
              </span>
              {Number(selectedTier2Row.nilai_disiplin_kabid || 0) > 0 && (
                <span className="font-mono text-purple-800 bg-purple-50 border border-purple-200 px-2 py-0.5 rounded-sm">
                  Disiplin Kabid SDM: <strong>{Number(selectedTier2Row.nilai_disiplin_kabid).toFixed(1)}</strong> (otomatis disalin)
                </span>
              )}
              {selectedTier2Row.presensi_ringkas && (
                <>
                  <span className="font-mono">Hadir: <strong>{selectedTier2Row.presensi_ringkas.hadir} hari</strong></span>
                  <span className="font-mono">Terlambat: <strong>{selectedTier2Row.presensi_ringkas.terlambat}× ({selectedTier2Row.presensi_ringkas.menit_terlambat} mnt)</strong></span>
                </>
              )}
            </div>
          )}

          {(() => {
            const tier2Jab = getEmployeeJabatan(tier2Form.pegawai_id, selectedTier2Row?.pegawai?.jabatan);
            const umumIndices = tier2Form.aspek.map((a, idx) => ({ a, idx })).filter(({ a }) => (a.kategori || "umum") !== "khusus");
            const khususIndices = tier2Form.aspek.map((a, idx) => ({ a, idx })).filter(({ a }) => a.kategori === "khusus");
            const kabidDiscVal = Number(tier2Form.kabidDisiplin || selectedTier2Row?.nilai_disiplin_kabid || 0);
            const renderTier2Row = ({ a, idx }) => {
              const isDisc = isDisiplinAspek(a.nama, a.kategori);
              const autoFromKabid = isDisc && kabidDiscVal > 0;
              return (
                <div key={idx} className="grid grid-cols-12 gap-2 mb-2 items-center">
                  <div className="col-span-8 flex items-center gap-2">
                    <Input value={a.nama} readOnly className={`rounded-sm h-9 ${a.kategori === "khusus" ? "bg-emerald-50/70 border-emerald-200" : "bg-white/80"}`} />
                    {a.kategori === "khusus" && (
                      <Badge variant="outline" className="hidden sm:inline-flex shrink-0 rounded-sm text-[9px] font-mono border-emerald-300 bg-white text-[#047857]">
                        Khusus Jabatan
                      </Badge>
                    )}
                    {autoFromKabid ? (
                      <Badge variant="outline" className="hidden sm:inline-flex shrink-0 rounded-sm text-[9px] font-mono border-purple-300 bg-purple-50 text-purple-800">
                        Otomatis Kabid SDM: {kabidDiscVal.toFixed(1)}
                      </Badge>
                    ) : isDisc && !isKabidSDM ? (
                      <Badge variant="outline" className="hidden sm:inline-flex shrink-0 rounded-sm text-[9px] font-mono border-purple-300 bg-white text-purple-700">
                        Otomatis jika Kabid sudah menilai
                      </Badge>
                    ) : null}
                  </div>
                  <div className="col-span-4">
                    <Input
                      type="number"
                      min={1}
                      max={10}
                      step="0.5"
                      disabled={Boolean(tier2Form.isLocked) || autoFromKabid}
                      value={autoFromKabid ? kabidDiscVal : (a.nilai || "")}
                      onChange={e => set2Aspek(idx, "nilai", e.target.value)}
                      className={`rounded-sm h-9 font-mono text-center ${autoFromKabid ? "bg-purple-50 text-purple-900 font-bold border-purple-300" : "bg-white"}`}
                      placeholder={!isKabidSDM && isDisc ? "Opsional" : "1-10"}
                      title={autoFromKabid ? "Nilai Kedisiplinan & Kehadiran otomatis sama dengan nilai dari Kabid SDM" : undefined}
                      data-testid={`tier2-aspek-nilai-${idx}`}
                    />
                  </div>
                </div>
              );
            };
            return (
              <>
                <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-2">Aspek Umum Tier 2 (skala 1-10)</p>
                {umumIndices.map(renderTier2Row)}
                {khususIndices.length > 0 ? (
                  <div className="mt-4 pt-3 border-t border-sky-200/70">
                    <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-[#0284c7] font-semibold mb-2">
                      Aspek Khusus Jabatan: {tier2Jab || "Terpilih"} (skala 1-10)
                    </p>
                    {khususIndices.map(renderTier2Row)}
                  </div>
                ) : tier2Jab ? (
                  <p className="text-[11px] font-mono text-slate-500 mt-2 mb-2">
                    Tidak ada aspek khusus tambahan untuk jabatan {tier2Jab}.
                  </p>
                ) : null}
              </>
            );
          })()}
          <div className="mb-3">
            <Label className="text-xs mb-1.5 block">Catatan Atasan Tidak Langsung / Tier 2</Label>
            <Textarea rows={2} value={tier2Form.catatan || ""} onChange={e => setTier2Form({ ...tier2Form, catatan: e.target.value })} className="rounded-sm bg-white" />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-sky-200/70">
            <div className="text-sm">
              Rata-rata Tier 2 Terbobot: <span className="font-mono font-bold text-lg text-[#0284c7]">{tier2Stats.total}</span>
              {tier2Stats.hasKhusus && (
                <span className="block text-[11px] font-mono text-slate-600">
                  Umum ({bobotUmum}%): {tier2Stats.umum} · Khusus ({bobotKhusus}%): {tier2Stats.khusus}
                </span>
              )}
            </div>
            <div className="flex gap-2">
              {(tier2Form.pegawai_id || tier2Form.id) && (
                <Button
                  variant="ghost"
                  onClick={() => setTier2Form(f => ({ ...f, id: null, pegawai_id: "", aspek: master.map(nama => ({ nama, kategori: "umum", nilai: 0 })), catatan: "", presensi_ringkas: null, isEditingExisting: false, isLocked: false }))}
                >
                  Reset
                </Button>
              )}
              <Button data-testid="tier2-submit" onClick={submitTier2} disabled={Boolean(tier2Form.isLocked)} className="rounded-sm bg-[#0EA5E9] hover:bg-[#0284c7] text-white">
                <FloppyDisk size={14} weight="bold" className="mr-2" /> {tier2Form.isEditingExisting ? "Simpan Perubahan Tier 2" : "Simpan Penilaian Tier 2"}
              </Button>
            </div>
          </div>
        </Card>
      )}

      <RekapPenilaianCard reloadKey={reloadKey} />
      {!isKabidSDM && (
        <div className="mb-4 p-3 rounded-sm border border-emerald-200 bg-emerald-50/60 text-xs text-emerald-900 flex items-center gap-2">
          <CheckCircle size={15} weight="bold" className="text-[#047857] shrink-0" />
          <span>Hasil penilaian kinerja pribadi baru dapat dilihat oleh pegawai bersangkutan setelah berstatus <strong>Approved / Disetujui</strong> oleh Kabid SDM.</span>
        </div>
      )}
      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-x-auto">
        <div className="p-4 border-b border-[#E4E4E7] flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-display text-lg font-bold flex items-center gap-2">
            <Star size={18} weight="bold" /> Rekap Penilaian
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            {isKabidSDM && items.some(x => !x.is_approved && x.status === "selesai") && (
              <Button
                size="sm"
                onClick={bulkApproveSelesai}
                data-testid="bulk-approve-penilaian-btn"
                className="rounded-sm h-8 text-xs bg-[#047857] hover:bg-[#065F46] text-white"
              >
                <CheckCircle size={13} weight="bold" className="mr-1.5" />
                Setujui Semua ({items.filter(x => !x.is_approved && x.status === "selesai").length})
              </Button>
            )}
            <Select value={filterTw} onValueChange={setFilterTw}>
              <SelectTrigger className="w-40 rounded-sm h-8 text-xs">
                <SelectValue placeholder="Semua Triwulan" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Semua Triwulan</SelectItem>
                <SelectItem value="TW1">TW1 (Jul–Sep)</SelectItem>
                <SelectItem value="TW2">TW2 (Okt–Des)</SelectItem>
                <SelectItem value="TW3">TW3 (Jan–Mar)</SelectItem>
                <SelectItem value="TW4">TW4 (Apr–Jun)</SelectItem>
                <SelectItem value="CUSTOM">Kustom</SelectItem>
              </SelectContent>
            </Select>
            <Select value={filterTahun} onValueChange={setFilterTahun}>
              <SelectTrigger className="w-36 rounded-sm h-8 text-xs font-mono">
                <SelectValue placeholder="Semua Tahun" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Semua TA</SelectItem>
                {[curYear - 1, curYear, curYear + 1].map(y => (
                  <SelectItem key={y} value={String(y)}>TA {y}/{y + 1}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <Table>
          <TableHeader>
            <TableRow className="border-[#E4E4E7] bg-slate-50/80 hover:bg-slate-50/80">
              <TableHead>Pegawai</TableHead>
              <TableHead>Periode</TableHead>
              <TableHead className="text-right">Nilai Atasan ({bobotTier1}%)</TableHead>
              <TableHead className="text-right">Nilai Tier 2 ({bobotTier2}%)</TableHead>
              <TableHead className="text-right">Disiplin (Kabid SDM)</TableHead>
              <TableHead className="text-right">Kegiatan Yayasan</TableHead>
              <TableHead className="text-right">Rata Akhir</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Aksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="text-center py-8 text-slate-400 font-mono text-xs">
                  Belum ada penilaian.
                </TableCell>
              </TableRow>
            ) : (
              items.map(p => (
                <TableRow key={p.id} className="border-[#E4E4E7]">
                  <TableCell className="font-medium">
                    {p.pegawai?.nama || "-"}
                    {p.presensi_ringkas && (
                      <span className="block text-[10px] font-mono text-slate-500 mt-0.5">
                        Hadir {p.presensi_ringkas.hadir} hr · Telat {p.presensi_ringkas.terlambat}× ({p.presensi_ringkas.menit_terlambat} mnt)
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-sm">
                    <div>{p.periode}</div>
                    {p.tanggal_mulai && p.tanggal_selesai && (
                      <div className="text-[10px] text-slate-500 mt-0.5">{p.tanggal_mulai} s/d {p.tanggal_selesai}</div>
                    )}
                  </TableCell>
                  <TableCell className="text-right font-mono">{p.rata_atasan ? p.rata_atasan.toFixed(2) : "—"}</TableCell>
                  <TableCell className="text-right font-mono">
                    {p.rata_atasan_tidak_langsung ? p.rata_atasan_tidak_langsung.toFixed(2) : "—"}
                  </TableCell>
                  <TableCell className="text-right font-mono">
                    {p.nilai_disiplin_kabid > 0 ? (
                      <Badge variant="outline" className="rounded-sm text-[10px] font-mono border-purple-300 bg-purple-50 text-purple-800">
                        {Number(p.nilai_disiplin_kabid).toFixed(1)}
                      </Badge>
                    ) : (
                      <span className="text-xs text-slate-400 italic">Menunggu Kabid</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs">
                    {p.kegiatan_yayasan?.total > 0 ? (
                      <Badge
                        variant="outline"
                        className="rounded-sm text-[10px] font-mono border-emerald-200 bg-emerald-50 text-[#047857]"
                        title={`Hadir ${p.kegiatan_yayasan.hadir} dari ${p.kegiatan_yayasan.total} kegiatan (${p.kegiatan_yayasan.persen}%)`}
                      >
                        {p.kegiatan_yayasan.hadir}/{p.kegiatan_yayasan.total} · {Number(p.kegiatan_yayasan.nilai).toFixed(2)}
                      </Badge>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right font-mono font-bold text-[#047857]">
                    {p.rata_akhir.toFixed(2)}
                    {p.rata_khusus > 0 && (
                      <span className="block text-[9px] font-normal text-slate-500">
                        U({p.bobot_umum ?? 60}%): {Number(p.rata_umum || 0).toFixed(2)} · K({p.bobot_khusus ?? 40}%): {Number(p.rata_khusus || 0).toFixed(2)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-1">
                      <Badge
                        variant="outline"
                        className={`rounded-sm text-[9px] font-mono uppercase tracking-wider inline-flex items-center gap-1 ${
                          p.is_approved || p.status === "approved" || p.status === "disetujui"
                            ? "border-[#047857] text-[#047857] bg-emerald-50"
                            : p.status === "selesai"
                            ? "border-[#16A34A] text-[#16A34A] bg-green-50"
                            : p.status === "menunggu_tier_1"
                            ? "border-[#0EA5E9] text-[#0284c7] bg-sky-50"
                            : "border-[#D97706] text-[#D97706] bg-amber-50"
                        }`}
                      >
                        {(p.is_approved || p.status === "approved" || p.status === "disetujui") && (
                          <CheckCircle size={10} weight="bold" />
                        )}
                        {p.is_approved || p.status === "approved" || p.status === "disetujui"
                          ? "Approved"
                          : p.status === "selesai"
                          ? "Selesai"
                          : p.status === "menunggu_tier_1"
                          ? "Menunggu Tier 1"
                          : "Menunggu Tier 2"}
                      </Badge>
                      {p.is_locked && (
                        <Badge variant="outline" className="rounded-sm text-[9px] font-mono uppercase border-red-300 bg-red-50 text-[#DC2626]" title="Penilaian dikunci oleh Kabid SDM">
                          <Lock size={10} weight="bold" className="mr-0.5" /> Terkunci
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      {p.can_disiplin_kabid && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setDisiplinModal(p);
                            setDisiplinForm({
                              nilai_disiplin: p.nilai_disiplin_kabid > 0 ? String(p.nilai_disiplin_kabid) : "",
                              catatan: p.catatan_disiplin_kabid || "",
                            });
                          }}
                          className="rounded-sm border-purple-300 text-purple-800 hover:bg-purple-50 h-7 text-[10px]"
                        >
                          <ShieldCheck size={12} weight="bold" className="mr-1" />
                          {p.nilai_disiplin_kabid > 0 ? "Edit Disiplin" : "Nilai Disiplin"}
                        </Button>
                      )}
                      {p.can_tier1 && (
                        <Button
                          size="sm"
                          onClick={() => {
                            setEditingTier1Id(null);
                            setTier1LockedDoc(null);
                            setForm(f => ({
                              ...f,
                              pegawai_id: p.pegawai_id,
                              tahun: p.tahun || curYear,
                              triwulan: p.triwulan || initTw,
                              tanggal_mulai: p.tanggal_mulai || f.tanggal_mulai,
                              tanggal_selesai: p.tanggal_selesai || f.tanggal_selesai,
                              periode: p.periode || f.periode,
                              aspek: buildFormAspects(p.pegawai_id, [], p.pegawai?.jabatan),
                            }));
                            document.getElementById("penilaian-tier1-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
                          }}
                          className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white h-7 text-[10px]"
                        >
                          Nilai Tier 1
                        </Button>
                      )}
                      {p.can_edit_tier1 && (
                        <Button
                          size="sm"
                          variant="outline"
                          data-testid={`edit-tier1-btn-${p.id}`}
                          onClick={() => {
                            const mergedAspek = buildFormAspects(p.pegawai_id, p.aspek_atasan || [], p.pegawai?.jabatan);
                            setEditingTier1Id(p.id);
                            setTier1LockedDoc(null);
                            setForm({
                              pegawai_id: p.pegawai_id,
                              tahun: p.tahun || curYear,
                              triwulan: p.triwulan || initTw,
                              tanggal_mulai: p.tanggal_mulai || initDates.start,
                              tanggal_selesai: p.tanggal_selesai || initDates.end,
                              periode: p.periode || initDates.label,
                              aspek: mergedAspek,
                              catatan: p.catatan_atasan || "",
                            });
                            document.getElementById("penilaian-tier1-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
                          }}
                          className="rounded-sm border-emerald-300 text-[#047857] hover:bg-emerald-50 h-7 text-[10px]"
                        >
                          <PencilSimple size={12} weight="bold" className="mr-1" /> Edit Tier 1
                        </Button>
                      )}
                      {p.can_tier2 && (
                        <Button
                          size="sm"
                          data-testid={`tier2-btn-${p.id}`}
                          onClick={() => {
                            const kabidDisc = Number(p.nilai_disiplin_kabid || 0);
                            setTier2Form({
                              id: p.id,
                              pegawai_id: p.pegawai_id,
                              tahun: p.tahun || curYear,
                              triwulan: p.triwulan || initTw,
                              tanggal_mulai: p.tanggal_mulai || initDates.start,
                              tanggal_selesai: p.tanggal_selesai || initDates.end,
                              periode: p.periode || initDates.label,
                              aspek: applyKabidDisiplinToAspek(
                                buildFormAspects(p.pegawai_id, [], p.pegawai?.jabatan),
                                kabidDisc
                              ),
                              catatan: "",
                              presensi_ringkas: p.presensi_ringkas || null,
                              kabidDisiplin: kabidDisc,
                              isEditingExisting: false,
                              isLocked: Boolean(p.is_locked || p.is_approved),
                            });
                            document.getElementById("penilaian-tier2-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
                          }}
                          className="rounded-sm bg-[#0EA5E9] hover:bg-[#0284c7] text-white h-7 text-[10px]"
                        >
                          Penilaian Tier 2
                        </Button>
                      )}
                      {p.can_edit_tier2 && (
                        <Button
                          size="sm"
                          variant="outline"
                          data-testid={`edit-tier2-btn-${p.id}`}
                          onClick={() => {
                            const kabidDisc = Number(p.nilai_disiplin_kabid || 0);
                            const mergedAspek = applyKabidDisiplinToAspek(
                              buildFormAspects(p.pegawai_id, p.aspek_atasan_tidak_langsung || [], p.pegawai?.jabatan),
                              kabidDisc
                            );
                            setTier2Form({
                              id: p.id,
                              pegawai_id: p.pegawai_id,
                              tahun: p.tahun || curYear,
                              triwulan: p.triwulan || initTw,
                              tanggal_mulai: p.tanggal_mulai || initDates.start,
                              tanggal_selesai: p.tanggal_selesai || initDates.end,
                              periode: p.periode || initDates.label,
                              aspek: mergedAspek,
                              catatan: p.catatan_atasan_tidak_langsung || "",
                              presensi_ringkas: p.presensi_ringkas || null,
                              kabidDisiplin: kabidDisc,
                              isEditingExisting: true,
                              isLocked: Boolean(p.is_locked || p.is_approved),
                            });
                            document.getElementById("penilaian-tier2-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
                          }}
                          className="rounded-sm border-sky-300 text-[#0284c7] hover:bg-sky-50 h-7 text-[10px]"
                        >
                          <PencilSimple size={12} weight="bold" className="mr-1" /> Edit Tier 2
                        </Button>
                      )}
                      {p.can_approve && (
                        <Button
                          size="sm"
                          variant={p.is_approved ? "outline" : "default"}
                          data-testid={`approve-row-btn-${p.id}`}
                          onClick={() => toggleApprove(p)}
                          className={`rounded-sm h-7 text-[10px] ${
                            p.is_approved
                              ? "border-slate-300 text-slate-600 hover:bg-slate-50"
                              : "bg-[#047857] hover:bg-[#065F46] text-white"
                          }`}
                          title={p.is_approved ? "Batalkan status Approved agar pegawai tidak dapat melihatnya lagi" : "Setujui (Approve) agar pegawai bersangkutan dapat melihat penilaiannya"}
                        >
                          {p.is_approved ? (
                            <>
                              <XCircle size={12} weight="bold" className="mr-1" /> Batal Approve
                            </>
                          ) : (
                            <>
                              <CheckCircle size={12} weight="bold" className="mr-1" /> Approve
                            </>
                          )}
                        </Button>
                      )}
                      {p.can_lock && (
                        <Button
                          size="sm"
                          variant="outline"
                          data-testid={`lock-row-btn-${p.id}`}
                          onClick={() => toggleRowLock(p)}
                          className={`rounded-sm h-7 text-[10px] ${
                            p.is_locked ? "border-emerald-300 text-[#047857] hover:bg-emerald-50" : "border-amber-300 text-amber-800 hover:bg-amber-50"
                          }`}
                          title={p.is_locked ? "Buka kunci penilaian ini" : "Kunci penilaian ini agar tidak dapat diubah"}
                        >
                          {p.is_locked ? <LockOpen size={12} weight="bold" className="mr-1" /> : <Lock size={12} weight="bold" className="mr-1" />}
                          {p.is_locked ? "Buka Kunci" : "Kunci"}
                        </Button>
                      )}
                      {p.can_delete && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => removePenilaian(p)}
                          data-testid={`penilaian-delete-${p.id}`}
                          className="h-7 text-[10px] text-slate-500 hover:text-[#DC2626]"
                        >
                          <Trash size={12} weight="bold" className="mr-1" />
                          Hapus
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>

      {/* Dialog Penilaian Aspek Kedisiplinan oleh Kabid SDM */}
      <Dialog open={!!disiplinModal} onOpenChange={(o) => !o && setDisiplinModal(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <ShieldCheck size={20} weight="bold" className="text-purple-700" />
              Nilai Kedisiplinan (Kabid SDM)
            </DialogTitle>
          </DialogHeader>
          {disiplinModal && (
            <form onSubmit={submitDisiplin} className="space-y-4 py-1">
              <div className="p-3 rounded-sm bg-slate-50 border border-slate-200 text-xs space-y-1">
                <p className="font-semibold text-slate-900 text-sm">{disiplinModal.pegawai?.nama} <span className="font-mono text-xs text-slate-500">({disiplinModal.periode})</span></p>
                <div className="flex flex-wrap gap-4 pt-1 font-mono text-slate-700">
                  <span>Hadir: <strong>{disiplinModal.presensi_ringkas?.hadir ?? 0} hari</strong></span>
                  <span>Terlambat: <strong className={disiplinModal.presensi_ringkas?.terlambat > 0 ? "text-amber-700" : "text-emerald-700"}>{disiplinModal.presensi_ringkas?.terlambat ?? 0}×</strong></span>
                  <span>Menit Telat: <strong>{disiplinModal.presensi_ringkas?.menit_terlambat ?? 0} mnt</strong></span>
                </div>
              </div>

              <div>
                <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">
                  Skor Kedisiplinan & Kehadiran (1 – 10) *
                </Label>
                <Input
                  required
                  type="number"
                  min={1}
                  max={10}
                  step="0.5"
                  value={disiplinForm.nilai_disiplin}
                  onChange={e => setDisiplinForm({ ...disiplinForm, nilai_disiplin: e.target.value })}
                  placeholder="Contoh: 8.5"
                  className="rounded-sm font-mono"
                />
              </div>

              <div>
                <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">
                  Catatan Kedisiplinan (Opsional)
                </Label>
                <Textarea
                  rows={2}
                  value={disiplinForm.catatan}
                  onChange={e => setDisiplinForm({ ...disiplinForm, catatan: e.target.value })}
                  placeholder="Catatan kehadiran, ketepatan waktu, atau izin..."
                  className="rounded-sm text-sm"
                />
              </div>

              <DialogFooter className="pt-3 border-t border-slate-100 flex gap-2">
                <Button type="button" variant="outline" onClick={() => setDisiplinModal(null)} className="rounded-sm">
                  Batal
                </Button>
                <Button type="submit" className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white">
                  <FloppyDisk size={14} weight="bold" className="mr-1.5" /> Simpan Nilai Disiplin
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
        </TabsContent>
      </Tabs>
    </div>
  );
}
