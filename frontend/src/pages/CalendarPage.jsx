import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { CalendarBlank, ArrowsClockwise, Plus, Trash, CaretLeft, CaretRight, GoogleLogo, FloppyDisk } from "@phosphor-icons/react";
import { toast } from "sonner";

const BULAN = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];
const HARI = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

const CAT_META = {
  libur_nasional: { label: "Libur Nasional", badge: "bg-red-50 text-[#DC2626] border-red-200", pill: "bg-red-100 text-red-800" },
  libur_semester: { label: "Libur Semester / Kenaikan", badge: "bg-amber-50 text-amber-800 border-amber-300", pill: "bg-amber-100 text-amber-900" },
  libur_akademik: { label: "Libur Akademik", badge: "bg-orange-50 text-orange-800 border-orange-200", pill: "bg-orange-100 text-orange-900" },
  jadwal_akademik: { label: "Jadwal Akademik", badge: "bg-emerald-50 text-[#047857] border-emerald-200", pill: "bg-emerald-100 text-emerald-900" },
};

const isHexColor = (c) => /^#[0-9a-fA-F]{6}$/.test(String(c || "").trim());
const getPillStyle = (color) => isHexColor(color)
  ? { backgroundColor: `${color}22`, borderLeft: `3px solid ${color}`, color: "#0f172a" }
  : undefined;
const getBadgeStyle = (color) => isHexColor(color)
  ? { backgroundColor: `${color}18`, borderColor: `${color}66`, color: "#0f172a" }
  : undefined;

export default function CalendarPage() {
  const { user } = useAuth();
  const isAdmin = ["admin", "kabid_sdm"].includes(user?.role);

  const now = new Date();
  const [bulan, setBulan] = useState(now.getMonth() + 1);
  const [tahun, setTahun] = useState(now.getFullYear());
  const [catFilter, setCatFilter] = useState("all");
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(false);

  // Manual add event dialog
  const [openAdd, setOpenAdd] = useState(false);
  const [newEv, setNewEv] = useState({ title: "", start_date: "", end_date: "", category: "jadwal_akademik", color: "", description: "" });
  const [savingEv, setSavingEv] = useState(false);

  // Google Calendar sources
  const [sources, setSources] = useState([]);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [apiKeySet, setApiKeySet] = useState(false);
  const [newSrc, setNewSrc] = useState({ name: "", url_or_id: "", category: "jadwal_akademik", color: "" });
  const [syncing, setSyncing] = useState(false);
  const [savingSrc, setSavingSrc] = useState(false);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    try {
      const params = { bulan, tahun };
      if (catFilter !== "all") params.category = catFilter;
      const { data } = await api.get("/calendar/events", { params });
      setEvents(data || []);
    } catch {
      toast.error("Gagal memuat kalender akademik");
    } finally {
      setLoading(false);
    }
  }, [bulan, tahun, catFilter]);

  const loadSources = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const { data } = await api.get("/calendar/sources");
      setSources(data.google_calendars || []);
      setApiKeySet(Boolean(data.google_calendar_api_key_set));
    } catch { /* ignore */ }
  }, [isAdmin]);

  useEffect(() => { loadEvents(); }, [loadEvents]);
  useEffect(() => { loadSources(); }, [loadSources]);

  const prevMonth = () => {
    if (bulan === 1) { setBulan(12); setTahun(t => t - 1); }
    else setBulan(b => b - 1);
  };
  const nextMonth = () => {
    if (bulan === 12) { setBulan(1); setTahun(t => t + 1); }
    else setBulan(b => b + 1);
  };

  // Build calendar cells (Monday-first grid)
  const calendarCells = useMemo(() => {
    const firstDay = new Date(tahun, bulan - 1, 1);
    const totalDays = new Date(tahun, bulan, 0).getDate();
    const startOffset = (firstDay.getDay() + 6) % 7; // Monday = 0, Sunday = 6
    const cells = [];
    for (let i = 0; i < startOffset; i++) cells.push(null);
    for (let d = 1; d <= totalDays; d++) {
      const iso = `${tahun}-${String(bulan).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const dayEvents = events.filter(ev => ev.start_date <= iso && ev.end_date >= iso);
      const isSunday = ((startOffset + d - 1) % 7) === 6;
      cells.push({ day: d, iso, events: dayEvents, isSunday });
    }
    return cells;
  }, [bulan, tahun, events]);

  const addManualEvent = async (e) => {
    e.preventDefault();
    if (!newEv.title.trim() || !newEv.start_date) return toast.error("Judul & tanggal mulai wajib diisi");
    setSavingEv(true);
    try {
      await api.post("/calendar/events", { ...newEv, end_date: newEv.end_date || newEv.start_date });
      toast.success("Agenda kalender ditambahkan");
      setOpenAdd(false);
      setNewEv({ title: "", start_date: "", end_date: "", category: "jadwal_akademik", description: "" });
      loadEvents();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal menambahkan agenda");
    } finally {
      setSavingEv(false);
    }
  };

  const delEvent = async (id) => {
    if (!window.confirm("Hapus agenda kalender ini?")) return;
    try {
      await api.delete(`/calendar/events/${id}`);
      toast.success("Agenda dihapus");
      loadEvents();
    } catch {
      toast.error("Gagal menghapus agenda");
    }
  };

  const addIndonesiaHolidayPreset = () => {
    const presetId = "id.indonesian#holiday@group.v.calendar.google.com";
    if (sources.some(s => s.url_or_id === presetId)) {
      return toast.info("Kalender Libur Nasional Indonesia sudah ada di daftar");
    }
    setSources(prev => [
      ...prev,
      { id: `id_holiday_${Date.now()}`, name: "Libur Nasional Indonesia (Google)", url_or_id: presetId, category: "libur_nasional", enabled: true },
    ]);
    toast.success("Ditambahkan ke daftar — klik Simpan & Sinkronkan");
  };

  const addCustomSource = () => {
    if (!newSrc.name.trim() || !newSrc.url_or_id.trim()) {
      return toast.error("Isi nama kalender dan URL iCal / Calendar ID");
    }
    setSources(prev => [
      ...prev,
      { id: `cal_${Date.now()}`, name: newSrc.name.trim(), url_or_id: newSrc.url_or_id.trim(), category: newSrc.category, enabled: true },
    ]);
    setNewSrc({ name: "", url_or_id: "", category: "jadwal_akademik" });
  };

  const removeSource = (id) => setSources(prev => prev.filter(s => s.id !== id));

  const saveAndSync = async (doSync = true) => {
    const trimmedKey = apiKeyInput.trim();
    if (trimmedKey && (trimmedKey.toLowerCase().startsWith("http") || trimmedKey.toLowerCase().includes(".ics"))) {
      return toast.error("URL iCal (.ics) ditempel di kolom API Key. Pindahkan ke kolom 'URL iCal (.ics) / Calendar ID' di atas.");
    }
    let nextSources = sources;
    if (newSrc.url_or_id.trim()) {
      nextSources = [
        ...sources,
        {
          id: `cal_${Date.now()}`,
          name: newSrc.name.trim() || "Kalender Sekolah",
          url_or_id: newSrc.url_or_id.trim(),
          category: newSrc.category,
          color: newSrc.color || "",
          enabled: true,
        },
      ];
      setSources(nextSources);
      setNewSrc({ name: "", url_or_id: "", category: "jadwal_akademik", color: "" });
    }
    setSavingSrc(true);
    try {
      await api.put("/calendar/sources", {
        google_calendars: nextSources,
        google_calendar_api_key: trimmedKey || undefined,
      });
      if (trimmedKey) { setApiKeySet(true); setApiKeyInput(""); }
      if (!doSync) {
        toast.success("Daftar sumber Google Calendar tersimpan");
        return;
      }
      setSyncing(true);
      const { data } = await api.post("/calendar/sync", {});
      if (data.errors?.length) {
        toast.warning(`Tersinkron ${data.synced_events} agenda, sebagian gagal: ${data.errors.join("; ")}`);
      } else {
        toast.success(`Sinkronisasi selesai: ${data.synced_events} agenda diperbarui dari ${data.calendars} kalender`);
      }
      loadEvents();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal sinkronisasi Google Calendar");
    } finally {
      setSavingSrc(false);
      setSyncing(false);
    }
  };

  const clearApiKey = async () => {
    try {
      await api.put("/calendar/sources", { google_calendars: sources, clear_api_key: true });
      setApiKeySet(false);
      setApiKeyInput("");
      toast.success("Google Calendar API Key dihapus");
    } catch {
      toast.error("Gagal menghapus API Key");
    }
  };

  const syncOnly = async () => {
    setSyncing(true);
    try {
      const { data } = await api.post("/calendar/sync", {});
      if (data.errors?.length) {
        toast.warning(`Tersinkron ${data.synced_events} agenda, error: ${data.errors.join("; ")}`);
      } else {
        toast.success(`Sinkronisasi selesai: ${data.synced_events} agenda diperbarui`);
      }
      loadEvents();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal sinkronisasi Google Calendar");
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="p-6 sm:p-8 lg:p-12 max-w-[1400px]">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#047857] mb-2">/ Kalender Sekolah</p>
          <h1 className="font-display text-3xl sm:text-4xl font-black tracking-tight flex items-center gap-3">
            <CalendarBlank size={34} weight="duotone" className="text-[#047857]" />
            Kalender Akademik &amp; Libur
          </h1>
          <p className="text-slate-600 mt-1 text-sm">
            Terintegrasi dengan Google Calendar untuk Hari Libur Nasional, Libur Semester / Kenaikan Kelas, dan Jadwal Akademik sekolah.
          </p>
        </div>

        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={syncOnly} disabled={syncing} className="rounded-sm h-10" data-testid="sync-gcal-btn">
              <ArrowsClockwise size={15} weight="bold" className={`mr-2 text-[#047857] ${syncing ? "animate-spin" : ""}`} />
              {syncing ? "Menyinkronkan..." : "Sinkron Google Calendar"}
            </Button>
            <Button onClick={() => setOpenAdd(true)} className="rounded-sm h-10 bg-[#047857] hover:bg-[#065F46] text-white" data-testid="add-cal-event-btn">
              <Plus size={15} weight="bold" className="mr-1.5" /> Tambah Agenda / Libur
            </Button>
          </div>
        )}
      </div>

      {/* Month & Filter Controls */}
      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-4 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Button size="icon" variant="outline" onClick={prevMonth} className="h-9 w-9 rounded-sm"><CaretLeft size={16} weight="bold" /></Button>
            <span className="font-display text-lg font-bold min-w-[170px] text-center">{BULAN[bulan - 1]} {tahun}</span>
            <Button size="icon" variant="outline" onClick={nextMonth} className="h-9 w-9 rounded-sm"><CaretRight size={16} weight="bold" /></Button>
            <Button size="sm" variant="ghost" onClick={() => { setBulan(now.getMonth() + 1); setTahun(now.getFullYear()); }} className="h-9 rounded-sm text-xs">
              Bulan Ini
            </Button>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Select value={catFilter} onValueChange={setCatFilter}>
              <SelectTrigger className="w-56 h-9 rounded-sm text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Kategori Agenda</SelectItem>
                <SelectItem value="libur_nasional">Libur Nasional</SelectItem>
                <SelectItem value="libur_semester">Libur Semester / Kenaikan</SelectItem>
                <SelectItem value="libur_akademik">Libur Akademik</SelectItem>
                <SelectItem value="jadwal_akademik">Jadwal Akademik</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </Card>

      {/* Calendar Grid + Event List */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
        <Card className="lg:col-span-2 rounded-sm border border-[#E4E4E7] shadow-none bg-white p-4 overflow-x-auto">
          <div className="min-w-[540px]">
            <div className="grid grid-cols-7 gap-1 mb-2">
              {HARI.map((h, i) => (
                <div key={h} className={`text-center text-[11px] font-mono uppercase py-1.5 font-semibold ${i === 6 ? "text-[#DC2626]" : "text-slate-500"}`}>
                  {h}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {calendarCells.map((cell, idx) => {
                if (!cell) return <div key={`empty-${idx}`} className="min-h-[82px] bg-slate-50/40 rounded-sm" />;
                const todayIso = now.toISOString().slice(0, 10);
                const isToday = cell.iso === todayIso;
                return (
                  <div
                    key={cell.iso}
                    className={`min-h-[82px] p-1.5 rounded-sm border text-xs flex flex-col ${
                      isToday ? "border-[#047857] bg-emerald-50/30" : "border-slate-100 bg-white"
                    }`}
                  >
                    <span className={`font-mono text-[11px] font-bold mb-1 ${cell.isSunday ? "text-[#DC2626]" : isToday ? "text-[#047857]" : "text-slate-700"}`}>
                      {cell.day}
                    </span>
                    <div className="space-y-1 overflow-hidden">
                      {cell.events.slice(0, 3).map(ev => {
                        const m = CAT_META[ev.category] || CAT_META.jadwal_akademik;
                        return (
                          <div
                            key={ev.id}
                            title={`${ev.title} (${ev.start_date}${ev.end_date !== ev.start_date ? " s/d " + ev.end_date : ""})`}
                            style={getPillStyle(ev.color)}
                            className={`px-1 py-0.5 rounded-[2px] text-[10px] leading-tight truncate ${isHexColor(ev.color) ? "font-medium" : m.pill}`}
                          >
                            {ev.title}
                          </div>
                        );
                      })}
                      {cell.events.length > 3 && (
                        <div className="text-[9px] font-mono text-slate-400">+{cell.events.length - 3} lainnya</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </Card>

        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white flex flex-col">
          <div className="p-4 border-b border-[#E4E4E7]">
            <h3 className="font-display font-bold text-base">Agenda {BULAN[bulan - 1]} {tahun}</h3>
            <p className="text-xs text-slate-500 font-mono">{events.length} kegiatan / hari libur</p>
          </div>
          <div className="divide-y divide-slate-100 flex-1 overflow-y-auto max-h-[520px]">
            {loading ? (
              <p className="p-6 text-center text-xs font-mono text-slate-400">Memuat...</p>
            ) : events.length === 0 ? (
              <p className="p-6 text-center text-xs font-mono text-slate-400">Belum ada agenda pada bulan ini.</p>
            ) : (
              events.map(ev => {
                const m = CAT_META[ev.category] || CAT_META.jadwal_akademik;
                return (
                  <div key={ev.id} className="p-3.5 flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <Badge variant="outline" style={getBadgeStyle(ev.color)} className={`rounded-sm text-[9px] font-mono uppercase mb-1 ${isHexColor(ev.color) ? "" : m.badge}`}>
                        {isHexColor(ev.color) && <span className="inline-block w-2 h-2 rounded-full mr-1.5" style={{ backgroundColor: ev.color }} />}
                        {m.label}
                      </Badge>
                      <p className="font-semibold text-sm text-slate-900">{ev.title}</p>
                      <p className="text-xs font-mono text-slate-500 mt-0.5">
                        {ev.start_date}{ev.end_date && ev.end_date !== ev.start_date ? ` s/d ${ev.end_date}` : ""}
                      </p>
                      {ev.description && <p className="text-xs text-slate-600 mt-1 line-clamp-2">{ev.description}</p>}
                      <p className="text-[10px] font-mono text-slate-400 mt-1">{ev.calendar_name}</p>
                    </div>
                    {isAdmin && (
                      <Button size="icon" variant="ghost" onClick={() => delEvent(ev.id)} className="h-7 w-7 text-slate-400 hover:text-[#DC2626] shrink-0">
                        <Trash size={13} weight="bold" />
                      </Button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </Card>
      </div>

      {/* Google Calendar Integration Panel (Admin & Kabid SDM) */}
      {isAdmin && (
        <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
            <div>
              <h3 className="font-display text-lg font-bold flex items-center gap-2">
                <GoogleLogo size={20} weight="bold" className="text-[#047857]" />
                Sumber Integrasi Google Calendar Sekolah
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Hubungkan kalender Libur Nasional dan Kalender Akademik sekolah via URL iCal (<code>.ics</code>) dari Google Calendar atau Google Calendar ID.
              </p>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={addIndonesiaHolidayPreset} className="rounded-sm text-xs">
              + Libur Nasional Indonesia (Google)
            </Button>
          </div>

          {/* Existing Sources */}
          <div className="space-y-2 mb-5">
            {sources.length === 0 ? (
              <p className="text-xs text-slate-400 font-mono py-3 border border-dashed border-slate-200 rounded-sm text-center">
                Belum ada sumber Google Calendar ditambahkan. Klik tombol preset di atas atau tambahkan URL iCal sekolah di bawah.
              </p>
            ) : sources.map((s) => (
              <div key={s.id} className="p-3 rounded-sm border border-slate-200 bg-slate-50/50 flex flex-wrap items-center gap-3">
                <div className="flex-1 min-w-[200px]">
                  <p className="font-semibold text-sm text-slate-900">{s.name}</p>
                  <p className="text-[11px] font-mono text-slate-500 truncate max-w-xl">{s.url_or_id}</p>
                </div>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-600 cursor-pointer" title="Warna kalender (opsional, menimpa default jika Google iCal tidak mengirim warna)">
                  <input
                    type="color"
                    value={isHexColor(s.color) ? s.color : "#047857"}
                    onChange={(e) => setSources(prev => prev.map(item => item.id === s.id ? { ...item, color: e.target.value.toUpperCase() } : item))}
                    className="w-7 h-7 p-0.5 rounded-sm border border-slate-300 bg-white cursor-pointer"
                  />
                  <span>{isHexColor(s.color) ? s.color : "Otomatis"}</span>
                </label>
                {isHexColor(s.color) && (
                  <button
                    type="button"
                    onClick={() => setSources(prev => prev.map(item => item.id === s.id ? { ...item, color: "" } : item))}
                    className="text-[10px] font-mono text-slate-400 hover:text-slate-700 underline"
                  >
                    Reset
                  </button>
                )}
                <Badge variant="outline" className={`rounded-sm text-[10px] font-mono uppercase ${(CAT_META[s.category] || CAT_META.jadwal_akademik).badge}`}>
                  {(CAT_META[s.category] || CAT_META.jadwal_akademik).label}
                </Badge>
                <Button size="icon" variant="ghost" onClick={() => removeSource(s.id)} className="h-8 w-8 text-slate-400 hover:text-[#DC2626]">
                  <Trash size={14} weight="bold" />
                </Button>
              </div>
            ))}
          </div>

          {/* Add New Calendar Source */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end p-4 rounded-sm border border-slate-200 bg-slate-50/40 mb-4">
            <div>
              <Label className="text-xs font-mono uppercase text-slate-600 block mb-1">Nama Kalender</Label>
              <Input
                value={newSrc.name}
                onChange={e => setNewSrc({ ...newSrc, name: e.target.value })}
                placeholder="Mis. Kalender Akademik TA 26/27"
                className="rounded-sm bg-white h-9 text-xs"
              />
            </div>
            <div>
              <Label className="text-xs font-mono uppercase text-slate-600 block mb-1">URL iCal (.ics) / Calendar ID</Label>
              <Input
                value={newSrc.url_or_id}
                onChange={e => setNewSrc({ ...newSrc, url_or_id: e.target.value })}
                placeholder="https://calendar.google.com/calendar/ical/.../basic.ics"
                className="rounded-sm bg-white h-9 font-mono text-xs"
              />
            </div>
            <div>
              <Label className="text-xs font-mono uppercase text-slate-600 block mb-1">Kategori Default</Label>
              <Select value={newSrc.category} onValueChange={v => setNewSrc({ ...newSrc, category: v })}>
                <SelectTrigger className="rounded-sm bg-white h-9 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="jadwal_akademik">Jadwal Akademik</SelectItem>
                  <SelectItem value="libur_semester">Libur Semester / Kenaikan</SelectItem>
                  <SelectItem value="libur_akademik">Libur Akademik</SelectItem>
                  <SelectItem value="libur_nasional">Libur Nasional</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button type="button" variant="outline" onClick={addCustomSource} className="rounded-sm h-9 text-xs">
              <Plus size={14} weight="bold" className="mr-1.5" /> Tambah Sumber
            </Button>
          </div>

          <div className="flex flex-wrap items-start justify-between gap-4 pt-3 border-t border-slate-100">
            <details className="w-full sm:w-96 text-xs text-slate-600">
              <summary className="cursor-pointer font-mono text-[11px] text-slate-500 hover:text-slate-800">
                Opsi Lanjutan: Google Calendar API Key (tidak perlu jika memakai URL .ics)
              </summary>
              <div className="mt-2 flex items-center gap-2">
                <Input
                  type="password"
                  value={apiKeyInput}
                  onChange={e => setApiKeyInput(e.target.value)}
                  placeholder={apiKeySet ? "******** (tersimpan)" : "AIza... (API Key, bukan URL .ics)"}
                  className="rounded-sm h-9 font-mono text-xs flex-1"
                />
                {apiKeySet && (
                  <Button type="button" size="sm" variant="ghost" onClick={clearApiKey} className="h-9 text-xs text-[#DC2626] hover:bg-red-50">
                    Hapus
                  </Button>
                )}
              </div>
            </details>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" onClick={() => saveAndSync(false)} disabled={savingSrc} className="rounded-sm h-9">
                <FloppyDisk size={14} weight="bold" className="mr-1.5" /> Simpan Daftar
              </Button>
              <Button type="button" onClick={() => saveAndSync(true)} disabled={savingSrc || syncing} className="rounded-sm h-9 bg-[#047857] hover:bg-[#065F46] text-white" data-testid="save-sync-gcal-btn">
                <ArrowsClockwise size={14} weight="bold" className="mr-1.5" /> Simpan &amp; Sinkronkan
              </Button>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 mt-4 leading-relaxed">
            <strong>Cara ambil URL Google Calendar sekolah:</strong> Buka <em>Google Calendar → Settings → klik kalender sekolah Anda → Integrate calendar → salin "Secret address in iCal format" (untuk kalender privat) atau "Public address in iCal format"</em>, lalu tempel di kolom di atas. Hari libur yang tersinkron otomatis tidak memotong kuota Cuti Tahunan saat pengajuan cuti.
          </p>
        </Card>
      )}

      {/* Dialog Tambah Event Manual */}
      <Dialog open={openAdd} onOpenChange={setOpenAdd}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display">Tambah Agenda / Hari Libur Sekolah</DialogTitle>
          </DialogHeader>
          <form onSubmit={addManualEvent} className="space-y-3 py-1">
            <div>
              <Label className="text-xs block mb-1">Judul Agenda / Libur *</Label>
              <Input required value={newEv.title} onChange={e => setNewEv({ ...newEv, title: e.target.value })} placeholder="Mis. Libur Semester Ganjil / Rapat Kerja" className="rounded-sm" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs block mb-1">Tanggal Mulai *</Label>
                <Input required type="date" value={newEv.start_date} onChange={e => setNewEv({ ...newEv, start_date: e.target.value, end_date: newEv.end_date || e.target.value })} className="rounded-sm font-mono" />
              </div>
              <div>
                <Label className="text-xs block mb-1">Tanggal Selesai *</Label>
                <Input required type="date" value={newEv.end_date} onChange={e => setNewEv({ ...newEv, end_date: e.target.value })} className="rounded-sm font-mono" />
              </div>
            </div>
            <div>
              <Label className="text-xs block mb-1">Kategori &amp; Warna (Opsional)</Label>
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <Select value={newEv.category} onValueChange={v => setNewEv({ ...newEv, category: v })}>
                    <SelectTrigger className="rounded-sm"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="jadwal_akademik">Jadwal Akademik</SelectItem>
                      <SelectItem value="libur_semester">Libur Semester / Kenaikan Kelas</SelectItem>
                      <SelectItem value="libur_akademik">Libur Akademik</SelectItem>
                      <SelectItem value="libur_nasional">Libur Nasional</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <input
                  type="color"
                  title="Warna agenda (opsional)"
                  value={isHexColor(newEv.color) ? newEv.color : "#047857"}
                  onChange={e => setNewEv({ ...newEv, color: e.target.value.toUpperCase() })}
                  className="w-9 h-9 p-0.5 rounded-sm border border-slate-300 bg-white cursor-pointer"
                />
                {isHexColor(newEv.color) && (
                  <Button type="button" variant="ghost" size="sm" onClick={() => setNewEv({ ...newEv, color: "" })} className="h-9 px-2 text-xs text-slate-500">
                    Reset
                  </Button>
                )}
              </div>
            </div>
            <div>
              <Label className="text-xs block mb-1">Keterangan (Opsional)</Label>
              <Textarea rows={2} value={newEv.description} onChange={e => setNewEv({ ...newEv, description: e.target.value })} className="rounded-sm" />
            </div>
            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setOpenAdd(false)} className="rounded-sm">Batal</Button>
              <Button type="submit" disabled={savingEv} className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white">
                {savingEv ? "Menyimpan..." : "Simpan Agenda"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
