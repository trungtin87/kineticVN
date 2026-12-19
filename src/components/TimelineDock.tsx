import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useThoiGianMuot } from '../utils/khoThoiGian';
import {
  Check,
  Combine,
  Copy,
  Crosshair,
  Maximize2,
  Music,
  Plus,
  RefreshCw,
  Scissors,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ProjectTimingMode, SubtitleCue } from '../types/studio';
import { formatTimecodeShort } from '../utils/srtParser';

const DO_RONG_TOI_DA_PX = 16000; // giới hạn để canvas waveform không vượt giới hạn trình duyệt
const BUOC_THU_PHONG = 1.5;
const NGUONG_HUT_PX = 8;
const CAC_BUOC_THUOC_KE = [0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];

interface TimelineDockProps {
  /** Khóa để nhớ mức zoom theo từng dự án (thường là tên dự án). */
  khoaDuAn?: string;
  cues: SubtitleCue[];
  selectedCueId: string | null;
  totalDurationSec: number;
  audioDurationSec?: number;
  waveformPeaks: Float32Array | null;
  onSeek: (timeSec: number) => void;
  onSelectCue: (cueId: string) => void;
  onUpdateCueTiming: (cueId: string, startSec: number, endSec: number) => void;
  onAddCue?: () => void;
  onDuplicateCue?: (cueId: string) => void;
  onSplitCue?: (cueId: string) => void;
  onMergeNextCue?: (cueId: string) => void;
  onSyncCuesWithAudio?: () => void;
  onShiftCuesOffset?: (deltaSec: number) => void;
  onStretchCuesTempo?: (factor: number) => void;
  onQuickUploadAudio?: (file: File) => void;
  audioSyncNeedsSync?: boolean;
  audioSyncDeltaSec?: number;
  justSyncedAudio?: boolean;
  hasCustomVoiceAudio?: boolean;
  timingMode?: ProjectTimingMode;
  className?: string;
}

export const TimelineDock: React.FC<TimelineDockProps> = ({
  cues,
  selectedCueId,
  totalDurationSec,
  audioDurationSec,
  waveformPeaks,
  onSeek,
  onSelectCue,
  onUpdateCueTiming,
  onAddCue,
  onDuplicateCue,
  onSplitCue,
  onMergeNextCue,
  onSyncCuesWithAudio,
  onShiftCuesOffset,
  onStretchCuesTempo,
  onQuickUploadAudio,
  audioSyncNeedsSync = false,
  audioSyncDeltaSec = 0,
  justSyncedAudio = false,
  hasCustomVoiceAudio = false,
  timingMode = 'auto_by_cues',
  className = '',
  khoaDuAn,
}) => {
  const currentTimeSec = useThoiGianMuot();
  const cuonRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const waveBoxRef = useRef<HTMLDivElement>(null);
  const canvasXamRef = useRef<HTMLCanvasElement>(null);
  const canvasCamRef = useRef<HTMLCanvasElement>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const [thuPhong, setThuPhong] = useState(1);
  const [rongKhung, setRongKhung] = useState(0);
  const [caoSong, setCaoSong] = useState(48);
  const thuPhongRef = useRef(1);
  const neoCuonRef = useRef<{ giay: number; px: number } | null>(null);
  const [dragCue, setDragCue] = useState<{
    cueId: string;
    mode: 'move' | 'start' | 'end';
    originX: number;
    originScroll: number;
    origStart: number;
    origEnd: number;
  } | null>(null);

  const safeDur = Math.max(1, totalDurationSec);

  thuPhongRef.current = thuPhong;

  const thuPhongToiDa = Math.max(1, Math.min(120, DO_RONG_TOI_DA_PX / Math.max(1, rongKhung || 1000)));
  const pxMoiGiay = ((rongKhung || 1000) * thuPhong) / safeDur;

  // Theo dõi kích thước khung cuộn và chiều cao track waveform
  useEffect(() => {
    const khung = cuonRef.current;
    const song = waveBoxRef.current;
    if (!khung) return;
    const quanSat = new ResizeObserver(() => {
      setRongKhung(khung.clientWidth);
      if (song) setCaoSong(song.clientHeight);
    });
    quanSat.observe(khung);
    if (song) quanSat.observe(song);
    return () => quanSat.disconnect();
  }, []);

  // Đổi mức zoom, giữ nguyên thời điểm đang nằm dưới điểm neo (con trỏ chuột hoặc giữa khung)
  const datThuPhong = useCallback(
    (giaTriMoi: number, neo?: { giay: number; px: number }) => {
      const khung = cuonRef.current;
      const gioiHan = Math.min(thuPhongToiDa, Math.max(1, giaTriMoi));
      if (khung) {
        const neoPx = neo?.px ?? khung.clientWidth / 2;
        const neoGiay =
          neo?.giay ??
          ((khung.scrollLeft + neoPx) / Math.max(1, khung.clientWidth * thuPhongRef.current)) * safeDur;
        neoCuonRef.current = { giay: neoGiay, px: neoPx };
      }
      setThuPhong(gioiHan);
    },
    [thuPhongToiDa, safeDur]
  );

  useLayoutEffect(() => {
    const khung = cuonRef.current;
    const neo = neoCuonRef.current;
    if (!khung || !neo) return;
    neoCuonRef.current = null;
    if (thuPhong <= 1.0001) {
      khung.scrollLeft = 0;
      return;
    }
    const rongNoiDung = khung.clientWidth * thuPhong;
    khung.scrollLeft = Math.max(0, (neo.giay / safeDur) * rongNoiDung - neo.px);
  }, [thuPhong, safeDur]);

  // Ctrl/Cmd + lăn chuột: zoom theo con trỏ. Lăn thường khi đã zoom: cuộn ngang.
  useEffect(() => {
    const khung = cuonRef.current;
    if (!khung) return;
    const xuLyLan = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const hinhChuNhat = khung.getBoundingClientRect();
        const px = e.clientX - hinhChuNhat.left;
        const giay =
          ((khung.scrollLeft + px) / Math.max(1, khung.clientWidth * thuPhongRef.current)) * safeDur;
        datThuPhong(thuPhongRef.current * Math.exp(-e.deltaY * 0.0025), { giay, px });
        return;
      }
      if (thuPhongRef.current > 1.0001 && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        khung.scrollLeft += e.deltaY;
      }
    };
    khung.addEventListener('wheel', xuLyLan, { passive: false });
    return () => khung.removeEventListener('wheel', xuLyLan);
  }, [datThuPhong, safeDur]);

  // Phím tắt: + / - để zoom, 0 để vừa khung (bỏ qua khi đang gõ chữ)
  useEffect(() => {
    const xuLyPhim = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const dich = e.target as HTMLElement | null;
      if (dich && (dich.tagName === 'INPUT' || dich.tagName === 'TEXTAREA' || dich.tagName === 'SELECT' || dich.isContentEditable)) return;
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        datThuPhong(thuPhongRef.current * BUOC_THU_PHONG);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        datThuPhong(thuPhongRef.current / BUOC_THU_PHONG);
      } else if (e.key === '0') {
        e.preventDefault();
        datThuPhong(1);
      }
    };
    window.addEventListener('keydown', xuLyPhim);
    return () => window.removeEventListener('keydown', xuLyPhim);
  }, [datThuPhong]);

  // Khi đã zoom, tự cuộn theo kim phát nếu nó trôi ra ngoài khung nhìn
  useEffect(() => {
    const khung = cuonRef.current;
    if (!khung || thuPhong <= 1.0001 || scrubbing || dragCue) return;
    const rongNoiDung = khung.clientWidth * thuPhong;
    const vtKim = (currentTimeSec / safeDur) * rongNoiDung;
    const le = 40;
    if (vtKim < khung.scrollLeft + le || vtKim > khung.scrollLeft + khung.clientWidth - le) {
      khung.scrollLeft = Math.max(0, vtKim - khung.clientWidth * 0.3);
    }
  }, [currentTimeSec, thuPhong, safeDur, scrubbing, dragCue]);

  // Vẽ waveform 1 lần (không vẽ lại theo từng khung hình): lớp xám nền + lớp cam đã phát, cắt bằng clip-path
  useEffect(() => {
    const khungTrack = trackRef.current;
    const canvasXam = canvasXamRef.current;
    const canvasCam = canvasCamRef.current;
    if (!khungTrack || !canvasXam || !canvasCam) return;

    const rong = khungTrack.clientWidth;
    const cao = Math.max(24, caoSong || 48);
    if (rong <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 32000 / rong);

    const chuanBi = (canvas: HTMLCanvasElement) => {
      canvas.width = Math.max(1, Math.floor(rong * dpr));
      canvas.height = Math.max(1, Math.floor(cao * dpr));
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rong, cao);
      return ctx;
    };
    const ctxXam = chuanBi(canvasXam);
    const ctxCam = chuanBi(canvasCam);
    if (!ctxXam || !ctxCam) return;

    if (!waveformPeaks || waveformPeaks.length === 0) {
      ctxXam.strokeStyle = 'rgba(255,255,255,0.08)';
      ctxXam.beginPath();
      ctxXam.moveTo(0, cao / 2);
      ctxXam.lineTo(rong, cao / 2);
      ctxXam.stroke();
      return;
    }

    const soThanh = Math.max(1, Math.floor(Math.min(rong / 2.5, waveformPeaks.length * Math.max(1, thuPhong))));
    const buoc = rong / soThanh;
    const giua = cao / 2;
    const nhipPhu = Math.max(0.2, audioDurationSec ?? safeDur);

    for (let i = 0; i < soThanh; i++) {
      const giayTaiThanh = (i / soThanh) * safeDur;
      const x = i * buoc;
      if (giayTaiThanh > nhipPhu) {
        ctxXam.fillStyle = 'rgba(148, 163, 184, 0.14)';
        ctxXam.fillRect(x, giua - 1, Math.max(1.5, buoc - 1), 2);
        continue;
      }
      const chiSo = Math.min(
        waveformPeaks.length - 1,
        Math.floor((giayTaiThanh / nhipPhu) * waveformPeaks.length)
      );
      const bienDo = waveformPeaks[chiSo] || 0;
      const caoThanh = Math.max(2, bienDo * (cao - 6));
      ctxXam.fillStyle = 'rgba(148, 163, 184, 0.35)';
      ctxXam.fillRect(x, giua - caoThanh / 2, Math.max(1.5, buoc - 1), caoThanh);
      ctxCam.fillStyle = 'rgba(255, 90, 31, 0.72)';
      ctxCam.fillRect(x, giua - caoThanh / 2, Math.max(1.5, buoc - 1), caoThanh);
    }
  }, [waveformPeaks, thuPhong, rongKhung, caoSong, safeDur, audioDurationSec]);

  // Nhớ mức zoom và vị trí cuộn theo từng dự án
  const khoaLuuZoom = khoaDuAn ? `kinetic.timeline.${khoaDuAn}` : null;
  const daKhoiPhucRef = useRef<string | null>(null);
  const henGioLuuRef = useRef<number | null>(null);

  useEffect(() => {
    if (!khoaLuuZoom || rongKhung <= 0 || daKhoiPhucRef.current === khoaLuuZoom) return;
    daKhoiPhucRef.current = khoaLuuZoom;
    try {
      const raw = localStorage.getItem(khoaLuuZoom);
      if (!raw) return;
      const luu = JSON.parse(raw) as { thuPhong?: number; giayDauKhung?: number };
      const zoomLuu = Math.min(thuPhongToiDa, Math.max(1, Number(luu.thuPhong) || 1));
      neoCuonRef.current = { giay: Math.max(0, Number(luu.giayDauKhung) || 0), px: 0 };
      setThuPhong(zoomLuu);
    } catch {
      /* bỏ qua dữ liệu hỏng */
    }
  }, [khoaLuuZoom, rongKhung, thuPhongToiDa]);

  const luuZoomTheoDuAn = useCallback(() => {
    if (!khoaLuuZoom || daKhoiPhucRef.current !== khoaLuuZoom) return;
    if (henGioLuuRef.current) window.clearTimeout(henGioLuuRef.current);
    henGioLuuRef.current = window.setTimeout(() => {
      const khung = cuonRef.current;
      if (!khung) return;
      const rongNoiDung = Math.max(1, khung.clientWidth * thuPhongRef.current);
      try {
        localStorage.setItem(
          khoaLuuZoom,
          JSON.stringify({
            thuPhong: Math.round(thuPhongRef.current * 100) / 100,
            giayDauKhung: Math.round((khung.scrollLeft / rongNoiDung) * safeDur * 100) / 100,
          })
        );
      } catch {
        /* bỏ qua */
      }
    }, 400);
  }, [khoaLuuZoom, safeDur]);

  useEffect(() => {
    luuZoomTheoDuAn();
  }, [thuPhong, luuZoomTheoDuAn]);

  // Hút (snap) vào kim phát và mép các câu khác khi kéo. Giữ Alt để tắt.
  const hutTheoMoc = (giay: number, boQuaCueId: string, tat: boolean): number => {
    if (tat) return giay;
    const nguong = NGUONG_HUT_PX / Math.max(1, pxMoiGiay);
    let tot = giay;
    let khoangNhat = nguong;
    const thuMoc = (moc: number) => {
      const d = Math.abs(moc - giay);
      if (d < khoangNhat) {
        khoangNhat = d;
        tot = moc;
      }
    };
    thuMoc(currentTimeSec);
    thuMoc(0);
    for (const c of cues) {
      if (c.id === boQuaCueId) continue;
      thuMoc(c.startSec);
      thuMoc(c.endSec);
    }
    return tot;
  };

  const timeFromClientX = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const norm = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return norm * safeDur;
  };

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragCue) return;
    toaDoConTroRef.current = { x: e.clientX, alt: e.altKey };
    e.currentTarget.setPointerCapture(e.pointerId);
    setScrubbing(true);
    onSeek(timeFromClientX(e.clientX));
  };

  // Vị trí con trỏ gần nhất: dùng cho tự cuộn mép khi kéo
  const toaDoConTroRef = useRef({ x: 0, alt: false });

  const xuLyKeoCau = (clientX: number, altKey: boolean) => {
    if (!dragCue) return;
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    // Cộng thêm phần timeline đã cuộn kể từ lúc bắt đầu kéo (khi tự cuộn mép)
    const doCuon = (cuonRef.current?.scrollLeft ?? 0) - dragCue.originScroll;
    const deltaSec = ((clientX - dragCue.originX + doCuon) / rect.width) * safeDur;
    const dur = dragCue.origEnd - dragCue.origStart;

    const tatHut = altKey;
    if (dragCue.mode === 'move') {
      const batDauTho = dragCue.origStart + deltaSec;
      const batDauHut = hutTheoMoc(batDauTho, dragCue.cueId, tatHut);
      const ketThucHut = hutTheoMoc(batDauTho + dur, dragCue.cueId, tatHut) - dur;
      const batDauChon =
        Math.abs(batDauHut - batDauTho) <= Math.abs(ketThucHut - batDauTho) ? batDauHut : ketThucHut;
      const nextStart = Math.max(0, Math.min(safeDur - dur, batDauChon));
      onUpdateCueTiming(dragCue.cueId, nextStart, nextStart + dur);
    } else if (dragCue.mode === 'start') {
      const batDauHut = hutTheoMoc(dragCue.origStart + deltaSec, dragCue.cueId, tatHut);
      const nextStart = Math.max(0, Math.min(dragCue.origEnd - 0.2, batDauHut));
      onUpdateCueTiming(dragCue.cueId, nextStart, dragCue.origEnd);
    } else if (dragCue.mode === 'end') {
      const ketThucHut = hutTheoMoc(dragCue.origEnd + deltaSec, dragCue.cueId, tatHut);
      const nextEnd = Math.min(safeDur, Math.max(dragCue.origStart + 0.2, ketThucHut));
      onUpdateCueTiming(dragCue.cueId, dragCue.origStart, nextEnd);
    }
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    toaDoConTroRef.current = { x: e.clientX, alt: e.altKey };
    if (dragCue) {
      xuLyKeoCau(e.clientX, e.altKey);
      return;
    }
    if (scrubbing) {
      onSeek(timeFromClientX(e.clientX));
    }
  };

  // Tự cuộn khi kéo câu hoặc kéo kim sát mép khung đã zoom
  const xuLyKeoCauRef = useRef(xuLyKeoCau);
  xuLyKeoCauRef.current = xuLyKeoCau;
  const onSeekRef = useRef(onSeek);
  onSeekRef.current = onSeek;
  const dangKeo = scrubbing || !!dragCue;
  useEffect(() => {
    if (!dangKeo || thuPhong <= 1.0001) return;
    let idKhung = 0;
    const lap = () => {
      const khung = cuonRef.current;
      if (khung) {
        const hcn = khung.getBoundingClientRect();
        const x = toaDoConTroRef.current.x;
        const vung = 48;
        let toc = 0;
        if (x < hcn.left + vung) toc = -Math.min(1, (hcn.left + vung - x) / vung) * 18;
        else if (x > hcn.right - vung) toc = Math.min(1, (x - (hcn.right - vung)) / vung) * 18;
        if (toc !== 0) {
          const truoc = khung.scrollLeft;
          khung.scrollLeft = Math.max(0, truoc + toc);
          if (khung.scrollLeft !== truoc) {
            if (dragCue) xuLyKeoCauRef.current(x, toaDoConTroRef.current.alt);
            else onSeekRef.current(timeFromClientX(x));
          }
        }
      }
      idKhung = requestAnimationFrame(lap);
    };
    idKhung = requestAnimationFrame(lap);
    return () => cancelAnimationFrame(idKhung);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dangKeo, thuPhong, dragCue?.cueId]);

  const handleTrackPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (scrubbing) {
      e.currentTarget.releasePointerCapture(e.pointerId);
      setScrubbing(false);
    }
    if (dragCue) {
      setDragCue(null);
    }
  };

  // Vạch chia thước: chọn bước sao cho 2 vạch cách nhau tối thiểu ~70px
  const buocThuoc = CAC_BUOC_THUOC_KE.find((b) => b * pxMoiGiay >= 70) ?? 600;
  const ticks: number[] = [];
  for (let i = 0; i * buocThuoc <= safeDur && ticks.length < 800; i++) {
    ticks.push(Math.round(i * buocThuoc * 1000) / 1000);
  }

  const playheadPct = Math.max(0, Math.min(100, (currentTimeSec / safeDur) * 100));
  const cueAtPlayhead = cues.find((c) => currentTimeSec >= c.startSec && currentTimeSec <= c.endSec);
  const activeTargetCue = cueAtPlayhead || cues.find((c) => c.id === selectedCueId) || null;
  const activeTargetIdx = activeTargetCue ? cues.findIndex((c) => c.id === activeTargetCue.id) : -1;
  const canSplit = Boolean(activeTargetCue && activeTargetCue.endSec - activeTargetCue.startSec >= 0.35);
  const canMerge = Boolean(activeTargetIdx >= 0 && activeTargetIdx < cues.length - 1);

  const phongToiCauDangChon = () => {
    if (!activeTargetCue) return;
    const khung = cuonRef.current;
    if (!khung) return;
    const doDai = Math.max(0.3, activeTargetCue.endSec - activeTargetCue.startSec);
    datThuPhong(safeDur / (doDai * 1.6), {
      giay: (activeTargetCue.startSec + activeTargetCue.endSec) / 2,
      px: khung.clientWidth / 2,
    });
  };

  return (
    <footer
      className={`min-h-[136px] h-auto md:h-[var(--cao-timeline,10rem)] md:max-h-[50dvh] bg-[#111318] border-t border-white/8 px-2 md:px-4 py-1.5 md:py-2 flex flex-col shrink-0 select-none min-w-0 ${className}`}
    >
      {/* Unified Timeline Toolbar — wraps cleanly with compact icons & short labels so nothing is clipped */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 pb-1.5 text-[11px] min-w-0">
        <div className="flex flex-wrap items-center gap-1 min-w-0">
          {onAddCue && (
            <button
              type="button"
              onClick={onAddCue}
              title="Thêm câu phụ đề mới ở cuối (phím N)"
              aria-label="Thêm câu mới"
              className="px-1.5 sm:px-2 py-1 bg-[#171A21] hover:bg-[#222735] border border-white/10 rounded text-[#E2E5EC] flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
              <span className="hidden sm:inline">Thêm</span>
            </button>
          )}
          {onDuplicateCue && (
            <button
              type="button"
              disabled={!activeTargetCue}
              onClick={() => activeTargetCue && onDuplicateCue(activeTargetCue.id)}
              title="Nhân bản câu đang chọn"
              aria-label="Nhân bản câu"
              className="px-1.5 sm:px-2 py-1 bg-[#171A21] hover:bg-[#222735] disabled:opacity-35 border border-white/10 rounded text-[#E2E5EC] flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
            >
              <Copy className="w-3.5 h-3.5 text-[#CBD5E1] shrink-0" />
              <span className="hidden lg:inline">Bản sao</span>
            </button>
          )}
          {onSplitCue && (
            <button
              type="button"
              disabled={!canSplit}
              onClick={() => activeTargetCue && onSplitCue(activeTargetCue.id)}
              title="Tách câu tại vị trí kim phát (phím S)"
              aria-label="Tách câu"
              className="px-1.5 sm:px-2 py-1 bg-[#171A21] hover:bg-[#222735] disabled:opacity-35 border border-white/10 rounded text-[#E2E5EC] flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
            >
              <Scissors className="w-3.5 h-3.5 text-[#FF5A1F] shrink-0" />
              <span className="hidden sm:inline">Tách</span>
            </button>
          )}
          {onMergeNextCue && (
            <button
              type="button"
              disabled={!canMerge}
              onClick={() => activeTargetCue && onMergeNextCue(activeTargetCue.id)}
              title="Gộp câu đang chọn với câu kế tiếp (phím J)"
              aria-label="Gộp câu sau"
              className="px-1.5 sm:px-2 py-1 bg-[#171A21] hover:bg-[#222735] disabled:opacity-35 border border-white/10 rounded text-[#E2E5EC] flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
            >
              <Combine className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
              <span className="hidden lg:inline">Gộp</span>
            </button>
          )}

          {(onSyncCuesWithAudio || onShiftCuesOffset || onStretchCuesTempo) && cues.length > 0 && (
            <span className="hidden sm:inline-block w-px h-4 bg-white/10 mx-0.5 shrink-0" aria-hidden="true" />
          )}

          {onSyncCuesWithAudio && cues.length > 0 && (() => {
            const isAudioSynced = hasCustomVoiceAudio || timingMode !== 'auto_by_cues';
            return (
              <button
                type="button"
                onClick={onSyncCuesWithAudio}
                title={
                  isAudioSynced
                    ? 'Đồng bộ chữ theo Audio — lấy Audio làm chuẩn duy nhất để căn chỉnh word-timing'
                    : 'Chưa có Audio giọng nói — tạm ước lượng thời lượng từng câu theo độ dài chữ'
                }
                aria-label={isAudioSynced ? 'Đồng bộ chữ theo Audio' : 'Ước lượng nhịp từ chữ'}
                className={`px-1.5 sm:px-2 py-1 rounded border flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  justSyncedAudio
                    ? 'bg-[#34D399]/18 border-[#34D399]/60 text-[#6EE7B7]'
                    : isAudioSynced && audioSyncNeedsSync
                    ? 'bg-[#38BDF8]/18 hover:bg-[#38BDF8]/28 border-[#38BDF8]/60 text-[#E0F2FE]'
                    : 'bg-[#171A21] hover:bg-[#222735] border-white/10 text-[#E2E5EC]'
                }`}
              >
                {justSyncedAudio ? (
                  <Check className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                )}
                <span className="text-[10px] sm:text-[11px]">
                  {justSyncedAudio ? (
                    isAudioSynced ? 'Đã khớp' : 'Đã ước'
                  ) : isAudioSynced ? (
                    <>
                      <span className="md:hidden">Khớp</span>
                      <span className="hidden md:inline">Khớp Audio</span>
                    </>
                  ) : (
                    <>
                      <span className="md:hidden">Nhịp</span>
                      <span className="hidden md:inline">Ước nhịp</span>
                    </>
                  )}
                </span>
                {!justSyncedAudio && isAudioSynced && audioSyncNeedsSync && (
                  <span className="text-[10px] font-mono-tabular px-1 rounded bg-[#38BDF8]/25 text-[#BAE6FD]">
                    {Math.abs(audioSyncDeltaSec) >= 0.1
                      ? `${audioSyncDeltaSec > 0 ? '+' : ''}${audioSyncDeltaSec.toFixed(1)}s`
                      : '!'}
                  </span>
                )}
              </button>
            );
          })()}

          {onShiftCuesOffset && cues.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => onShiftCuesOffset(-0.2)}
                title="Dịch tinh toàn bộ phụ đề sớm hơn 0.2s (giữ nguyên độ dài khớp Audio)"
                className="px-1.5 py-1 bg-[#171A21] hover:bg-[#222735] border border-white/10 rounded text-[10px] font-mono-tabular text-[#CBD5E1] hover:text-white cursor-pointer whitespace-nowrap shrink-0"
              >
                -0.2s
              </button>
              <button
                type="button"
                onClick={() => onShiftCuesOffset(0.2)}
                title="Dịch tinh toàn bộ phụ đề trễ hơn 0.2s (giữ nguyên độ dài khớp Audio)"
                className="px-1.5 py-1 bg-[#171A21] hover:bg-[#222735] border border-white/10 rounded text-[10px] font-mono-tabular text-[#CBD5E1] hover:text-white cursor-pointer whitespace-nowrap shrink-0"
              >
                +0.2s
              </button>
            </>
          )}

          {!hasCustomVoiceAudio && onStretchCuesTempo && cues.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => onStretchCuesTempo(0.92)}
                title="Thu gọn nhịp chữ nhanh hơn 8% (chỉ áp dụng khi chưa có Audio riêng)"
                className="px-1.5 py-1 bg-[#171A21] hover:bg-[#222735] border border-white/10 rounded text-[10px] font-mono-tabular text-[#B6BDCB] hover:text-white cursor-pointer whitespace-nowrap shrink-0"
              >
                -8%
              </button>
              <button
                type="button"
                onClick={() => onStretchCuesTempo(1.08)}
                title="Kéo giãn nhịp chữ chậm lại +8% (chỉ áp dụng khi chưa có Audio riêng)"
                className="px-1.5 py-1 bg-[#171A21] hover:bg-[#38BDF8]/18 border border-[#38BDF8]/30 rounded text-[10px] font-mono-tabular text-[#BAE6FD] hover:text-white cursor-pointer whitespace-nowrap shrink-0"
              >
                +8%
              </button>
            </>
          )}

          {!hasCustomVoiceAudio && cues.length > 0 && (
            onQuickUploadAudio ? (
              <label
                title="Đang ước lượng thời gian theo chữ — bấm để tải file giọng nói Audio và khóa chuẩn đồng bộ"
                className="px-1.5 sm:px-2 py-0.5 rounded bg-amber-500/12 hover:bg-amber-500/20 border border-amber-400/35 text-[10px] text-amber-200 flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Music className="w-3 h-3 text-amber-300 shrink-0" />
                <span className="sm:hidden">Audio</span>
                <span className="hidden sm:inline xl:hidden">Chưa Audio · Tải</span>
                <span className="hidden xl:inline">Ước lượng theo chữ · Tải Audio</span>
                <input
                  type="file"
                  accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) onQuickUploadAudio(file);
                    e.target.value = '';
                  }}
                />
              </label>
            ) : (
              <span
                title="Đang ước lượng thời gian theo chữ — tải Audio để khóa chuẩn"
                className="px-1.5 sm:px-2 py-0.5 rounded bg-amber-500/12 border border-amber-400/30 text-[10px] text-amber-200 flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Music className="w-3 h-3 text-amber-300 shrink-0" />
                <span>Chưa Audio</span>
              </span>
            )
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0 ml-auto">
          <button
            type="button"
            onClick={() => datThuPhong(thuPhong / BUOC_THU_PHONG)}
            disabled={thuPhong <= 1.0001}
            title="Thu nhỏ timeline (phím -)"
            aria-label="Thu nhỏ timeline"
            className="p-1 pointer-coarse:p-1.5 bg-[#171A21] hover:bg-[#222735] disabled:opacity-35 border border-white/10 rounded text-[#E2E5EC] cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={0}
            max={1000}
            value={Math.round(
              (Math.log(thuPhong) / Math.max(0.0001, Math.log(thuPhongToiDa))) * 1000
            )}
            onChange={(e) =>
              datThuPhong(Math.exp((Number(e.target.value) / 1000) * Math.log(thuPhongToiDa)))
            }
            aria-label="Mức zoom timeline"
            className="w-12 sm:w-16 accent-[#FF5A1F] cursor-pointer"
          />
          <button
            type="button"
            onClick={() => datThuPhong(thuPhong * BUOC_THU_PHONG)}
            disabled={thuPhong >= thuPhongToiDa - 0.0001}
            title="Phóng to timeline (phím +)"
            aria-label="Phóng to timeline"
            className="p-1 pointer-coarse:p-1.5 bg-[#171A21] hover:bg-[#222735] disabled:opacity-35 border border-white/10 rounded text-[#E2E5EC] cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={phongToiCauDangChon}
            disabled={!activeTargetCue}
            title="Phóng vào câu đang chọn"
            aria-label="Phóng vào câu đang chọn"
            className="p-1 pointer-coarse:p-1.5 bg-[#171A21] hover:bg-[#222735] disabled:opacity-35 border border-white/10 rounded text-[#E2E5EC] cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            <Crosshair className="w-3.5 h-3.5 text-[#FF5A1F]" />
          </button>
          <button
            type="button"
            onClick={() => datThuPhong(1)}
            title="Vừa khung hình (Fit · phím 0)"
            aria-label="Vừa khung hình"
            className="px-1.5 py-1 pointer-coarse:py-1.5 bg-[#171A21] hover:bg-[#222735] border border-white/10 rounded text-[10px] font-medium text-[#E2E5EC] flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
          >
            <Maximize2 className="w-3 h-3 text-[#38BDF8] shrink-0" />
            <span className="hidden lg:inline">Fit</span>
            <span className="font-mono-tabular text-[#9BA3B4]">
              ×{thuPhong < 10 ? thuPhong.toFixed(1) : Math.round(thuPhong)}
            </span>
          </button>
        </div>
      </div>

      <div
        ref={cuonRef}
        onScroll={luuZoomTheoDuAn}
        className="flex-1 min-h-[72px] overflow-x-auto overflow-y-hidden [scrollbar-width:thin]"
      >
      <div
        ref={trackRef}
        style={{ width: `${thuPhong * 100}%` }}
        onPointerDown={handleTrackPointerDown}
        onPointerMove={handleTrackPointerMove}
        onPointerUp={handleTrackPointerUp}
        onPointerCancel={handleTrackPointerUp}
        className="relative h-full flex flex-col justify-between cursor-pointer touch-none"
      >
        {/* Time Ruler */}
        <div className="h-5 relative border-b border-white/8 text-[10px] font-mono-tabular text-[#8B93A3]">
          {ticks.map((t) => (
            <div
              key={t}
              style={{ left: `${(t / safeDur) * 100}%` }}
              className="absolute top-0 flex flex-col items-start -translate-x-0.5 pointer-events-none"
            >
              <span className="leading-none">{formatTimecodeShort(t)}</span>
              <span className="w-px h-1.5 bg-white/15 mt-0.5" />
            </div>
          ))}
        </div>

        {/* Subtitle Cue Blocks Track */}
        <div className="h-10 relative my-1 bg-[#16181F] rounded border border-white/6 overflow-hidden">
          {cues.map((cue, idx) => {
            const leftPct = (cue.startSec / safeDur) * 100;
            const widthPct = Math.max(0.8, ((cue.endSec - cue.startSec) / safeDur) * 100);
            const isSelected = cue.id === selectedCueId;
            return (
              <div
                key={cue.id}
                style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onSelectCue(cue.id);
                  trackRef.current?.setPointerCapture(e.pointerId);
                  setDragCue({
                    cueId: cue.id,
                    mode: 'move',
                    originX: e.clientX,
                    originScroll: cuonRef.current?.scrollLeft ?? 0,
                    origStart: cue.startSec,
                    origEnd: cue.endSec,
                  });
                }}
                className={`absolute top-1 bottom-1 rounded text-[11px] px-2 flex items-center overflow-hidden transition-colors cursor-grab active:cursor-grabbing ${
                  isSelected
                    ? 'bg-[#FF5A1F]/25 border border-[#FF5A1F] text-white z-10'
                    : 'bg-[#232733] border border-white/12 text-[#D5D9E2] hover:bg-[#2B303E]'
                }`}
              >
                {/* Left trim handle */}
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onSelectCue(cue.id);
                    trackRef.current?.setPointerCapture(e.pointerId);
                    setDragCue({
                      cueId: cue.id,
                      mode: 'start',
                      originX: e.clientX,
                    originScroll: cuonRef.current?.scrollLeft ?? 0,
                      origStart: cue.startSec,
                      origEnd: cue.endSec,
                    });
                  }}
                  className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-[#FF5A1F]"
                />
                <span className="truncate pointer-events-none">
                  <span className="font-mono-tabular text-[10px] opacity-60 mr-1">
                    {idx + 1}.
                  </span>
                  {cue.text.replace(/\n/g, ' / ')}
                </span>
                {/* Right trim handle */}
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onSelectCue(cue.id);
                    trackRef.current?.setPointerCapture(e.pointerId);
                    setDragCue({
                      cueId: cue.id,
                      mode: 'end',
                      originX: e.clientX,
                    originScroll: cuonRef.current?.scrollLeft ?? 0,
                      origStart: cue.startSec,
                      origEnd: cue.endSec,
                    });
                  }}
                  className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-[#FF5A1F]"
                />
              </div>
            );
          })}
        </div>

        {/* Audio Waveform Track */}
        <div
          ref={waveBoxRef}
          className="flex-1 min-h-[32px] relative bg-[#0E1015] rounded border border-white/6 overflow-hidden"
        >
          <canvas ref={canvasXamRef} className="absolute inset-0 w-full h-full block" />
          <canvas
            ref={canvasCamRef}
            style={{ clipPath: `inset(0 ${100 - playheadPct}% 0 0)` }}
            className="absolute inset-0 w-full h-full block pointer-events-none"
          />
        </div>

        {/* Playhead Scrubber */}
        <div
          style={{ left: `${playheadPct}%` }}
          className="absolute top-0 bottom-0 w-px bg-[#FF5A1F] pointer-events-none z-20"
        >
          <div className="w-2.5 h-2.5 bg-[#FF5A1F] -translate-x-[4.5px] rounded-xs rotate-45 -mt-0.5" />
        </div>
      </div>
      </div>
    </footer>
  );
};
