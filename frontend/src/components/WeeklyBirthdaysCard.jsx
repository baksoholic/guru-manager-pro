import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Cake, Sparkle } from "@phosphor-icons/react";

export default function WeeklyBirthdaysCard({ className = "" }) {
  const [data, setData] = useState({ today: "", items: [] });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    api
      .get("/employees/birthdays-week")
      .then((res) => {
        if (mounted) setData(res.data || { today: "", items: [] });
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  if (loading) return null;

  const items = data.items || [];

  return (
    <Card
      className={`rounded-sm border border-[#E4E4E7] shadow-none bg-white p-5 ${className}`}
      data-testid="weekly-birthdays-card"
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <div className="h-8 w-8 rounded-sm bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center shrink-0">
            <Cake size={18} weight="duotone" />
          </div>
          <div>
            <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-[#047857]">
              Kebersamaan · 7 Hari ke Depan
            </p>
            <h3 className="font-display text-base sm:text-lg font-bold text-slate-900">
              Ulang Tahun Pekan Ini
            </h3>
          </div>
        </div>
        <Badge
          variant="outline"
          className="rounded-sm font-mono text-[10px] border-amber-200 bg-amber-50 text-amber-800"
        >
          {items.length} pegawai
        </Badge>
      </div>

      {items.length === 0 ? (
        <p className="text-xs font-mono text-slate-400 py-4 text-center border border-dashed border-slate-200 rounded-sm">
          Tidak ada pegawai yang berulang tahun dalam 7 hari ke depan.
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {items.map((emp) => {
            const isToday = emp.days_diff === 0;
            const isTomorrow = emp.days_diff === 1;
            return (
              <div
                key={emp.id}
                data-testid={`weekly-bday-${emp.id}`}
                className={`p-3 rounded-sm border flex items-center justify-between gap-2 transition-colors ${
                  isToday
                    ? "border-amber-300 bg-amber-50/70"
                    : "border-slate-200 bg-slate-50/50"
                }`}
              >
                <div className="min-w-0">
                  <div className="font-medium text-sm text-slate-900 truncate flex items-center gap-1.5">
                    {isToday && <Sparkle size={14} weight="fill" className="text-amber-500 shrink-0" />}
                    <span className="truncate" title={emp.nama}>
                      {emp.nama}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">
                    {emp.unit} · {emp.jabatan}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <Badge
                    variant="outline"
                    className={`rounded-sm text-[10px] font-mono ${
                      isToday
                        ? "border-amber-400 bg-amber-100 text-amber-900 font-bold"
                        : isTomorrow
                        ? "border-emerald-300 bg-emerald-50 text-[#047857]"
                        : "border-slate-200 bg-white text-slate-600"
                    }`}
                  >
                    {isToday ? "Hari Ini 🎉" : isTomorrow ? "Besok" : `${emp.days_diff} hr lagi`}
                  </Badge>
                  <div className="text-[10px] font-mono text-slate-500 mt-1">
                    {emp.hari} {emp.bulan_nama}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
