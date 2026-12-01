import { useSyncExternalStore } from 'react';

// Kho thời gian phát: lưu thời gian chính xác theo từng khung hình ngoài React state,
// để chỉ những thành phần cần mượt (khung xem trước, timeline) mới vẽ lại 60 lần/giây.
// Các panel nặng khác nhận bản đã làm chậm (khoảng 8 lần/giây) từ App.

type HamNghe = () => void;

let giaTriHienTai = 0.95;
const danhSachNghe = new Set<HamNghe>();

export const khoThoiGian = {
  lay: (): number => giaTriHienTai,
  dat: (giaTriMoi: number): void => {
    if (giaTriMoi === giaTriHienTai) return;
    giaTriHienTai = giaTriMoi;
    danhSachNghe.forEach((ham) => ham());
  },
  dangKy: (ham: HamNghe): (() => void) => {
    danhSachNghe.add(ham);
    return () => {
      danhSachNghe.delete(ham);
    };
  },
};

/** Thời gian phát chính xác theo từng khung hình. Chỉ dùng ở nơi thật sự cần mượt. */
export function useThoiGianMuot(): number {
  return useSyncExternalStore(khoThoiGian.dangKy, khoThoiGian.lay, khoThoiGian.lay);
}
