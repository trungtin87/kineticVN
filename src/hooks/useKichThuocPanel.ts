import { useCallback, useState } from 'react';

// Lưu kích thước panel (px) vào localStorage để lần sau mở lại vẫn giữ nguyên.
export function useKichThuocPanel(
  khoaLuu: string,
  giaTriMacDinh: number,
  giaTriNhoNhat: number,
  giaTriLonNhat: number
): [number, (giaTriMoi: number) => void, () => void] {
  const [giaTri, datGiaTriNoiBo] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(khoaLuu);
      const so = raw === null ? NaN : Number(raw);
      if (Number.isFinite(so)) return Math.min(giaTriLonNhat, Math.max(giaTriNhoNhat, so));
    } catch {
      /* bỏ qua */
    }
    return giaTriMacDinh;
  });

  const datGiaTri = useCallback(
    (giaTriMoi: number) => {
      const giaTriDaGioiHan = Math.min(giaTriLonNhat, Math.max(giaTriNhoNhat, Math.round(giaTriMoi)));
      datGiaTriNoiBo(giaTriDaGioiHan);
      try {
        localStorage.setItem(khoaLuu, String(giaTriDaGioiHan));
      } catch {
        /* bỏ qua */
      }
    },
    [khoaLuu, giaTriNhoNhat, giaTriLonNhat]
  );

  const datLaiMacDinh = useCallback(() => datGiaTri(giaTriMacDinh), [datGiaTri, giaTriMacDinh]);

  return [giaTri, datGiaTri, datLaiMacDinh];
}
