import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { CaretLeft, CaretRight, ArrowsClockwise } from "@phosphor-icons/react";

const EMOJI_MAP = {
  gembira: { emoji: "🤩", anim: "mood-anim-gembira" },
  senang: { emoji: "😄", anim: "mood-anim-senang" },
  biasa: { emoji: "🙂", anim: "mood-anim-biasa" },
  bosan: { emoji: "🥱", anim: "mood-anim-bosan" },
  lapar: { emoji: "😋", anim: "mood-anim-lapar" },
  sedih: { emoji: "😢", anim: "mood-anim-sedih" },
  marah: { emoji: "😠", anim: "mood-anim-marah" },
  lelah: { emoji: "😴", anim: "mood-anim-lelah" },
};

const COLLAPSE_KEY = "hris_mood_floating_collapsed";

export default function MoodFloatingSummary() {
  const { user } = useAuth();
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [summary, setSummary] = useState({ tanggal: "", total: 0, my_mood: null, counts: [] });
  const [loading, setLoading] = useState(false);

  const loadSummary = useCallback(async () => {
    if (!user?.user_id) return;
    setLoading(true);
    try {
      const { data } = await api.get("/mood/summary");
      setSummary(data || { tanggal: "", total: 0, my_mood: null, counts: [] });
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, [user?.user_id]);

  useEffect(() => {
    if (!user?.user_id) return;
    loadSummary();
    const onMoodUpdated = () => loadSummary();
    window.addEventListener("mood-updated", onMoodUpdated);
    const iv = setInterval(loadSummary, 60000);
    return () => {
      window.removeEventListener("mood-updated", onMoodUpdated);
      clearInterval(iv);
    };
  }, [user?.user_id, loadSummary]);

  const toggleCollapse = (next) => {
    setCollapsed(next);
    try {
      localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
    } catch {
      /* ignore */
    }
  };

  if (!user?.user_id) return null;

  const total = summary.total || 0;
  const counts = summary.counts || [];
  const topItem = [...counts].sort((a, b) => b.count - a.count)[0];
  const badgeEmoji =
    (summary.my_mood && EMOJI_MAP[summary.my_mood]?.emoji) ||
    (topItem && topItem.count > 0 && EMOJI_MAP[topItem.mood]?.emoji) ||
    "😊";

  return (
    <div
      className="no-print fixed right-0 top-1/2 -translate-y-1/2 z-30 flex items-center"
      data-testid="mood-floating-widget"
    >
      {collapsed ? (
        <button
          type="button"
          onClick={() => toggleCollapse(false)}
          data-testid="mood-floating-expand"
          title="Tampilkan Rekap Mood Hari Ini"
          className="flex flex-col items-center gap-1.5 bg-white/95 backdrop-blur-md border border-r-0 border-[#E4E4E7] shadow-lg rounded-l-xl px-2.5 py-3 hover:bg-emerald-50 transition-all cursor-pointer"
        >
          <CaretLeft size={14} weight="bold" className="text-[#047857]" />
          <span className="text-2xl leading-none" role="img" aria-label="Mood">
            {badgeEmoji}
          </span>
          <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-full bg-emerald-100 text-[#047857]">
            {total}
          </span>
        </button>
      ) : (
        <div
          className="w-60 bg-white/95 backdrop-blur-md border border-r-0 border-[#E4E4E7] shadow-xl rounded-l-xl overflow-hidden transition-all"
          data-testid="mood-floating-panel"
        >
          {/* Header */}
          <div className="px-3.5 py-2.5 bg-gradient-to-r from-[#047857] to-[#065F46] text-white flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] font-mono uppercase tracking-wider opacity-85">
                Rekap 1 Hari
              </div>
              <div className="text-xs font-bold truncate flex items-center gap-1.5">
                <span>Mood Pegawai</span>
                <span className="px-1.5 py-0.2 rounded-full bg-white/20 text-[10px] font-mono">
                  {total}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={loadSummary}
                title="Muat ulang rekap"
                className="p-1 rounded hover:bg-white/15 transition-colors"
              >
                <ArrowsClockwise size={13} weight="bold" className={loading ? "animate-spin" : ""} />
              </button>
              <button
                type="button"
                onClick={() => toggleCollapse(true)}
                data-testid="mood-floating-collapse"
                title="Sembunyikan ke kanan"
                className="p-1 rounded hover:bg-white/15 transition-colors"
              >
                <CaretRight size={14} weight="bold" />
              </button>
            </div>
          </div>

          {/* Body: 8 emoticon counts */}
          <div className="p-2.5 grid grid-cols-2 gap-1.5 max-h-[65vh] overflow-y-auto">
            {counts.map((it) => {
              const meta = EMOJI_MAP[it.mood] || { emoji: "🙂", anim: "" };
              const isMine = summary.my_mood === it.mood;
              const pct = total > 0 ? Math.round((it.count / total) * 100) : 0;
              return (
                <div
                  key={it.mood}
                  data-testid={`mood-recap-${it.mood}`}
                  title={`${it.label}: ${it.count} pegawai (${pct}%)`}
                  className={`rounded-lg border px-2 py-1.5 flex items-center justify-between gap-1.5 transition-colors ${
                    isMine
                      ? "border-[#047857] bg-emerald-50/70"
                      : "border-slate-100 bg-slate-50/60"
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`text-lg leading-none inline-block ${isMine ? meta.anim : ""}`}
                      role="img"
                      aria-label={it.label}
                    >
                      {meta.emoji}
                    </span>
                    <span className="text-[11px] font-medium text-slate-700 truncate">
                      {it.label}
                    </span>
                  </div>
                  <span
                    className={`font-mono text-xs font-bold shrink-0 ${
                      it.count > 0 ? "text-[#047857]" : "text-slate-400"
                    }`}
                  >
                    {it.count}
                  </span>
                </div>
              );
            })}
          </div>

          {summary.tanggal && (
            <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-100 text-[10px] font-mono text-slate-500 flex items-center justify-between">
              <span>Tgl: {summary.tanggal}</span>
              <button
                type="button"
                onClick={() => toggleCollapse(true)}
                className="text-[#047857] hover:underline font-semibold"
              >
                Sembunyikan →
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
