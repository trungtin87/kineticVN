import React from 'react';
import {
  CloudDownload,
  Download,
  Keyboard,
  Palette,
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
  activeTab,
  onTabChange,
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
  onOpenTemplates,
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
    <header className="h-[calc(3rem+env(safe-area-inset-top))] pt-[env(safe-area-inset-top)] md:h-14 md:pt-0 px-2.5 md:px-4 bg-[#111318] border-b border-white/8 flex items-center justify-between gap-2 md:gap-4 shrink-0 min-w-0">
      {/* Zone 1: Brand + Project Menu (Offline Library, Blank Project, Save Template) */}
      <div className="flex items-center gap-2 min-w-0 shrink-0">
        <div className="flex items-center gap-2 shrink-0">
          <img
            src={`${import.meta.env.BASE_URL}assets/aistudio/file_00000000bf188211bf463903466f8fc8_93b63c53.png`}
            alt="Logo Hoạt Tự"
            className="w-7 h-7 lg:w-8 lg:h-8 rounded-full object-cover border border-white/15 bg-black shrink-0"
          />
          <span className="font-display text-sm lg:text-base font-bold tracking-tight text-[#F4F5F7] whitespace-nowrap shrink-0 hidden sm:inline">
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

      {/* Zone 2: Clean Desktop Workspace Navigation */}
      <nav className="hidden lg:flex items-center gap-4 xl:gap-5 min-w-0" aria-label="Studio workspace sections">
        <button
          type="button"
          onClick={() => onTabChange('subtitles')}
          className={`text-sm font-medium whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
            isPanelOpen && activeTab === 'subtitles'
              ? 'text-[#F4F5F7] border-[#FF5A1F]'
              : 'text-[#8E95A5] border-transparent hover:text-[#F4F5F7]'
          }`}
        >
          Lời phụ đề
        </button>
        <button
          type="button"
          onClick={() => onTabChange('cue')}
          className={`text-sm font-medium whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
            isPanelOpen && activeTab === 'cue'
              ? 'text-[#F4F5F7] border-[#FF5A1F]'
              : 'text-[#8E95A5] border-transparent hover:text-[#F4F5F7]'
          }`}
        >
          Câu &amp; Từ
        </button>
        <button
          type="button"
          onClick={() => onTabChange('typography')}
          className={`text-sm font-medium whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
            isPanelOpen && activeTab === 'typography'
              ? 'text-[#F4F5F7] border-[#FF5A1F]'
              : 'text-[#8E95A5] border-transparent hover:text-[#F4F5F7]'
          }`}
        >
          Font &amp; Motion
        </button>
        <button
          type="button"
          onClick={() => onTabChange('background')}
          className={`text-sm font-medium whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
            isPanelOpen && activeTab === 'background'
              ? 'text-[#F4F5F7] border-[#FF5A1F]'
              : 'text-[#8E95A5] border-transparent hover:text-[#F4F5F7]'
          }`}
        >
          Nền động
        </button>
        {onOpenTemplates && (
          <button
            type="button"
            onClick={onOpenTemplates}
            className="text-sm font-medium text-[#FF7A48] hover:text-[#FF9670] whitespace-nowrap shrink-0 py-1 border-b-2 border-transparent transition-colors cursor-pointer flex items-center gap-1.5"
          >
            <Palette className="w-3.5 h-3.5" />
            <span>Mẫu Style</span>
          </button>
        )}
      </nav>

      {/* Zone 3: Undo/Redo, Ratio, Utilities & Export CTA with spec summary */}
      <div className="flex items-center gap-1.5 lg:gap-2 shrink-0">
        {(onUndo || onRedo) && (
          <div className="flex items-center bg-[#181B23] border border-white/10 rounded-md p-0.5">
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              title="Hoàn tác (Ctrl+Z / Cmd+Z)"
              aria-label="Hoàn tác"
              className="p-1.5 text-[#9BA3B4] hover:text-white disabled:opacity-30 rounded transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={onRedo}
              title="Làm lại (Ctrl+Y / Ctrl+Shift+Z)"
              aria-label="Làm lại"
              className="p-1.5 text-[#9BA3B4] hover:text-white disabled:opacity-30 rounded transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <select
          value={aspectRatio}
          onChange={(e) => onAspectRatioChange(e.target.value as AspectRatioId)}
          aria-label="Tỉ lệ khung hình"
          className="bg-[#181B23] text-xs font-medium text-[#E2E5EC] border border-white/10 rounded-md px-2 py-1.5 lg:py-2 focus:outline-none focus:border-[#FF5A1F] cursor-pointer whitespace-nowrap shrink-0"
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
            className={`hidden sm:flex p-2 min-w-[34px] min-h-[34px] items-center justify-center rounded-md border transition-colors cursor-pointer shrink-0 ${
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
            className="hidden sm:flex p-2 text-[#CBD5E1] hover:text-white hover:bg-white/6 rounded-md transition-colors cursor-pointer shrink-0"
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
            className="hidden md:flex p-2 text-[#8E95A5] hover:text-[#F4F5F7] hover:bg-white/5 rounded-md transition-colors cursor-pointer shrink-0"
          >
            <Keyboard className="w-4 h-4" />
          </button>
        )}

        {onOpenTemplates && (
          <button
            type="button"
            onClick={onOpenTemplates}
            title="Mẫu Style 1-Click & Gợi ý tự động"
            aria-label="Mẫu Style"
            className="lg:hidden p-2 text-[#FF7A48] hover:text-white hover:bg-white/5 rounded-md transition-colors cursor-pointer shrink-0"
          >
            <Palette className="w-4 h-4" />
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
            className={`hidden md:flex p-2 min-w-[34px] min-h-[34px] items-center justify-center rounded-md border transition-colors cursor-pointer shrink-0 ${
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
          className="px-3 lg:px-3.5 py-1.5 min-h-[36px] bg-[#FF5A1F] hover:bg-[#E84D14] text-white rounded-md flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span className="flex flex-col items-start leading-none">
            <span className="text-xs font-semibold">Xuất Video</span>
            <span className="hidden xl:block text-[9px] text-white/80 font-mono-tabular mt-0.5">
              {exportSummary}
            </span>
          </span>
        </button>
      </div>
    </header>
  );
};
