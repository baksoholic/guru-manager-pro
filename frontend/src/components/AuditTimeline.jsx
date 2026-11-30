import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { CheckCircle, PencilSimple, Plus, Trash, ArrowCounterClockwise, ClockClockwise } from "@phosphor-icons/react";

const iconFor = (a) => {
  if (a === "approved") return { I: CheckCircle, c: "text-[#16A34A] bg-green-50 border-[#16A34A]" };
  if (a === "unapproved") return { I: ArrowCounterClockwise, c: "text-[#D97706] bg-amber-50 border-[#D97706]" };
  if (a === "edited") return { I: PencilSimple, c: "text-[#047857] bg-emerald-50 border-[#047857]" };
  if (a === "created") return { I: Plus, c: "text-slate-700 bg-slate-100 border-slate-300" };
  if (a === "deleted") return { I: Trash, c: "text-[#DC2626] bg-red-50 border-[#DC2626]" };
  return { I: ClockClockwise, c: "text-slate-500 bg-slate-50 border-slate-200" };
};

const LABEL = { approved: "Disetujui", unapproved: "Dibatalkan", edited: "Diubah", created: "Dibuat", deleted: "Dihapus" };
const fmt = (iso) => {
  try {
    const d = new Date(iso);
    return d.toLocaleString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch { return iso; }
};

export default function AuditTimeline({ gajiId }) {
  const [logs, setLogs] = useState([]);
  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get(`/gaji/${gajiId}/audit`);
        setLogs(data);
      } catch { /* not accessible */ }
    })();
  }, [gajiId]);

  if (logs.length === 0) return null;

  return (
    <div className="mt-6 no-print" data-testid="audit-timeline">
      <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-3 flex items-center gap-1.5">
        <ClockClockwise size={12} weight="bold" /> Log Aktivitas ({logs.length})
      </p>
      <div className="space-y-2 border border-[#E4E4E7] rounded-sm bg-white p-4">
        {logs.map((l) => {
          const { I, c } = iconFor(l.action);
          return (
            <div key={l.id} className="flex items-start gap-3 pb-2 border-b border-slate-100 last:border-0 last:pb-0">
              <div className={`h-7 w-7 rounded-sm border flex items-center justify-center shrink-0 ${c}`}>
                <I size={14} weight="bold" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm">
                  <span className="font-semibold">{l.actor_name}</span>
                  <span className="text-slate-500 text-xs font-mono ml-1.5 uppercase tracking-wider">[{l.actor_role}]</span>
                  <span className="text-slate-600"> {LABEL[l.action] || l.action}</span>
                </p>
                <p className="text-xs font-mono text-slate-500 mt-0.5">{fmt(l.timestamp)}</p>
                {l.details?.gaji_bersih_before !== undefined && (
                  <p className="text-xs text-slate-500 mt-0.5">
                    Rp {new Intl.NumberFormat("id-ID").format(Math.round(l.details.gaji_bersih_before || 0))}
                    {" → "}
                    Rp {new Intl.NumberFormat("id-ID").format(Math.round(l.details.gaji_bersih_after || 0))}
                  </p>
                )}
                {l.details?.bulk && <p className="text-[10px] font-mono text-[#D97706] mt-0.5">via bulk approve</p>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
