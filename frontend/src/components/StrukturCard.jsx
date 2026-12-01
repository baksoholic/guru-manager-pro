import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { TreeStructure } from "@phosphor-icons/react";

const Person = ({ label, p, testid }) => (
  <div data-testid={testid}>
    <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">{label}</p>
    {p ? (
      <Link to={`/pegawai/${p.id}`} className="font-medium text-[#047857] hover:underline">{p.nama}</Link>
    ) : <span className="text-slate-400 text-sm">— Belum ditentukan (langsung ke HR) —</span>}
    {p && <p className="text-xs text-slate-500">{p.jabatan} · {p.unit}</p>}
  </div>
);

export default function StrukturCard({ empId }) {
  const [s, setS] = useState(null);

  useEffect(() => {
    api.get(`/employees/${empId}/struktur`).then(r => setS(r.data)).catch(() => setS(null));
  }, [empId]);

  if (!s) return null;
  return (
    <Card data-testid="struktur-card" className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6 mt-6">
      <h3 className="font-display text-xl font-bold flex items-center gap-2 mb-4"><TreeStructure size={18} weight="bold" className="text-[#047857]" /> Struktur Organisasi</h3>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Person label="Atasan Langsung" p={s.atasan_langsung} testid="struktur-atasan" />
        <Person label="Atasan Tidak Langsung" p={s.atasan_tidak_langsung} testid="struktur-atasan-tl" />
        <div data-testid="struktur-bawahan">
          <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">
            Bawahan ({(s.bawahan?.length || 0) + (s.bawahan_tidak_langsung?.length || 0)})
          </p>
          {(s.bawahan?.length || 0) === 0 && (s.bawahan_tidak_langsung?.length || 0) === 0 ? (
            <span className="text-slate-400 text-sm">—</span>
          ) : (
            <div className="space-y-1">
              {(s.bawahan || []).map(b => (
                <Link key={b.id} to={`/pegawai/${b.id}`} className="block text-sm text-[#047857] hover:underline">
                  {b.nama}
                </Link>
              ))}
              {(s.bawahan_tidak_langsung || []).map(b => (
                <Link key={b.id} to={`/pegawai/${b.id}`} className="block text-sm text-[#047857] hover:underline">
                  {b.nama} <span className="text-[10px] font-mono text-slate-400">(Tier 2)</span>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
