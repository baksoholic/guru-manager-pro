import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FloppyDisk, CalendarCheck } from "@phosphor-icons/react";
import { toast } from "sonner";

export default function KehadiranBulananCard({ bulan, reloadKey }) {
  const [rows, setRows] = useState([]);

  const load = async () => {
    try {
      const { data } = await api.get("/kehadiran-bulanan", { params: { bulan } });
      setRows(data);
    } catch { setRows([]); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [bulan, reloadKey]);

  const setRow = (id, k, v) => setRows(rs => rs.map(r => r.id === id ? { ...r, [k]: v } : r));
  const save = async (r) => {
    try {
      await api.put("/kehadiran-bulanan", { pegawai_id: r.id, bulan, hari_hadir: r.hari_hadir, jam_mengajar: r.jam_mengajar });
      toast.success(`Kehadiran ${r.nama} tersimpan`);
      load();
    } catch (e) { toast.error(e.response?.data?.detail || "Gagal menyimpan"); }
  };

  return (
    <Card data-testid="kehadiran-bulanan-card" className="rounded-sm border border-[#E4E4E7] shadow-none bg-white overflow-x-auto mb-6">
      <div className="p-4 border-b border-[#E4E4E7]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-lg font-bold flex items-center gap-2"><CalendarCheck size={18} weight="bold" /> Hari Kehadiran & Jam Mengajar — {bulan}</h3>
          {rows[0]?.periode_awal && rows[0]?.periode_akhir && (
            <span className="text-xs font-mono px-2.5 py-1 rounded-sm bg-emerald-50 text-[#047857] border border-emerald-200">
              Periode Gaji: {rows[0].periode_awal} s/d {rows[0].periode_akhir}
            </span>
          )}
        </div>
        <p className="text-xs text-slate-500 mt-1">Hari hadir dihitung otomatis mengikuti periode penggajian (default tgl 21–20 / periode kustom bulan terkait) dan bisa dikoreksi. Dipakai untuk Tunjangan Transport &amp; Tunjangan Tatap Muka PTTY.</p>
      </div>
      <Table>
        <TableHeader>
          <TableRow className="bg-slate-50/80">
            <TableHead>Pegawai</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Dari Presensi</TableHead>
            <TableHead>Hari Hadir</TableHead><TableHead>Jam Mengajar</TableHead><TableHead className="text-right">Aksi</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(r => (
            <TableRow key={r.id} data-testid={`kehadiran-row-${r.id}`}>
              <TableCell className="font-medium">{r.nama}<span className="block text-xs font-mono text-slate-500">{r.nip}</span></TableCell>
              <TableCell className="text-xs font-mono">{r.status_kepegawaian || "-"}</TableCell>
              <TableCell className="text-right font-mono text-sm">{r.hari_presensi}</TableCell>
              <TableCell><Input data-testid={`hari-hadir-${r.id}`} type="number" min={0} max={31} value={r.hari_hadir ?? ""} onChange={e => setRow(r.id, "hari_hadir", e.target.value)} className="rounded-sm h-8 w-24 font-mono" /></TableCell>
              <TableCell>
                {r.label_pokok === "Tunjangan Tatap Muka"
                  ? <Input data-testid={`jam-mengajar-${r.id}`} type="number" min={0} value={r.jam_mengajar ?? ""} onChange={e => setRow(r.id, "jam_mengajar", e.target.value)} className="rounded-sm h-8 w-24 font-mono" />
                  : <span className="text-slate-300">—</span>}
              </TableCell>
              <TableCell className="text-right"><Button size="sm" variant="outline" onClick={() => save(r)} data-testid={`kehadiran-save-${r.id}`} className="rounded-sm h-8 text-xs"><FloppyDisk size={12} weight="bold" className="mr-1" />Simpan</Button></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}
