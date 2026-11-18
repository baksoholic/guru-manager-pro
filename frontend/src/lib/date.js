// Compute masa kerja (working period) from tanggal_masuk ISO date string
export function masaKerja(tglMasuk) {
  if (!tglMasuk) return "-";
  const d = new Date(tglMasuk);
  if (isNaN(d)) return "-";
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
  if (!tglMasuk) return 0;
  const d = new Date(tglMasuk);
  if (isNaN(d)) return 0;
  return Math.max(0, (Date.now() - d.getTime()) / (365.25 * 24 * 60 * 60 * 1000));
}
