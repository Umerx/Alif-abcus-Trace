import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileAudio,
  Layers,
  Upload,
  X,
} from 'lucide-react';
import {
  CurriculumProfile,
  ExportBundle,
  LearningItem,
  TracePath,
} from '../../types/curriculum';
import { validateAndComputeBundleDiff } from '../../services/studioDiagnostics';

export type ImportProfileStrategy = 'merge_active' | 'replace_active' | 'fork_new';

interface Props {
  activeProfile: CurriculumProfile;
  isReadOnly: boolean;
  currentItems: LearningItem[];
  currentTraces: TracePath[];
  initialRawText?: string;
  onConfirmImport: (
    bundle: ExportBundle,
    strategy: ImportProfileStrategy,
    newProfileName?: string
  ) => Promise<void>;
  onClose: () => void;
}

export const ImportDiffModal: React.FC<Props> = ({
  activeProfile,
  isReadOnly,
  currentItems,
  currentTraces,
  initialRawText = '',
  onConfirmImport,
  onClose,
}) => {
  const [rawText, setRawText] = useState(initialRawText);
  const [strategy, setStrategy] = useState<ImportProfileStrategy>(
    isReadOnly ? 'fork_new' : 'merge_active'
  );
  const [newProfileName, setNewProfileName] = useState('');
  const [importing, setImporting] = useState(false);

  const compareMode = strategy === 'replace_active' ? 'replace' : 'merge';

  const diffResult = useMemo(() => {
    if (!rawText.trim()) return null;
    return validateAndComputeBundleDiff(rawText, currentItems, currentTraces, compareMode);
  }, [rawText, currentItems, currentTraces, compareMode]);

  useEffect(() => {
    if (diffResult && diffResult.ok === true && !newProfileName) {
      const incomingName = diffResult.diff.incomingProfile?.name;
      if (incomingName) {
        setNewProfileName(`${incomingName} (Imported)`);
      }
    }
  }, [diffResult, newProfileName]);

  const handleFileUpload = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setRawText(String(reader.result ?? ''));
    };
    reader.readAsText(file);
  };

  const handleConfirm = async () => {
    if (!diffResult || diffResult.ok === false) return;
    setImporting(true);
    try {
      await onConfirmImport(
        diffResult.diff.bundle,
        strategy,
        strategy === 'fork_new' ? newProfileName.trim() || undefined : undefined
      );
      onClose();
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#2B241D]/45 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-diff-title"
    >
      <div className="bg-[#FBF9F5] border border-[#DDD4C1] rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-lg">
        <div className="px-5 py-4 border-b border-[#DDD4C1] bg-[#EFE9DC]/60 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 id="import-diff-title" className="font-display text-base font-bold text-[#2B241D]">
              Import &amp; Diff Profile Curriculum JSON
            </h2>
            <p className="text-xs text-[#6E6256]">
              Inspect incoming profile metadata, audio manifest clips, and exact stroke diffs before
              applying.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import modal"
            className="w-8 h-8 rounded-lg border border-[#DDD4C1] bg-[#FBF9F5] flex items-center justify-center text-[#6E6256] hover:text-[#2B241D] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="min-h-[38px] px-3.5 rounded-xl bg-[#EFE9DC] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] hover:bg-[#E6DEC8] inline-flex items-center gap-2 cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-[#C86D3B]" />
              <span>Choose JSON File</span>
              <input
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => handleFileUpload(e.target.files?.[0])}
              />
            </label>

            <div className="text-xs text-[#6E6256]">
              Active Profile:{' '}
              <strong className="text-[#2B241D]">{activeProfile.name}</strong>
            </div>
          </div>

          {/* Import Strategy Selector */}
          <div className="bg-[#EFE9DC]/55 border border-[#DDD4C1] rounded-xl p-3 space-y-2.5">
            <div className="text-[11px] font-bold text-[#6E6256]">Import Target Strategy</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <label
                className={`p-2.5 rounded-lg border flex items-start gap-2 ${
                  isReadOnly
                    ? 'opacity-45 cursor-not-allowed bg-[#EFE9DC] border-[#DDD4C1]'
                    : strategy === 'merge_active'
                    ? 'bg-white border-[#2F5D8C] cursor-pointer'
                    : 'bg-white/70 border-[#DDD4C1] cursor-pointer'
                }`}
              >
                <input
                  type="radio"
                  name="importStrategy"
                  disabled={isReadOnly}
                  checked={strategy === 'merge_active'}
                  onChange={() => setStrategy('merge_active')}
                  className="mt-0.5 accent-[#2F5D8C]"
                />
                <span>
                  <strong className="block text-[#2B241D]">Merge into Active</strong>
                  <span className="text-[11px] text-[#6E6256]">Add &amp; update overrides</span>
                </span>
              </label>

              <label
                className={`p-2.5 rounded-lg border flex items-start gap-2 ${
                  isReadOnly
                    ? 'opacity-45 cursor-not-allowed bg-[#EFE9DC] border-[#DDD4C1]'
                    : strategy === 'replace_active'
                    ? 'bg-white border-[#B83B2E] cursor-pointer'
                    : 'bg-white/70 border-[#DDD4C1] cursor-pointer'
                }`}
              >
                <input
                  type="radio"
                  name="importStrategy"
                  disabled={isReadOnly}
                  checked={strategy === 'replace_active'}
                  onChange={() => setStrategy('replace_active')}
                  className="mt-0.5 accent-[#B83B2E]"
                />
                <span>
                  <strong className="block text-[#2B241D]">Replace Active</strong>
                  <span className="text-[11px] text-[#6E6256]">Overwrite profile diffs</span>
                </span>
              </label>

              <label
                className={`p-2.5 rounded-lg border flex items-start gap-2 cursor-pointer ${
                  strategy === 'fork_new'
                    ? 'bg-white border-[#3E7B5E]'
                    : 'bg-white/70 border-[#DDD4C1]'
                }`}
              >
                <input
                  type="radio"
                  name="importStrategy"
                  checked={strategy === 'fork_new'}
                  onChange={() => setStrategy('fork_new')}
                  className="mt-0.5 accent-[#3E7B5E]"
                />
                <span>
                  <strong className="block text-[#2B241D]">New Forked Profile</strong>
                  <span className="text-[11px] text-[#6E6256]">Safe isolated set</span>
                </span>
              </label>
            </div>

            {strategy === 'fork_new' && (
              <label className="block space-y-1 text-xs font-semibold text-[#6E6256] pt-1">
                <span>New Profile Name</span>
                <input
                  type="text"
                  value={newProfileName}
                  onChange={(e) => setNewProfileName(e.target.value)}
                  placeholder="e.g. Imported Urdu Haroof Set"
                  className="w-full min-h-[36px] px-3 rounded-lg bg-white border border-[#DDD4C1] text-xs text-[#2B241D]"
                />
              </label>
            )}
          </div>

          <textarea
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder='Paste curriculum_bundle.json here (must contain "learningItems" and "tracePaths" arrays)...'
            spellCheck={false}
            className="w-full h-44 p-3 rounded-xl bg-[#2B241D] text-[#EFE9DC] font-mono text-[11px] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#2F5D8C]"
          />

          {/* Live Diff Summary */}
          {diffResult && diffResult.ok === false && (
            <div className="rounded-xl bg-[#B83B2E]/10 border border-[#B83B2E]/35 px-3.5 py-2.5 flex items-start gap-2 text-xs font-semibold text-[#B83B2E]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{diffResult.error}</span>
            </div>
          )}

          {diffResult && diffResult.ok === true && (
            <div className="rounded-xl bg-[#EFE9DC]/65 border border-[#DDD4C1] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[#3E7B5E]">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Valid curriculum bundle · Ready to import</span>
                </div>
                {diffResult.diff.incomingProfile && (
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#2F5D8C]">
                    <Layers className="w-3.5 h-3.5" />
                    <span>
                      {diffResult.diff.incomingProfile.name} (v
                      {diffResult.diff.incomingProfile.version})
                    </span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs tabular-nums">
                <div className="bg-white border border-[#DDD4C1] rounded-lg p-3 space-y-1">
                  <p className="font-semibold text-[#2B241D]">Learning Items</p>
                  <p className="font-mono text-[11px] text-[#6E6256]">
                    +{diffResult.diff.itemsAdded.length} added · ~{diffResult.diff.itemsUpdated.length}{' '}
                    updated · -{diffResult.diff.itemsRemoved.length} removed ·{' '}
                    {diffResult.diff.itemsUnchanged} same
                  </p>
                </div>
                <div className="bg-white border border-[#DDD4C1] rounded-lg p-3 space-y-1">
                  <p className="font-semibold text-[#2B241D]">Trace Paths</p>
                  <p className="font-mono text-[11px] text-[#6E6256]">
                    +{diffResult.diff.tracesAdded.length} added · ~
                    {diffResult.diff.tracesUpdated.length} updated · -
                    {diffResult.diff.tracesRemoved.length} removed ·{' '}
                    {diffResult.diff.tracesUnchanged} same
                  </p>
                </div>
                <div className="bg-white border border-[#DDD4C1] rounded-lg p-3 space-y-1">
                  <p className="font-semibold text-[#2B241D] inline-flex items-center gap-1">
                    <FileAudio className="w-3.5 h-3.5 text-[#C86D3B]" />
                    <span>Audio Manifest</span>
                  </p>
                  <p className="font-mono text-[11px] text-[#6E6256]">
                    {diffResult.diff.audioManifestCount} mapped ·{' '}
                    {diffResult.diff.inlineAudioClipsCount} inline clips
                  </p>
                </div>
              </div>

              {(diffResult.diff.itemsAdded.length > 0 ||
                diffResult.diff.itemsUpdated.length > 0 ||
                diffResult.diff.tracesUpdated.length > 0) && (
                <div className="text-[11px] text-[#6E6256] font-mono truncate">
                  Changed IDs:{' '}
                  {[
                    ...diffResult.diff.itemsAdded,
                    ...diffResult.diff.itemsUpdated,
                    ...diffResult.diff.tracesUpdated,
                  ]
                    .filter((v, i, arr) => arr.indexOf(v) === i)
                    .slice(0, 8)
                    .join(', ')}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[#DDD4C1] bg-[#EFE9DC]/40 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 rounded-xl border border-[#DDD4C1] bg-[#FBF9F5] text-xs font-semibold text-[#6E6256] hover:text-[#2B241D] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!diffResult || diffResult.ok === false || importing}
            onClick={handleConfirm}
            className="min-h-[38px] px-4 rounded-xl bg-[#3E7B5E] hover:bg-[#32644C] text-white text-xs font-semibold cursor-pointer disabled:opacity-45"
          >
            {importing ? 'Importing...' : 'Confirm Import'}
          </button>
        </div>
      </div>
    </div>
  );
};
