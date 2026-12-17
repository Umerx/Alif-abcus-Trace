import React, { useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { CurriculumProfile } from '../../types/curriculum';
import {
  DEFAULT_PROFILE_HIT_TOLERANCE,
  DEFAULT_PROFILE_STROKE_WIDTH,
} from '../../services/database';
import { DEFAULT_PROFILE_ID } from '../../services/curriculumRepository';

export type ProfileModalMode = 'new' | 'clone' | 'edit';

interface Props {
  mode: ProfileModalMode;
  sourceProfile: CurriculumProfile;
  canDelete: boolean;
  onSubmitNewOrClone: (payload: {
    name: string;
    version: string;
    description: string;
    defaultStrokeWidth: number;
    defaultHitTolerance: number;
    copyAudio: boolean;
  }) => Promise<void>;
  onUpdateExisting: (updated: CurriculumProfile) => Promise<void>;
  onDeleteProfile: (profileId: string) => Promise<void>;
  onClose: () => void;
}

const STARTER_PRESETS = [
  {
    label: 'Ages 3–4 Simplified',
    version: '1.0.0',
    description: 'Extra-wide hit tolerance and thicker guide strokes for toddlers ages 3–4.',
    strokeWidth: 0.068,
    hitTolerance: 0.21,
  },
  {
    label: 'Custom Native Audio Pack',
    version: '1.0.0',
    description: 'Voice recordings and dropped audio files layered over standard seed strokes.',
    strokeWidth: 0.052,
    hitTolerance: 0.155,
  },
  {
    label: 'Urdu Nuqta & Harakat Set',
    version: '1.0.0',
    description: 'Precision Nastaliq stroke paths with strict dot placement and Urdu callouts.',
    strokeWidth: 0.048,
    hitTolerance: 0.135,
  },
];

export const ProfileModal: React.FC<Props> = ({
  mode,
  sourceProfile,
  canDelete,
  onSubmitNewOrClone,
  onUpdateExisting,
  onDeleteProfile,
  onClose,
}) => {
  const [name, setName] = useState(
    mode === 'edit'
      ? sourceProfile.name
      : mode === 'clone'
      ? `${sourceProfile.name.replace(' (Read-Only)', '')} Variant`
      : ''
  );
  const [version, setVersion] = useState(
    mode === 'edit' ? sourceProfile.version : '1.0.0'
  );
  const [description, setDescription] = useState(
    mode === 'edit' ? sourceProfile.description : ''
  );
  const [defaultStrokeWidth, setDefaultStrokeWidth] = useState(
    mode === 'new' ? DEFAULT_PROFILE_STROKE_WIDTH : sourceProfile.defaultStrokeWidth
  );
  const [defaultHitTolerance, setDefaultHitTolerance] = useState(
    mode === 'new' ? DEFAULT_PROFILE_HIT_TOLERANCE : sourceProfile.defaultHitTolerance
  );
  const [copyAudio, setCopyAudio] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Profile name is required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (mode === 'edit') {
        await onUpdateExisting({
          ...sourceProfile,
          name: name.trim(),
          version: version.trim() || '1.0.0',
          description: description.trim(),
          defaultStrokeWidth,
          defaultHitTolerance,
        });
      } else {
        await onSubmitNewOrClone({
          name: name.trim(),
          version: version.trim() || '1.0.0',
          description: description.trim(),
          defaultStrokeWidth,
          defaultHitTolerance,
          copyAudio,
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save profile.');
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#2B241D]/45 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
    >
      <div className="bg-[#FBF9F5] border border-[#DDD4C1] rounded-2xl w-full max-w-lg overflow-hidden shadow-lg">
        <div className="px-5 py-4 border-b border-[#DDD4C1] bg-[#EFE9DC]/60 flex items-center justify-between">
          <div>
            <h2 id="profile-modal-title" className="font-display text-base font-bold text-[#2B241D]">
              {mode === 'edit'
                ? 'Profile Settings'
                : mode === 'clone'
                ? `Clone / Fork "${sourceProfile.name}"`
                : 'Create New Curriculum Profile'}
            </h2>
            <p className="text-xs text-[#6E6256]">
              {mode === 'edit'
                ? 'Update profile name, semantic version, and default tracing tolerances.'
                : 'Stores only overrides, custom audio clips, and added entries over Base Seed.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 rounded-lg border border-[#DDD4C1] bg-[#FBF9F5] flex items-center justify-center text-[#6E6256] hover:text-[#2B241D] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="rounded-xl bg-[#B83B2E]/10 border border-[#B83B2E]/35 px-3.5 py-2 text-xs font-semibold text-[#B83B2E]">
              {error}
            </div>
          )}

          {mode !== 'edit' && (
            <div className="space-y-1.5">
              <span className="text-[11px] font-semibold text-[#6E6256]">Quick Templates</span>
              <div className="flex flex-wrap gap-1.5">
                {STARTER_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setName(preset.label);
                      setVersion(preset.version);
                      setDescription(preset.description);
                      setDefaultStrokeWidth(preset.strokeWidth);
                      setDefaultHitTolerance(preset.hitTolerance);
                    }}
                    className="min-h-[30px] px-2.5 rounded-lg bg-[#EFE9DC] border border-[#DDD4C1] text-[11px] font-semibold text-[#2B241D] hover:bg-[#E6DEC8] cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            <label className="col-span-2 space-y-1 text-xs font-semibold text-[#6E6256]">
              <span>Profile Name *</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Ages 3–4 Simplified"
                className="w-full min-h-[40px] px-3 rounded-xl bg-white border border-[#DDD4C1] text-sm text-[#2B241D]"
              />
            </label>

            <label className="space-y-1 text-xs font-semibold text-[#6E6256]">
              <span>Version</span>
              <input
                type="text"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                placeholder="1.0.0"
                className="w-full min-h-[40px] px-3 rounded-xl bg-white border border-[#DDD4C1] font-mono text-xs text-[#2B241D]"
              />
            </label>
          </div>

          <label className="block space-y-1 text-xs font-semibold text-[#6E6256]">
            <span>Description</span>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Notes for Flutter / Alif & Abacus import"
              className="w-full min-h-[40px] px-3 rounded-xl bg-white border border-[#DDD4C1] text-xs text-[#2B241D]"
            />
          </label>

          <div className="grid grid-cols-2 gap-4 bg-[#EFE9DC]/55 border border-[#DDD4C1] rounded-xl p-3.5">
            <label className="space-y-1.5 text-xs font-semibold text-[#6E6256] tabular-nums">
              <span className="flex justify-between">
                <span>Default Stroke Width</span>
                <span className="font-mono text-[#2B241D]">
                  {defaultStrokeWidth.toFixed(3)}
                </span>
              </span>
              <input
                type="range"
                min={0.032}
                max={0.088}
                step={0.004}
                value={defaultStrokeWidth}
                onChange={(e) => setDefaultStrokeWidth(Number(e.target.value))}
                className="w-full accent-[#C86D3B]"
              />
            </label>

            <label className="space-y-1.5 text-xs font-semibold text-[#6E6256] tabular-nums">
              <span className="flex justify-between">
                <span>Default Hit Tolerance</span>
                <span className="font-mono text-[#2B241D]">
                  {defaultHitTolerance.toFixed(3)}
                </span>
              </span>
              <input
                type="range"
                min={0.095}
                max={0.25}
                step={0.005}
                value={defaultHitTolerance}
                onChange={(e) => setDefaultHitTolerance(Number(e.target.value))}
                className="w-full accent-[#2F5D8C]"
              />
            </label>
          </div>

          {mode === 'clone' && !sourceProfile.isBaseSeed && (
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#2B241D] cursor-pointer">
              <input
                type="checkbox"
                checked={copyAudio}
                onChange={(e) => setCopyAudio(e.target.checked)}
                className="accent-[#3E7B5E]"
              />
              <span>Copy custom audio recordings &amp; dropped clips from source profile</span>
            </label>
          )}

          <div className="pt-2 border-t border-[#EFE9DC] flex items-center justify-between gap-2">
            {mode === 'edit' && canDelete && sourceProfile.id !== DEFAULT_PROFILE_ID ? (
              confirmDelete ? (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      await onDeleteProfile(sourceProfile.id);
                      onClose();
                    }}
                    className="min-h-[34px] px-3 rounded-lg bg-[#B83B2E] text-white text-xs font-semibold cursor-pointer"
                  >
                    Confirm Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-[34px] px-2.5 rounded-lg border border-[#DDD4C1] text-xs text-[#6E6256] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="min-h-[36px] px-2.5 rounded-lg text-xs font-semibold text-[#6E6256] hover:text-[#B83B2E] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Profile</span>
                </button>
              )
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[38px] px-4 rounded-xl border border-[#DDD4C1] text-xs font-semibold text-[#6E6256] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[38px] px-4 rounded-xl bg-[#3E7B5E] hover:bg-[#32644C] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {saving
                  ? 'Saving...'
                  : mode === 'edit'
                  ? 'Save Settings'
                  : mode === 'clone'
                  ? 'Clone Profile'
                  : 'Create Profile'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
