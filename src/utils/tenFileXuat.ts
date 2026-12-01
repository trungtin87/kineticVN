// Đặt tên file xuất: bỏ dấu tiếng Việt, làm sạch ký tự, tự tăng số thứ tự để không trùng tên.

const KHOA_LUU_SO_THU_TU = 'kinetic.soThuTuXuat.v1';

export function boDauTiengViet(chuoi: string): string {
  return chuoi
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

export function lamSachTenTep(tenGoc: string, tenMacDinh = 'kinetic-typography'): string {
  const tenSach = boDauTiengViet(tenGoc || '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return tenSach || tenMacDinh;
}

function docBoDem(): Record<string, number> {
  try {
    const raw = localStorage.getItem(KHOA_LUU_SO_THU_TU);
    if (!raw) return {};
    const duLieu = JSON.parse(raw);
    return duLieu && typeof duLieu === 'object' ? duLieu : {};
  } catch {
    return {};
  }
}

function ghiBoDem(boDem: Record<string, number>): void {
  try {
    localStorage.setItem(KHOA_LUU_SO_THU_TU, JSON.stringify(boDem));
  } catch {
    /* bỏ qua nếu không ghi được (chế độ riêng tư) */
  }
}

/**
 * Nhận tên file đầy đủ (vd "Hoat-Tu_h264.mp4"), trả về "Hoat-Tu_h264_001.mp4".
 * Số thứ tự được nhớ riêng cho từng tên gốc và tăng dần sau mỗi lần lưu.
 */
export function taoTenFileXuatTheoThuTu(tenTepDayDu: string): string {
  const viTriDau = tenTepDayDu.lastIndexOf('.');
  const phanTen = viTriDau > 0 ? tenTepDayDu.slice(0, viTriDau) : tenTepDayDu;
  const phanMoRong = viTriDau > 0 ? tenTepDayDu.slice(viTriDau) : '';
  const tenCoSo = lamSachTenTep(phanTen);

  const boDem = docBoDem();
  const soTiepTheo = (boDem[tenCoSo] ?? 0) + 1;
  boDem[tenCoSo] = soTiepTheo;
  ghiBoDem(boDem);

  return `${tenCoSo}_${String(soTiepTheo).padStart(3, '0')}${phanMoRong}`;
}
