import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Megaphone, X, Info, WarningCircle, CheckCircle } from "@phosphor-icons/react";

const iconFor = (l) => l === "warning" ? WarningCircle : l === "success" ? CheckCircle : Info;
const styleFor = (l) => l === "warning"
  ? "bg-amber-50 border-[#D97706] text-[#78350F]"
  : l === "success" ? "bg-green-50 border-[#16A34A] text-[#14532D]"
  : "bg-emerald-50 border-[#047857] text-[#0F172A]";

export default function AnnouncementBanner() {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  useEffect(() => {
    if (!user) return;
    (async () => {
      try {
        const { data } = await api.get("/announcements", { params: { active_only: true } });
        setItems(data.slice(0, 3));
      } catch {}
    })();
  }, [user]);

  const dismiss = async (id) => {
    try { await api.post(`/announcements/${id}/dismiss`); } catch {}
    setItems(items.filter(x => x.id !== id));
  };

  if (items.length === 0) return null;
  return (
    <div className="space-y-2 mb-6" data-testid="ann-banner">
      {items.map(a => {
        const Ic = iconFor(a.level);
        return (
          <div key={a.id} className={`border rounded-sm p-3 flex items-start gap-3 ${styleFor(a.level)}`}>
            <Ic size={18} weight="bold" className="mt-0.5 shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="font-display font-bold text-sm">{a.title}</p>
              <p className="text-xs mt-0.5 whitespace-pre-wrap">{a.message}</p>
              <p className="text-[10px] font-mono opacity-60 mt-1">— {a.author_name}</p>
            </div>
            <button onClick={() => dismiss(a.id)} className="opacity-60 hover:opacity-100" data-testid={`dismiss-${a.id}`}>
              <X size={14} weight="bold" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
