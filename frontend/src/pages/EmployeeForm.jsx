import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useSettings } from "@/context/SettingsContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ArrowLeft, Plus, Trash, FloppyDisk } from "@phosphor-icons/react";
import { toast } from "sonner";
import { masaKerja } from "@/lib/date";

const empty = {
  nip: "", nama: "", gender: "L", tempat_lahir: "", tanggal_lahir: "", agama: "",
  alamat: "", no_hp: "", email: "", status_pernikahan: "Belum Menikah",
  jabatan: "", unit: "", status_kepegawaian: "PTY", tanggal_masuk: "", tanggal_pengangkatan_pty: "",
  status_aktif: "aktif", tanggal_resign: "", alasan_resign: "", keterangan_resign: "",
  atasan_langsung: "", penilai_tier2: "", kuota_cuti_tahunan: 12,
  keluarga: [], pendidikan: [], karir: [], pelatihan: [], custom_fields: {},
};

function Field({ label, children, required }) {
  return (
    <div>
      <Label className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-600 mb-1.5 block">
        {label} {required && <span className="text-[#DC2626]">*</span>}
      </Label>
      {children}
    </div>
  );
}

export default function EmployeeForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEdit = !!id;
  const { user } = useAuth();
  const { settings } = useSettings();
  const isUnitLocked = user?.employee_scope === "unit" && Boolean(user?.unit);
  const [form, setForm] = useState(empty);
  const [saving, setSaving] = useState(false);
  const [masters, setMasters] = useState({ units: [], jabatans: [] });
  const [employees, setEmployees] = useState([]);

  useEffect(() => {
    if (!isEdit && isUnitLocked) {
      setForm(f => ({ ...f, unit: user.unit }));
    }
  }, [isEdit, isUnitLocked, user?.unit]);

  useEffect(() => {
    (async () => {
      try {
        const [u, j, e] = await Promise.all([
          api.get("/master/units"),
          api.get("/master/jabatans"),
          api.get("/employees"),
        ]);
        setMasters({ units: u.data, jabatans: j.data });
        setEmployees(e.data || []);
      } catch {}
    })();
  }, []);

  useEffect(() => {
    if (!isEdit) return;
    (async () => {
      const { data } = await api.get(`/employees/${id}`);
      setForm({ ...empty, custom_fields: {}, ...data });
    })();
  }, [id, isEdit]);

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const setCustom = (k, v) => setForm(f => ({ ...f, custom_fields: { ...(f.custom_fields || {}), [k]: v } }));
  const setArr = (k, i, key, v) => setForm(f => {
    const arr = [...f[k]]; arr[i] = { ...arr[i], [key]: v }; return { ...f, [k]: arr };
  });
  const addArr = (k, item) => setForm(f => ({ ...f, [k]: [...f[k], item] }));
  const delArr = (k, i) => setForm(f => ({ ...f, [k]: f[k].filter((_, idx) => idx !== i) }));

  const submit = async () => {
    if (!form.nip || !form.nama || !form.jabatan || !form.unit) {
      toast.error("NIP, Nama, Jabatan, dan Unit wajib diisi");
      return;
    }
    setSaving(true);
    try {
      if (isEdit) {
        await api.put(`/employees/${id}`, form);
        toast.success("Data pegawai diperbarui");
      } else {
        const { data } = await api.post("/employees", form);
        toast.success("Pegawai ditambahkan");
        navigate(`/pegawai/${data.id}`);
        return;
      }
      navigate(`/pegawai/${id}`);
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal menyimpan");
    } finally { setSaving(false); }
  };

  return (
    <div className="p-8 lg:p-12 max-w-[1200px]">
      <div className="flex items-center justify-between mb-8 flex-wrap gap-4">
        <div>
          <Button variant="ghost" onClick={() => navigate(-1)} className="rounded-sm -ml-3 mb-2">
            <ArrowLeft size={16} weight="bold" className="mr-2" /> Kembali
          </Button>
          <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#047857] mb-1">/ {isEdit ? "Edit" : "Tambah"} Pegawai</p>
          <h1 className="font-display text-4xl font-black tracking-tight">{isEdit ? "Edit Pegawai" : "Pegawai Baru"}</h1>
        </div>
        <Button data-testid="save-btn" onClick={submit} disabled={saving} className="rounded-sm bg-[#047857] hover:bg-[#065F46] h-11">
          <FloppyDisk size={16} weight="bold" className="mr-2" /> {saving ? "Menyimpan..." : "Simpan"}
        </Button>
      </div>

      <Tabs defaultValue="pribadi">
        <TabsList className="w-full justify-start bg-transparent border-b border-[#E4E4E7] rounded-none h-auto p-0 gap-0">
          {[["pribadi","Data Pribadi"],["keluarga","Keluarga"],["pendidikan","Pendidikan"],["karir","Karir"],["pelatihan","Pelatihan"]].map(([v,l]) => (
            <TabsTrigger key={v} value={v} data-testid={`form-tab-${v}`}
              className="rounded-none border-b-2 border-transparent data-[state=active]:border-[#047857] data-[state=active]:text-[#047857] data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4 py-3 text-sm">
              {l}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="pribadi" className="mt-6">
          <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Field label="NIP" required><Input data-testid="input-nip" value={form.nip} onChange={e => set("nip", e.target.value)} className="rounded-sm" /></Field>
              <Field label="Nama Lengkap" required><Input data-testid="input-nama" value={form.nama} onChange={e => set("nama", e.target.value)} className="rounded-sm" /></Field>
              <Field label="Gender" required>
                <Select value={form.gender} onValueChange={v => set("gender", v)}>
                  <SelectTrigger data-testid="input-gender" className="rounded-sm"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="L">Laki-laki</SelectItem><SelectItem value="P">Perempuan</SelectItem></SelectContent>
                </Select>
              </Field>
              <Field label="Agama">
                <Select value={form.agama || undefined} onValueChange={v => set("agama", v)}>
                  <SelectTrigger className="rounded-sm"><SelectValue placeholder="Pilih agama" /></SelectTrigger>
                  <SelectContent>{["Islam","Kristen","Katolik","Hindu","Buddha","Konghucu"].map(a => <SelectItem key={a} value={a}>{a}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              <Field label="Tempat Lahir"><Input value={form.tempat_lahir} onChange={e => set("tempat_lahir", e.target.value)} className="rounded-sm" /></Field>
              <Field label="Tanggal Lahir"><Input type="date" value={form.tanggal_lahir} onChange={e => set("tanggal_lahir", e.target.value)} className="rounded-sm" /></Field>
              <Field label="No. HP"><Input value={form.no_hp} onChange={e => set("no_hp", e.target.value)} className="rounded-sm font-mono" /></Field>
              <Field label="Email"><Input type="email" value={form.email} onChange={e => set("email", e.target.value)} className="rounded-sm" /></Field>
              <div className="md:col-span-2"><Field label="Alamat"><Textarea value={form.alamat} onChange={e => set("alamat", e.target.value)} className="rounded-sm" rows={2} /></Field></div>
              <Field label="Status Pernikahan">
                <Select value={form.status_pernikahan || undefined} onValueChange={v => set("status_pernikahan", v)}>
                  <SelectTrigger className="rounded-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>{["Belum Menikah","Menikah","Cerai"].map(a => <SelectItem key={a} value={a}>{a}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              <Field label="Jabatan" required>
                {masters.jabatans.length > 0 ? (
                  <Select value={form.jabatan || undefined} onValueChange={v => set("jabatan", v)}>
                    <SelectTrigger data-testid="input-jabatan" className="rounded-sm"><SelectValue placeholder="Pilih jabatan" /></SelectTrigger>
                    <SelectContent>{masters.jabatans.map(j => <SelectItem key={j.id} value={j.nama}>{j.nama}</SelectItem>)}</SelectContent>
                  </Select>
                ) : (
                  <Input data-testid="input-jabatan" value={form.jabatan} onChange={e => set("jabatan", e.target.value)} className="rounded-sm" placeholder="Tambahkan master di Data Master → Jabatan" />
                )}
              </Field>
              <Field label="Unit Kerja" required>
                {isUnitLocked ? (
                  <div>
                    <Input data-testid="input-unit" value={form.unit || user.unit} disabled className="rounded-sm bg-slate-50 text-slate-700" />
                    <p className="text-[11px] text-slate-500 mt-1 font-mono">Terkunci sesuai unit penugasan Anda ({user.unit})</p>
                  </div>
                ) : masters.units.length > 0 ? (
                  <Select value={form.unit || undefined} onValueChange={v => set("unit", v)}>
                    <SelectTrigger data-testid="input-unit" className="rounded-sm"><SelectValue placeholder="Pilih unit" /></SelectTrigger>
                    <SelectContent>{masters.units.map(u => <SelectItem key={u.id} value={u.nama}>{u.nama}</SelectItem>)}</SelectContent>
                  </Select>
                ) : (
                  <Input data-testid="input-unit" value={form.unit} onChange={e => set("unit", e.target.value)} className="rounded-sm" placeholder="Tambahkan master di Data Master → Unit" />
                )}
              </Field>
              <Field label="Status Kepegawaian">
                <Select value={form.status_kepegawaian || undefined} onValueChange={v => set("status_kepegawaian", v)}>
                  <SelectTrigger data-testid="input-status-kepegawaian" className="rounded-sm"><SelectValue placeholder={form.status_kepegawaian || "Pilih status"} /></SelectTrigger>
                  <SelectContent>{[["PTY","Pegawai Tetap Yayasan (PTY)"],["PTTY","Pegawai Tidak Tetap Yayasan (PTTY)"],["PKWT","PKWT"],["CAPEG","Calon Pegawai (CAPEG)"],["Freelance","Freelance"]].map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              <Field label="Tanggal Awal Masuk Kerja"><Input type="date" data-testid="input-tanggal-masuk" value={form.tanggal_masuk} onChange={e => set("tanggal_masuk", e.target.value)} className="rounded-sm" /></Field>
              {(form.status_kepegawaian === "PTY" || form.tanggal_pengangkatan_pty) && (
                <Field label="Tanggal Pengangkatan PTY">
                  <Input
                    type="date"
                    data-testid="input-tanggal-pengangkatan-pty"
                    value={form.tanggal_pengangkatan_pty || ""}
                    onChange={e => set("tanggal_pengangkatan_pty", e.target.value)}
                    className="rounded-sm border-sky-300 bg-sky-50/20"
                  />
                </Field>
              )}
              <Field label="Status Keaktifan">
                <Select value={form.status_aktif || "aktif"} onValueChange={v => set("status_aktif", v)}>
                  <SelectTrigger className="rounded-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="aktif">Aktif Bekerja</SelectItem>
                    <SelectItem value="resign">Resign / Nonaktif</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              {form.status_aktif === "resign" && (
                <>
                  <Field label="Tanggal Resign">
                    <Input type="date" value={form.tanggal_resign || ""} onChange={e => set("tanggal_resign", e.target.value)} className="rounded-sm border-amber-300 bg-amber-50/20" />
                  </Field>
                  <Field label="Alasan Resign">
                    <Select value={form.alasan_resign || undefined} onValueChange={v => set("alasan_resign", v)}>
                      <SelectTrigger className="rounded-sm border-amber-300"><SelectValue placeholder="Pilih alasan resign" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Mengundurkan Diri Sendiri">Mengundurkan Diri Sendiri</SelectItem>
                        <SelectItem value="Mendapat Pekerjaan di Tempat Lain">Mendapat Pekerjaan di Tempat Lain</SelectItem>
                        <SelectItem value="Pindah Domisili / Mengikuti Keluarga">Pindah Domisili / Mengikuti Keluarga</SelectItem>
                        <SelectItem value="Melanjutkan Pendidikan / Studi">Melanjutkan Pendidikan / Studi</SelectItem>
                        <SelectItem value="Pensiun / Usia Lanjut">Pensiun / Usia Lanjut</SelectItem>
                        <SelectItem value="Faktor Kesehatan / Medis">Faktor Kesehatan / Medis</SelectItem>
                        <SelectItem value="Masa Kontrak Kerja Berakhir">Masa Kontrak Kerja Berakhir</SelectItem>
                        <SelectItem value="Wiraswasta / Usaha Mandiri">Wiraswasta / Usaha Mandiri</SelectItem>
                        <SelectItem value="Lainnya">Lainnya</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <div className="md:col-span-2">
                    <Field label="Keterangan / Catatan Resign">
                      <Input value={form.keterangan_resign || ""} onChange={e => set("keterangan_resign", e.target.value)} className="rounded-sm border-amber-300" placeholder="Keterangan tambahan alasan pengunduran diri..." />
                    </Field>
                  </div>
                </>
              )}
              <Field label="Atasan Langsung">
                <Select value={form.atasan_langsung || "none"} onValueChange={v => set("atasan_langsung", v === "none" ? "" : v)}>
                  <SelectTrigger className="rounded-sm" data-testid="input-atasan"><SelectValue placeholder="Pilih atasan" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">— Tidak Ada —</SelectItem>
                    {employees.filter(e => e.id !== id).map(e => <SelectItem key={e.id} value={e.id}>{e.nama} ({e.jabatan})</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Atasan Tidak Langsung / Penilai Tier 2">
                <Select value={form.penilai_tier2 || "none"} onValueChange={v => set("penilai_tier2", v === "none" ? "" : v)}>
                  <SelectTrigger className="rounded-sm" data-testid="input-penilai-tier2"><SelectValue placeholder="Pilih atasan tidak langsung / Tier 2" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">— Otomatis dari Atasan dari Atasan Langsung —</SelectItem>
                    {employees.filter(e => e.id !== id).map(e => <SelectItem key={e.id} value={e.id}>{e.nama} ({e.jabatan})</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="PIN Presensi (Fingerspot)">
                <Input value={form.pin_presensi || ""} onChange={e => set("pin_presensi", e.target.value)} className="rounded-sm font-mono" data-testid="input-pin-presensi" placeholder="PIN di mesin fingerprint" />
              </Field>
              <Field label="Kuota Cuti Tahunan (hari)">
                <Input type="number" min={0} value={form.kuota_cuti_tahunan ?? 12} onChange={e => set("kuota_cuti_tahunan", parseInt(e.target.value) || 0)} className="rounded-sm font-mono" data-testid="input-kuota" />
              </Field>
              <Field label="Hak Cuti Tahunan (Override)">
                <Select
                  value={form.berhak_cuti_tahunan === true ? "yes" : form.berhak_cuti_tahunan === false ? "no" : "auto"}
                  onValueChange={v => set("berhak_cuti_tahunan", v === "yes" ? true : v === "no" ? false : null)}
                >
                  <SelectTrigger className="rounded-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">Otomatis Ikuti Aturan Jabatan</SelectItem>
                    <SelectItem value="yes">Berhak Cuti Tahunan</SelectItem>
                    <SelectItem value="no">Tidak Berhak (Ikuti Libur Semester)</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>
            {settings.custom_employee_fields?.length > 0 && (
              <div className="mt-6 pt-6 border-t border-slate-100">
                <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-4">Kolom Kustom</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {settings.custom_employee_fields.map(f => (
                    <Field key={f.key} label={f.label}>
                      {f.type === "textarea" ? (
                        <Textarea value={form.custom_fields?.[f.key] || ""} onChange={e => setCustom(f.key, e.target.value)} className="rounded-sm" />
                      ) : (
                        <Input
                          type={f.type === "number" ? "number" : f.type === "date" ? "date" : "text"}
                          value={form.custom_fields?.[f.key] || ""}
                          onChange={e => setCustom(f.key, e.target.value)}
                          className="rounded-sm"
                        />
                      )}
                    </Field>
                  ))}
                </div>
              </div>
            )}
            {(form.tanggal_masuk || (form.status_kepegawaian === "PTY" && form.tanggal_pengangkatan_pty)) && (
              <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-4">
                {form.tanggal_masuk && (
                  <div>
                    <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Masa Kerja Total (sejak awal masuk)</p>
                    <p className="font-mono font-semibold text-[#047857]" data-testid="masa-kerja-preview">{masaKerja(form.tanggal_masuk)}</p>
                  </div>
                )}
                {(form.status_kepegawaian === "PTY" || form.tanggal_pengangkatan_pty) && form.tanggal_pengangkatan_pty && (
                  <div>
                    <p className="text-[10px] font-mono tracking-[0.2em] uppercase text-slate-500 mb-1">Masa Kerja sebagai PTY</p>
                    <p className="font-mono font-semibold text-sky-700" data-testid="masa-kerja-pty-preview">{masaKerja(form.tanggal_pengangkatan_pty)}</p>
                  </div>
                )}
              </div>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="keluarga" className="mt-6 space-y-4">
          {form.keluarga.map((k, i) => (
            <Card key={i} className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-4">
              <div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
                <Field label="Hubungan">
                  <Select value={k.hubungan || undefined} onValueChange={v => setArr("keluarga", i, "hubungan", v)}>
                    <SelectTrigger className="rounded-sm"><SelectValue placeholder="Pilih" /></SelectTrigger>
                    <SelectContent>{["Suami","Istri","Anak","Ayah","Ibu","Saudara"].map(h => <SelectItem key={h} value={h}>{h}</SelectItem>)}</SelectContent>
                  </Select>
                </Field>
                <Field label="Nama"><Input value={k.nama} onChange={e => setArr("keluarga", i, "nama", e.target.value)} className="rounded-sm" /></Field>
                <Field label="Tgl Lahir"><Input type="date" value={k.tanggal_lahir || ""} onChange={e => setArr("keluarga", i, "tanggal_lahir", e.target.value)} className="rounded-sm" /></Field>
                <Field label="Pekerjaan"><Input value={k.pekerjaan || ""} onChange={e => setArr("keluarga", i, "pekerjaan", e.target.value)} className="rounded-sm" /></Field>
                <Button variant="outline" onClick={() => delArr("keluarga", i)} className="rounded-sm border-red-200 text-[#DC2626] hover:bg-red-50"><Trash size={14} weight="bold" /></Button>
              </div>
            </Card>
          ))}
          <Button variant="outline" onClick={() => addArr("keluarga", { hubungan: "Anak", nama: "" })} className="rounded-sm border-dashed w-full h-11">
            <Plus size={16} weight="bold" className="mr-2" /> Tambah Anggota Keluarga
          </Button>
        </TabsContent>

        <TabsContent value="pendidikan" className="mt-6 space-y-4">
          {form.pendidikan.map((p, i) => (
            <Card key={i} className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-4">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                <div className="md:col-span-2">
                  <Field label="Jenjang">
                    <Select value={p.jenjang || undefined} onValueChange={v => setArr("pendidikan", i, "jenjang", v)}>
                      <SelectTrigger className="rounded-sm"><SelectValue placeholder="Pilih" /></SelectTrigger>
                      <SelectContent>{["SD","SMP","SMA","D3","S1","S2","S3"].map(j => <SelectItem key={j} value={j}>{j}</SelectItem>)}</SelectContent>
                    </Select>
                  </Field>
                </div>
                <div className="md:col-span-3">
                  <Field label="Institusi / Kampus">
                    <Input value={p.nama_institusi} onChange={e => setArr("pendidikan", i, "nama_institusi", e.target.value)} className="rounded-sm" placeholder="Nama Sekolah/Univ" />
                  </Field>
                </div>
                <div className="md:col-span-2">
                  <Field label="Jurusan">
                    <Input value={p.jurusan || ""} onChange={e => setArr("pendidikan", i, "jurusan", e.target.value)} className="rounded-sm" placeholder="Program Studi" />
                  </Field>
                </div>
                <div className="md:col-span-2">
                  <Field label="Awal Masuk">
                    <Input placeholder="Contoh: 2018" value={p.tahun_masuk || ""} onChange={e => setArr("pendidikan", i, "tahun_masuk", e.target.value)} className="rounded-sm font-mono text-xs" />
                  </Field>
                </div>
                <div className="md:col-span-2">
                  <Field label="Akhir / Lulus">
                    <Input placeholder="Contoh: 2022" value={p.tahun_lulus || ""} onChange={e => setArr("pendidikan", i, "tahun_lulus", e.target.value)} className="rounded-sm font-mono text-xs" />
                  </Field>
                </div>
                <div className="md:col-span-1">
                  <Button variant="outline" onClick={() => delArr("pendidikan", i)} className="rounded-sm border-red-200 text-[#DC2626] hover:bg-red-50 w-full">
                    <Trash size={14} weight="bold" />
                  </Button>
                </div>
              </div>
            </Card>
          ))}
          <Button variant="outline" onClick={() => addArr("pendidikan", { jenjang: "S1", nama_institusi: "", jurusan: "", tahun_masuk: "", tahun_lulus: "" })} className="rounded-sm border-dashed w-full h-11">
            <Plus size={16} weight="bold" className="mr-2" /> Tambah Riwayat Pendidikan
          </Button>
        </TabsContent>

        <TabsContent value="karir" className="mt-6 space-y-4">
          {form.karir.map((k, i) => (
            <Card key={i} className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-4">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                <div className="md:col-span-3">
                  <Field label="Jabatan / Posisi">
                    <Input value={k.jabatan} onChange={e => setArr("karir", i, "jabatan", e.target.value)} className="rounded-sm" placeholder="Nama Posisi/Jabatan" />
                  </Field>
                </div>
                <div className="md:col-span-3">
                  <Field label="Instansi / Lembaga">
                    <Input value={k.instansi} onChange={e => setArr("karir", i, "instansi", e.target.value)} className="rounded-sm" placeholder="Nama Instansi/Perusahaan" />
                  </Field>
                </div>
                <div className="md:col-span-2">
                  <Field label="Awal Mulai">
                    <Input placeholder="Contoh: 2019" value={k.tahun_mulai || ""} onChange={e => setArr("karir", i, "tahun_mulai", e.target.value)} className="rounded-sm font-mono text-xs" />
                  </Field>
                </div>
                <div className="md:col-span-3">
                  <Field label="Akhir / Selesai">
                    <Input placeholder="2023 / Sekarang" value={k.tahun_selesai || ""} onChange={e => setArr("karir", i, "tahun_selesai", e.target.value)} className="rounded-sm font-mono text-xs" />
                  </Field>
                </div>
                <div className="md:col-span-1">
                  <Button variant="outline" onClick={() => delArr("karir", i)} className="rounded-sm border-red-200 text-[#DC2626] hover:bg-red-50 w-full">
                    <Trash size={14} weight="bold" />
                  </Button>
                </div>
                <div className="md:col-span-12">
                  <Field label="Deskripsi Pekerjaan & Tanggung Jawab">
                    <Textarea rows={2} value={k.deskripsi || ""} onChange={e => setArr("karir", i, "deskripsi", e.target.value)} className="rounded-sm" placeholder="Uraian tugas atau tanggung jawab..." />
                  </Field>
                </div>
              </div>
            </Card>
          ))}
          <Button variant="outline" onClick={() => addArr("karir", { jabatan: "", instansi: "", tahun_mulai: "", tahun_selesai: "", deskripsi: "" })} className="rounded-sm border-dashed w-full h-11">
            <Plus size={16} weight="bold" className="mr-2" /> Tambah Riwayat Karir
          </Button>
        </TabsContent>

        <TabsContent value="pelatihan" className="mt-6 space-y-4">
          {form.pelatihan.map((p, i) => (
            <Card key={i} className="rounded-sm border border-[#E4E4E7] shadow-none bg-white p-4">
              <div className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
                <div className="md:col-span-2"><Field label="Nama Pelatihan"><Input value={p.nama_pelatihan} onChange={e => setArr("pelatihan", i, "nama_pelatihan", e.target.value)} className="rounded-sm" /></Field></div>
                <Field label="Penyelenggara"><Input value={p.penyelenggara || ""} onChange={e => setArr("pelatihan", i, "penyelenggara", e.target.value)} className="rounded-sm" /></Field>
                <Field label="Tahun"><Input value={p.tahun || ""} onChange={e => setArr("pelatihan", i, "tahun", e.target.value)} className="rounded-sm font-mono" /></Field>
                <Field label="Durasi"><Input value={p.durasi || ""} onChange={e => setArr("pelatihan", i, "durasi", e.target.value)} placeholder="40 jam" className="rounded-sm" /></Field>
                <Button variant="outline" onClick={() => delArr("pelatihan", i)} className="rounded-sm border-red-200 text-[#DC2626] hover:bg-red-50"><Trash size={14} weight="bold" /></Button>
              </div>
            </Card>
          ))}
          <Button variant="outline" onClick={() => addArr("pelatihan", { nama_pelatihan: "" })} className="rounded-sm border-dashed w-full h-11">
            <Plus size={16} weight="bold" className="mr-2" /> Tambah Pelatihan
          </Button>
        </TabsContent>
      </Tabs>
    </div>
  );
}
