import React from 'react';
import {
  Copy,
  Database,
  FileSpreadsheet,
  Layers,
  Lock,
  Plus,
  Settings2,
  Sliders,
} from 'lucide-react';
import { AudioAssetRecord, CurriculumProfile } from '../../types/curriculum';
import { BASE_SEED_PROFILE_ID } from '../../services/curriculumRepository';

export type StudioViewMode = 'single' | 'batch' | 'sheets' | 'bulk';

interface Props {
  profiles: CurriculumProfile[];
  activeProfile: CurriculumProfile;
  allAudioAssets: AudioAssetRecord[];
  viewMode: StudioViewMode;
  onSelectProfile: (profileId: string) => void;
  onChangeViewMode: (mode: StudioViewMode) => void;
  onOpenNewProfileModal: () => void;
  onOpenCloneProfileModal: () => void;
  onOpenEditProfileModal: () => void;
}

export const WorkspaceSubBar: React.FC<Props> = ({
  profiles,
  activeProfile,
  allAudioAssets,
  viewMode,
  onSelectProfile,
  onChangeViewMode,
  onOpenNewProfileModal,
  onOpenCloneProfileModal,
  onOpenEditProfileModal,
}) => {
  const isBaseSeed =
    activeProfile.isBaseSeed || activeProfile.id === BASE_SEED_PROFILE_ID;

  const overrideCount =
    Object.keys(activeProfile.itemOverrides).length +
    Object.keys(activeProfile.traceOverrides).length +
    activeProfile.addedItems.length;

  const audioCount = isBaseSeed
    ? 0
    : allAudioAssets.filter((a) => a.profileId === activeProfile.id).length;

  return (
    <div className="bg-[#EFE9DC]/70 border-b border-[#DDD4C1]">
      <div className="max-w-[1680px] mx-auto px-4 lg:px-6 py-2 flex flex-wrap items-center justify-between gap-3">
        {/* Left: Layered Profile Switcher & Controls */}
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#6E6256] shrink-0">
            <Layers className="w-3.5 h-3.5 text-[#C86D3B]" />
            <span>Profile:</span>
          </div>

          <select
            aria-label="Active curriculum profile"
            value={activeProfile.id}
            onChange={(e) => onSelectProfile(e.target.value)}
            className="min-h-[34px] max-w-[260px] px-2.5 rounded-lg bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] cursor-pointer focus:outline-none focus:border-[#2F5D8C]"
          >
            <option value={BASE_SEED_PROFILE_ID}>
              Base Seed (Read-Only · 226 items)
            </option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} (v{p.version})
              </option>
            ))}
          </select>

          {/* Unboxed Profile Layer Metadata */}
          <div className="hidden xl:flex items-center gap-2 text-[11px] text-[#6E6256] tabular-nums">
            {isBaseSeed ? (
              <span className="inline-flex items-center gap-1 text-[#2F5D8C] font-semibold">
                <Lock className="w-3 h-3" />
                <span>Immutable Base Layer</span>
              </span>
            ) : (
              <>
                <span className="font-mono">
                  {overrideCount} {overrideCount === 1 ? 'override' : 'overrides'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">
                  {audioCount} {audioCount === 1 ? 'audio clip' : 'audio clips'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">
                  tol {activeProfile.defaultHitTolerance.toFixed(2)} / w{' '}
                  {activeProfile.defaultStrokeWidth.toFixed(3)}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenCloneProfileModal}
              title="Clone / Fork current profile into a new editable set"
              className="min-h-[32px] px-2.5 rounded-lg bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] hover:bg-[#E6DEC8]/60 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Copy className="w-3 h-3 text-[#2F5D8C]" />
              <span>Clone / Fork</span>
            </button>

            <button
              type="button"
              onClick={onOpenNewProfileModal}
              title="Create a blank profile layered over Base Seed"
              className="min-h-[32px] px-2.5 rounded-lg bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] hover:bg-[#E6DEC8]/60 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3 h-3 text-[#C86D3B]" />
              <span>New Profile</span>
            </button>

            {!isBaseSeed && (
              <button
                type="button"
                onClick={onOpenEditProfileModal}
                title="Edit profile metadata & default stroke rules"
                className="min-h-[32px] px-2.5 rounded-lg bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#6E6256] hover:text-[#2B241D] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Settings2 className="w-3 h-3" />
                <span>Profile Settings</span>
              </button>
            )}
          </div>
        </div>

        {/* Right: Studio Mode Switcher */}
        <div
          role="tablist"
          aria-label="Studio workspace mode"
          className="inline-flex items-center p-0.5 bg-[#FBF9F5] border border-[#DDD4C1] rounded-xl shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'single'}
            onClick={() => onChangeViewMode('single')}
            className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              viewMode === 'single'
                ? 'bg-[#2B241D] text-[#FBF9F5]'
                : 'text-[#6E6256] hover:text-[#2B241D]'
            }`}
          >
            Single Item Studio
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'batch'}
            onClick={() => onChangeViewMode('batch')}
            className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
              viewMode === 'batch'
                ? 'bg-[#C86D3B] text-white'
                : 'text-[#6E6256] hover:text-[#2B241D]'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Batch Audio &amp; Rules</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'sheets'}
            onClick={() => onChangeViewMode('sheets')}
            className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
              viewMode === 'sheets'
                ? 'bg-[#3E7B5E] text-white'
                : 'text-[#6E6256] hover:text-[#2B241D]'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Excel / CSV Sheet</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'bulk'}
            onClick={() => onChangeViewMode('bulk')}
            className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
              viewMode === 'bulk'
                ? 'bg-[#2F5D8C] text-white'
                : 'text-[#6E6256] hover:text-[#2B241D]'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            <span>Sync &amp; Bulk JSON</span>
          </button>
        </div>
      </div>
    </div>
  );
};
