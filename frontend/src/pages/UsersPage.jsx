import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { toast } from "sonner";

const ROLE_LABEL = { admin: "Admin", viewer: "Viewer", keuangan: "Keuangan", pegawai: "Pegawai", kabid_sdm: "Kabid SDM", kabid_keuangan: "Kabid Keuangan" };
const ROLE_COLOR = {
  admin: "border-[#002FA7] text-[#002FA7]",
  keuangan: "border-[#D97706] text-[#D97706]",
  pegawai: "border-[#16A34A] text-[#16A34A]",
  kabid_sdm: "border-[#7C3AED] text-[#7C3AED]",
  kabid_keuangan: "border-[#DB2777] text-[#DB2777]",
  viewer: "border-slate-300 text-slate-500",
};

export default function UsersPage() {
  const [users, setUsers] = useState([]);
  const [pegawai, setPegawai] = useState([]);
  const [linkPick, setLinkPick] = useState({}); // {user_id: employee_id}

  const load = async () => {
    const [{ data: u }, { data: e }] = await Promise.all([api.get("/users"), api.get("/employees")]);
    setUsers(u); setPegawai(e);
  };
  useEffect(() => { load(); }, []);

  const changeRole = async (user_id, role, employee_id = "") => {
    try {
      await api.patch(`/users/${user_id}/role`, { role, employee_id });
      toast.success("Role diperbarui");
      load();
    } catch { toast.error("Gagal memperbarui role"); }
  };

  return (
    <div className="p-8 lg:p-12 max-w-[1200px]">
      <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#002FA7] mb-2">/ 005 — Akses</p>
      <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight">Kelola Pengguna</h1>
      <p className="text-slate-600 mt-2 mb-8">Atur role dan tautkan akun ke data pegawai (agar bisa mengajukan cuti dan bertindak sebagai atasan langsung).</p>

      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white divide-y divide-slate-100">
        {users.map(u => (
          <div key={u.user_id} data-testid={`user-${u.email}`} className="p-4 flex items-center gap-4 flex-wrap">
            <Avatar className="h-11 w-11 rounded-sm">
              <AvatarImage src={u.picture} alt={u.name} />
              <AvatarFallback className="rounded-sm bg-slate-200 text-slate-700 font-semibold">{u.name?.slice(0,2).toUpperCase() || "U"}</AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0">
              <p className="font-medium">{u.name}</p>
              <p className="text-xs font-mono text-slate-500">{u.email}</p>
              {u.employee_id && (
                <p className="text-[10px] font-mono text-[#16A34A] mt-0.5">
                  ↳ {pegawai.find(p => p.id === u.employee_id)?.nama || "—"}
                </p>
              )}
            </div>
            <Badge variant="outline" className={`rounded-sm text-[10px] font-mono uppercase tracking-wider ${ROLE_COLOR[u.role]}`}>{ROLE_LABEL[u.role]}</Badge>
            <Select
              value={u.role}
              onValueChange={(v) => {
                if (v === "pegawai") {
                  const emp = pegawai.find(p => p.email === u.email);
                  changeRole(u.user_id, v, emp?.id || linkPick[u.user_id] || "");
                } else {
                  changeRole(u.user_id, v, u.employee_id || "");
                }
              }}
            >
              <SelectTrigger data-testid={`role-select-${u.email}`} className="rounded-sm w-40 h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="admin">Admin</SelectItem>
                <SelectItem value="kabid_sdm">Kabid SDM</SelectItem>
                <SelectItem value="keuangan">Admin Keuangan</SelectItem>
                <SelectItem value="kabid_keuangan">Kabid Keuangan</SelectItem>
                <SelectItem value="pegawai">Pegawai</SelectItem>
                <SelectItem value="viewer">Viewer</SelectItem>
              </SelectContent>
            </Select>
            {u.role !== "viewer" && (
              <Select value={u.employee_id || undefined} onValueChange={(v) => changeRole(u.user_id, u.role, v)}>
                <SelectTrigger data-testid={`link-select-${u.email}`} className="rounded-sm w-56 h-9"><SelectValue placeholder="Tautkan ke pegawai..." /></SelectTrigger>
                <SelectContent>
                  {pegawai.map(p => <SelectItem key={p.id} value={p.id}>{p.nama} — {p.nip}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          </div>
        ))}
      </Card>
    </div>
  );
}
