import { useRef, useState } from "react";
import { api, BACKEND_URL } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { UploadSimple, FileCsv, DownloadSimple } from "@phosphor-icons/react";
import { toast } from "sonner";

export default function ImportCsvDialog({ onDone }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const fileRef = useRef(null);
  const [fileName, setFileName] = useState("");

  const submit = async () => {
    const f = fileRef.current?.files?.[0];
    if (!f) { toast.error("Pilih file CSV dulu"); return; }
    setBusy(true);
    const fd = new FormData();
    fd.append("file", f);
    try {
      const { data } = await api.post("/employees/import", fd, { headers: { "Content-Type": "multipart/form-data" } });
      setResult(data);
      toast.success(`${data.imported} pegawai diimpor, ${data.skipped} dilewati`);
      onDone?.();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal impor");
    } finally { setBusy(false); }
  };

  const closeAll = () => { setOpen(false); setResult(null); setFileName(""); };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) closeAll(); else setOpen(o); }}>
      <DialogTrigger asChild>
        <Button data-testid="import-csv-btn" variant="outline" className="rounded-sm border-slate-200 h-10">
          <UploadSimple size={16} weight="bold" className="mr-2" /> Import CSV
        </Button>
      </DialogTrigger>
      <DialogContent className="rounded-sm max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display flex items-center gap-2"><FileCsv size={20} weight="bold" className="text-[#002FA7]" /> Import Data Pegawai (CSV)</DialogTitle>
          <DialogDescription>Upload file CSV pegawai. Kolom wajib: <span className="font-mono">nip, nama, gender (L/P), jabatan, unit</span>.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <a
            href={`${BACKEND_URL}/api/employees-csv-template`}
            target="_blank" rel="noreferrer"
            className="flex items-center gap-2 text-sm text-[#002FA7] hover:underline"
            data-testid="download-template-link"
          >
            <DownloadSimple size={14} weight="bold" /> Unduh template CSV
          </a>

          <label className="block cursor-pointer">
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={e => setFileName(e.target.files?.[0]?.name || "")}
              data-testid="csv-file-input"
            />
            <div className="rounded-sm border-2 border-dashed border-slate-300 hover:border-[#002FA7] hover:bg-slate-50 p-8 text-center transition-colors">
              <FileCsv size={32} weight="duotone" className="mx-auto text-slate-400 mb-2" />
              <p className="text-sm font-medium">{fileName || "Klik untuk pilih file CSV"}</p>
              <p className="text-xs text-slate-500 mt-1">Max 5 MB, format UTF-8</p>
            </div>
          </label>

          {result && (
            <div className="rounded-sm border border-[#E4E4E7] p-3 bg-slate-50">
              <p className="text-sm font-medium mb-2">Hasil Import:</p>
              <ul className="text-xs space-y-1 font-mono">
                <li><span className="text-[#16A34A]">✓ Berhasil:</span> {result.imported}</li>
                <li><span className="text-[#D97706]">⊘ Dilewati (NIP sudah ada):</span> {result.skipped}</li>
                {result.errors?.length > 0 && (
                  <li>
                    <p className="text-[#DC2626] mt-2">Error:</p>
                    <ul className="mt-1 space-y-0.5">
                      {result.errors.map((e, i) => <li key={i} className="text-slate-600">• {e}</li>)}
                    </ul>
                  </li>
                )}
              </ul>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={closeAll} className="rounded-sm">Tutup</Button>
          <Button data-testid="run-import-btn" onClick={submit} disabled={busy || !fileName} className="rounded-sm bg-[#002FA7] hover:bg-[#001d70]">
            {busy ? "Mengimpor..." : "Import"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
