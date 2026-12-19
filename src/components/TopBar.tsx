import React from 'react';
import {
  CloudDownload,
  Download,
  Keyboard,
  PanelRightClose,
  PanelRightOpen,
  Redo2,
  Settings2,
  Undo2,
  WifiOff,
} from 'lucide-react';
import { AspectRatioId, ASPECT_RATIOS } from '../types/studio';
import { SavedProjectRecord } from '../utils/projectStorage';
import { ProjectMenu } from './ProjectMenu';
import { PWAInstallButton } from './PWAInstallButton';

export type InspectorTab = 'subtitles' | 'cue' | 'typography' | 'background';

interface TopBarProps {
  projectName: string;
  activeProjectId?: string | null;
  savedProjects?: SavedProjectRecord[];
  cuesCount?: number;
  hasCustomVoiceAudio?: boolean;
  exportFps?: number;
  onProjectNameChange: (name: string) => void;
  onNewBlankProject?: () => void;
  onSaveProject?: () => void;
  onOpenProject?: (record: SavedProjectRecord) => void;
  onRenameProject?: (id: string, newName: string) => void;
  onDeleteProject?: (id: string) => void;
  onSaveAsTemplate?: (name: string, desc: string, applyForNew: boolean) => void;
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  isPanelOpen?: boolean;
  onTogglePanel?: () => void;
  aspectRatio: AspectRatioId;
  onAspectRatioChange: (ratio: AspectRatioId) => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  autosaveStatus?: 'idle' | 'saving' | 'saved';
  onExportProjectJson?: () => void;
  onImportProjectJson?: (file: File) => void;
  onOpenImport: () => void;
  onOpenTemplates?: () => void;
  onResetDemo: () => void;
  onOpenExport: () => void;
  onOpenShortcuts?: () => void;
  onOpenOfflineMode?: () => void;
  onOpenProjectSettings?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  projectName,
  activeProjectId = null,
  savedProjects = [],
  cuesCount = 0,
  hasCustomVoiceAudio = false,
  exportFps = 30,
  onProjectNameChange,
  onNewBlankProject,
  onSaveProject,
  onOpenProject,
  onRenameProject,
  onDeleteProject,
  onSaveAsTemplate,
  isPanelOpen = true,
  onTogglePanel,
  aspectRatio,
  onAspectRatioChange,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  autosaveStatus = 'idle',
  onExportProjectJson,
  onImportProjectJson,
  onOpenImport,
  onResetDemo,
  onOpenExport,
  onOpenShortcuts,
  onOpenOfflineMode,
  onOpenProjectSettings,
}) => {
  const [isOnline, setIsOnline] = React.useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  React.useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const spec = ASPECT_RATIOS[aspectRatio];
  const exportSummary = `${spec.width}×${spec.height} · ${exportFps}fps`;

  return (
    <header className="min-h-[calc(3rem+env(safe-area-inset-top))] pt-[env(safe-area-inset-top)] md:min-h-[3.25rem] md:pt-0 py-1.5 px-2 md:px-3.5 bg-[#111318] border-b border-white/8 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 shrink-0 min-w-0">
      {/* Zone 1: Brand + Project Menu */}
      <div className="flex items-center gap-1.5 min-w-0 shrink">
        <div className="flex items-center gap-1.5 shrink-0" title="Hoạt Tự">
          <img
            src={`${import.meta.env.BASE_URL}assets/aistudio/file_00000000bf188211bf463903466f8fc8_93b63c53.png`}
            alt="Logo Hoạt Tự"
            className="w-7 h-7 rounded-full object-cover border border-white/15 bg-black shrink-0"
          />
          <span className="font-display text-sm font-bold tracking-tight text-[#F4F5F7] whitespace-nowrap shrink-0 hidden sm:inline">
            Hoạt Tự
          </span>
        </div>

        <ProjectMenu
          projectName={projectName}
          activeProjectId={activeProjectId}
          autosaveStatus={autosaveStatus}
          savedProjects={savedProjects}
          cuesCount={cuesCount}
          hasCustomVoiceAudio={hasCustomVoiceAudio}
          onProjectNameChange={onProjectNameChange}
          onNewBlankProject={onNewBlankProject || onResetDemo}
          onSaveProject={onSaveProject || (() => {})}
          onOpenProject={onOpenProject || (() => {})}
          onRenameProject={onRenameProject || (() => {})}
          onDeleteProject={onDeleteProject || (() => {})}
          onSaveAsTemplate={onSaveAsTemplate || (() => {})}
          onOpenImport={onOpenImport}
          onOpenProjectSettings={onOpenProjectSettings || (() => {})}
          onExportProjectJson={onExportProjectJson || (() => {})}
          onImportProjectJson={onImportProjectJson || (() => {})}
          onResetDemo={onResetDemo}
        />
      </div>

      {/* Zone 2: Undo/Redo, Ratio, Compact Icon Utilities & Export CTA */}
      <div className="flex flex-wrap items-center justify-end gap-1 lg:gap-1.5 shrink-0 max-w-full">
        {(onUndo || onRedo) && (
          <div className="flex items-center bg-[#181B23] border border-white/10 rounded-md p-0.5 shrink-0">
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              title="Hoàn tác (Ctrl+Z / Cmd+Z)"
              aria-label="Hoàn tác"
              className="p-1 text-[#9BA3B4] hover:text-white disabled:opacity-30 rounded transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={onRedo}
              title="Làm lại (Ctrl+Y / Ctrl+Shift+Z)"
              aria-label="Làm lại"
              className="p-1 text-[#9BA3B4] hover:text-white disabled:opacity-30 rounded transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <select
          value={aspectRatio}
          onChange={(e) => onAspectRatioChange(e.target.value as AspectRatioId)}
          aria-label="Tỉ lệ khung hình"
          className="bg-[#181B23] text-[11px] lg:text-xs font-medium text-[#E2E5EC] border border-white/10 rounded-md px-1.5 py-1 focus:outline-none focus:border-[#FF5A1F] cursor-pointer whitespace-nowrap shrink-0"
        >
          {(Object.keys(ASPECT_RATIOS) as AspectRatioId[]).map((key) => (
            <option key={key} value={key}>
              {key}
            </option>
          ))}
        </select>

        {onOpenOfflineMode && (
          <button
            type="button"
            onClick={onOpenOfflineMode}
            title={
              isOnline
                ? 'Chế độ ngoại tuyến — Tải sẵn font & bộ xuất dự phòng'
                : 'Đang ngoại tuyến — Xem trạng thái lưu trên máy'
            }
            aria-label="Chế độ ngoại tuyến"
            className={`hidden sm:flex p-1.5 min-w-[30px] min-h-[30px] items-center justify-center rounded-md border transition-colors cursor-pointer shrink-0 ${
              isOnline
                ? 'border-transparent text-[#8E95A5] hover:text-[#F4F5F7] hover:bg-white/5'
                : 'border-amber-400/40 bg-amber-500/20 text-amber-300 hover:bg-amber-500/30'
            }`}
          >
            {isOnline ? (
              <CloudDownload className="w-4 h-4" />
            ) : (
              <WifiOff className="w-4 h-4" />
            )}
          </button>
        )}

        <PWAInstallButton />

        {onOpenProjectSettings && (
          <button
            type="button"
            onClick={onOpenProjectSettings}
            title="Cài đặt Dự án & Thời lượng Video"
            aria-label="Cài đặt Dự án"
            className="hidden sm:flex p-1.5 min-w-[30px] min-h-[30px] items-center justify-center text-[#CBD5E1] hover:text-white hover:bg-white/6 rounded-md transition-colors cursor-pointer shrink-0"
          >
            <Settings2 className="w-4 h-4 text-[#34D399]" />
          </button>
        )}

        {onOpenShortcuts && (
          <button
            type="button"
            onClick={onOpenShortcuts}
            title="Hệ thống phím tắt (?)"
            aria-label="Phím tắt hệ thống"
            className="hidden md:flex p-1.5 min-w-[30px] min-h-[30px] items-center justify-center text-[#8E95A5] hover:text-[#F4F5F7] hover:bg-white/5 rounded-md transition-colors cursor-pointer shrink-0"
          >
            <Keyboard className="w-4 h-4" />
          </button>
        )}

        {onTogglePanel && (
          <button
            type="button"
            onClick={onTogglePanel}
            title={
              isPanelOpen
                ? 'Thu gọn panel bên phải (Ctrl+B / P)'
                : 'Mở panel bên phải (Ctrl+B / P)'
            }
            aria-label={isPanelOpen ? 'Thu gọn panel bên phải' : 'Mở panel bên phải'}
            aria-pressed={isPanelOpen}
            className={`hidden md:flex p-1.5 min-w-[30px] min-h-[30px] items-center justify-center rounded-md border transition-colors cursor-pointer shrink-0 ${
              isPanelOpen
                ? 'border-white/10 bg-[#181B23] text-[#F4F5F7] hover:bg-[#222733]'
                : 'border-transparent text-[#8E95A5] hover:text-[#F4F5F7] hover:bg-white/5'
            }`}
          >
            {isPanelOpen ? (
              <PanelRightClose className="w-4 h-4" />
            ) : (
              <PanelRightOpen className="w-4 h-4" />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={onOpenExport}
          title={`Xuất Video (${exportSummary} · MP4 / ProRes 4444 Alpha)`}
          aria-label="Xuất Video"
          className="px-2 sm:px-2.5 lg:px-3 py-1 min-h-[30px] lg:min-h-[32px] bg-[#FF5A1F] hover:bg-[#E84D14] text-white rounded-md flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span className="flex flex-col items-start leading-none">
            <span className="text-[11px] lg:text-xs font-semibold">
              <span className="sm:hidden">Xuất</span>
              <span className="hidden sm:inline">Xuất Video</span>
            </span>
            <span className="hidden 2xl:block text-[9px] text-white/80 font-mono-tabular mt-0.5">
              {exportSummary}
            </span>
          </span>
        </button>
      </div>
    </header>
  );
};
