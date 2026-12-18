import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FloppyDisk, MagnifyingGlass, ArrowsClockwise, Table as TableIcon, CalendarBlank, Lock, CheckCircle } from "@phosphor-icons/react";
import { toast } from "sonner";

const BULAN = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];
const rupiah = (n) => new Intl.NumberFormat("id-ID").format(Math.round(n || 0));

const INSENTIF_SLOTS = [0, 1, 2, 3, 4, 5];
const isEkskulName = (nama) => /honor\s*ekskul|honor\s*ekstrakurikuler/i.test(nama || "");

const normalizeInsentifSlots = (rawRow) => {
  const srcList = Array.isArray(rawRow.pendapatan_lain) ? rawRow.pendapatan_lain : [];
  const slots = INSENTIF_SLOTS.map((idx) => {
    const it = srcList[idx];
    if (!it || !it.nama) return { nama: "", jumlah: 0 };
    const slot = { nama: String(it.nama), jumlah: Number(it.jumlah || 0) };
    if (it.qty !== undefined && it.tarif !== undefined) {
      slot.qty = Number(it.qty || 0);
      slot.tarif = Number(it.tarif || 0);
    } else if (isEkskulName(slot.nama)) {
      slot.qty = 1;
      slot.tarif = slot.jumlah;
    }
    return slot;
  });
  const extra = srcList.slice(INSENTIF_SLOTS.length);
  return { ...rawRow, insentif_slots: slots, extra_pendapatan: extra };
};

const recomputeRowTotals = (row) => {
  const jab = Number(row.tunjangan_jabatan || 0);
  const kes = Number(row.tunjangan_kesehatan || 0);
  const kel = Number(row.tunjangan_keluarga || 0);
  const tkj = Number(row.tkj || 0);
  const tky = Number(row.tky || 0);
  const tetap = jab + kes + kel + tkj + tky;

  const hari = Number(row.hari_hadir || 0);
  const th = Number(row.transport_harian || 0);
  const jam = Number(row.jam_mengajar || 0);
  const tj = Number(row.tarif_jam || 0);

  const hasMultiUnit = row.is_tatap_muka && Array.isArray(row.rincian_mengajar) && row.rincian_mengajar.length > 0;
  const hasMultiUnitHari = hasMultiUnit && row.rincian_mengajar.some(rm => (Number(rm.hari_hadir) || 0) > 0);
  const pokok = row.is_freelance
    ? 0
    : hasMultiUnit
    ? row.rincian_mengajar.reduce((s, rm) => s + Math.round((Number(rm.jam_mengajar) || 0) * (Number(rm.tarif_jam) || 0)), 0)
    : (row.is_tatap_muka ? Math.round(jam * tj) : Number(row.gaji_pokok || 0));
  const transTotal = row.is_freelance
    ? 0
    : hasMultiUnitHari
    ? row.rincian_mengajar.reduce((s, rm) => {
        const effTr = (Number(rm.transport_harian) || 0) > 0 ? (Number(rm.transport_harian) || 0) : th;
        return s + Math.round((Number(rm.hari_hadir) || 0) * effTr);
      }, 0)
    : (th > 0 && hari > 0 ? Math.round(hari * th) : 0);
  const slotsTotal = Array.isArray(row.insentif_slots)
    ? row.insentif_slots.reduce((s, it) => s + (it?.nama ? Number(it.jumlah || 0) : 0), 0)
    : Object.values(row.pendapatan_map || {}).reduce((s, v) => s + (Number(v) || 0), 0);
  const extraTotal = Array.isArray(row.extra_pendapatan)
    ? row.extra_pendapatan.reduce((s, it) => s + (Number(it?.jumlah) || 0), 0)
    : 0;
  const insTotal = slotsTotal + extraTotal;
  const potTotal = Object.values(row.potongan_map || {}).reduce((s, v) => s + (Number(v) || 0), 0);
  const totPend = pokok + tetap + transTotal + insTotal;
  const bersih = totPend - potTotal;

  return {
    ...row,
    gaji_pokok: pokok,
    tunjangan_tetap: tetap,
    total_pendapatan: totPend,
    total_potongan: potTotal,
    gaji_bersih: bersih,
  };
};

export default function GajiBatchGrid({ onSaved }) {
  const { user } = useAuth();
  const isViewer = user?.role === "viewer";
  const now = new Date();
  const [bulan, setBulan] = useState(now.getMonth() + 1);
  const [tahun, setTahun] = useState(now.getFullYear());
  const [unit, setUnit] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [periode, setPeriode] = useState(null);
  const [units, setUnits] = useState([]);
  const [insentifPresets, setInsentifPresets] = useState([]);
  const [potCols, setPotCols] = useState([]);
  const [rows, setRows] = useState([]);
  const [dirtyIds, setDirtyIds] = useState(new Set());

  const [showTetapCols, setShowTetapCols] = useState(true);
  const [showPresensiCols, setShowPresensiCols] = useState(true);
  const [showInsentifCols, setShowInsentifCols] = useState(true);
  const [showPotonganCols, setShowPotonganCols] = useState(true);

  const tableRef = useRef(null);

  const loadGrid = async (b = bulan, t = tahun, u = unit) => {
    setLoading(true);
    try {
      const params = { bulan: b, tahun: t };
      if (u && u !== "all") params.unit = u;
      const { data } = await api.get("/gaji/grid", { params });
      setPeriode(data.periode || null);
      setUnits(data.units || []);
      const rawIns = data.insentif_presets || [];
      const hasEkskul = rawIns.some(p => isEkskulName(p.nama));
      setInsentifPresets(hasEkskul ? rawIns : [...rawIns, { nama: "Honor Ekskul", qty: 1, tarif: 0, default_jumlah: 0 }]);
      setPotCols(data.potongan_columns || []);
      setRows((data.rows || []).map((r) => recomputeRowTotals(normalizeInsentifSlots(r))));
      setDirtyIds(new Set());
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal memuat tabel input gaji");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadGrid(bulan, tahun, unit);
  }, [bulan, tahun, unit]);

  const confirmDiscardIfDirty = () => {
    if (dirtyIds.size === 0) return true;
    return window.confirm(`Ada ${dirtyIds.size} baris dengan perubahan yang belum disimpan. Lanjut ganti filter dan buang perubahan?`);
  };

  const handleUnitChange = (nextUnit) => {
    if (nextUnit === unit) return;
    if (!confirmDiscardIfDirty()) return;
    setUnit(nextUnit);
  };

  const handleBulanChange = (nextB) => {
    if (nextB === bulan) return;
    if (!confirmDiscardIfDirty()) return;
    setBulan(nextB);
  };

  const handleTahunChange = (nextT) => {
    if (!nextT || nextT === tahun) return;
    if (!confirmDiscardIfDirty()) return;
    setTahun(nextT);
  };

  const filteredRows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows.filter(r => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (!s) return true;
      return (
        (r.nama || "").toLowerCase().includes(s) ||
        (r.nip || "").toLowerCase().includes(s) ||
        (r.jabatan || "").toLowerCase().includes(s) ||
        (r.unit || "").toLowerCase().includes(s)
      );
    });
  }, [rows, q, statusFilter]);

  const markDirty = (pid) => {
    setDirtyIds(prev => {
      if (prev.has(pid)) return prev;
      const next = new Set(prev);
      next.add(pid);
      return next;
    });
  };

  const updateCell = (pid, field, rawVal) => {
    const val = field === "catatan" ? rawVal : (rawVal === "" ? 0 : parseFloat(rawVal) || 0);
    setRows(prev =>
      prev.map(r => {
        if (r.pegawai_id !== pid || r.status === "approved") return r;
        const next = { ...r, [field]: val };
        return recomputeRowTotals(next);
      })
    );
    markDirty(pid);
  };

  const updateDynamicCell = (pid, bucket, colName, rawVal) => {
    const val = rawVal === "" ? 0 : parseFloat(rawVal) || 0;
    setRows(prev =>
      prev.map(r => {
        if (r.pegawai_id !== pid || r.status === "approved") return r;
        const nextMap = { ...(r[bucket] || {}), [colName]: val };
        return recomputeRowTotals({ ...r, [bucket]: nextMap });
      })
    );
    markDirty(pid);
  };

  const updateInsentifSlotPreset = (pid, slotIdx, presetName) => {
    setRows(prev =>
      prev.map(r => {
        if (r.pegawai_id !== pid || r.status === "approved") return r;
        const nextSlots = [...(r.insentif_slots || INSENTIF_SLOTS.map(() => ({ nama: "", jumlah: 0 })))];
        if (!presetName) {
          nextSlots[slotIdx] = { nama: "", jumlah: 0 };
        } else {
          const found = insentifPresets.find(p => p.nama === presetName);
          const defAmt = Number(found?.default_jumlah || 0);
          if (isEkskulName(presetName)) {
            const qty = found?.qty !== undefined ? Number(found.qty || 0) : 1;
            const tarif = found?.tarif !== undefined ? Number(found.tarif || 0) : defAmt;
            nextSlots[slotIdx] = { nama: presetName, qty, tarif, jumlah: Math.round(qty * tarif) };
          } else {
            nextSlots[slotIdx] = { nama: presetName, jumlah: defAmt };
          }
        }
        return recomputeRowTotals({ ...r, insentif_slots: nextSlots });
      })
    );
    markDirty(pid);
  };

  const updateInsentifSlotValue = (pid, slotIdx, field, rawVal) => {
    const val = rawVal === "" ? 0 : parseFloat(rawVal) || 0;
    setRows(prev =>
      prev.map(r => {
        if (r.pegawai_id !== pid || r.status === "approved") return r;
        const nextSlots = [...(r.insentif_slots || INSENTIF_SLOTS.map(() => ({ nama: "", jumlah: 0 })))];
        const cur = { ...(nextSlots[slotIdx] || { nama: "", jumlah: 0 }) };
        if (field === "qty" || field === "tarif") {
          cur[field] = val;
          const q = Number(cur.qty || 0);
          const t = Number(cur.tarif || 0);
          cur.jumlah = Math.round(q * t);
        } else {
          cur.jumlah = val;
        }
        nextSlots[slotIdx] = cur;
        return recomputeRowTotals({ ...r, insentif_slots: nextSlots });
      })
    );
    markDirty(pid);
  };

  // Excel-like keyboard navigation (Enter / ArrowUp / ArrowDown across rows in same column)
  const handleCellKeyDown = (e, rowIdx, colKey) => {
    if (e.key === "Enter" || e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowUp" ? -1 : 1;
      let targetRow = rowIdx + step;
      while (targetRow >= 0 && targetRow < filteredRows.length) {
        const el = tableRef.current?.querySelector(`[data-cell="${targetRow}:${colKey}"]`);
        if (el && !el.disabled) {
          el.focus();
          el.select?.();
          return;
        }
        targetRow += step;
      }
    }
  };

  const saveRows = async (mode = "dirty") => {
    const targetRows =
      mode === "all_visible"
        ? filteredRows.filter(r => r.status !== "approved")
        : rows.filter(r => dirtyIds.has(r.pegawai_id) && r.status !== "approved");
    if (targetRows.length === 0) {
      return toast.info("Tidak ada perubahan atau baris draft/baru yang perlu disimpan");
    }
    if (
      mode === "all_visible" &&
      !window.confirm(`Simpan / buat slip gaji draft untuk seluruh ${targetRows.length} pegawai tampil pada unit ini (${BULAN[bulan - 1]} ${tahun})?`)
    ) {
      return;
    }
    setSaving(true);
    try {
      const payload = {
        bulan,
        tahun,
        rows: targetRows.map(r => ({
          pegawai_id: r.pegawai_id,
          gaji_id: r.gaji_id || "",
          gaji_pokok: r.gaji_pokok,
          tunjangan_jabatan: r.tunjangan_jabatan,
          tunjangan_kesehatan: r.tunjangan_kesehatan,
          tunjangan_keluarga: r.tunjangan_keluarga,
          tkj: r.tkj,
          tky: r.tky,
          transport_harian: r.transport_harian,
          hari_hadir: r.hari_hadir,
          tarif_jam: r.tarif_jam,
          jam_mengajar: r.jam_mengajar,
          rincian_mengajar: Array.isArray(r.rincian_mengajar) ? r.rincian_mengajar : [],
          pendapatan_lain: [
            ...(r.insentif_slots || []).filter(s => s && s.nama && ((Number(s.jumlah) || 0) !== 0 || Number(s.qty) > 0 || Number(s.tarif) > 0)),
            ...(r.extra_pendapatan || []),
          ],
          potongan_map: r.potongan_map || {},
          catatan: r.catatan || "",
        })),
      };
      const { data } = await api.post("/gaji/bulk-save", payload);
      toast.success(
        `Tersimpan: ${data.created} slip baru dibuat, ${data.updated} slip diperbarui` +
          (data.skipped_approved ? `, ${data.skipped_approved} approved dilewati` : "")
      );
      await loadGrid(bulan, tahun, unit);
      onSaved?.();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal menyimpan tabel gaji");
    } finally {
      setSaving(false);
    }
  };

  const totals = useMemo(() => {
    const acc = {
      gaji_pokok: 0,
      tunjangan_jabatan: 0,
      tunjangan_kesehatan: 0,
      tunjangan_keluarga: 0,
      tkj: 0,
      tky: 0,
      total_pendapatan: 0,
      total_potongan: 0,
      gaji_bersih: 0,
      ins: INSENTIF_SLOTS.map(() => 0),
      pot: Object.fromEntries(potCols.map(c => [c, 0])),
    };
    for (const r of filteredRows) {
      acc.gaji_pokok += Number(r.gaji_pokok || 0);
      acc.tunjangan_jabatan += Number(r.tunjangan_jabatan || 0);
      acc.tunjangan_kesehatan += Number(r.tunjangan_kesehatan || 0);
      acc.tunjangan_keluarga += Number(r.tunjangan_keluarga || 0);
      acc.tkj += Number(r.tkj || 0);
      acc.tky += Number(r.tky || 0);
      acc.total_pendapatan += Number(r.total_pendapatan || 0);
      acc.total_potongan += Number(r.total_potongan || 0);
      acc.gaji_bersih += Number(r.gaji_bersih || 0);
      for (const idx of INSENTIF_SLOTS) {
        const sl = r.insentif_slots?.[idx];
        acc.ins[idx] += sl?.nama ? Number(sl.jumlah || 0) : 0;
      }
      for (const c of potCols) acc.pot[c] += Number(r.potongan_map?.[c] || 0);
    }
    return acc;
  }, [filteredRows, potCols]);

  const editableVisibleCount = useMemo(
    () => filteredRows.filter(r => r.status !== "approved").length,
    [filteredRows]
  );

  const cellInputCls =
    "w-full h-8 px-2 text-right font-mono text-xs bg-transparent border-0 rounded-none focus:outline-none focus:bg-amber-50 focus:ring-1 focus:ring-inset focus:ring-[#047857] disabled:text-slate-500 disabled:bg-slate-50/70";

  return (
    <div className="space-y-4" data-testid="gaji-batch-excel">
      {/* Control Bar */}
      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <TableIcon size={18} weight="bold" className="text-[#047857]" />
            <h3 className="font-display text-base font-bold text-slate-900">
              Input &amp; Edit Gaji Massal (Tabel Excel per Unit)
            </h3>
            {periode && (
              <Badge variant="outline" className="rounded-sm font-mono text-[10px] border-emerald-200 bg-emerald-50 text-[#047857]">
                <CalendarBlank size={11} weight="bold" className="mr-1" />
                Cutoff: {periode.tanggal_mulai} s/d {periode.tanggal_selesai}
              </Badge>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => loadGrid(bulan, tahun, unit)}
              disabled={loading || saving}
              className="rounded-sm h-9 text-xs"
            >
              <ArrowsClockwise size={14} weight="bold" className="mr-1.5" /> Muat Ulang
            </Button>
            {!isViewer && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => saveRows("all_visible")}
                  disabled={loading || saving || editableVisibleCount === 0}
                  data-testid="excel-save-all-visible-btn"
                  className="rounded-sm h-9 text-xs border-[#047857] text-[#047857] hover:bg-emerald-50"
                  title="Simpan atau buat slip draft untuk seluruh baris tampil pada unit yang dipilih"
                >
                  <CheckCircle size={14} weight="bold" className="mr-1.5" />
                  Simpan Semua Tampil ({editableVisibleCount})
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => saveRows("dirty")}
                  disabled={loading || saving || dirtyIds.size === 0}
                  data-testid="excel-save-dirty-btn"
                  className="rounded-sm h-9 text-xs bg-[#047857] hover:bg-[#065F46] text-white"
                >
                  <FloppyDisk size={14} weight="bold" className="mr-1.5" />
                  {saving ? "Menyimpan..." : `Simpan Perubahan (${dirtyIds.size})`}
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Period + Unit + Search Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-2 border-t border-slate-100">
          <div>
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 block mb-1">Unit Kerja</span>
            <Select value={unit} onValueChange={handleUnitChange}>
              <SelectTrigger className="rounded-sm h-9 text-xs" data-testid="excel-filter-unit">
                <SelectValue placeholder="Semua Unit" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Unit</SelectItem>
                {(units || []).filter(Boolean).map(u => (
                  <SelectItem key={u} value={u}>{u}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 block mb-1">Bulan</span>
            <Select value={String(bulan)} onValueChange={v => handleBulanChange(parseInt(v, 10))}>
              <SelectTrigger className="rounded-sm h-9 text-xs" data-testid="excel-bulan">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {BULAN.map((b, i) => (
                  <SelectItem key={i + 1} value={String(i + 1)}>{b}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 block mb-1">Tahun</span>
            <Input
              type="number"
              value={tahun}
              onChange={e => handleTahunChange(parseInt(e.target.value, 10))}
              className="rounded-sm h-9 font-mono text-xs"
              data-testid="excel-tahun"
            />
          </div>
          <div>
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 block mb-1">Status Slip</span>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="rounded-sm h-9 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Status</SelectItem>
                <SelectItem value="none">Belum Ada Slip</SelectItem>
                <SelectItem value="draft">Draft</SelectItem>
                <SelectItem value="approved">Disetujui (Terkunci)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 block mb-1">Cari Pegawai</span>
            <div className="relative">
              <MagnifyingGlass size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <Input
                value={q}
                onChange={e => setQ(e.target.value)}
                placeholder="Nama / NIP / Jabatan..."
                className="pl-8 rounded-sm h-9 text-xs"
              />
            </div>
          </div>
        </div>

        {/* Quick Unit Pills + Column Group Toggles */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-mono uppercase text-slate-500 mr-1">Filter Cepat Unit:</span>
            <button
              type="button"
              onClick={() => handleUnitChange("all")}
              className={`px-2 py-1 rounded-sm text-[11px] font-mono border ${
                unit === "all" ? "bg-[#047857] text-white border-[#047857]" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              Semua
            </button>
            {units.map(u => (
              <button
                key={u}
                type="button"
                onClick={() => handleUnitChange(u)}
                className={`px-2 py-1 rounded-sm text-[11px] font-mono border ${
                  unit === u ? "bg-[#047857] text-white border-[#047857]" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                }`}
              >
                {u}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
            <span className="font-mono text-[10px] uppercase text-slate-400">Kolom:</span>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input type="checkbox" checked={showTetapCols} onChange={e => setShowTetapCols(e.target.checked)} className="rounded border-slate-300 text-[#047857]" />
              Tunj. Tetap
            </label>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input type="checkbox" checked={showPresensiCols} onChange={e => setShowPresensiCols(e.target.checked)} className="rounded border-slate-300 text-[#047857]" />
              Transport &amp; Mengajar
            </label>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input type="checkbox" checked={showInsentifCols} onChange={e => setShowInsentifCols(e.target.checked)} className="rounded border-slate-300 text-[#047857]" />
              Insentif ({INSENTIF_SLOTS.length})
            </label>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input type="checkbox" checked={showPotonganCols} onChange={e => setShowPotonganCols(e.target.checked)} className="rounded border-slate-300 text-[#047857]" />
              Potongan ({potCols.length})
            </label>
          </div>
        </div>
      </Card>

      {/* Excel-like Spreadsheet Table */}
      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-hidden">
        <div className="px-4 py-2 bg-slate-50 border-b border-[#E4E4E7] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
          <span>
            Menampilkan <strong>{filteredRows.length}</strong> pegawai · Tips: gunakan <strong>Tab</strong> (geser kanan) atau <strong>Enter / Panah Atas-Bawah</strong> (pindah baris) seperti Excel.
          </span>
          <span className="font-mono text-[10px] text-slate-500">
            Baris baru otomatis memakai nilai bulan sebelumnya / template pegawai (jika tersedia).
          </span>
        </div>

        <div ref={tableRef} className="overflow-auto max-h-[68vh]">
          {loading ? (
            <div className="p-12 text-center text-xs font-mono text-slate-400">Memuat tabel gaji...</div>
          ) : filteredRows.length === 0 ? (
            <div className="p-12 text-center text-xs font-mono text-slate-400">Tidak ada pegawai sesuai filter.</div>
          ) : (
            <table className="w-max min-w-full border-collapse text-xs">
              <thead className="sticky top-0 z-20">
                {/* Group Banner Row */}
                <tr className="bg-slate-100 text-[10px] font-mono uppercase tracking-wider border-b border-slate-300">
                  <th colSpan={2} className="sticky left-0 z-30 bg-slate-100 px-3 py-1.5 text-left border-r border-slate-300">
                    Data Pegawai
                  </th>
                  <th colSpan={showTetapCols ? 6 : 1} className="bg-emerald-50 text-[#047857] px-2 py-1.5 text-center border-r border-slate-300">
                    Gaji/Tunjangan Pokok &amp; Tunjangan Tetap
                  </th>
                  {showPresensiCols && (
                    <th colSpan={4} className="bg-sky-50 text-[#0284c7] px-2 py-1.5 text-center border-r border-slate-300">
                      Kehadiran, Transport &amp; Mengajar
                    </th>
                  )}
                  {showInsentifCols && (
                    <th colSpan={INSENTIF_SLOTS.length} className="bg-teal-50 text-teal-800 px-2 py-1.5 text-center border-r border-slate-300">
                      Gaji Tidak Tetap / Insentif (Kolom 1–6)
                    </th>
                  )}
                  {showPotonganCols && potCols.length > 0 && (
                    <th colSpan={potCols.length} className="bg-rose-50 text-[#DC2626] px-2 py-1.5 text-center border-r border-slate-300">
                      Potongan
                    </th>
                  )}
                  <th className="bg-slate-100 px-2 py-1.5 text-center border-r border-slate-300">Catatan</th>
                  <th colSpan={3} className="sticky right-0 z-30 bg-slate-100 px-2 py-1.5 text-center border-l border-slate-300">
                    Ringkasan Total
                  </th>
                </tr>

                {/* Column Names Row */}
                <tr className="bg-slate-50 text-[11px] font-semibold text-slate-700 border-b border-slate-300">
                  <th className="sticky left-0 z-30 bg-slate-50 px-3 py-2 text-left border-r border-slate-300 min-w-[220px]">
                    Pegawai (Unit / Status)
                  </th>
                  <th className="px-2 py-2 text-center border-r border-slate-300 min-w-[96px]">Status</th>
                  <th className="px-2 py-2 text-right border-r border-slate-200 min-w-[125px] bg-emerald-50/40">Gaji/Tunjangan Pokok</th>
                  {showTetapCols && (
                    <>
                      <th className="px-2 py-2 text-right border-r border-slate-200 min-w-[115px] bg-emerald-50/40">Tunj. Jabatan</th>
                      <th className="px-2 py-2 text-right border-r border-slate-200 min-w-[115px] bg-emerald-50/40">Tunj. Kesehatan</th>
                      <th className="px-2 py-2 text-right border-r border-slate-200 min-w-[115px] bg-emerald-50/40">Tunj. Keluarga</th>
                      <th className="px-2 py-2 text-right border-r border-slate-200 min-w-[110px] bg-emerald-50/40" title="Tunjangan Kelebihan Jam">TKJ</th>
                      <th className="px-2 py-2 text-right border-r border-slate-300 min-w-[110px] bg-emerald-50/40" title="Tunjangan Kebijakan Yayasan">TKY</th>
                    </>
                  )}
                  {showPresensiCols && (
                    <>
                      <th className="px-2 py-2 text-right border-r border-slate-200 min-w-[80px] bg-sky-50/40">Hadir (hr)</th>
                      <th className="px-2 py-2 text-right border-r border-slate-200 min-w-[110px] bg-sky-50/40">Transport/Hr</th>
                      <th className="px-2 py-2 text-right border-r border-slate-200 min-w-[80px] bg-sky-50/40">Jam Ngajar</th>
                      <th className="px-2 py-2 text-right border-r border-slate-300 min-w-[105px] bg-sky-50/40">Tarif/Jam</th>
                    </>
                  )}
                  {showInsentifCols && INSENTIF_SLOTS.map(idx => (
                    <th key={`ih-${idx}`} className="px-2 py-2 text-center border-r border-slate-200 min-w-[175px] bg-teal-50/40 whitespace-nowrap font-mono">
                      #{idx + 1}
                    </th>
                  ))}
                  {showPotonganCols && potCols.map(c => (
                    <th key={`ph-${c}`} className="px-2 py-2 text-right border-r border-slate-200 min-w-[120px] bg-rose-50/40 whitespace-nowrap">
                      {c}
                    </th>
                  ))}
                  <th className="px-2 py-2 text-left border-r border-slate-300 min-w-[140px]">Catatan</th>
                  <th className="px-2 py-2 text-right border-l border-r border-slate-200 min-w-[120px] bg-slate-100">Total Pend.</th>
                  <th className="px-2 py-2 text-right border-r border-slate-200 min-w-[110px] bg-slate-100 text-[#DC2626]">Total Pot.</th>
                  <th className="sticky right-0 z-30 bg-emerald-50 px-3 py-2 text-right border-l border-slate-300 min-w-[130px] text-[#047857]">
                    Gaji Bersih
                  </th>
                </tr>
              </thead>

              <tbody>
                {filteredRows.map((r, rIdx) => {
                  const isApproved = r.status === "approved";
                  const isRowLocked = isApproved || isViewer;
                  const isDirty = dirtyIds.has(r.pegawai_id);
                  const rowBg = isApproved ? "bg-emerald-50/30" : isDirty ? "bg-amber-50/40" : "bg-white hover:bg-slate-50/60";
                  return (
                    <tr key={r.pegawai_id} className={`border-b border-slate-200 ${rowBg}`} data-testid={`excel-row-${r.pegawai_id}`}>
                      <td className={`sticky left-0 z-10 px-3 py-1.5 border-r border-slate-300 ${isApproved ? "bg-emerald-50/70" : isDirty ? "bg-amber-50/90 border-l-4 border-l-amber-500" : "bg-white"}`}>
                        <div className="font-medium text-slate-900 leading-tight flex items-center gap-1.5">
                          <span className="truncate max-w-[175px]" title={r.nama}>{r.nama}</span>
                          {isDirty && <span className="text-[9px] font-mono px-1 rounded-sm bg-amber-200 text-amber-900">Edit</span>}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500 truncate max-w-[205px]">
                          {r.unit || "Tanpa Unit"} · {r.status_kepegawaian || "-"}
                        </div>
                      </td>

                      <td className="px-2 py-1 text-center border-r border-slate-300 whitespace-nowrap">
                        {isApproved ? (
                          <Badge variant="outline" className="rounded-sm text-[9px] font-mono border-[#16A34A] text-[#16A34A] bg-green-50">
                            <Lock size={10} weight="bold" className="mr-0.5" /> Disetujui
                          </Badge>
                        ) : r.status === "draft" ? (
                          <Badge variant="outline" className="rounded-sm text-[9px] font-mono border-amber-300 text-amber-800 bg-amber-50">
                            Draft
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="rounded-sm text-[9px] font-mono border-slate-300 text-slate-500 bg-slate-50" title={r.source === "prev_month" ? "Prefill bulan lalu" : r.source === "template" ? "Prefill template" : "Baru"}>
                            {r.source === "prev_month" ? "Prefill Lalu" : r.source === "template" ? "Template" : "Baru"}
                          </Badge>
                        )}
                      </td>

                      <td className="p-0 border-r border-slate-200">
                        <Input
                          type="number"
                          disabled={isRowLocked || r.is_tatap_muka || r.is_freelance}
                          value={r.gaji_pokok || 0}
                          onFocus={e => e.target.select()}
                          onChange={e => updateCell(r.pegawai_id, "gaji_pokok", e.target.value)}
                          onKeyDown={e => handleCellKeyDown(e, rIdx, "gaji_pokok")}
                          data-cell={`${rIdx}:gaji_pokok`}
                          title={r.is_tatap_muka ? "Otomatis: Jam Mengajar × Tarif/Jam" : r.label_pokok}
                          className={cellInputCls}
                        />
                      </td>

                      {showTetapCols && (
                        <>
                          <td className="p-0 border-r border-slate-200">
                            <Input
                              type="number"
                              disabled={isRowLocked}
                              value={r.tunjangan_jabatan || 0}
                              onFocus={e => e.target.select()}
                              onChange={e => updateCell(r.pegawai_id, "tunjangan_jabatan", e.target.value)}
                              onKeyDown={e => handleCellKeyDown(e, rIdx, "tunjangan_jabatan")}
                              data-cell={`${rIdx}:tunjangan_jabatan`}
                              className={cellInputCls}
                            />
                          </td>
                          <td className="p-0 border-r border-slate-200">
                            <Input
                              type="number"
                              disabled={isRowLocked}
                              value={r.tunjangan_kesehatan || 0}
                              onFocus={e => e.target.select()}
                              onChange={e => updateCell(r.pegawai_id, "tunjangan_kesehatan", e.target.value)}
                              onKeyDown={e => handleCellKeyDown(e, rIdx, "tunjangan_kesehatan")}
                              data-cell={`${rIdx}:tunjangan_kesehatan`}
                              className={cellInputCls}
                            />
                          </td>
                          <td className="p-0 border-r border-slate-200">
                            <Input
                              type="number"
                              disabled={isRowLocked}
                              value={r.tunjangan_keluarga || 0}
                              onFocus={e => e.target.select()}
                              onChange={e => updateCell(r.pegawai_id, "tunjangan_keluarga", e.target.value)}
                              onKeyDown={e => handleCellKeyDown(e, rIdx, "tunjangan_keluarga")}
                              data-cell={`${rIdx}:tunjangan_keluarga`}
                              className={cellInputCls}
                            />
                          </td>
                          <td className="p-0 border-r border-slate-200">
                            <Input
                              type="number"
                              disabled={isRowLocked}
                              value={r.tkj || 0}
                              onFocus={e => e.target.select()}
                              onChange={e => updateCell(r.pegawai_id, "tkj", e.target.value)}
                              onKeyDown={e => handleCellKeyDown(e, rIdx, "tkj")}
                              data-cell={`${rIdx}:tkj`}
                              className={cellInputCls}
                            />
                          </td>
                          <td className="p-0 border-r border-slate-300">
                            <Input
                              type="number"
                              disabled={isRowLocked}
                              value={r.tky || 0}
                              onFocus={e => e.target.select()}
                              onChange={e => updateCell(r.pegawai_id, "tky", e.target.value)}
                              onKeyDown={e => handleCellKeyDown(e, rIdx, "tky")}
                              data-cell={`${rIdx}:tky`}
                              className={cellInputCls}
                            />
                          </td>
                        </>
                      )}

                      {showPresensiCols && (
                        <>
                          <td className="p-0 border-r border-slate-200">
                            <Input
                              type="number"
                              disabled={isRowLocked || r.is_freelance || (Array.isArray(r.rincian_mengajar) && r.rincian_mengajar.some(rm => (Number(rm.hari_hadir) || 0) > 0))}
                              value={r.hari_hadir ?? 0}
                              onFocus={e => e.target.select()}
                              onChange={e => updateCell(r.pegawai_id, "hari_hadir", e.target.value)}
                              onKeyDown={e => handleCellKeyDown(e, rIdx, "hari_hadir")}
                              data-cell={`${rIdx}:hari_hadir`}
                              title={Array.isArray(r.rincian_mengajar) && r.rincian_mengajar.some(rm => (Number(rm.hari_hadir) || 0) > 0) ? `Multi-unit (${r.rincian_mengajar.map(rm => `${rm.unit}: ${rm.hari_hadir}h`).join(", ")}) — edit via Form Slip / Template` : `Presensi terhitung: ${r.hari_presensi} hari`}
                              className={cellInputCls}
                            />
                          </td>
                          <td className="p-0 border-r border-slate-200">
                            <Input
                              type="number"
                              disabled={isRowLocked || r.is_freelance}
                              value={r.transport_harian || 0}
                              onFocus={e => e.target.select()}
                              onChange={e => updateCell(r.pegawai_id, "transport_harian", e.target.value)}
                              onKeyDown={e => handleCellKeyDown(e, rIdx, "transport_harian")}
                              data-cell={`${rIdx}:transport_harian`}
                              className={cellInputCls}
                            />
                          </td>
                          <td className="p-0 border-r border-slate-200">
                            <Input
                              type="number"
                              disabled={isRowLocked || r.is_freelance || (Array.isArray(r.rincian_mengajar) && r.rincian_mengajar.length > 0)}
                              value={r.jam_mengajar || 0}
                              onFocus={e => e.target.select()}
                              onChange={e => updateCell(r.pegawai_id, "jam_mengajar", e.target.value)}
                              onKeyDown={e => handleCellKeyDown(e, rIdx, "jam_mengajar")}
                              data-cell={`${rIdx}:jam_mengajar`}
                              title={Array.isArray(r.rincian_mengajar) && r.rincian_mengajar.length > 0 ? `Multi-unit (${r.rincian_mengajar.map(rm => `${rm.unit}: ${rm.jam_mengajar}j`).join(", ")}) — edit via Form Slip / Template` : "Jam Mengajar"}
                              className={cellInputCls}
                            />
                          </td>
                          <td className="p-0 border-r border-slate-300">
                            <Input
                              type="number"
                              disabled={isRowLocked || r.is_freelance || (Array.isArray(r.rincian_mengajar) && r.rincian_mengajar.length > 0)}
                              value={r.tarif_jam || 0}
                              onFocus={e => e.target.select()}
                              onChange={e => updateCell(r.pegawai_id, "tarif_jam", e.target.value)}
                              onKeyDown={e => handleCellKeyDown(e, rIdx, "tarif_jam")}
                              data-cell={`${rIdx}:tarif_jam`}
                              title={Array.isArray(r.rincian_mengajar) && r.rincian_mengajar.length > 0 ? "Multi-unit — edit tarif per unit via Form Slip / Template" : "Tarif per Jam"}
                              className={cellInputCls}
                            />
                          </td>
                        </>
                      )}

                      {showInsentifCols && INSENTIF_SLOTS.map((slotIdx) => {
                        const slot = r.insentif_slots?.[slotIdx] || { nama: "", jumlah: 0 };
                        const ekskul = isEkskulName(slot.nama);
                        const hasCustomName = slot.nama && !insentifPresets.some(p => p.nama === slot.nama);
                        return (
                          <td key={`ic-${r.pegawai_id}-${slotIdx}`} className="p-1 border-r border-slate-200 align-top">
                            <select
                              disabled={isRowLocked}
                              value={slot.nama || ""}
                              onChange={e => updateInsentifSlotPreset(r.pegawai_id, slotIdx, e.target.value)}
                              data-testid={`excel-ins-preset-${r.pegawai_id}-${slotIdx}`}
                              className="w-full h-6 px-1 text-[10px] rounded-sm border border-slate-200 bg-white text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#047857] mb-1"
                            >
                              <option value="">-- Pilih Preset --</option>
                              {hasCustomName && <option value={slot.nama}>{slot.nama}</option>}
                              {insentifPresets.map(p => (
                                <option key={p.nama} value={p.nama}>{p.nama}</option>
                              ))}
                            </select>
                            {ekskul ? (
                              <div className="space-y-0.5">
                                <div className="flex items-center gap-1">
                                  <Input
                                    type="number"
                                    min={0}
                                    disabled={isRowLocked}
                                    value={slot.qty ?? 1}
                                    onFocus={e => e.target.select()}
                                    onChange={e => updateInsentifSlotValue(r.pegawai_id, slotIdx, "qty", e.target.value)}
                                    title="Jumlah Kehadiran Ekskul"
                                    className="w-12 h-6 px-1 text-right font-mono text-[11px] bg-white rounded-sm border-slate-200"
                                  />
                                  <span className="text-[10px] text-slate-400">×</span>
                                  <Input
                                    type="number"
                                    min={0}
                                    disabled={isRowLocked}
                                    value={slot.tarif ?? 0}
                                    onFocus={e => e.target.select()}
                                    onChange={e => updateInsentifSlotValue(r.pegawai_id, slotIdx, "tarif", e.target.value)}
                                    title="Honor per Kehadiran"
                                    className="flex-1 h-6 px-1 text-right font-mono text-[11px] bg-white rounded-sm border-slate-200"
                                  />
                                </div>
                                <div className="text-[10px] font-mono text-right text-[#047857] font-semibold">
                                  Rp {rupiah(slot.jumlah)}
                                </div>
                              </div>
                            ) : (
                              <Input
                                type="number"
                                disabled={isRowLocked || !slot.nama}
                                value={slot.nama ? (slot.jumlah || 0) : 0}
                                onFocus={e => e.target.select()}
                                onChange={e => updateInsentifSlotValue(r.pegawai_id, slotIdx, "jumlah", e.target.value)}
                                onKeyDown={e => handleCellKeyDown(e, rIdx, `ins_${slotIdx}`)}
                                data-cell={`${rIdx}:ins_${slotIdx}`}
                                className="w-full h-7 px-1.5 text-right font-mono text-xs bg-transparent border border-slate-200 rounded-sm focus:outline-none focus:bg-amber-50 focus:ring-1 focus:ring-[#047857]"
                              />
                            )}
                          </td>
                        );
                      })}

                      {showPotonganCols && potCols.map((c, cIdx) => (
                        <td key={`pc-${r.pegawai_id}-${c}`} className="p-0 border-r border-slate-200">
                          <Input
                            type="number"
                            disabled={isRowLocked}
                            value={r.potongan_map?.[c] || 0}
                            onFocus={e => e.target.select()}
                            onChange={e => updateDynamicCell(r.pegawai_id, "potongan_map", c, e.target.value)}
                            onKeyDown={e => handleCellKeyDown(e, rIdx, `pot_${cIdx}`)}
                            data-cell={`${rIdx}:pot_${cIdx}`}
                            className={`${cellInputCls} text-[#DC2626]`}
                          />
                        </td>
                      ))}

                      <td className="p-0 border-r border-slate-300">
                        <Input
                          type="text"
                          disabled={isRowLocked}
                          value={r.catatan || ""}
                          onChange={e => updateCell(r.pegawai_id, "catatan", e.target.value)}
                          onKeyDown={e => handleCellKeyDown(e, rIdx, "catatan")}
                          data-cell={`${rIdx}:catatan`}
                          placeholder="-"
                          className="w-full h-8 px-2 text-left text-xs bg-transparent border-0 rounded-none focus:outline-none focus:bg-amber-50 focus:ring-1 focus:ring-inset focus:ring-[#047857]"
                        />
                      </td>

                      <td className="px-2 py-1.5 text-right font-mono tabular border-l border-r border-slate-200 bg-slate-50/70">
                        {rupiah(r.total_pendapatan)}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular border-r border-slate-200 bg-slate-50/70 text-[#DC2626]">
                        −{rupiah(r.total_potongan)}
                      </td>
                      <td className={`sticky right-0 z-10 px-3 py-1.5 text-right font-mono tabular font-bold border-l border-slate-300 text-[#047857] ${isApproved ? "bg-emerald-50/90" : "bg-emerald-50/60"}`}>
                        {rupiah(r.gaji_bersih)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>

              <tfoot className="sticky bottom-0 z-20 bg-slate-100 border-t-2 border-slate-300 font-mono text-xs font-bold">
                <tr>
                  <td colSpan={2} className="sticky left-0 z-30 bg-slate-100 px-3 py-2 border-r border-slate-300">
                    TOTAL ({filteredRows.length} pegawai)
                  </td>
                  <td className="px-2 py-2 text-right border-r border-slate-200">{rupiah(totals.gaji_pokok)}</td>
                  {showTetapCols && (
                    <>
                      <td className="px-2 py-2 text-right border-r border-slate-200">{rupiah(totals.tunjangan_jabatan)}</td>
                      <td className="px-2 py-2 text-right border-r border-slate-200">{rupiah(totals.tunjangan_kesehatan)}</td>
                      <td className="px-2 py-2 text-right border-r border-slate-200">{rupiah(totals.tunjangan_keluarga)}</td>
                      <td className="px-2 py-2 text-right border-r border-slate-200">{rupiah(totals.tkj)}</td>
                      <td className="px-2 py-2 text-right border-r border-slate-300">{rupiah(totals.tky)}</td>
                    </>
                  )}
                  {showPresensiCols && <td colSpan={4} className="px-2 py-2 text-center border-r border-slate-300 text-slate-400">—</td>}
                  {showInsentifCols && INSENTIF_SLOTS.map(idx => (
                    <td key={`it-${idx}`} className="px-2 py-2 text-right border-r border-slate-200">{rupiah(totals.ins[idx])}</td>
                  ))}
                  {showPotonganCols && potCols.map(c => (
                    <td key={`pt-${c}`} className="px-2 py-2 text-right border-r border-slate-200 text-[#DC2626]">{rupiah(totals.pot[c])}</td>
                  ))}
                  <td className="px-2 py-2 border-r border-slate-300"></td>
                  <td className="px-2 py-2 text-right border-l border-r border-slate-200">{rupiah(totals.total_pendapatan)}</td>
                  <td className="px-2 py-2 text-right border-r border-slate-200 text-[#DC2626]">−{rupiah(totals.total_potongan)}</td>
                  <td className="sticky right-0 z-30 bg-emerald-100 px-3 py-2 text-right border-l border-slate-300 text-[#047857]">
                    {rupiah(totals.gaji_bersih)}
                  </td>
                </tr>
              </tfoot>
            </table>
          )}
        </div>
      </Card>
    </div>
  );
}
