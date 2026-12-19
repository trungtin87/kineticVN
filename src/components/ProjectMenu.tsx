import React, { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  ChevronDown,
  FilePlus2,
  FolderOpen,
  FolderUp,
  Pencil,
  RotateCcw,
  Save,
  Settings2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { SavedProjectRecord } from '../utils/projectStorage';
import { formatTimecodeShort } from '../utils/srtParser';

interface ProjectMenuProps {
  projectName: string;
  activeProjectId: string | null;
  autosaveStatus: 'idle' | 'saving' | 'saved';
  savedProjects: SavedProjectRecord[];
  cuesCount: number;
  hasCustomVoiceAudio: boolean;
  onProjectNameChange: (name: string) => void;
  onNewBlankProject: () => void;
  onSaveProject: () => void;
  onOpenProject: (record: SavedProjectRecord) => void;
  onRenameProject: (id: string, newName: string) => void;
  onDeleteProject: (id: string) => void;
  onSaveAsTemplate: (name: string, desc: string, applyForNew: boolean) => void;
  onOpenImport: () => void;
  onOpenProjectSettings: () => void;
  onExportProjectJson: () => void;
  onImportProjectJson: (file: File) => void;
  onResetDemo: () => void;
}

function formatSavedTime(ts: number): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return '';
  }
}

export const ProjectMenu: React.FC<ProjectMenuProps> = ({
  projectName,
  activeProjectId,
  autosaveStatus,
  savedProjects,
  cuesCount,
  hasCustomVoiceAudio,
  onProjectNameChange,
  onNewBlankProject,
  onSaveProject,
  onOpenProject,
  onRenameProject,
  onDeleteProject,
  onSaveAsTemplate,
  onOpenImport,
  onOpenProjectSettings,
  onExportProjectJson,
  onImportProjectJson,
  onResetDemo,
}) => {
  const [open, setOpen] = useState(false);
  const [showSaveTplForm, setShowSaveTplForm] = useState(false);
  const [tplName, setTplName] = useState('');
  const [tplDesc, setTplDesc] = useState('');
  const [applyForNew, setApplyForNew] = useState(true);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState<'project' | 'template' | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      setShowSaveTplForm(false);
      setRenamingId(null);
      setConfirmDeleteId(null);
      return;
    }
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const flashSaved = (kind: 'project' | 'template') => {
    setSavedToast(kind);
    window.setTimeout(() => setSavedToast(null), 1800);
  };

  return (
    <div ref={menuRef} className="relative min-w-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Quản lý Dự án & Mẫu ngoại tuyến"
        className={`flex items-center gap-1.5 px-2 py-1 rounded-md border transition-colors cursor-pointer max-w-[165px] sm:max-w-[210px] ${
          open
            ? 'bg-[#1D222D] border-[#FF5A1F]/60 text-white'
            : 'bg-[#171A21] border-white/10 hover:border-white/25 text-[#E2E5EC]'
        }`}
      >
        <FolderOpen className="w-3.5 h-3.5 text-[#FF7A48] shrink-0" />
        <span className="text-xs font-medium truncate">
          {projectName || 'Dự án mới'}
        </span>
        {autosaveStatus === 'saved' && (
          <Check
            aria-label="Đã tự động lưu"
            className="w-3 h-3 text-[#34D399] shrink-0 hidden sm:inline"
          />
        )}
        <ChevronDown
          className={`w-3.5 h-3.5 text-[#8E95A5] shrink-0 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="menu"
          className="fixed sm:absolute left-3 right-3 sm:left-0 sm:right-auto top-14 sm:top-[calc(100%+8px)] z-50 sm:w-[340px] max-h-[82dvh] bg-[#14171F] border border-white/14 rounded-xl shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Current project inline name & autosave status */}
          <div className="p-3 bg-[#101218] border-b border-white/8 space-y-2 shrink-0">
            <div className="flex items-center justify-between text-[10.5px] text-[#8E95A5]">
              <span className="font-semibold uppercase tracking-wide text-[#CBD5E1]">
                Dự án hiện tại
              </span>
              <span className="flex items-center gap-1">
                {autosaveStatus === 'saving' ? (
                  <span className="text-[#38BDF8]">Đang tự lưu...</span>
                ) : autosaveStatus === 'saved' ? (
                  <>
                    <Check className="w-3 h-3 text-[#34D399]" />
                    <span className="text-[#6EE7B7]">Đã tự lưu offline</span>
                  </>
                ) : (
                  <span>Chế độ offline</span>
                )}
              </span>
            </div>
            <input
              type="text"
              value={projectName}
              onChange={(e) => onProjectNameChange(e.target.value)}
              placeholder="Đặt tên dự án..."
              aria-label="Tên dự án hiện tại"
              className="w-full bg-[#171A21] border border-white/10 focus:border-[#FF5A1F] rounded-md px-2.5 py-1.5 text-xs text-white focus:outline-none"
            />
            <div className="text-[10.5px] text-[#7C8496] flex items-center justify-between">
              <span>{cuesCount} câu phụ đề</span>
              <span>{hasCustomVoiceAudio ? 'Có Audio riêng' : 'Chưa có Audio riêng'}</span>
            </div>
          </div>

          <div className="overflow-y-auto flex-1 min-h-0 divide-y divide-white/6">
            {/* Primary project actions */}
            <div className="p-2 space-y-1">
              <button
                type="button"
                onClick={() => {
                  onNewBlankProject();
                  setOpen(false);
                }}
                className="w-full px-2.5 py-2 rounded-md hover:bg-[#1E2330] text-left text-xs text-[#F4F5F7] flex items-center gap-2 cursor-pointer transition-colors"
              >
                <FilePlus2 className="w-4 h-4 text-[#34D399] shrink-0" />
                <div className="min-w-0">
                  <div className="font-semibold">Tạo dự án trống</div>
                  <div className="text-[10.5px] text-[#8E95A5]">
                    Xóa sạch câu &amp; audio mẫu, sẵn sàng nhập SRT/TTS
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  onSaveProject();
                  flashSaved('project');
                }}
                className="w-full px-2.5 py-2 rounded-md hover:bg-[#1E2330] text-left text-xs text-[#F4F5F7] flex items-center justify-between gap-2 cursor-pointer transition-colors"
              >
                <span className="flex items-center gap-2">
                  {savedToast === 'project' ? (
                    <Check className="w-4 h-4 text-[#34D399] shrink-0" />
                  ) : (
                    <Save className="w-4 h-4 text-[#38BDF8] shrink-0" />
                  )}
                  <span className="font-medium">
                    {savedToast === 'project'
                      ? 'Đã lưu vào kho offline'
                      : 'Lưu vào danh sách Dự án'}
                  </span>
                </span>
                <span className="text-[10px] text-[#7C8496]">IndexedDB</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setTplName(`Mẫu từ ${projectName || 'dự án'}`);
                  setTplDesc('');
                  setShowSaveTplForm((v) => !v);
                }}
                className="w-full px-2.5 py-2 rounded-md hover:bg-[#1E2330] text-left text-xs text-[#F4F5F7] flex items-center justify-between gap-2 cursor-pointer transition-colors"
              >
                <span className="flex items-center gap-2">
                  {savedToast === 'template' ? (
                    <Check className="w-4 h-4 text-[#34D399] shrink-0" />
                  ) : (
                    <BookmarkPlus className="w-4 h-4 text-[#FF8C66] shrink-0" />
                  )}
                  <span className="font-medium">
                    {savedToast === 'template'
                      ? 'Đã lưu thành Mẫu!'
                      : 'Lưu style hiện tại thành Mẫu'}
                  </span>
                </span>
                <span className="text-[10px] text-[#7C8496]">Tái sử dụng</span>
              </button>

              {showSaveTplForm && (
                <div className="mx-1 mt-1 p-2.5 rounded-lg bg-[#0F1219] border border-[#FF5A1F]/35 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-[#FFD0BE]">
                      Lưu Mẫu Style mới
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowSaveTplForm(false)}
                      className="text-[#8E95A5] hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <input
                    type="text"
                    value={tplName}
                    onChange={(e) => setTplName(e.target.value)}
                    placeholder="Tên mẫu (vd: Kênh Podcast Xanh)"
                    className="w-full bg-[#171A21] border border-white/10 focus:border-[#FF5A1F] rounded px-2 py-1 text-xs text-white focus:outline-none"
                  />
                  <input
                    type="text"
                    value={tplDesc}
                    onChange={(e) => setTplDesc(e.target.value)}
                    placeholder="Ghi chú ngắn (tùy chọn)"
                    className="w-full bg-[#171A21] border border-white/10 focus:border-[#FF5A1F] rounded px-2 py-1 text-xs text-white focus:outline-none"
                  />
                  <label className="flex items-center gap-2 text-[11px] text-[#CBD5E1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={applyForNew}
                      onChange={(e) => setApplyForNew(e.target.checked)}
                      className="accent-[#FF5A1F]"
                    />
                    <span>Dùng mặc định khi tạo dự án trống mới</span>
                  </label>
                  <button
                    type="button"
                    disabled={!tplName.trim()}
                    onClick={() => {
                      onSaveAsTemplate(
                        tplName.trim(),
                        tplDesc.trim() || 'Lưu từ dự án của bạn',
                        applyForNew
                      );
                      setShowSaveTplForm(false);
                      flashSaved('template');
                    }}
                    className="w-full py-1.5 rounded bg-[#FF5A1F] hover:bg-[#E84D14] disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
                  >
                    Lưu Mẫu offline
                  </button>
                </div>
              )}
            </div>

            {/* Saved Projects Library */}
            <div className="p-2.5 space-y-2">
              <div className="flex items-center justify-between text-[10.5px] text-[#8E95A5] px-1">
                <span className="font-semibold uppercase tracking-wide text-[#CBD5E1]">
                  Dự án đã lưu ({savedProjects.length})
                </span>
              </div>

              {savedProjects.length === 0 ? (
                <p className="px-2 py-3 text-[11px] text-[#7C8496] text-center bg-[#0F1219] rounded-md border border-dashed border-white/10">
                  Chưa có dự án nào được lưu riêng. Bấm &ldquo;Lưu vào danh sách Dự án&rdquo; để lưu trữ nhiều video.
                </p>
              ) : (
                <div className="space-y-1 max-h-48 overflow-y-auto pr-0.5">
                  {savedProjects.map((rec) => {
                    const isActive = rec.id === activeProjectId;
                    const isRenaming = renamingId === rec.id;
                    const isConfirmDelete = confirmDeleteId === rec.id;

                    return (
                      <div
                        key={rec.id}
                        className={`p-2 rounded-md border transition-colors ${
                          isActive
                            ? 'bg-[#FF5A1F]/12 border-[#FF5A1F]/45'
                            : 'bg-[#171A21] border-white/8 hover:border-white/20'
                        }`}
                      >
                        {isRenaming ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              autoFocus
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && renameDraft.trim()) {
                                  onRenameProject(rec.id, renameDraft.trim());
                                  setRenamingId(null);
                                } else if (e.key === 'Escape') {
                                  setRenamingId(null);
                                }
                              }}
                              className="flex-1 min-w-0 bg-[#0D0F14] border border-[#FF5A1F] rounded px-2 py-1 text-xs text-white focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                if (renameDraft.trim()) {
                                  onRenameProject(rec.id, renameDraft.trim());
                                }
                                setRenamingId(null);
                              }}
                              className="p-1 text-[#34D399] hover:text-white cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingId(null)}
                              className="p-1 text-[#8E95A5] hover:text-white cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                onOpenProject(rec);
                                setOpen(false);
                              }}
                              className="flex-1 min-w-0 text-left cursor-pointer"
                            >
                              <div className="text-xs font-medium text-[#F4F5F7] truncate">
                                {rec.name}
                              </div>
                              <div className="text-[10px] text-[#8E95A5] font-mono-tabular truncate">
                                {rec.cuesCount} câu · {formatTimecodeShort(rec.durationSec)} · {rec.aspectRatio} · {formatSavedTime(rec.updatedAt)}
                              </div>
                            </button>
                            <div className="flex items-center gap-0.5 shrink-0">
                              {isConfirmDelete ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onDeleteProject(rec.id);
                                      setConfirmDeleteId(null);
                                    }}
                                    className="px-1.5 py-0.5 rounded bg-red-500/25 border border-red-400/50 text-[10px] text-red-200 cursor-pointer"
                                  >
                                    Xóa
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="p-1 text-[#8E95A5] hover:text-white cursor-pointer"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    title="Đổi tên dự án"
                                    onClick={() => {
                                      setRenamingId(rec.id);
                                      setRenameDraft(rec.name);
                                    }}
                                    className="p-1 text-[#8E95A5] hover:text-white cursor-pointer"
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    title="Xóa dự án"
                                    onClick={() => setConfirmDeleteId(rec.id)}
                                    className="p-1 text-[#8E95A5] hover:text-red-400 cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Import/Export & Utilities */}
            <div className="p-2 grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => {
                  onOpenImport();
                  setOpen(false);
                }}
                className="px-2 py-1.5 rounded hover:bg-[#1E2330] text-[11px] text-[#CBD5E1] flex items-center gap-1.5 cursor-pointer"
              >
                <FolderUp className="w-3.5 h-3.5 text-[#FF8C66] shrink-0" />
                <span className="truncate">Nhập SRT / JSON</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onOpenProjectSettings();
                  setOpen(false);
                }}
                className="px-2 py-1.5 rounded hover:bg-[#1E2330] text-[11px] text-[#CBD5E1] flex items-center gap-1.5 cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
                <span className="truncate">Cài đặt dự án</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onExportProjectJson();
                  setOpen(false);
                }}
                className="px-2 py-1.5 rounded hover:bg-[#1E2330] text-[11px] text-[#CBD5E1] flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5 text-[#8E95A5] shrink-0" />
                <span className="truncate">Xuất .kinetik.json</span>
              </button>
              <label className="px-2 py-1.5 rounded hover:bg-[#1E2330] text-[11px] text-[#CBD5E1] flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-[#8E95A5] shrink-0" />
                <span className="truncate">Mở .kinetik.json</span>
                <input
                  type="file"
                  accept=".json,.kinetik.json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      onImportProjectJson(file);
                      setOpen(false);
                    }
                    e.target.value = '';
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  onResetDemo();
                  setOpen(false);
                }}
                className="col-span-2 px-2 py-1.5 rounded hover:bg-[#1E2330] text-[11px] text-[#9BA3B4] hover:text-white flex items-center justify-center gap-1.5 cursor-pointer border-t border-white/6 mt-0.5 pt-2"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Khôi phục dự án mẫu (Demo)</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
