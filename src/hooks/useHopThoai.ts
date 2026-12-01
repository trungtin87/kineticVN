import { useEffect, type RefObject } from 'react';

const CHON_PHAN_TU_FOCUS =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Hành vi chuẩn cho hộp thoại:
 * - Phím Esc để đóng (bỏ qua khi đang gõ trong ô văn bản nhiều dòng, tránh mất nội dung dán dở)
 * - Phím Tab chỉ xoay vòng bên trong hộp thoại
 * - Chuyển focus vào hộp thoại khi mở, trả focus về nút cũ khi đóng
 * Truyền onDong = null để tạm khóa việc đóng (ví dụ đang xuất video).
 */
export function useHopThoai(
  dangMo: boolean,
  onDong: (() => void) | null,
  khungRef: RefObject<HTMLElement | null>
): void {
  useEffect(() => {
    if (!dangMo) return;
    const phanTuTruocDo = document.activeElement as HTMLElement | null;
    const khung = khungRef.current;

    if (khung) {
      const dauTien = khung.querySelector<HTMLElement>(CHON_PHAN_TU_FOCUS);
      if (dauTien) dauTien.focus({ preventScroll: true });
      else {
        khung.tabIndex = -1;
        khung.focus({ preventScroll: true });
      }
    }

    const xuLyPhim = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const dich = e.target as HTMLElement | null;
        if (dich?.tagName === 'TEXTAREA') return;
        if (onDong) {
          e.preventDefault();
          e.stopPropagation();
          onDong();
        }
        return;
      }
      if (e.key !== 'Tab' || !khung) return;
      const danhSach = Array.from(khung.querySelectorAll<HTMLElement>(CHON_PHAN_TU_FOCUS)).filter(
        (el) => el.offsetParent !== null
      );
      if (danhSach.length === 0) {
        e.preventDefault();
        return;
      }
      const dau = danhSach[0];
      const cuoi = danhSach[danhSach.length - 1];
      const dangFocus = document.activeElement as HTMLElement | null;
      if (e.shiftKey && (dangFocus === dau || !khung.contains(dangFocus))) {
        e.preventDefault();
        cuoi.focus();
      } else if (!e.shiftKey && (dangFocus === cuoi || !khung.contains(dangFocus))) {
        e.preventDefault();
        dau.focus();
      }
    };

    document.addEventListener('keydown', xuLyPhim, true);
    return () => {
      document.removeEventListener('keydown', xuLyPhim, true);
      if (phanTuTruocDo && document.contains(phanTuTruocDo)) {
        phanTuTruocDo.focus({ preventScroll: true });
      }
    };
    // onDong thường là hàm mới mỗi lần render; chỉ gắn lại khi mở/đóng
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dangMo]);
}
