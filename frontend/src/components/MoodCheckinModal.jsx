import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { CheckCircle, Sparkle } from "@phosphor-icons/react";
import { toast } from "sonner";

const MOOD_CARDS = [
  { key: "gembira", label: "Gembira", emoji: "🤩", anim: "mood-anim-gembira", accent: "border-amber-400 bg-amber-50/70" },
  { key: "senang", label: "Senang", emoji: "😄", anim: "mood-anim-senang", accent: "border-emerald-400 bg-emerald-50/70" },
  { key: "biasa", label: "Biasa", emoji: "🙂", anim: "mood-anim-biasa", accent: "border-sky-400 bg-sky-50/70" },
  { key: "bosan", label: "Bosan", emoji: "🥱", anim: "mood-anim-bosan", accent: "border-slate-400 bg-slate-100/80" },
  { key: "lapar", label: "Lapar", emoji: "😋", anim: "mood-anim-lapar", accent: "border-orange-400 bg-orange-50/70" },
  { key: "sedih", label: "Sedih", emoji: "😢", anim: "mood-anim-sedih", accent: "border-blue-400 bg-blue-50/70" },
  { key: "marah", label: "Marah", emoji: "😠", anim: "mood-anim-marah", accent: "border-red-400 bg-red-50/70" },
  { key: "lelah", label: "Lelah", emoji: "😴", anim: "mood-anim-lelah", accent: "border-violet-400 bg-violet-50/70" },
];

export default function MoodCheckinModal() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(null);
  const [burstKey, setBurstKey] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user?.user_id) {
      setOpen(false);
      return;
    }
    let mounted = true;
    api
      .get("/mood/today")
      .then(({ data }) => {
        if (mounted && data && !data.checked_in) {
          setSelected(null);
          setOpen(true);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [user?.user_id]);

  if (!open) return null;

  const handlePick = (key) => {
    setSelected(key);
    setBurstKey((k) => k + 1);
  };

  const handleSubmit = async () => {
    if (!selected || saving) return;
    setSaving(true);
    try {
      const { data } = await api.post("/mood/checkin", { mood: selected });
      const chosen = MOOD_CARDS.find((m) => m.key === selected);
      toast.success(`Mood hari ini tercatat: ${chosen?.emoji || ""} ${data.label || chosen?.label}`);
      window.dispatchEvent(new Event("mood-updated"));
      setOpen(false);
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal menyimpan mood hari ini");
    } finally {
      setSaving(false);
    }
  };

  const pickedCard = MOOD_CARDS.find((m) => m.key === selected);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
      data-testid="mood-checkin-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mood-modal-title"
    >
      <div className="w-full max-w-xl rounded-xl bg-white border border-slate-200 shadow-2xl p-6 sm:p-8 animate-in fade-in zoom-in-95 duration-200">
        <div className="text-center mb-6">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[#047857] text-[11px] font-mono uppercase tracking-wider mb-3">
            <Sparkle size={13} weight="fill" /> Check-in Harian Pegawai
          </div>
          <h2 id="mood-modal-title" className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Apa mood mu hari ini?
          </h2>
          <p className="text-sm text-slate-600 mt-1.5">
            <strong className="text-slate-800">Tekan salah satu kartu mood</strong> untuk mengaktifkan tombol Masuk.
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            Pilih mood dulu, lalu tekan <strong className="text-[#047857]">Masuk</strong>.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
          {MOOD_CARDS.map((m) => {
            const isActive = selected === m.key;
            return (
              <button
                key={m.key}
                type="button"
                data-testid={`mood-card-${m.key}`}
                onClick={() => handlePick(m.key)}
                className={`group relative flex flex-col items-center justify-center rounded-xl border-2 p-4 transition-all duration-200 cursor-pointer select-none focus:outline-none ${
                  isActive
                    ? `${m.accent} shadow-md scale-[1.03] ring-2 ring-[#047857]/30`
                    : "border-slate-200 bg-white hover:border-emerald-300 hover:bg-slate-50/70 hover:-translate-y-0.5"
                }`}
              >
                {isActive && (
                  <CheckCircle
                    size={16}
                    weight="fill"
                    className="absolute top-2 right-2 text-[#047857]"
                  />
                )}
                <span
                  key={isActive ? `${m.key}-${burstKey}` : m.key}
                  className={`text-4xl sm:text-[42px] leading-none mb-2.5 inline-block transition-transform duration-200 ${
                    isActive ? m.anim : "group-hover:scale-110"
                  }`}
                  role="img"
                  aria-label={m.label}
                >
                  {m.emoji}
                </span>
                <span className={`text-sm font-semibold ${isActive ? "text-slate-900" : "text-slate-700"}`}>
                  {m.label}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-slate-100">
          <div className="text-xs text-slate-500">
            {pickedCard ? (
              <span>
                Mood dipilih:{" "}
                <strong className="text-slate-900">
                  {pickedCard.emoji} {pickedCard.label}
                </strong>
              </span>
            ) : (
              <span>Belum ada mood yang dipilih</span>
            )}
          </div>
          <Button
            type="button"
            data-testid="mood-submit-btn"
            disabled={!selected || saving}
            onClick={handleSubmit}
            className="w-full sm:w-auto min-w-[180px] h-10 rounded-md bg-[#047857] hover:bg-[#065F46] text-white font-semibold disabled:opacity-45"
          >
            {saving ? "Menyimpan..." : "Masuk ke Aplikasi"}
          </Button>
        </div>
      </div>
    </div>
  );
}
