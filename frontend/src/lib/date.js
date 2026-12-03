export function parseDateSafe(raw) {
  if (!raw) return null;
  const s = String(raw).trim().slice(0, 10);
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  m = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(s);
  if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  const d = new Date(raw);
  return isNaN(d) ? null : d;
}

// Compute masa kerja (working period) from tanggal_masuk ISO date string
export function masaKerja(tglMasuk) {
  const d = parseDateSafe(tglMasuk);
  if (!d) return "-";
  const now = new Date();
  let years = now.getFullYear() - d.getFullYear();
  let months = now.getMonth() - d.getMonth();
  let days = now.getDate() - d.getDate();
  if (days < 0) { months -= 1; days += 30; }
  if (months < 0) { years -= 1; months += 12; }
  if (years < 0) return "-";
  const parts = [];
  if (years > 0) parts.push(`${years} thn`);
  if (months > 0) parts.push(`${months} bln`);
  if (parts.length === 0) parts.push(`${days} hari`);
  return parts.join(" ");
}

export function masaKerjaYears(tglMasuk) {
  const d = parseDateSafe(tglMasuk);
  if (!d) return 0;
  return Math.max(0, (Date.now() - d.getTime()) / (365.25 * 24 * 60 * 60 * 1000));
}

export function usiaTahunBulan(tglLahir) {
  const d = parseDateSafe(tglLahir);
  if (!d) return null;
  const now = new Date();
  let years = now.getFullYear() - d.getFullYear();
  let months = now.getMonth() - d.getMonth();
  if (now.getDate() < d.getDate()) months -= 1;
  if (months < 0) { years -= 1; months += 12; }
  if (years < 0) return null;
  return {
    years,
    months,
    yearsFloat: Math.max(0, (now.getTime() - d.getTime()) / (365.2425 * 24 * 60 * 60 * 1000)),
    label: months > 0 ? `${years} thn ${months} bln` : `${years} thn`,
  };
}
