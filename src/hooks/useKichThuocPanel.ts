import { useCallback, useRef, useState, type MutableRefObject } from 'react';

type GiaTriHoacHam = number | ((giaTriTruoc: number) => number);

// Lưu kích thước panel (px) vào localStorage để lần sau mở lại vẫn giữ nguyên.
// Hàm đặt giá trị nhận cả số lẫn hàm (giá trị trước) và luôn đọc giá trị mới nhất qua ref,
// nên khi kéo chuột nhanh, nhiều sự kiện liên tiếp không bị mất khoảng kéo.
export function useKichThuocPanel(
  khoaLuu: string,
  giaTriMacDinh: number,
  giaTriNhoNhat: number,
  giaTriLonNhat: number
): [number, (giaTriMoi: GiaTriHoacHam) => void, () => void, MutableRefObject<number>] {
  const docGiaTriBanDau = (): number => {
    try {
      const raw = localStorage.getItem(khoaLuu);
      const so = raw === null ? NaN : Number(raw);
      if (Number.isFinite(so)) return Math.min(giaTriLonNhat, Math.max(giaTriNhoNhat, so));
    } catch {
      /* bỏ qua */
    }
    return giaTriMacDinh;
  };

  const [giaTri, datGiaTriNoiBo] = useState<number>(docGiaTriBanDau);
  const giaTriRef = useRef<number>(giaTri);

  const datGiaTri = useCallback(
    (giaTriMoi: GiaTriHoacHam) => {
      const thoGiaTri = typeof giaTriMoi === 'function' ? giaTriMoi(giaTriRef.current) : giaTriMoi;
      const giaTriDaGioiHan = Math.min(giaTriLonNhat, Math.max(giaTriNhoNhat, Math.round(thoGiaTri)));
      if (giaTriDaGioiHan === giaTriRef.current) return;
      giaTriRef.current = giaTriDaGioiHan;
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

  return [giaTri, datGiaTri, datLaiMacDinh, giaTriRef];
}
