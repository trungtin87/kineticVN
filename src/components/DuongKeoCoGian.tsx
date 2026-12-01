import React, { useRef } from 'react';

interface DuongKeoCoGianProps {
  /** 'ngang': thanh dọc, kéo sang trái/phải. 'doc': thanh ngang, kéo lên/xuống. */
  huong: 'ngang' | 'doc';
  /** Nhận độ dịch chuyển (px) so với lần gọi trước. Số dương = sang phải / xuống dưới. */
  onKeo: (doDichPx: number) => void;
  onDatLai?: () => void;
  nhan: string;
}

export const DuongKeoCoGian: React.FC<DuongKeoCoGianProps> = ({ huong, onKeo, onDatLai, nhan }) => {
  const dangKeoRef = useRef(false);
  const diemTruocRef = useRef(0);
  const laNgang = huong === 'ngang';

  const layToaDo = (e: React.PointerEvent) => (laNgang ? e.clientX : e.clientY);

  return (
    <div
      role="separator"
      aria-orientation={laNgang ? 'vertical' : 'horizontal'}
      aria-label={nhan}
      title={`${nhan} · Kéo để đổi kích thước · Nhấp đúp để đặt lại`}
      tabIndex={0}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        dangKeoRef.current = true;
        diemTruocRef.current = layToaDo(e);
        document.body.style.cursor = laNgang ? 'col-resize' : 'row-resize';
        document.body.style.userSelect = 'none';
      }}
      onPointerMove={(e) => {
        if (!dangKeoRef.current) return;
        const toaDo = layToaDo(e);
        const doDich = toaDo - diemTruocRef.current;
        if (doDich !== 0) {
          diemTruocRef.current = toaDo;
          onKeo(doDich);
        }
      }}
      onPointerUp={(e) => {
        dangKeoRef.current = false;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      }}
      onPointerCancel={() => {
        dangKeoRef.current = false;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      }}
      onDoubleClick={onDatLai}
      onKeyDown={(e) => {
        const buoc = e.shiftKey ? 40 : 10;
        if (laNgang && e.key === 'ArrowLeft') { e.preventDefault(); onKeo(-buoc); }
        if (laNgang && e.key === 'ArrowRight') { e.preventDefault(); onKeo(buoc); }
        if (!laNgang && e.key === 'ArrowUp') { e.preventDefault(); onKeo(-buoc); }
        if (!laNgang && e.key === 'ArrowDown') { e.preventDefault(); onKeo(buoc); }
      }}
      className={`group relative shrink-0 z-30 touch-none select-none outline-none ${
        laNgang ? 'w-1.5 -mx-0.5 cursor-col-resize' : 'h-1.5 -my-0.5 cursor-row-resize'
      }`}
    >
      <span
        className={`absolute bg-white/0 group-hover:bg-[#FF5A1F]/70 group-focus-visible:bg-[#FF5A1F] group-active:bg-[#FF5A1F] transition-colors ${
          laNgang ? 'left-1/2 -translate-x-1/2 top-0 bottom-0 w-[3px]' : 'top-1/2 -translate-y-1/2 left-0 right-0 h-[3px]'
        }`}
      />
    </div>
  );
};
