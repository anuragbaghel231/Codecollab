import React from 'react';
import {
  FiSave,
  FiRotateCcw,
  FiCheck,
  FiAlertCircle,
  FiFileText,
  FiCode,
  FiFile,
} from 'react-icons/fi';
import { getLanguageDisplayName } from '../../utils/languageHelper';

const getFileIcon = (fileName) => {
  if (!fileName) return <FiFile className="w-4 h-4 text-gray-500" />;
  const ext = fileName.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'js':
    case 'jsx':
    case 'ts':
    case 'tsx':
      return <FiCode className="w-4 h-4 text-amber-600" />;
    case 'html':
    case 'htm':
      return <FiCode className="w-4 h-4 text-orange-600" />;
    case 'css':
    case 'scss':
      return <FiCode className="w-4 h-4 text-sky-600" />;
    case 'json':
      return <FiCode className="w-4 h-4 text-emerald-600" />;
    case 'md':
      return <FiFileText className="w-4 h-4 text-indigo-600" />;
    default:
      return <FiFile className="w-4 h-4 text-gray-500" />;
  }
};

/**
 * Editor Toolbar Component
 * Displays active file information, language badge, save status badge, and action buttons.
 */
const EditorToolbar = ({
  file,
  language = 'plaintext',
  saveStatus = 'saved', // 'saved' | 'unsaved' | 'saving' | 'error'
  saving = false,
  onSave,
  onDiscard,
}) => {
  if (!file || file.type === 'FOLDER') {
    return null;
  }

  const isSaveDisabled = saving || saveStatus === 'saved';

  return (
    <div className="px-4 py-2.5 bg-gray-50 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
      {/* Left: Active File Identity & Language */}
      <div className="flex items-center space-x-2.5 min-w-0">
        <div className="flex items-center space-x-2 bg-white px-3 py-1.5 rounded-lg border border-gray-200 shadow-2xs">
          {getFileIcon(file.name)}
          <span className="font-semibold text-xs sm:text-sm text-gray-800 truncate max-w-[200px] sm:max-w-xs">
            {file.name}
          </span>
        </div>

        <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-gray-200/70 text-gray-700 hidden sm:inline-block">
          {getLanguageDisplayName(language)}
        </span>
      </div>

      {/* Right: Save Status Indicator & Actions */}
      <div className="flex items-center space-x-2.5">
        {/* Status Badges */}
        {saveStatus === 'unsaved' && (
          <span
            data-testid="status-unsaved"
            className="inline-flex items-center space-x-1.5 text-xs text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-full font-medium"
          >
            <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
            <span>Unsaved changes</span>
          </span>
        )}

        {saveStatus === 'saved' && (
          <span
            data-testid="status-saved"
            className="inline-flex items-center space-x-1.5 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full font-medium"
          >
            <FiCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>Saved</span>
          </span>
        )}

        {saveStatus === 'saving' && (
          <span
            data-testid="status-saving"
            className="inline-flex items-center space-x-1.5 text-xs text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-full font-medium"
          >
            <svg className="animate-spin w-3 h-3 text-indigo-600" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
            </svg>
            <span>Saving...</span>
          </span>
        )}

        {saveStatus === 'error' && (
          <span
            data-testid="status-error"
            className="inline-flex items-center space-x-1.5 text-xs text-red-700 bg-red-50 border border-red-200 px-2.5 py-1 rounded-full font-medium"
          >
            <FiAlertCircle className="w-3.5 h-3.5 text-red-600" />
            <span>Save failed</span>
          </span>
        )}

        {/* Discard Button (when unsaved) */}
        {saveStatus === 'unsaved' && onDiscard && (
          <button
            type="button"
            onClick={onDiscard}
            disabled={saving}
            className="inline-flex items-center space-x-1 px-2.5 py-1.5 text-xs font-medium text-gray-600 bg-white hover:bg-gray-100 border border-gray-300 rounded-lg transition cursor-pointer"
            title="Discard current unsaved changes"
          >
            <FiRotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Discard</span>
          </button>
        )}

        {/* Save Button */}
        <button
          type="button"
          onClick={onSave}
          disabled={isSaveDisabled}
          className="inline-flex items-center space-x-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-gray-300 disabled:cursor-not-allowed rounded-lg shadow-2xs transition cursor-pointer"
          title="Save file changes (Ctrl+S / Cmd+S)"
        >
          <FiSave className="w-3.5 h-3.5" />
          <span>Save</span>
          <span className="hidden md:inline text-[10px] opacity-75 font-mono">(Ctrl+S)</span>
        </button>
      </div>
    </div>
  );
};

export default EditorToolbar;
