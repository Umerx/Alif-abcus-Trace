import React, { useState } from 'react';
import {
  ArrowLeft,
  Download,
  FileCode2,
  LayoutGrid,
  RotateCcw,
  Upload,
} from 'lucide-react';

interface Props {
  onExitToKidsMode?: () => void;
  onOpenLauncher?: () => void;
  onOpenImportModal: () => void;
  onExportCurriculumJson: () => void;
  onExportDriftSchema: () => void;
  onResetDefaults: () => Promise<void>;
}

export const TopStudioBar: React.FC<Props> = ({
  onExitToKidsMode,
  onOpenLauncher,
  onOpenImportModal,
  onExportCurriculumJson,
  onExportDriftSchema,
  onResetDefaults,
}) => {
  const [confirmingReset, setConfirmingReset] = useState(false);

  return (
    <header className="sticky top-0 z-30 bg-[#F7F4EE]/95 backdrop-blur-sm border-b border-[#DDD4C1]">
      <div className="max-w-[1680px] mx-auto px-4 lg:px-6 min-h-14 py-2 flex flex-wrap items-center justify-between gap-4">
        {/* Brand Title + Return to Child Mode */}
        <div className="flex items-center gap-3 min-w-0">
          {onExitToKidsMode && (
            <button
              type="button"
              onClick={onExitToKidsMode}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#3E7B5E] text-white text-xs font-semibold hover:bg-[#31634B] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Child Mode</span>
            </button>
          )}
          <span className="font-display text-lg lg:text-xl font-bold tracking-tight text-[#2B241D] whitespace-nowrap truncate">
            Alif &amp; Abacus · Trace &amp; Parent Studio
          </span>
        </div>

        {/* Global Action Buttons */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenLauncher && (
            <button
              type="button"
              onClick={onOpenLauncher}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] hover:bg-[#EFE9DC] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-[#3E7B5E]" />
              <span>Kid Themes</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenImportModal}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] hover:bg-[#EFE9DC] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-[#C86D3B]" />
            <span>Import JSON</span>
          </button>

          <button
            type="button"
            onClick={onExportCurriculumJson}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#2F5D8C] text-[#FBF9F5] text-xs font-semibold hover:bg-[#254B73] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export JSON</span>
          </button>

          <button
            type="button"
            onClick={onExportDriftSchema}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#C86D3B] text-[#FBF9F5] text-xs font-semibold hover:bg-[#B25C2E] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileCode2 className="w-3.5 h-3.5" />
            <span>Sync &amp; Drift</span>
          </button>

          {confirmingReset ? (
            <div className="inline-flex items-center gap-1.5 bg-[#FBF9F5] border border-[#B83B2E]/40 rounded-xl p-1">
              <button
                type="button"
                onClick={async () => {
                  await onResetDefaults();
                  setConfirmingReset(false);
                }}
                className="min-h-[28px] px-2.5 rounded-lg bg-[#B83B2E] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                Confirm Reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmingReset(false)}
                className="min-h-[28px] px-2 rounded-lg text-xs font-medium text-[#6E6256] hover:text-[#2B241D] whitespace-nowrap cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingReset(true)}
              className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#DDD4C1] bg-transparent text-xs font-semibold text-[#6E6256] hover:text-[#B83B2E] hover:bg-[#FBF9F5] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Defaults</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
