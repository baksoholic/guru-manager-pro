import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  FloppyDisk,
  MagnifyingGlass,
  ArrowsClockwise,
  Table as TableIcon,
  Lock,
  CaretDown,
  CaretRight,
  CheckCircle,
  Briefcase,
} from "@phosphor-icons/react";
import { toast } from "sonner";

const isDisiplinAspek = (nama = "", kategori = "") => {
  if (String(kategori || "").trim().toLowerCase() === "khusus") return false;
  const s = String(nama || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!s || /kesiapsiagaan/.test(s)) return false;
  if (/kehadiran|keterlambatan/.test(s)) return true;
  return ["disiplin", "kedisiplinan", "disiplin pegawai", "kedisiplinan pegawai"].includes(s);
};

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

function buildAspectsForRow(row, mode, aspekUmum, aspekKhususJabatan) {
  const existing =
    mode === "tier1"
      ? row.aspek_atasan || []
      : mode === "tier2"
      ? row.aspek_atasan_tidak_langsung || []
      : [];
  const valMap = {};
  existing.forEach((a) => {
    if (a?.nama) {
      valMap[`${(a.kategori || "umum").toLowerCase()}::${a.nama}`] = Number(a.nilai || 0);
      valMap[`*::${a.nama}`] = Number(a.nilai || 0);
    }
  });

  const umumList = (aspekUmum || [])
    .map((n) => String(n || "").trim())
    .filter(Boolean)
    .map((nama) => {
      let nilai = valMap[`umum::${nama}`] ?? valMap[`*::${nama}`] ?? 0;
      if (mode === "tier2" && isDisiplinAspek(nama, "umum") && Number(row.nilai_disiplin_kabid || 0) > 0) {
        nilai = Number(row.nilai_disiplin_kabid);
      }
      return { nama, kategori: "umum", nilai };
    });

  const khususRaw = (aspekKhususJabatan && aspekKhususJabatan[row.jabatan]) || [];
  const khususList = (Array.isArray(khususRaw) ? khususRaw : [])
    .map((n) => String(n || "").trim())
    .filter(Boolean)
    .map((nama) => ({
      nama,
      kategori: "khusus",
      nilai: valMap[`khusus::${nama}`] ?? valMap[`*::${nama}`] ?? 0,
    }));

  return [...umumList, ...khususList];
}

function computeRowStats(aspekList, bobotUmum, bobotKhusus) {
  const uVals = (aspekList || []).filter((a) => a.kategori !== "khusus" && Number(a.nilai) > 0).map((a) => Number(a.nilai));
  const kVals = (aspekList || []).filter((a) => a.kategori === "khusus" && Number(a.nilai) > 0).map((a) => Number(a.nilai));
  const rU = uVals.length ? uVals.reduce((s, x) => s + x, 0) / uVals.length : 0;
  const rK = kVals.length ? kVals.reduce((s, x) => s + x, 0) / kVals.length : 0;
  let total = 0;
  if (uVals.length && kVals.length) {
    total = rU * (Number(bobotUmum || 60) / 100) + rK * (Number(bobotKhusus || 40) / 100);
  } else if (uVals.length) {
    total = rU;
  } else if (kVals.length) {
    total = rK;
  }
  return { rU, rK, total };
}

const STATUS_BADGE = {
  approved: { label: "Approved", cls: "border-[#047857] text-[#047857] bg-emerald-50" },
  selesai: { label: "Selesai", cls: "border-[#16A34A] text-[#16A34A] bg-green-50" },
  menunggu_tier_1: { label: "Menunggu T1", cls: "border-sky-300 text-sky-700 bg-sky-50" },
  menunggu_tier_2: { label: "Menunggu T2", cls: "border-amber-300 text-amber-700 bg-amber-50" },
  belum_dinilai: { label: "Belum Dinilai", cls: "border-slate-200 text-slate-400 bg-slate-50" },
};

export default function PenilaianBatchGrid({ onSaved }) {
  const { user } = useAuth();
  const isKabidSDM = user?.role === "kabid_sdm";
  const isViewer = user?.role === "viewer";

  const curYear = defaultAcademicYear();
  const [tahun, setTahun] = useState(curYear);
  const [triwulan, setTriwulan] = useState(defaultTriwulan());
  const [mode, setMode] = useState("tier1");
  const [jabatanFilter, setJabatanFilter] = useState("all");
  const [unitFilter, setUnitFilter] = useState("all");
  const [q, setQ] = useState("");
  const [showCatatan, setShowCatatan] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [gridData, setGridData] = useState(null);
  const [rows, setRows] = useState([]);
  const [dirtyIds, setDirtyIds] = useState(new Set());
  const [collapsedJabs, setCollapsedJabs] = useState(new Set());

  const containerRef = useRef(null);

  const loadGrid = async (yr = tahun, tw = triwulan, md = mode) => {
    setLoading(true);
    try {
      const { data } = await api.get("/penilaian/grid", {
        params: { tahun: yr, triwulan: tw, mode: md },
      });
      setGridData(data);
      const hydrated = (data.rows || []).map((r) => {
        const aspek = buildAspectsForRow(r, md, data.aspek_umum, data.aspek_khusus_jabatan);
        const catatan =
          md === "tier1"
            ? r.catatan_atasan || ""
            : md === "tier2"
            ? r.catatan_atasan_tidak_langsung || ""
            : r.catatan_disiplin_kabid || "";
        return {
          ...r,
          draft_aspek: aspek,
          draft_disiplin: Number(r.nilai_disiplin_kabid || 0),
          draft_catatan: catatan,
        };
      });
      setRows(hydrated);
      setDirtyIds(new Set());
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal memuat grid penilaian");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadGrid(tahun, triwulan, mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tahun, triwulan, mode]);

  const markDirty = (pegawaiId) => {
    setDirtyIds((prev) => {
      const next = new Set(prev);
      next.add(pegawaiId);
      return next;
    });
  };

  const updateAspekCell = (pegawaiId, aspekIdx, rawVal) => {
    const cleaned =
      rawVal === "" ? 0 : Math.max(1, Math.min(10, parseFloat(rawVal) || 0));
    setRows((prev) =>
      prev.map((r) => {
        if (r.pegawai_id !== pegawaiId) return r;
        const nextAspek = r.draft_aspek.map((a, idx) =>
          idx === aspekIdx ? { ...a, nilai: cleaned } : a
        );
        return { ...r, draft_aspek: nextAspek };
      })
    );
    markDirty(pegawaiId);
  };

  const updateDisiplinCell = (pegawaiId, rawVal) => {
    const cleaned =
      rawVal === "" ? 0 : Math.max(1, Math.min(10, parseFloat(rawVal) || 0));
    setRows((prev) =>
      prev.map((r) =>
        r.pegawai_id === pegawaiId ? { ...r, draft_disiplin: cleaned } : r
      )
    );
    markDirty(pegawaiId);
  };

  const updateCatatanCell = (pegawaiId, val) => {
    setRows((prev) =>
      prev.map((r) =>
        r.pegawai_id === pegawaiId ? { ...r, draft_catatan: val } : r
      )
    );
    markDirty(pegawaiId);
  };

  const handleCellKeyDown = (e, gIdx, rIdx, cIdx, maxRows, maxCols) => {
    let nextR = rIdx;
    let nextC = cIdx;
    if (e.key === "ArrowDown" || e.key === "Enter") {
      e.preventDefault();
      nextR = Math.min(maxRows - 1, rIdx + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      nextR = Math.max(0, rIdx - 1);
    } else if (e.key === "ArrowRight") {
      if (e.target.selectionStart === e.target.value.length) {
        e.preventDefault();
        nextC = Math.min(maxCols - 1, cIdx + 1);
      } else return;
    } else if (e.key === "ArrowLeft") {
      if (e.target.selectionStart === 0) {
        e.preventDefault();
        nextC = Math.max(0, cIdx - 1);
      } else return;
    } else {
      return;
    }
    const target = containerRef.current?.querySelector(
      `[data-grid-cell="${gIdx}-${nextR}-${nextC}"]`
    );
    if (target && !target.disabled) {
      target.focus();
      target.select?.();
    }
  };

  const filteredRows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => {
      if (jabatanFilter !== "all" && r.jabatan !== jabatanFilter) return false;
      if (unitFilter !== "all" && r.unit !== unitFilter) return false;
      if (needle) {
        const hay = `${r.nama} ${r.nip} ${r.unit} ${r.jabatan}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [rows, jabatanFilter, unitFilter, q]);

  const groupedByJabatan = useMemo(() => {
    const map = new Map();
    filteredRows.forEach((r) => {
      const key = r.jabatan || "Lainnya";
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(r);
    });
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [filteredRows]);

  const toggleCollapseJab = (jab) => {
    setCollapsedJabs((prev) => {
      const next = new Set(prev);
      if (next.has(jab)) next.delete(jab);
      else next.add(jab);
      return next;
    });
  };

  const saveChanges = async () => {
    if (isViewer) return;
    const dirtyList = rows.filter((r) => dirtyIds.has(r.pegawai_id) && r.can_edit);
    if (dirtyList.length === 0) {
      return toast.info("Belum ada perubahan yang perlu disimpan");
    }

    const items = [];
    for (const r of dirtyList) {
      if (mode === "disiplin") {
        if (!r.draft_disiplin || r.draft_disiplin < 1 || r.draft_disiplin > 10) {
          return toast.error(`Nilai kedisiplinan ${r.nama} harus antara 1–10`);
        }
        items.push({
          pegawai_id: r.pegawai_id,
          nilai_disiplin: r.draft_disiplin,
          catatan: r.draft_catatan,
        });
      } else {
        const missing = (r.draft_aspek || []).some((a) => {
          const skipDisc =
            isDisiplinAspek(a.nama, a.kategori) &&
            (!isKabidSDM || (mode === "tier2" && Number(r.nilai_disiplin_kabid || 0) > 0));
          if (skipDisc) return false;
          return !a.nilai || Number(a.nilai) < 1 || Number(a.nilai) > 10;
        });
        if (missing) {
          return toast.error(`Semua aspek wajib untuk ${r.nama} (${r.jabatan}) harus diisi skala 1–10`);
        }
        items.push({
          pegawai_id: r.pegawai_id,
          aspek: r.draft_aspek,
          catatan: r.draft_catatan,
        });
      }
    }

    setSaving(true);
    try {
      const { data } = await api.post("/penilaian/batch", {
        tahun: gridData?.tahun || tahun,
        triwulan: gridData?.triwulan || triwulan,
        tanggal_mulai: gridData?.tanggal_mulai || "",
        tanggal_selesai: gridData?.tanggal_selesai || "",
        periode: gridData?.periode || "",
        mode,
        items,
      });
      if (data.saved > 0) {
        toast.success(`${data.saved} penilaian berhasil disimpan (${data.periode})`);
      }
      if (data.errors?.length) {
        toast.warning(`${data.errors.length} baris gagal: ${data.errors[0]?.nama} — ${data.errors[0]?.detail}`);
      }
      await loadGrid(tahun, triwulan, mode);
      onSaved?.();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal menyimpan penilaian batch");
    } finally {
      setSaving(false);
    }
  };

  const bobotU = gridData?.bobot_umum ?? 60;
  const bobotK = gridData?.bobot_khusus ?? 40;
  const isPeriodLocked = Boolean(gridData?.is_period_locked);

  return (
    <div ref={containerRef} className="space-y-4" data-testid="penilaian-batch-grid">
      {/* Filter & Action Toolbar */}
      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-[#047857] flex items-center gap-1.5">
              <TableIcon size={13} weight="bold" /> Mode Input Grid / Excel Penilaian
            </p>
            <h3 className="font-display text-lg font-bold">
              {gridData?.periode || `TA ${tahun}/${tahun + 1} - ${triwulan}`}
            </h3>
            <p className="text-xs text-slate-500">
              Dikelompokkan otomatis per <strong>Jabatan</strong> sehingga kolom <strong>Aspek Khusus</strong> tampil rapi sesuai jabatan masing-masing. Gunakan tombol panah / Enter untuk berpindah sel.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => loadGrid(tahun, triwulan, mode)}
              disabled={loading}
              className="rounded-sm h-9 text-xs"
            >
              <ArrowsClockwise size={14} weight="bold" className={`mr-1.5 ${loading ? "animate-spin" : ""}`} />
              Muat Ulang
            </Button>
            {!isViewer && (
              <Button
                type="button"
                size="sm"
                data-testid="grid-save-btn"
                onClick={saveChanges}
                disabled={saving || dirtyIds.size === 0 || isPeriodLocked}
                className="rounded-sm h-9 text-xs bg-[#047857] hover:bg-[#065F46] text-white"
              >
                <FloppyDisk size={14} weight="bold" className="mr-1.5" />
                {saving ? "Menyimpan..." : `Simpan Perubahan (${dirtyIds.size})`}
              </Button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div>
            <span className="text-[10px] font-mono uppercase text-slate-500 block mb-1">Mode Penilai</span>
            <Select value={mode} onValueChange={setMode}>
              <SelectTrigger data-testid="grid-mode-select" className="rounded-sm h-9 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="tier1">Tier 1 (Atasan Langsung)</SelectItem>
                <SelectItem value="tier2">Tier 2 (Penilai Tier 2)</SelectItem>
                {(isKabidSDM || isViewer) && (
                  <SelectItem value="disiplin">Kedisiplinan (Kabid SDM)</SelectItem>
                )}
              </SelectContent>
            </Select>
          </div>

          <div>
            <span className="text-[10px] font-mono uppercase text-slate-500 block mb-1">Tahun Ajaran</span>
            <Select value={String(tahun)} onValueChange={(v) => setTahun(Number(v))}>
              <SelectTrigger className="rounded-sm h-9 text-xs font-mono">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[curYear - 1, curYear, curYear + 1].map((y) => (
                  <SelectItem key={y} value={String(y)}>TA {y}/{y + 1}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <span className="text-[10px] font-mono uppercase text-slate-500 block mb-1">Triwulan</span>
            <Select value={triwulan} onValueChange={setTriwulan}>
              <SelectTrigger className="rounded-sm h-9 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="TW1">TW1 (Jul–Sep)</SelectItem>
                <SelectItem value="TW2">TW2 (Okt–Des)</SelectItem>
                <SelectItem value="TW3">TW3 (Jan–Mar)</SelectItem>
                <SelectItem value="TW4">TW4 (Apr–Jun)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div>
            <span className="text-[10px] font-mono uppercase text-slate-500 block mb-1">Filter Jabatan</span>
            <Select value={jabatanFilter} onValueChange={setJabatanFilter}>
              <SelectTrigger data-testid="grid-jabatan-filter" className="rounded-sm h-9 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Jabatan (Per Grup)</SelectItem>
                {(gridData?.jabatans || []).map((j) => (
                  <SelectItem key={j} value={j}>{j}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <span className="text-[10px] font-mono uppercase text-slate-500 block mb-1">Filter Unit</span>
            <Select value={unitFilter} onValueChange={setUnitFilter}>
              <SelectTrigger className="rounded-sm h-9 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Unit</SelectItem>
                {(gridData?.units || []).map((u) => (
                  <SelectItem key={u} value={u}>{u}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <span className="text-[10px] font-mono uppercase text-slate-500 block mb-1">Cari Pegawai</span>
            <div className="relative">
              <MagnifyingGlass size={13} className="absolute left-2.5 top-2.5 text-slate-400" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Nama / NIP..."
                className="rounded-sm h-9 pl-8 text-xs"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 mt-3 pt-3 border-t border-slate-100 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5 cursor-pointer text-slate-600">
              <input
                type="checkbox"
                checked={showCatatan}
                onChange={(e) => setShowCatatan(e.target.checked)}
                className="h-3.5 w-3.5 rounded-sm border-slate-300 text-[#047857]"
              />
              <span>Tampilkan Kolom Catatan</span>
            </label>
            <span className="text-slate-300">|</span>
            <span className="font-mono text-[11px] text-slate-500">
              {filteredRows.length} pegawai · {groupedByJabatan.length} kelompok jabatan
            </span>
          </div>
          {isPeriodLocked && (
            <Badge variant="outline" className="rounded-sm border-amber-300 bg-amber-50 text-amber-800 text-[10px] font-mono">
              <Lock size={11} weight="bold" className="mr-1" /> Periode Dikunci
            </Badge>
          )}
        </div>
      </Card>

      {loading ? (
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-10 text-center text-xs font-mono text-slate-400">
          Memuat grid penilaian...
        </Card>
      ) : filteredRows.length === 0 ? (
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-10 text-center text-xs font-mono text-slate-400">
          Tidak ada pegawai target penilaian untuk filter/mode ini.
        </Card>
      ) : mode === "disiplin" ? (
        /* Unified compact grid for Kabid SDM Kedisiplinan */
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-[#E4E4E7] text-left">
                <th className="p-2.5 font-mono text-[10px] uppercase text-slate-500 w-10">#</th>
                <th className="p-2.5 font-mono text-[10px] uppercase text-slate-500 min-w-[200px]">Pegawai</th>
                <th className="p-2.5 font-mono text-[10px] uppercase text-slate-500">Unit</th>
                <th className="p-2.5 font-mono text-[10px] uppercase text-slate-500">Jabatan</th>
                <th className="p-2.5 font-mono text-[10px] uppercase text-[#047857] w-36 text-center">Nilai Disiplin (1–10)</th>
                <th className="p-2.5 font-mono text-[10px] uppercase text-slate-500 min-w-[200px]">Catatan Kedisiplinan</th>
                <th className="p-2.5 font-mono text-[10px] uppercase text-slate-500 text-center w-24">Status</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((r, rIdx) => {
                const dirty = dirtyIds.has(r.pegawai_id);
                const stKey = r.is_approved ? "approved" : r.status || "belum_dinilai";
                const st = STATUS_BADGE[stKey] || STATUS_BADGE.belum_dinilai;
                return (
                  <tr
                    key={r.pegawai_id}
                    className={`border-b border-slate-100 ${dirty ? "bg-amber-50/50" : "hover:bg-slate-50/60"}`}
                  >
                    <td className="p-2.5 font-mono text-slate-400">{rIdx + 1}</td>
                    <td className="p-2.5">
                      <div className="font-medium text-slate-900">{r.nama}</div>
                      <div className="text-[10px] font-mono text-slate-500">{r.nip}</div>
                    </td>
                    <td className="p-2.5 text-slate-600">{r.unit}</td>
                    <td className="p-2.5 text-slate-600">{r.jabatan}</td>
                    <td className="p-1.5 text-center">
                      <Input
                        type="number"
                        min={1}
                        max={10}
                        step="0.5"
                        disabled={!r.can_edit}
                        data-grid-cell={`0-${rIdx}-0`}
                        value={r.draft_disiplin || ""}
                        onChange={(e) => updateDisiplinCell(r.pegawai_id, e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown(e, 0, rIdx, 0, filteredRows.length, 1)}
                        placeholder="—"
                        className="h-8 w-24 mx-auto text-center font-mono text-xs rounded-sm bg-white"
                      />
                    </td>
                    <td className="p-1.5">
                      <Input
                        disabled={!r.can_edit}
                        value={r.draft_catatan}
                        onChange={(e) => updateCatatanCell(r.pegawai_id, e.target.value)}
                        placeholder="Catatan..."
                        className="h-8 text-xs rounded-sm bg-white"
                      />
                    </td>
                    <td className="p-2 text-center">
                      <Badge variant="outline" className={`rounded-sm text-[9px] font-mono uppercase ${st.cls}`}>
                        {st.label}
                      </Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      ) : (
        /* Grouped per Jabatan: each Jabatan gets its own Excel table with exact Aspek Umum + Aspek Khusus columns */
        groupedByJabatan.map(([jab, groupRows], gIdx) => {
          const sampleAspek = groupRows[0]?.draft_aspek || [];
          const umumCols = sampleAspek
            .map((a, idx) => ({ ...a, idx }))
            .filter((a) => a.kategori !== "khusus");
          const khususCols = sampleAspek
            .map((a, idx) => ({ ...a, idx }))
            .filter((a) => a.kategori === "khusus");
          const allCols = [...umumCols, ...khususCols];
          const isCollapsed = collapsedJabs.has(jab);
          const groupDirtyCount = groupRows.filter((r) => dirtyIds.has(r.pegawai_id)).length;

          return (
            <Card key={jab} className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-hidden">
              <button
                type="button"
                onClick={() => toggleCollapseJab(jab)}
                className="w-full px-4 py-3 bg-slate-50/90 border-b border-[#E4E4E7] flex flex-wrap items-center justify-between gap-2 text-left hover:bg-slate-100/70 transition-colors"
              >
                <div className="flex items-center gap-2">
                  {isCollapsed ? <CaretRight size={15} weight="bold" /> : <CaretDown size={15} weight="bold" />}
                  <Briefcase size={15} weight="bold" className="text-[#047857]" />
                  <span className="font-display font-bold text-sm text-slate-900">{jab}</span>
                  <Badge variant="outline" className="rounded-sm text-[10px] font-mono bg-white">
                    {groupRows.length} pegawai
                  </Badge>
                  {khususCols.length > 0 ? (
                    <Badge variant="outline" className="rounded-sm text-[10px] font-mono border-emerald-300 bg-emerald-50 text-[#047857]">
                      {khususCols.length} Aspek Khusus
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="rounded-sm text-[10px] font-mono border-slate-200 bg-white text-slate-500">
                      Hanya Aspek Umum
                    </Badge>
                  )}
                </div>
                {groupDirtyCount > 0 && (
                  <Badge className="rounded-sm bg-amber-100 text-amber-900 border border-amber-300 font-mono text-[10px]">
                    {groupDirtyCount} diubah
                  </Badge>
                )}
              </button>

              {!isCollapsed && (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      {/* Group Header Row */}
                      <tr className="bg-slate-100/80 border-b border-[#E4E4E7]">
                        <th
                          rowSpan={2}
                          className="sticky left-0 z-20 bg-slate-100 p-2 font-mono text-[10px] uppercase text-slate-500 border-r border-slate-200 w-9 text-center"
                        >
                          #
                        </th>
                        <th
                          rowSpan={2}
                          className="sticky left-9 z-20 bg-slate-100 p-2.5 font-mono text-[10px] uppercase text-slate-600 border-r border-slate-200 min-w-[190px] text-left"
                        >
                          Pegawai
                        </th>
                        {umumCols.length > 0 && (
                          <th
                            colSpan={umumCols.length}
                            className="p-1.5 text-center font-mono text-[10px] uppercase tracking-wider text-slate-700 bg-slate-100 border-r border-slate-200"
                          >
                            Aspek Umum ({bobotU}%)
                          </th>
                        )}
                        {khususCols.length > 0 && (
                          <th
                            colSpan={khususCols.length}
                            className="p-1.5 text-center font-mono text-[10px] uppercase tracking-wider text-[#047857] bg-emerald-50/70 border-r border-emerald-200"
                          >
                            Aspek Khusus — {jab} ({bobotK}%)
                          </th>
                        )}
                        <th
                          colSpan={showCatatan ? 5 : 4}
                          className="p-1.5 text-center font-mono text-[10px] uppercase tracking-wider text-slate-600 bg-slate-50"
                        >
                          Ringkasan Skor & Status
                        </th>
                      </tr>
                      {/* Individual Aspect Columns */}
                      <tr className="bg-slate-50 border-b border-[#E4E4E7]">
                        {umumCols.map((col) => {
                          const disc = isDisiplinAspek(col.nama, "umum");
                          return (
                            <th
                              key={`u-${col.idx}`}
                              className="p-2 font-medium text-[11px] text-slate-700 border-r border-slate-200 min-w-[92px] text-center align-bottom"
                              title={col.nama}
                            >
                              <div className="leading-tight line-clamp-2">{col.nama}</div>
                              {disc && (
                                <span className="inline-block mt-0.5 px-1 py-0 text-[9px] font-mono rounded bg-amber-100 text-amber-800">
                                  Kabid
                                </span>
                              )}
                            </th>
                          );
                        })}
                        {khususCols.map((col) => (
                          <th
                            key={`k-${col.idx}`}
                            className="p-2 font-medium text-[11px] text-[#047857] bg-emerald-50/40 border-r border-emerald-100 min-w-[96px] text-center align-bottom"
                            title={col.nama}
                          >
                            <div className="leading-tight line-clamp-2">{col.nama}</div>
                          </th>
                        ))}
                        <th className="p-2 font-mono text-[10px] uppercase text-slate-500 text-center w-14">R.Umum</th>
                        {khususCols.length > 0 && (
                          <th className="p-2 font-mono text-[10px] uppercase text-[#047857] text-center w-14">R.Khusus</th>
                        )}
                        {khususCols.length === 0 && (
                          <th className="p-2 font-mono text-[10px] uppercase text-slate-400 text-center w-14">—</th>
                        )}
                        <th className="p-2 font-mono text-[10px] uppercase text-[#047857] text-center w-16">Total</th>
                        {showCatatan && (
                          <th className="p-2 font-mono text-[10px] uppercase text-slate-500 text-left min-w-[160px]">Catatan</th>
                        )}
                        <th className="p-2 font-mono text-[10px] uppercase text-slate-500 text-center w-24">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {groupRows.map((r, rIdx) => {
                        const dirty = dirtyIds.has(r.pegawai_id);
                        const stats = computeRowStats(r.draft_aspek, bobotU, bobotK);
                        const stKey = r.is_approved ? "approved" : r.status || "belum_dinilai";
                        const st = STATUS_BADGE[stKey] || STATUS_BADGE.belum_dinilai;
                        const rowBg = dirty ? "bg-amber-50/50" : "bg-white hover:bg-slate-50/70";
                        const stickyBg = dirty ? "bg-amber-50" : "bg-white";

                        return (
                          <tr key={r.pegawai_id} className={`border-b border-slate-100 ${rowBg}`}>
                            <td className={`sticky left-0 z-10 ${stickyBg} p-2 font-mono text-slate-400 border-r border-slate-100 text-center`}>
                              {rIdx + 1}
                            </td>
                            <td className={`sticky left-9 z-10 ${stickyBg} p-2 border-r border-slate-200`}>
                              <div className="font-medium text-slate-900 leading-tight">{r.nama}</div>
                              <div className="text-[10px] font-mono text-slate-500">
                                {r.nip} · {r.unit}
                              </div>
                            </td>

                            {allCols.map((col, cIdx) => {
                              const a = r.draft_aspek[col.idx] || { nama: col.nama, kategori: col.kategori, nilai: 0 };
                              const isKhusus = col.kategori === "khusus";
                              const isDisc = !isKhusus && isDisiplinAspek(a.nama, "umum");
                              const lockDisc =
                                isDisc &&
                                (!isKabidSDM || (mode === "tier2" && Number(r.nilai_disiplin_kabid || 0) > 0));
                              const cellDisabled = !r.can_edit || lockDisc;

                              return (
                                <td
                                  key={`${r.pegawai_id}-${col.idx}`}
                                  className={`p-1 text-center border-r ${
                                    isKhusus ? "border-emerald-100 bg-emerald-50/20" : "border-slate-100"
                                  }`}
                                >
                                  <Input
                                    type="number"
                                    min={1}
                                    max={10}
                                    step="0.5"
                                    disabled={cellDisabled}
                                    data-grid-cell={`${gIdx}-${rIdx}-${cIdx}`}
                                    value={a.nilai ? a.nilai : ""}
                                    onChange={(e) => updateAspekCell(r.pegawai_id, col.idx, e.target.value)}
                                    onKeyDown={(e) =>
                                      handleCellKeyDown(e, gIdx, rIdx, cIdx, groupRows.length, allCols.length)
                                    }
                                    placeholder={lockDisc ? (Number(r.nilai_disiplin_kabid || 0) > 0 ? String(r.nilai_disiplin_kabid) : "Kabid") : "—"}
                                    title={
                                      lockDisc
                                        ? "Nilai Kedisiplinan diisi/disinkronkan dari Kabid SDM"
                                        : `${a.nama} (1–10)`
                                    }
                                    className={`h-8 w-16 mx-auto text-center font-mono text-xs rounded-sm px-1 ${
                                      cellDisabled ? "bg-slate-50 text-slate-500" : "bg-white"
                                    }`}
                                  />
                                </td>
                              );
                            })}

                            <td className="p-2 text-center font-mono text-slate-700">
                              {stats.rU > 0 ? stats.rU.toFixed(1) : "—"}
                            </td>
                            <td className="p-2 text-center font-mono text-[#047857]">
                              {khususCols.length > 0 && stats.rK > 0 ? stats.rK.toFixed(1) : "—"}
                            </td>
                            <td className="p-2 text-center font-mono font-bold text-[#047857]">
                              {stats.total > 0 ? stats.total.toFixed(2) : "—"}
                            </td>
                            {showCatatan && (
                              <td className="p-1">
                                <Input
                                  disabled={!r.can_edit}
                                  value={r.draft_catatan}
                                  onChange={(e) => updateCatatanCell(r.pegawai_id, e.target.value)}
                                  placeholder="Catatan..."
                                  className="h-8 text-xs rounded-sm bg-white"
                                />
                              </td>
                            )}
                            <td className="p-2 text-center">
                              <Badge variant="outline" className={`rounded-sm text-[9px] font-mono uppercase ${st.cls}`}>
                                {st.label}
                              </Badge>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          );
        })
      )}

      {!isViewer && dirtyIds.size > 0 && !isPeriodLocked && (
        <div className="sticky bottom-4 z-30 flex justify-end">
          <div className="bg-white border border-emerald-300 shadow-lg rounded-sm px-4 py-2.5 flex items-center gap-3">
            <span className="text-xs font-mono text-slate-700 flex items-center gap-1.5">
              <CheckCircle size={15} weight="bold" className="text-[#047857]" />
              {dirtyIds.size} pegawai belum disimpan
            </span>
            <Button
              type="button"
              size="sm"
              onClick={saveChanges}
              disabled={saving}
              className="rounded-sm h-8 text-xs bg-[#047857] hover:bg-[#065F46] text-white"
            >
              <FloppyDisk size={14} weight="bold" className="mr-1.5" />
              {saving ? "Menyimpan..." : "Simpan Semua"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
