import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useThoiGianMuot } from '../utils/khoThoiGian';
import { Check, Combine, Crosshair, RefreshCw, Scissors, ZoomIn, ZoomOut } from 'lucide-react';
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
  onSplitCue?: (cueId: string) => void;
  onMergeNextCue?: (cueId: string) => void;
  onSyncCuesWithAudio?: () => void;
  audioSyncNeedsSync?: boolean;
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
  onSplitCue,
  onMergeNextCue,
  onSyncCuesWithAudio,
  audioSyncNeedsSync = false,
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
      className={`h-48 lg:h-[var(--cao-timeline,10rem)] lg:max-h-[55dvh] bg-[#111318] lg:border-t border-white/8 px-3 lg:px-4 py-2 flex flex-col shrink-0 select-none ${className}`}
    >
      {/* Compact Timeline Quick-Action Bar */}
      {(onSplitCue || onMergeNextCue || onSyncCuesWithAudio) && (
        <div className="flex items-center justify-between gap-2 pb-1.5 text-[11px]">
          <div className="flex items-center gap-1.5 flex-wrap">
            {onSplitCue && (
              <button
                type="button"
                disabled={!canSplit}
                onClick={() => activeTargetCue && onSplitCue(activeTargetCue.id)}
                title="Tách câu tại vị trí kim phát (hoặc chia đôi câu đang chọn)"
                className="px-2 py-1 bg-[#171A21] hover:bg-[#222735] disabled:opacity-35 border border-white/10 rounded text-[#E2E5EC] flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed transition-colors"
              >
                <Scissors className="w-3 h-3 text-[#FF5A1F]" />
                <span>Tách câu</span>
              </button>
            )}
            {onMergeNextCue && (
              <button
                type="button"
                disabled={!canMerge}
                onClick={() => activeTargetCue && onMergeNextCue(activeTargetCue.id)}
                title="Gộp câu đang chọn với câu ngay sau nó"
                className="px-2 py-1 bg-[#171A21] hover:bg-[#222735] disabled:opacity-35 border border-white/10 rounded text-[#E2E5EC] flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed transition-colors"
              >
                <Combine className="w-3 h-3 text-[#38BDF8]" />
                <span>Gộp câu sau</span>
              </button>
            )}
            {onSyncCuesWithAudio && cues.length > 0 && (() => {
              const isAudioSynced = hasCustomVoiceAudio || timingMode !== 'auto_by_cues';
              return (
                <button
                  type="button"
                  onClick={onSyncCuesWithAudio}
                  title={
                    isAudioSynced
                      ? 'Luôn lấy Audio làm chuẩn để căn chữ và word-timing khớp theo giọng đọc'
                      : 'Chưa có Audio giọng nói — tạm ước lượng thời lượng từng câu theo độ dài chữ'
                  }
                  className={`px-2 py-1 rounded border flex items-center gap-1 cursor-pointer transition-colors ${
                    justSyncedAudio
                      ? 'bg-[#34D399]/18 border-[#34D399]/60 text-[#6EE7B7]'
                      : isAudioSynced && audioSyncNeedsSync
                      ? 'bg-[#38BDF8]/18 hover:bg-[#38BDF8]/28 border-[#38BDF8]/60 text-[#E0F2FE]'
                      : 'bg-[#171A21] hover:bg-[#222735] border-white/10 text-[#E2E5EC]'
                  }`}
                >
                  {justSyncedAudio ? (
                    <Check className="w-3 h-3 text-[#34D399]" />
                  ) : (
                    <RefreshCw className="w-3 h-3 text-[#38BDF8]" />
                  )}
                  <span>
                    {justSyncedAudio
                      ? isAudioSynced
                        ? 'Đã cân chữ khớp Audio'
                        : 'Đã ước lượng nhịp chữ'
                      : isAudioSynced
                      ? 'Đồng bộ chữ theo Audio'
                      : 'Ước lượng nhịp từ chữ'}
                  </span>
                </button>
              );
            })()}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <span className="text-[10px] text-[#7C8496] hidden xl:inline mr-1">
              Ctrl + lăn chuột / phím + − 0 để zoom · giữ Alt để tắt hút mốc
            </span>
            <button
              type="button"
              onClick={() => datThuPhong(thuPhong / BUOC_THU_PHONG)}
              disabled={thuPhong <= 1.0001}
              title="Thu nhỏ timeline (phím -)"
              className="p-1 pointer-coarse:p-2 bg-[#171A21] hover:bg-[#222735] disabled:opacity-35 border border-white/10 rounded text-[#E2E5EC] cursor-pointer disabled:cursor-not-allowed transition-colors"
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
              className="w-16 sm:w-24 accent-[#FF5A1F] cursor-pointer"
            />
            <button
              type="button"
              onClick={() => datThuPhong(thuPhong * BUOC_THU_PHONG)}
              disabled={thuPhong >= thuPhongToiDa - 0.0001}
              title="Phóng to timeline (phím +)"
              className="p-1 pointer-coarse:p-2 bg-[#171A21] hover:bg-[#222735] disabled:opacity-35 border border-white/10 rounded text-[#E2E5EC] cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={phongToiCauDangChon}
              disabled={!activeTargetCue}
              title="Phóng vào câu đang chọn"
              className="p-1 pointer-coarse:p-2 bg-[#171A21] hover:bg-[#222735] disabled:opacity-35 border border-white/10 rounded text-[#E2E5EC] cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <Crosshair className="w-3.5 h-3.5 text-[#FF5A1F]" />
            </button>
            <button
              type="button"
              onClick={() => datThuPhong(1)}
              title="Vừa khung (phím 0)"
              className="px-1.5 py-1 pointer-coarse:py-2 bg-[#171A21] hover:bg-[#222735] border border-white/10 rounded text-[10px] font-mono-tabular text-[#E2E5EC] cursor-pointer transition-colors min-w-[40px]"
            >
              ×{thuPhong < 10 ? thuPhong.toFixed(1) : Math.round(thuPhong)}
            </button>
          </div>
        </div>
      )}

      <div
        ref={cuonRef}
        onScroll={luuZoomTheoDuAn}
        className="flex-1 min-h-0 overflow-x-auto overflow-y-hidden [scrollbar-width:thin]"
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
