import { useEffect, useMemo, useState } from "react";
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
import {
  UsersThree,
  Plus,
  Trash,
  PencilSimple,
  FloppyDisk,
  CalendarCheck,
  CheckCircle,
  ListChecks,
  UserGear,
  MagnifyingGlass,
} from "@phosphor-icons/react";
import { toast } from "sonner";

const todayIso = () => new Date().toISOString().slice(0, 10);

const isIndikatorChecked = (val) => {
  if (val === true || val === 1) return true;
  const s = String(val || "").trim().toLowerCase();
  return Boolean(s && !["0", "false", "tidak", "no", "-"].includes(s));
};

const UPA_JENJANG = ["Muda", "Pratama", "Madya", "Dewasa"];
const JENJANG_BADGE_CLASS = {
  Muda: "border-emerald-300 bg-emerald-50 text-[#047857]",
  Pratama: "border-sky-300 bg-sky-50 text-[#0284c7]",
  Madya: "border-amber-300 bg-amber-50 text-amber-800",
  Dewasa: "border-purple-300 bg-purple-50 text-purple-800",
};

export default function UpaPage() {
  const { user, refresh: refreshAuth } = useAuth();
  const [loading, setLoading] = useState(true);
  const [ctx, setCtx] = useState({
    is_manager: false,
    is_kabid_sdm: false,
    is_pembina: false,
    is_anggota: false,
    jenjang_options: UPA_JENJANG,
    indikator: [],
    indikator_by_jenjang: {},
    employees: [],
    groups: [],
  });
  const [rekap, setRekap] = useState({ groups: [] });
  const [sessions, setSessions] = useState([]);
  const [managers, setManagers] = useState([]);

  // Tabs & Filters
  const [activeTab, setActiveTab] = useState("progress");
  const [filterUpaId, setFilterUpaId] = useState("all");
  const [filterJenjang, setFilterJenjang] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  // Group modal (Kabid SDM / Pengelola UPA)
  const [groupOpen, setGroupOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState(null);
  const [groupForm, setGroupForm] = useState({
    kode_upa: "",
    nama_upa: "",
    jenjang: "Muda",
    pembina_ids: [],
    anggota_ids: [],
    anggota_jenjang: {},
    aktif: true,
  });
  const [empSearchPembina, setEmpSearchPembina] = useState("");
  const [empSearchAnggota, setEmpSearchAnggota] = useState("");
  const [savingGroup, setSavingGroup] = useState(false);

  // Indikator master state per Jenjang (Kabid SDM / Pengelola UPA)
  const [activeIndikatorJenjang, setActiveIndikatorJenjang] = useState("Muda");
  const [indikatorByJenjang, setIndikatorByJenjang] = useState({
    Muda: [],
    Pratama: [],
    Madya: [],
    Dewasa: [],
  });
  const [savingIndikator, setSavingIndikator] = useState(false);

  // Pengelola UPA designation search (Kabid SDM only)
  const [mgrSearch, setMgrSearch] = useState("");

  // Weekly session & optional Mu'asyirot modal (Pembina / Pengelola / Kabid SDM)
  const [sessOpen, setSessOpen] = useState(false);
  const [editingSession, setEditingSession] = useState(null);
  const [sessForm, setSessForm] = useState({
    upa_id: "",
    tanggal: todayIso(),
    materi: "",
    catatan: "",
    hadir_ids: [],
    capaian_anggota: {},
  });
  const [showMuasyirotInForm, setShowMuasyirotInForm] = useState(false);
  const [savingSession, setSavingSession] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const params = {};
      if (filterUpaId && filterUpaId !== "all") params.upa_id = filterUpaId;
      if (dateFrom) params.date_from = dateFrom;
      if (dateTo) params.date_to = dateTo;

      const [cRes, rRes, sRes] = await Promise.all([
        api.get("/upa/context"),
        api.get("/upa/rekap", { params }),
        api.get("/upa/sessions", { params }),
      ]);
      const cData = cRes.data || {};
      setCtx(cData);
      const jenjangOpts = cData.jenjang_options?.length ? cData.jenjang_options : UPA_JENJANG;
      const nextByJ = {};
      for (const j of jenjangOpts) {
        nextByJ[j] = [...(cData.indikator_by_jenjang?.[j] || (j === "Muda" ? cData.indikator || [] : []))];
      }
      setIndikatorByJenjang(nextByJ);
      setRekap(rRes.data || { groups: [] });
      setSessions(sRes.data || []);

      if (cData.is_kabid_sdm) {
        const mRes = await api.get("/upa/managers").catch(() => ({ data: [] }));
        setManagers(mRes.data || []);
      }
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal memuat data Halaqoh / UPA");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [filterUpaId, dateFrom, dateTo]);

  const inputtableGroups = useMemo(
    () => (ctx.groups || []).filter(g => g.can_input_presensi),
    [ctx.groups]
  );

  const canInputAny = ctx.is_manager || ctx.is_pembina || inputtableGroups.length > 0;

  // --- Group CRUD handlers ---
  const openCreateGroup = () => {
    setEditingGroup(null);
    setGroupForm({
      kode_upa: "",
      nama_upa: "",
      jenjang: "Muda",
      pembina_ids: [],
      anggota_ids: [],
      anggota_jenjang: {},
      aktif: true,
    });
    setEmpSearchPembina("");
    setEmpSearchAnggota("");
    setGroupOpen(true);
  };

  const openEditGroup = (g) => {
    setEditingGroup(g);
    setGroupForm({
      kode_upa: g.kode_upa || "",
      nama_upa: g.nama_upa || "",
      jenjang: g.jenjang || "Muda",
      pembina_ids: g.pembina_ids || [],
      anggota_ids: g.anggota_ids || [],
      anggota_jenjang: { ...(g.anggota_jenjang || {}) },
      aktif: g.aktif !== false,
    });
    setEmpSearchPembina("");
    setEmpSearchAnggota("");
    setGroupOpen(true);
  };

  const toggleGroupId = (field, eid) => {
    setGroupForm(prev => {
      const exists = prev[field].includes(eid);
      const nextField = exists ? prev[field].filter(x => x !== eid) : [...prev[field], eid];
      if (field === "pembina_ids" && !exists) {
        const nextAj = { ...(prev.anggota_jenjang || {}) };
        delete nextAj[eid];
        return {
          ...prev,
          pembina_ids: nextField,
          anggota_ids: prev.anggota_ids.filter(x => x !== eid),
          anggota_jenjang: nextAj,
        };
      }
      if (field === "anggota_ids" && exists) {
        const nextAj = { ...(prev.anggota_jenjang || {}) };
        delete nextAj[eid];
        return { ...prev, [field]: nextField, anggota_jenjang: nextAj };
      }
      return { ...prev, [field]: nextField };
    });
  };

  const setAnggotaJenjang = (eid, val) => {
    setGroupForm(prev => {
      const nextAj = { ...(prev.anggota_jenjang || {}) };
      if (!val || val === prev.jenjang) {
        delete nextAj[eid];
      } else {
        nextAj[eid] = val;
      }
      return { ...prev, anggota_jenjang: nextAj };
    });
  };

  const saveGroup = async () => {
    if (!groupForm.kode_upa.trim()) return toast.error("Kode UPA wajib diisi");
    if (groupForm.pembina_ids.length === 0) return toast.error("Minimal 1 Pembina UPA wajib dipilih");
    setSavingGroup(true);
    try {
      if (editingGroup) {
        await api.put(`/upa/groups/${editingGroup.id}`, groupForm);
        toast.success(`Kelompok ${groupForm.kode_upa.toUpperCase()} diperbarui`);
      } else {
        await api.post("/upa/groups", groupForm);
        toast.success(`Kelompok ${groupForm.kode_upa.toUpperCase()} ditambahkan`);
      }
      setGroupOpen(false);
      await loadAll();
      refreshAuth?.();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal menyimpan kelompok UPA");
    } finally {
      setSavingGroup(false);
    }
  };

  const deleteGroup = async (g) => {
    if (!window.confirm(`Hapus kelompok ${g.kode_upa} beserta seluruh riwayat pertemuannya?`)) return;
    try {
      await api.delete(`/upa/groups/${g.id}`);
      toast.success(`Kelompok ${g.kode_upa} dihapus`);
      if (filterUpaId === g.id) setFilterUpaId("all");
      await loadAll();
      refreshAuth?.();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal menghapus kelompok UPA");
    }
  };

  const saveIndikator = async () => {
    const jenjangOpts = ctx.jenjang_options?.length ? ctx.jenjang_options : UPA_JENJANG;
    const cleanedMap = {};
    for (const j of jenjangOpts) {
      const clean = (indikatorByJenjang[j] || []).map(x => String(x || "").trim()).filter(Boolean);
      if (!clean.length) {
        setActiveIndikatorJenjang(j);
        return toast.error(`Minimal 1 indikator Mu'asyirot wajib diisi untuk jenjang ${j}`);
      }
      cleanedMap[j] = clean;
    }
    setSavingIndikator(true);
    try {
      await api.put("/upa/indikator", { indikator_by_jenjang: cleanedMap });
      toast.success("Indikator capaian / Mu'asyirot untuk semua jenjang tersimpan");
      await loadAll();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal menyimpan indikator");
    } finally {
      setSavingIndikator(false);
    }
  };

  const togglePengelolaUpa = async (targetUser) => {
    const next = !targetUser.is_pengelola_upa;
    try {
      await api.patch(`/upa/managers/${targetUser.user_id}`, { is_pengelola_upa: next });
      toast.success(next ? `${targetUser.name} ditunjuk sebagai Pengelola UPA` : `Akses Pengelola UPA untuk ${targetUser.name} dicabut`);
      await loadAll();
      if (targetUser.user_id === user?.user_id) refreshAuth?.();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal memperbarui Pengelola UPA");
    }
  };

  // --- Weekly session & optional Mu'asyirot handlers ---
  const openCreateSession = (preferredUpaId = "") => {
    const targetUpa = preferredUpaId || (filterUpaId !== "all" && inputtableGroups.some(g => g.id === filterUpaId) ? filterUpaId : inputtableGroups[0]?.id || "");
    if (!targetUpa) return toast.error("Belum ada kelompok UPA yang dapat diisi presensinya");
    setEditingSession(null);
    setSessForm({
      upa_id: targetUpa,
      tanggal: todayIso(),
      materi: "",
      catatan: "",
      hadir_ids: [],
      capaian_anggota: {},
    });
    setShowMuasyirotInForm(true);
    setSessOpen(true);
  };

  const openEditSession = (s, expandMuasyirot = false) => {
    const hasCapaian = Object.keys(s.capaian_anggota || {}).length > 0;
    setEditingSession(s);
    setSessForm({
      upa_id: s.upa_id,
      tanggal: s.tanggal || todayIso(),
      materi: s.materi || "",
      catatan: s.catatan || "",
      hadir_ids: s.hadir_ids || [],
      capaian_anggota: s.capaian_anggota || {},
    });
    setShowMuasyirotInForm(expandMuasyirot || hasCapaian);
    setSessOpen(true);
  };

  const selectedSessionGroup = useMemo(
    () => (ctx.groups || []).find(g => g.id === sessForm.upa_id) || null,
    [ctx.groups, sessForm.upa_id]
  );

  const setCapaianIndikator = (empId, indName, val) => {
    setSessForm(prev => {
      const curEmp = prev.capaian_anggota[empId] || { indikator: {}, catatan: "" };
      const nextInd = { ...(curEmp.indikator || {}) };
      if (val === "" || val === false || val == null) {
        delete nextInd[indName];
      } else {
        nextInd[indName] = val === true ? "Ya" : val;
      }
      return {
        ...prev,
        capaian_anggota: {
          ...prev.capaian_anggota,
          [empId]: { ...curEmp, indikator: nextInd },
        },
      };
    });
  };

  const setCapaianCatatan = (empId, catatan) => {
    setSessForm(prev => {
      const curEmp = prev.capaian_anggota[empId] || { indikator: {}, catatan: "" };
      return {
        ...prev,
        capaian_anggota: {
          ...prev.capaian_anggota,
          [empId]: { ...curEmp, catatan },
        },
      };
    });
  };

  const setAllCapaianMember = (empId, indList, checked) => {
    setSessForm(prev => {
      const curEmp = prev.capaian_anggota[empId] || { indikator: {}, catatan: "" };
      const nextInd = { ...(curEmp.indikator || {}) };
      for (const indName of indList) {
        if (checked) {
          nextInd[indName] = "Ya";
        } else {
          delete nextInd[indName];
        }
      }
      return {
        ...prev,
        capaian_anggota: {
          ...prev.capaian_anggota,
          [empId]: { ...curEmp, indikator: nextInd },
        },
      };
    });
  };

  const saveSession = async () => {
    if (!sessForm.upa_id) return toast.error("Pilih kelompok UPA");
    if (!sessForm.tanggal) return toast.error("Tanggal pertemuan wajib diisi");
    setSavingSession(true);
    try {
      if (editingSession) {
        await api.put(`/upa/sessions/${editingSession.id}`, sessForm);
        toast.success("Presensi & capaian UPA diperbarui");
      } else {
        await api.post("/upa/sessions", sessForm);
        toast.success("Presensi pekanan UPA tersimpan");
      }
      setSessOpen(false);
      await loadAll();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal menyimpan presensi UPA");
    } finally {
      setSavingSession(false);
    }
  };

  const deleteSession = async (s) => {
    if (!window.confirm(`Hapus catatan pertemuan ${s.kode_upa} tanggal ${s.tanggal}?`)) return;
    try {
      await api.delete(`/upa/sessions/${s.id}`);
      toast.success("Pertemuan UPA dihapus");
      await loadAll();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal menghapus pertemuan");
    }
  };

  const filteredPembinaPool = useMemo(() => {
    const q = empSearchPembina.trim().toLowerCase();
    return (ctx.employees || []).filter(e =>
      !q || (e.nama || "").toLowerCase().includes(q) || (e.nip || "").toLowerCase().includes(q) || (e.unit || "").toLowerCase().includes(q)
    );
  }, [ctx.employees, empSearchPembina]);

  const filteredAnggotaPool = useMemo(() => {
    const q = empSearchAnggota.trim().toLowerCase();
    const pSet = new Set(groupForm.pembina_ids);
    return (ctx.employees || []).filter(e =>
      !pSet.has(e.id) &&
      (!q || (e.nama || "").toLowerCase().includes(q) || (e.nip || "").toLowerCase().includes(q) || (e.unit || "").toLowerCase().includes(q))
    );
  }, [ctx.employees, empSearchAnggota, groupForm.pembina_ids]);

  const filteredManagers = useMemo(() => {
    const q = mgrSearch.trim().toLowerCase();
    return (managers || []).filter(m =>
      !q || (m.name || "").toLowerCase().includes(q) || (m.email || "").toLowerCase().includes(q)
    );
  }, [managers, mgrSearch]);

  const filteredRekapGroups = useMemo(() => {
    const gs = rekap.groups || [];
    if (filterJenjang === "all") return gs;
    return gs.filter(g => (g.jenjang || "Muda") === filterJenjang);
  }, [rekap.groups, filterJenjang]);

  const filteredSessions = useMemo(() => {
    const ss = (sessions || []).filter(s => s.can_edit);
    if (filterJenjang === "all") return ss;
    return ss.filter(s => (s.jenjang || "Muda") === filterJenjang);
  }, [sessions, filterJenjang]);

  const overallStats = useMemo(() => {
    const gs = filteredRekapGroups;
    const totalGroups = gs.length;
    const totalPertemuan = gs.reduce((acc, g) => acc + (g.total_pertemuan || 0), 0);
    const allPct = gs.flatMap(g => (g.members || []).filter(m => (m.total_pertemuan || 0) > 0).map(m => m.persentase));
    const avgPct = allPct.length ? (allPct.reduce((a, b) => a + b, 0) / allPct.length).toFixed(1) : "0.0";
    return { totalGroups, totalPertemuan, avgPct };
  }, [filteredRekapGroups]);

  const onlyAnggota = !ctx.is_manager && !ctx.is_pembina;

  return (
    <div className="p-4 sm:p-8 lg:p-12 max-w-[1400px]">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#047857] mb-2">/ 012 — Pembinaan &amp; Halaqoh</p>
          <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight">Halaqoh / UPA Pegawai</h1>
          <p className="text-slate-600 mt-2 text-sm">
            {onlyAnggota
              ? "Lihat rekapitulasi dan riwayat kehadiran pertemuan pekanan kelompok pembinaan (UPA) Anda."
              : "Pengelolaan kelompok pembinaan (Kode UPA), presensi pekanan, serta capaian indikator / Mu'asyirot anggota."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {ctx.is_manager && (
            <Button onClick={openCreateGroup} data-testid="upa-add-group-btn" className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white h-10">
              <Plus size={15} weight="bold" className="mr-1.5" /> Tambah Kelompok UPA
            </Button>
          )}
          {canInputAny && (
            <Button
              onClick={() => openCreateSession()}
              variant={ctx.is_manager ? "outline" : "default"}
              data-testid="upa-add-session-btn"
              className={ctx.is_manager ? "rounded-sm h-10 border-[#047857] text-[#047857] hover:bg-emerald-50" : "rounded-sm h-10 bg-[#047857] hover:bg-[#065F46] text-white"}
            >
              <CalendarCheck size={15} weight="bold" className="mr-1.5" /> Catat Presensi Pekanan
            </Button>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-4">
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-400">Kelompok UPA Anda</p>
          <p className="font-display text-2xl font-black text-slate-900 mt-1">{overallStats.totalGroups}</p>
        </Card>
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-4">
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-400">Total Pertemuan Tercatat</p>
          <p className="font-display text-2xl font-black text-[#047857] mt-1">{overallStats.totalPertemuan}</p>
        </Card>
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-4">
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-400">Rata-Rata Kehadiran</p>
          <p className="font-display text-2xl font-black text-[#0284c7] mt-1">{overallStats.avgPct}%</p>
        </Card>
      </div>

      {/* Filter Bar */}
      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-4 mb-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <div>
            <Label className="text-xs mb-1 block">Filter Kelompok (Kode UPA)</Label>
            <Select value={filterUpaId} onValueChange={setFilterUpaId}>
              <SelectTrigger className="rounded-sm h-9 text-xs" data-testid="upa-filter-group">
                <SelectValue placeholder="Semua Kelompok UPA" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Kelompok ({ctx.groups?.length || 0})</SelectItem>
                {(ctx.groups || []).map(g => (
                  <SelectItem key={g.id} value={g.id}>
                    {g.kode_upa} ({g.jenjang || "Muda"}){g.nama_upa ? ` — ${g.nama_upa}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs mb-1 block">Filter Jenjang UPA</Label>
            <Select value={filterJenjang} onValueChange={setFilterJenjang}>
              <SelectTrigger className="rounded-sm h-9 text-xs" data-testid="upa-filter-jenjang">
                <SelectValue placeholder="Semua Jenjang" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Jenjang</SelectItem>
                {(ctx.jenjang_options?.length ? ctx.jenjang_options : UPA_JENJANG).map(j => (
                  <SelectItem key={j} value={j}>{j}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs mb-1 block">Dari Tanggal</Label>
            <Input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} className="rounded-sm h-9 font-mono text-xs" />
          </div>
          <div>
            <Label className="text-xs mb-1 block">Sampai Tanggal</Label>
            <Input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} className="rounded-sm h-9 font-mono text-xs" />
          </div>
        </div>
      </Card>

      {!onlyAnggota && (
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-slate-50/70 p-4 mb-6" data-testid="upa-jenjang-summary-strip">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-2.5">
            <div>
              <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-[#047857] font-semibold">
                Penjenjangan UPA &amp; Indikator Mu'asyirot
              </p>
              <p className="text-xs text-slate-600">
                Setiap jenjang (<strong>Muda, Pratama, Madya, Dewasa</strong>) memiliki indikator capaian / Mu'asyirot yang berbeda.
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setActiveTab("jenjang")}
              data-testid="upa-goto-jenjang-btn"
              className="rounded-sm h-8 text-xs border-[#047857] text-[#047857] hover:bg-emerald-50 bg-white"
            >
              <ListChecks size={14} weight="bold" className="mr-1.5" />
              {ctx.is_manager ? "Kelola Indikator per Jenjang" : "Lihat Indikator per Jenjang"}
            </Button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(ctx.jenjang_options?.length ? ctx.jenjang_options : UPA_JENJANG).map(j => {
              const gCount = (ctx.groups || []).filter(g => (g.jenjang || "Muda") === j).length;
              const indCount = (indikatorByJenjang[j] || []).filter(x => String(x || "").trim()).length;
              return (
                <button
                  key={j}
                  type="button"
                  onClick={() => {
                    setActiveIndikatorJenjang(j);
                    setActiveTab("jenjang");
                  }}
                  className="text-left p-2.5 rounded-sm border border-[#E4E4E7] bg-white hover:border-[#047857] transition-colors"
                >
                  <div className="flex items-center justify-between gap-1">
                    <Badge variant="outline" className={`rounded-sm text-[10px] font-mono ${JENJANG_BADGE_CLASS[j] || JENJANG_BADGE_CLASS.Muda}`}>
                      {j}
                    </Badge>
                    <span className="text-[10px] font-mono text-slate-500">{gCount} kelompok</span>
                  </div>
                  <p className="text-[11px] font-mono text-slate-600 mt-1.5">
                    <strong>{indCount}</strong> indikator Mu'asyirot
                  </p>
                </button>
              );
            })}
          </div>
        </Card>
      )}

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="w-full justify-start bg-transparent border-b border-[#E4E4E7] rounded-none h-auto p-0 gap-0 overflow-x-auto mb-6">
          <TabsTrigger
            value="progress"
            data-testid="tab-upa-progress"
            className="rounded-none border-b-2 border-transparent data-[state=active]:border-[#047857] data-[state=active]:text-[#047857] data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4 py-3 text-sm font-medium whitespace-nowrap"
          >
            <CheckCircle size={16} weight="bold" className="mr-2" /> Progress Kehadiran UPA
          </TabsTrigger>
          {canInputAny && (
            <TabsTrigger
              value="presensi"
              data-testid="tab-upa-presensi"
              className="rounded-none border-b-2 border-transparent data-[state=active]:border-[#047857] data-[state=active]:text-[#047857] data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4 py-3 text-sm font-medium whitespace-nowrap"
            >
              <CalendarCheck size={16} weight="bold" className="mr-2" /> Presensi Pekanan &amp; Mu'asyirot
            </TabsTrigger>
          )}
          {!onlyAnggota && (
            <TabsTrigger
              value="jenjang"
              data-testid="tab-upa-jenjang"
              className="rounded-none border-b-2 border-transparent data-[state=active]:border-[#047857] data-[state=active]:text-[#047857] data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4 py-3 text-sm font-medium whitespace-nowrap"
            >
              <ListChecks size={16} weight="bold" className="mr-2" /> Jenjang &amp; Indikator Mu'asyirot
            </TabsTrigger>
          )}
          {ctx.is_manager && (
            <TabsTrigger
              value="kelola"
              data-testid="tab-upa-kelola"
              className="rounded-none border-b-2 border-transparent data-[state=active]:border-[#047857] data-[state=active]:text-[#047857] data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4 py-3 text-sm font-medium whitespace-nowrap"
            >
              <UsersThree size={16} weight="bold" className="mr-2" /> Kelola Kelompok &amp; Pengelola
            </TabsTrigger>
          )}
        </TabsList>

        {/* TAB 1: Progress Kehadiran (Anggota sees ONLY attendance progress, NO Mu'asyirot) */}
        <TabsContent value="progress" className="mt-0 space-y-5">
          {onlyAnggota && (
            <div className="p-3 rounded-sm border border-emerald-200 bg-emerald-50/60 text-xs text-emerald-900">
              Anda melihat progress kehadiran Anda sebagai <strong>Anggota UPA</strong>. Capaian Mu'asyirot dikelola dan dilihat khusus oleh Pembina &amp; Pengelola UPA.
            </div>
          )}

          {loading ? (
            <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-10 text-center text-xs font-mono text-slate-400">
              Memuat data pembinaan UPA...
            </Card>
          ) : filteredRekapGroups.length === 0 ? (
            <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-10 text-center text-xs font-mono text-slate-400">
              {filterJenjang !== "all"
                ? `Belum ada kelompok pembinaan pada jenjang ${filterJenjang}.`
                : "Anda belum terdaftar pada kelompok pembinaan / UPA mana pun."}
            </Card>
          ) : (
            filteredRekapGroups.map(g => (
              <Card key={g.id} className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-hidden" data-testid={`upa-rekap-${g.kode_upa}`}>
                <div className="p-4 border-b border-[#E4E4E7] bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge className="rounded-sm font-mono bg-[#047857] text-white hover:bg-[#047857]">{g.kode_upa}</Badge>
                      <Badge variant="outline" className={`rounded-sm font-mono text-[10px] ${JENJANG_BADGE_CLASS[g.jenjang] || JENJANG_BADGE_CLASS.Muda}`}>
                        Jenjang {g.jenjang || "Muda"}
                      </Badge>
                      {g.nama_upa && <h3 className="font-display text-base font-bold text-slate-900">{g.nama_upa}</h3>}
                    </div>
                    <p className="text-xs text-slate-600 mt-1">
                      Pembina: <strong>{(g.pembina || []).map(p => p.nama).join(", ") || "—"}</strong> · Total Pertemuan: <strong className="font-mono">{g.total_pertemuan}</strong> · Anggota: <strong className="font-mono">{g.jumlah_anggota}</strong>
                    </p>
                  </div>
                  {g.can_input_presensi && (
                    <Button size="sm" variant="outline" onClick={() => openCreateSession(g.id)} className="rounded-sm h-8 text-xs border-[#047857] text-[#047857] hover:bg-emerald-50">
                      <Plus size={12} weight="bold" className="mr-1" /> Input Pekan Ini
                    </Button>
                  )}
                </div>

                {!g.can_view_muasyirot ? (
                  /* Member-only view: ONLY attendance progress, ZERO Mu'asyirot */
                  <div className="p-4 space-y-4">
                    {(g.members || []).map(m => (
                      <div key={m.id} className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold text-sm text-slate-900">{m.nama}</p>
                            <p className="text-xs font-mono text-slate-500">Hadir {m.hadir_count} dari {m.total_pertemuan} pertemuan</p>
                          </div>
                          <div className="text-right">
                            <span className="font-display text-2xl font-black text-[#047857]">{m.persentase}%</span>
                          </div>
                        </div>
                        <div className="w-full h-2.5 bg-slate-100 rounded-sm overflow-hidden">
                          <div className="h-full bg-[#047857] transition-all" style={{ width: `${Math.min(100, m.persentase || 0)}%` }} />
                        </div>
                        {m.history?.length > 0 ? (
                          <div className="border border-slate-100 rounded-sm overflow-x-auto">
                            <Table>
                              <TableHeader>
                                <TableRow className="bg-slate-50/70">
                                  <TableHead className="text-xs">Tanggal Pertemuan</TableHead>
                                  <TableHead className="text-xs">Materi / Agenda</TableHead>
                                  <TableHead className="text-xs text-right">Kehadiran</TableHead>
                                </TableRow>
                              </TableHeader>
                              <TableBody>
                                {m.history.map(h => (
                                  <TableRow key={h.session_id} className="text-xs">
                                    <TableCell className="font-mono whitespace-nowrap">{h.tanggal}</TableCell>
                                    <TableCell className="text-slate-600">{h.materi || "Pertemuan Pekanan UPA"}</TableCell>
                                    <TableCell className="text-right">
                                      <Badge variant="outline" className={`rounded-sm text-[10px] font-mono ${h.hadir ? "border-[#16A34A] bg-green-50 text-[#16A34A]" : "border-red-300 bg-red-50 text-[#DC2626]"}`}>
                                        {h.hadir ? "Hadir" : "Tidak Hadir"}
                                      </Badge>
                                    </TableCell>
                                  </TableRow>
                                ))}
                              </TableBody>
                            </Table>
                          </div>
                        ) : (
                          <p className="text-xs font-mono text-slate-400">Belum ada pertemuan UPA tercatat.</p>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  /* Pembina / Pengelola / Kabid SDM view: Attendance + latest Mu'asyirot */
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-slate-50/70">
                          <TableHead className="w-10">#</TableHead>
                          <TableHead>Anggota</TableHead>
                          <TableHead>Unit / Jabatan</TableHead>
                          <TableHead className="text-right">Kehadiran</TableHead>
                          <TableHead className="text-right">Progress</TableHead>
                          <TableHead>Capaian Mu'asyirot Terakhir</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(g.members || []).length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={6} className="text-center py-6 text-xs font-mono text-slate-400">
                              Belum ada anggota pada kelompok {g.kode_upa}.
                            </TableCell>
                          </TableRow>
                        ) : (
                          g.members.map((m, idx) => (
                            <TableRow key={m.id}>
                              <TableCell className="font-mono text-xs text-slate-400">{idx + 1}</TableCell>
                              <TableCell className="font-medium text-sm">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span>{m.nama}</span>
                                  <Badge variant="outline" className={`rounded-sm text-[9px] font-mono ${JENJANG_BADGE_CLASS[m.jenjang || g.jenjang] || JENJANG_BADGE_CLASS.Muda}`}>
                                    {m.jenjang || g.jenjang || "Muda"}
                                  </Badge>
                                </div>
                                <span className="block text-[11px] font-mono text-slate-400">{m.nip}</span>
                              </TableCell>
                              <TableCell className="text-xs text-slate-600">{m.unit} · {m.jabatan}</TableCell>
                              <TableCell className="text-right font-mono text-xs">
                                <strong>{m.hadir_count}</strong>/{m.total_pertemuan}
                              </TableCell>
                              <TableCell className="text-right font-mono font-bold text-[#047857]">
                                {m.persentase}%
                              </TableCell>
                              <TableCell className="text-xs">
                                {m.latest_muasyirot ? (
                                  <div className="space-y-1">
                                    <div className="flex flex-wrap gap-1">
                                      {Object.entries(m.latest_muasyirot.indikator || {}).filter(([, v]) => isIndikatorChecked(v)).map(([k, v]) => {
                                        const sv = String(v || "").trim();
                                        const isSimpleYes = sv.toLowerCase() === "ya" || v === true || sv === "1";
                                        return (
                                          <Badge key={k} variant="outline" className="rounded-sm text-[10px] font-mono border-emerald-200 bg-emerald-50/60 text-emerald-900">
                                            ✓ {isSimpleYes ? k : `${k}: ${sv}`}
                                          </Badge>
                                        );
                                      })}
                                    </div>
                                    <p className="text-[10px] font-mono text-slate-400">
                                      Per {m.latest_muasyirot.tanggal}{m.latest_muasyirot.catatan ? ` — ${m.latest_muasyirot.catatan}` : ""}
                                    </p>
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-slate-400 italic">Belum diisi</span>
                                )}
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </Card>
            ))
          )}
        </TabsContent>

        {/* TAB 2: Presensi Pekanan & Capaian Mu'asyirot (Hanya Pembina / Pengelola UPA / Kabid SDM) */}
        {canInputAny && (
          <TabsContent value="presensi" className="mt-0">
            <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-hidden">
              <div className="p-4 border-b border-[#E4E4E7] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-bold">Riwayat Pertemuan Pekanan UPA</h3>
                  <p className="text-xs text-slate-500">
                    Input kehadiran 1 pekan sekali dengan checklist anggota. Pengisian capaian Mu'asyirot bersifat opsional dan dapat diisi/diedit kapan saja.
                  </p>
                </div>
                <Button size="sm" onClick={() => openCreateSession()} className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white h-9">
                  <Plus size={14} weight="bold" className="mr-1.5" /> Catat Pertemuan Pekanan
                </Button>
              </div>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-slate-50/80">
                      <TableHead>Tanggal</TableHead>
                      <TableHead>Kode UPA</TableHead>
                      <TableHead>Materi / Topik</TableHead>
                      <TableHead className="text-right">Kehadiran</TableHead>
                      <TableHead>Capaian Mu'asyirot</TableHead>
                      <TableHead>Diinput Oleh</TableHead>
                      <TableHead className="text-right">Aksi</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredSessions.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} className="text-center py-8 text-xs font-mono text-slate-400">
                          Belum ada pertemuan UPA yang tercatat. Klik "Catat Pertemuan Pekanan" untuk mulai mengisi presensi.
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredSessions.map(s => {
                        const capCount = Object.keys(s.capaian_anggota || {}).length;
                        return (
                          <TableRow key={s.id}>
                            <TableCell className="font-mono text-xs whitespace-nowrap font-semibold">{s.tanggal}</TableCell>
                            <TableCell>
                              <div className="flex items-center gap-1 flex-wrap">
                                <Badge variant="outline" className="rounded-sm font-mono text-[10px] border-emerald-300 bg-emerald-50 text-[#047857]">
                                  {s.kode_upa}
                                </Badge>
                                {s.jenjang && (
                                  <Badge variant="outline" className={`rounded-sm font-mono text-[9px] ${JENJANG_BADGE_CLASS[s.jenjang] || JENJANG_BADGE_CLASS.Muda}`}>
                                    {s.jenjang}
                                  </Badge>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="text-xs text-slate-700">{s.materi || "—"}</TableCell>
                            <TableCell className="text-right font-mono text-xs">
                              <strong>{s.total_hadir}</strong> / {s.total_anggota} hadir
                            </TableCell>
                            <TableCell>
                              {capCount > 0 ? (
                                <Badge variant="outline" className="rounded-sm text-[10px] font-mono border-sky-300 bg-sky-50 text-[#0284c7]">
                                  {capCount} anggota terisi
                                </Badge>
                              ) : (
                                <span className="text-[11px] font-mono text-slate-400">Opsional (kosong)</span>
                              )}
                            </TableCell>
                            <TableCell className="text-xs text-slate-500">{s.updated_by_name || s.created_by_name || "-"}</TableCell>
                            <TableCell className="text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => openEditSession(s, false)}
                                  className="rounded-sm h-7 text-[10px] border-emerald-300 text-[#047857] hover:bg-emerald-50"
                                >
                                  <PencilSimple size={12} weight="bold" className="mr-1" /> Edit Presensi
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => openEditSession(s, true)}
                                  className="rounded-sm h-7 text-[10px] border-sky-300 text-[#0284c7] hover:bg-sky-50"
                                >
                                  <ListChecks size={12} weight="bold" className="mr-1" /> Mu'asyirot
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => deleteSession(s)}
                                  className="h-7 w-7 p-0 text-slate-400 hover:text-[#DC2626]"
                                >
                                  <Trash size={13} weight="bold" />
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
            </Card>
          </TabsContent>
        )}

        {/* TAB BARU: Jenjang & Indikator Mu'asyirot (Terlihat oleh Kabid SDM, Pengelola UPA & Pembina UPA) */}
        {!onlyAnggota && (
          <TabsContent value="jenjang" className="mt-0 space-y-6">
            <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6" data-testid="upa-indikator-card">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-5 pb-4 border-b border-slate-100">
                <div>
                  <h3 className="font-display text-lg font-bold">Penjenjangan UPA &amp; Indikator Mu'asyirot per Jenjang</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Daftar indikator capaian Mu'asyirot untuk 4 jenjang pembinaan pegawai: <strong>Muda, Pratama, Madya, dan Dewasa</strong>.
                  </p>
                </div>
                {ctx.is_manager && (
                  <Button size="sm" onClick={saveIndikator} disabled={savingIndikator} className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white h-9" data-testid="upa-save-indikator-btn">
                    <FloppyDisk size={13} weight="bold" className="mr-1.5" /> {savingIndikator ? "Menyimpan..." : "Simpan Indikator Semua Jenjang"}
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(ctx.jenjang_options?.length ? ctx.jenjang_options : UPA_JENJANG).map(j => {
                  const listJ = indikatorByJenjang[j] || [];
                  const groupCount = (ctx.groups || []).filter(g => (g.jenjang || "Muda") === j).length;
                  const memberCount = (ctx.groups || []).reduce(
                    (acc, g) => acc + (g.anggota || []).filter(a => (a.jenjang || g.jenjang || "Muda") === j).length,
                    0
                  );
                  return (
                    <Card
                      key={j}
                      data-testid={`upa-indikator-tab-${j}`}
                      className={`rounded-sm border shadow-none p-4 space-y-3 ${activeIndikatorJenjang === j ? "border-[#047857] bg-emerald-50/15" : "border-[#E4E4E7] bg-white"}`}
                    >
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                        <div className="flex items-center gap-2">
                          <Badge variant="outline" className={`rounded-sm font-mono text-xs ${JENJANG_BADGE_CLASS[j] || JENJANG_BADGE_CLASS.Muda}`}>
                            Jenjang {j}
                          </Badge>
                          <span className="text-[11px] font-mono text-slate-500">
                            {groupCount} kelompok · {memberCount} anggota
                          </span>
                        </div>
                        <span className="text-[11px] font-mono text-slate-500">
                          {listJ.filter(x => String(x || "").trim()).length} indikator
                        </span>
                      </div>

                      {ctx.is_manager ? (
                        <div className="space-y-2">
                          {listJ.map((ind, idx) => (
                            <div key={idx} className="flex gap-2">
                              <Input
                                value={ind}
                                onChange={e =>
                                  setIndikatorByJenjang(prev => ({
                                    ...prev,
                                    [j]: (prev[j] || []).map((x, i) => (i === idx ? e.target.value : x)),
                                  }))
                                }
                                className="rounded-sm h-8 text-xs bg-white"
                                placeholder={`Nama indikator ${j}...`}
                              />
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() =>
                                  setIndikatorByJenjang(prev => ({
                                    ...prev,
                                    [j]: (prev[j] || []).filter((_, i) => i !== idx),
                                  }))
                                }
                                className="h-8 w-8 text-slate-400 hover:text-[#DC2626] shrink-0"
                              >
                                <Trash size={13} weight="bold" />
                              </Button>
                            </div>
                          ))}
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setIndikatorByJenjang(prev => ({
                                ...prev,
                                [j]: [...(prev[j] || []), ""],
                              }))
                            }
                            className="rounded-sm border-dashed h-8 text-xs w-full bg-white"
                          >
                            <Plus size={12} weight="bold" className="mr-1.5" /> Tambah Indikator ({j})
                          </Button>
                        </div>
                      ) : (
                        <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-700">
                          {listJ.length === 0 ? (
                            <li className="list-none text-slate-400 font-mono">Belum ada indikator ditetapkan.</li>
                          ) : (
                            listJ.map((ind, idx) => <li key={idx}>{ind}</li>)
                          )}
                        </ol>
                      )}
                    </Card>
                  );
                })}
              </div>
            </Card>
          </TabsContent>
        )}

        {/* TAB 4: Kelola Kelompok UPA & Pengelola (Kabid SDM & Pengelola UPA) */}
        {ctx.is_manager && (
          <TabsContent value="kelola" className="mt-0 space-y-6">
            {/* Master Kelompok UPA */}
            <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-hidden">
              <div className="p-4 border-b border-[#E4E4E7] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-bold">Daftar Kelompok Pembinaan (Kode UPA &amp; Jenjang)</h3>
                  <p className="text-xs text-slate-500">Tambah atau ubah kode UPA, pilih jenjang (Muda/Pratama/Madya/Dewasa), tunjuk Pembina UPA, dan kelola daftar anggota tiap kelompok.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => setActiveTab("jenjang")} className="rounded-sm h-9 text-xs border-[#047857] text-[#047857] hover:bg-emerald-50">
                    <ListChecks size={14} weight="bold" className="mr-1.5" /> Atur Indikator per Jenjang
                  </Button>
                  <Button size="sm" onClick={openCreateGroup} className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white h-9">
                    <Plus size={14} weight="bold" className="mr-1.5" /> Tambah Kelompok UPA
                  </Button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-slate-50/80">
                      <TableHead>Kode UPA</TableHead>
                      <TableHead>Jenjang</TableHead>
                      <TableHead>Keterangan / Nama</TableHead>
                      <TableHead>Pembina UPA</TableHead>
                      <TableHead>Anggota</TableHead>
                      <TableHead className="text-right">Aksi</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(ctx.groups || []).length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center py-8 text-xs font-mono text-slate-400">
                          Belum ada kelompok UPA. Klik "Tambah Kelompok UPA" untuk membuat kode pembinaan pertama.
                        </TableCell>
                      </TableRow>
                    ) : (
                      ctx.groups.map(g => (
                        <TableRow key={g.id}>
                          <TableCell>
                            <Badge className="rounded-sm font-mono bg-[#047857] text-white hover:bg-[#047857]">{g.kode_upa}</Badge>
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className={`rounded-sm font-mono text-[10px] ${JENJANG_BADGE_CLASS[g.jenjang] || JENJANG_BADGE_CLASS.Muda}`}>
                              {g.jenjang || "Muda"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-sm font-medium">{g.nama_upa || "—"}</TableCell>
                          <TableCell className="text-xs">
                            {(g.pembina || []).map(p => (
                              <Badge key={p.id} variant="outline" className="mr-1 mb-1 rounded-sm text-[10px] border-sky-300 bg-sky-50 text-[#0284c7]">
                                {p.nama}
                              </Badge>
                            ))}
                          </TableCell>
                          <TableCell className="text-xs">
                            <span className="font-mono font-semibold text-slate-800">{g.jumlah_anggota} pegawai</span>
                            {g.anggota?.length > 0 && (
                              <span className="block text-[11px] text-slate-500 mt-0.5 truncate max-w-xs">
                                {g.anggota.map(a => a.nama).join(", ")}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-right whitespace-nowrap">
                            <div className="inline-flex gap-1">
                              <Button size="sm" variant="outline" onClick={() => openEditGroup(g)} className="rounded-sm h-7 text-[10px]" data-testid={`upa-edit-${g.kode_upa}`}>
                                <PencilSimple size={12} weight="bold" className="mr-1" /> Edit / Anggota
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => deleteGroup(g)} className="h-7 w-7 p-0 text-slate-400 hover:text-[#DC2626]">
                                <Trash size={13} weight="bold" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </Card>

            {/* Penunjukan Pengelola UPA (Khusus Kabid SDM) */}
            {ctx.is_kabid_sdm && (
              <Card className="rounded-sm border border-purple-200 shadow-none bg-white p-6" data-testid="upa-managers-card">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div>
                    <h3 className="font-display text-lg font-bold flex items-center gap-2">
                      <UserGear size={18} weight="bold" className="text-[#7C3AED]" /> Penunjukan Pengelola UPA (Khusus Kabid SDM)
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      User yang ditunjuk sebagai <strong>Pengelola UPA</strong> memiliki kewenangan yang sama dengan Kabid SDM untuk mengelola kelompok UPA, kode UPA, pembina, anggota, indikator, dan presensi.
                    </p>
                  </div>
                  <div className="relative w-full sm:w-64">
                    <MagnifyingGlass size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <Input value={mgrSearch} onChange={e => setMgrSearch(e.target.value)} placeholder="Cari nama atau email..." className="pl-8 h-9 rounded-sm text-xs" />
                  </div>
                </div>
                <div className="max-h-72 overflow-y-auto border border-slate-100 rounded-sm divide-y divide-slate-100">
                  {filteredManagers.map(m => (
                    <div key={m.user_id} className="p-3 flex items-center justify-between gap-3 hover:bg-slate-50/70">
                      <div>
                        <p className="text-sm font-medium text-slate-900">{m.name}</p>
                        <p className="text-xs font-mono text-slate-500">{m.email} · role: {m.role}</p>
                      </div>
                      <Button
                        size="sm"
                        variant={m.is_pengelola_upa ? "default" : "outline"}
                        onClick={() => togglePengelolaUpa(m)}
                        data-testid={`toggle-pengelola-upa-${m.email}`}
                        className={m.is_pengelola_upa ? "rounded-sm h-8 text-xs bg-[#7C3AED] hover:bg-[#6D28D9] text-white" : "rounded-sm h-8 text-xs"}
                      >
                        {m.is_pengelola_upa ? "✓ Pengelola UPA Aktif" : "Tunjuk Pengelola UPA"}
                      </Button>
                    </div>
                  ))}
                </div>
              </Card>
            )}
          </TabsContent>
        )}
      </Tabs>

      {/* Dialog Tambah / Edit Kelompok UPA */}
      <Dialog open={groupOpen} onOpenChange={setGroupOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-bold">
              {editingGroup ? `Edit Kelompok UPA (${editingGroup.kode_upa})` : "Tambah Kelompok UPA Baru"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs mb-1.5 block">Kode UPA *</Label>
                <Input
                  value={groupForm.kode_upa}
                  onChange={e => setGroupForm({ ...groupForm, kode_upa: e.target.value.toUpperCase() })}
                  placeholder="Contoh: UPA-01 / HALAQOH-A"
                  className="rounded-sm h-9 font-mono uppercase"
                  data-testid="upa-kode-input"
                />
              </div>
              <div>
                <Label className="text-xs mb-1.5 block">Jenjang UPA *</Label>
                <Select value={groupForm.jenjang || "Muda"} onValueChange={v => setGroupForm({ ...groupForm, jenjang: v })}>
                  <SelectTrigger className="rounded-sm h-9 text-xs" data-testid="upa-jenjang-select">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(ctx.jenjang_options?.length ? ctx.jenjang_options : UPA_JENJANG).map(j => (
                      <SelectItem key={j} value={j}>{j}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs mb-1.5 block">Nama / Keterangan Kelompok</Label>
                <Input
                  value={groupForm.nama_upa}
                  onChange={e => setGroupForm({ ...groupForm, nama_upa: e.target.value })}
                  placeholder="Opsional (mis. Halaqoh Guru SD)"
                  className="rounded-sm h-9"
                />
              </div>
            </div>

            <div>
              <Label className="text-xs mb-1.5 block font-semibold text-[#0284c7]">
                Pilih Pembina UPA * ({groupForm.pembina_ids.length} dipilih)
              </Label>
              <Input
                value={empSearchPembina}
                onChange={e => setEmpSearchPembina(e.target.value)}
                placeholder="Cari nama/NIP calon pembina..."
                className="rounded-sm h-8 text-xs mb-2"
              />
              <div className="max-h-36 overflow-y-auto border border-sky-200 rounded-sm divide-y divide-slate-100 bg-sky-50/20">
                {filteredPembinaPool.map(e => {
                  const checked = groupForm.pembina_ids.includes(e.id);
                  return (
                    <label key={e.id} className="flex items-center gap-2 px-3 py-1.5 text-xs cursor-pointer hover:bg-sky-50">
                      <input type="checkbox" checked={checked} onChange={() => toggleGroupId("pembina_ids", e.id)} className="rounded border-slate-300 text-[#0284c7]" />
                      <span className="font-medium text-slate-900">{e.nama}</span>
                      <span className="text-slate-400 font-mono text-[11px]">({e.unit} · {e.jabatan})</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <Label className="text-xs mb-1.5 block font-semibold text-[#047857]">
                Pilih Anggota UPA ({groupForm.anggota_ids.length} dipilih)
              </Label>
              <Input
                value={empSearchAnggota}
                onChange={e => setEmpSearchAnggota(e.target.value)}
                placeholder="Cari nama/NIP pegawai anggota..."
                className="rounded-sm h-8 text-xs mb-2"
              />
              <div className="max-h-48 overflow-y-auto border border-emerald-200 rounded-sm divide-y divide-slate-100 bg-emerald-50/10">
                {filteredAnggotaPool.map(e => {
                  const checked = groupForm.anggota_ids.includes(e.id);
                  const customJ = groupForm.anggota_jenjang?.[e.id] || "";
                  return (
                    <div key={e.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs hover:bg-emerald-50">
                      <label className="flex items-center gap-2 cursor-pointer flex-1 min-w-0">
                        <input type="checkbox" checked={checked} onChange={() => toggleGroupId("anggota_ids", e.id)} className="rounded border-slate-300 text-[#047857]" />
                        <span className="font-medium text-slate-900 truncate">{e.nama}</span>
                        <span className="text-slate-400 font-mono text-[11px] truncate">({e.unit} · {e.jabatan})</span>
                      </label>
                      {checked && (
                        <select
                          value={customJ || groupForm.jenjang || "Muda"}
                          onChange={ev => setAnggotaJenjang(e.id, ev.target.value)}
                          title="Jenjang pegawai pada kelompok ini"
                          className="h-7 px-2 rounded-sm border border-emerald-300 bg-white text-[11px] font-mono text-slate-700 shrink-0"
                        >
                          {(ctx.jenjang_options?.length ? ctx.jenjang_options : UPA_JENJANG).map(j => (
                            <option key={j} value={j}>{j === groupForm.jenjang ? `${j} (Default)` : j}</option>
                          ))}
                        </select>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setGroupOpen(false)} className="rounded-sm">Batal</Button>
            <Button onClick={saveGroup} disabled={savingGroup} className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white" data-testid="upa-group-save-btn">
              <FloppyDisk size={14} weight="bold" className="mr-1.5" /> {savingGroup ? "Menyimpan..." : "Simpan Kelompok UPA"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Catat / Edit Presensi Pekanan & Opsional Mu'asyirot */}
      <Dialog open={sessOpen} onOpenChange={setSessOpen}>
        <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-bold">
              {editingSession ? `Edit Pertemuan ${selectedSessionGroup?.kode_upa || ""} (${sessForm.tanggal})` : "Catat Pertemuan Pekanan UPA"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs mb-1.5 block">Kelompok UPA *</Label>
                <Select
                  value={sessForm.upa_id}
                  disabled={Boolean(editingSession)}
                  onValueChange={v => setSessForm(prev => ({ ...prev, upa_id: v, hadir_ids: [], capaian_anggota: {} }))}
                >
                  <SelectTrigger className="rounded-sm h-9 text-xs" data-testid="upa-session-group-select">
                    <SelectValue placeholder="Pilih UPA" />
                  </SelectTrigger>
                  <SelectContent>
                    {inputtableGroups.map(g => (
                      <SelectItem key={g.id} value={g.id}>
                        {g.kode_upa} · {g.jenjang || "Muda"}{g.nama_upa ? ` — ${g.nama_upa}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs mb-1.5 block">Tanggal Pertemuan (Pekanan) *</Label>
                <Input
                  type="date"
                  value={sessForm.tanggal}
                  onChange={e => setSessForm({ ...sessForm, tanggal: e.target.value })}
                  className="rounded-sm h-9 font-mono text-xs"
                  data-testid="upa-session-date"
                />
              </div>
              <div>
                <Label className="text-xs mb-1.5 block">Materi / Pembahasan</Label>
                <Input
                  value={sessForm.materi}
                  onChange={e => setSessForm({ ...sessForm, materi: e.target.value })}
                  placeholder="Opsional (mis. Kajian Adab)"
                  className="rounded-sm h-9 text-xs"
                />
              </div>
            </div>

            {/* Checklist Kehadiran */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <Label className="text-xs font-semibold text-[#047857]">
                  Checklist Kehadiran Anggota ({sessForm.hadir_ids.length} / {selectedSessionGroup?.anggota?.length || 0} hadir)
                </Label>
                {selectedSessionGroup?.anggota?.length > 0 && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setSessForm(prev => ({ ...prev, hadir_ids: (selectedSessionGroup?.anggota || []).map(a => a.id) }))}
                      className="text-[11px] font-mono text-[#047857] underline"
                    >
                      Pilih Semua
                    </button>
                    <button
                      type="button"
                      onClick={() => setSessForm(prev => ({ ...prev, hadir_ids: [] }))}
                      className="text-[11px] font-mono text-slate-500 underline"
                    >
                      Kosongkan
                    </button>
                  </div>
                )}
              </div>
              <div className="border border-emerald-200 rounded-sm divide-y divide-slate-100 max-h-56 overflow-y-auto">
                {(selectedSessionGroup?.anggota || []).length === 0 ? (
                  <p className="p-4 text-xs text-slate-400 font-mono text-center">Belum ada anggota di kelompok UPA ini.</p>
                ) : (
                  selectedSessionGroup.anggota.map(a => {
                    const checked = sessForm.hadir_ids.includes(a.id);
                    return (
                      <label key={a.id} className="flex items-center justify-between px-3 py-2 text-xs cursor-pointer hover:bg-emerald-50/40">
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setSessForm(prev => ({
                                ...prev,
                                hadir_ids: checked ? prev.hadir_ids.filter(x => x !== a.id) : [...prev.hadir_ids, a.id],
                              }));
                            }}
                            className="rounded border-slate-300 text-[#047857]"
                          />
                          <span className="font-medium text-slate-900">{a.nama}</span>
                          <Badge variant="outline" className={`rounded-sm text-[9px] font-mono ${JENJANG_BADGE_CLASS[a.jenjang || selectedSessionGroup?.jenjang] || JENJANG_BADGE_CLASS.Muda}`}>
                            {a.jenjang || selectedSessionGroup?.jenjang || "Muda"}
                          </Badge>
                          <span className="text-slate-400 font-mono text-[11px]">({a.unit})</span>
                        </div>
                        <Badge variant="outline" className={`rounded-sm text-[10px] font-mono ${checked ? "border-[#16A34A] bg-green-50 text-[#16A34A]" : "border-slate-200 text-slate-400"}`}>
                          {checked ? "Hadir" : "Tidak Hadir"}
                        </Badge>
                      </label>
                    );
                  })
                )}
              </div>
            </div>

            {/* Opsional: Capaian Mu'asyirot / Indikator Capaian (Tidak Wajib Diisi Per Pekan) */}
            <div className="border border-sky-200 rounded-sm bg-sky-50/30">
              <button
                type="button"
                onClick={() => setShowMuasyirotInForm(v => !v)}
                className="w-full px-3 py-2.5 flex items-center justify-between text-xs font-semibold text-[#0284c7]"
                data-testid="upa-toggle-muasyirot-btn"
              >
                <span>Isi / Edit Capaian Mu'asyirot &amp; Indikator (Opsional — Tidak Wajib Per Pekan)</span>
                <span className="font-mono text-[11px]">{showMuasyirotInForm ? "▲ Sembunyikan" : "▼ Buka Input Mu'asyirot"}</span>
              </button>
              {showMuasyirotInForm && (
                <div className="p-3 pt-2 border-t border-sky-200 space-y-3 bg-white max-h-80 overflow-y-auto">
                  {(selectedSessionGroup?.anggota || []).map(a => {
                    const empCap = sessForm.capaian_anggota[a.id] || { indikator: {}, catatan: "" };
                    const empJenjang = a.jenjang || selectedSessionGroup?.jenjang || "Muda";
                    const baseInds = ctx.indikator_by_jenjang?.[empJenjang] || ctx.indikator || [];
                    const existingKeys = Object.keys(empCap.indikator || {});
                    const memberInds = [...baseInds, ...existingKeys.filter(k => !baseInds.includes(k))];
                    return (
                      <div key={a.id} className="p-3 rounded-sm border border-slate-200 bg-slate-50/40 space-y-2">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <p className="text-xs font-bold text-slate-800">{a.nama} <span className="font-normal text-slate-400 font-mono">({a.unit})</span></p>
                          <div className="flex items-center gap-2 flex-wrap">
                            <button
                              type="button"
                              onClick={() => setAllCapaianMember(a.id, memberInds, true)}
                              className="text-[11px] font-mono text-[#047857] underline"
                            >
                              Centang Semua
                            </button>
                            <button
                              type="button"
                              onClick={() => setAllCapaianMember(a.id, memberInds, false)}
                              className="text-[11px] font-mono text-slate-500 underline"
                            >
                              Kosongkan
                            </button>
                            <Badge variant="outline" className={`rounded-sm text-[10px] font-mono ${JENJANG_BADGE_CLASS[empJenjang] || JENJANG_BADGE_CLASS.Muda}`}>
                              Jenjang {empJenjang}
                            </Badge>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {memberInds.map(ind => {
                            const checked = isIndikatorChecked(empCap.indikator?.[ind]);
                            return (
                              <label
                                key={ind}
                                className={`flex items-center gap-2 px-2.5 py-2 rounded-sm border text-xs cursor-pointer transition-colors ${
                                  checked
                                    ? "border-[#047857] bg-emerald-50 text-emerald-950 font-medium"
                                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={e => setCapaianIndikator(a.id, ind, e.target.checked)}
                                  className="rounded border-slate-300 text-[#047857] shrink-0"
                                  data-testid={`muasyirot-chk-${a.id}-${ind}`}
                                />
                                <span className="leading-snug">{ind}</span>
                              </label>
                            );
                          })}
                        </div>
                        <div>
                          <Label className="text-[11px] text-slate-600 mb-0.5 block">Catatan Pembina (opsional)</Label>
                          <Input
                            value={empCap.catatan || ""}
                            onChange={e => setCapaianCatatan(a.id, e.target.value)}
                            placeholder="Catatan capaian anggota..."
                            className="rounded-sm h-8 text-xs bg-white"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div>
              <Label className="text-xs mb-1.5 block">Catatan Pertemuan (Opsional)</Label>
              <Textarea rows={2} value={sessForm.catatan} onChange={e => setSessForm({ ...sessForm, catatan: e.target.value })} className="rounded-sm text-xs" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSessOpen(false)} className="rounded-sm">Batal</Button>
            <Button onClick={saveSession} disabled={savingSession} className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white" data-testid="upa-session-save-btn">
              <FloppyDisk size={14} weight="bold" className="mr-1.5" /> {savingSession ? "Menyimpan..." : "Simpan Presensi UPA"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
