import React from 'react';
import { FiAlertTriangle, FiX } from 'react-icons/fi';

/**
 * Modal to confirm discarding unsaved changes when attempting to switch files.
 */
const UnsavedChangesModal = ({
  isOpen,
  currentFileName = 'current file',
  targetFileName = 'another file',
  onCancel,
  onConfirmDiscard,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-fadeIn">
      <div
        className="bg-white rounded-2xl max-w-md w-full border border-gray-200 shadow-xl overflow-hidden p-6 space-y-5"
        role="dialog"
        aria-modal="true"
        aria-labelledby="unsaved-changes-title"
      >
        <div className="flex items-start space-x-4">
          <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <FiAlertTriangle className="w-6 h-6" />
          </div>
          <div className="flex-1 min-w-0">
            <h3 id="unsaved-changes-title" className="text-base font-semibold text-gray-900">
              Unsaved Changes
            </h3>
            <p className="text-sm text-gray-600 mt-1 leading-relaxed">
              You have unsaved changes in <strong className="text-gray-800">{currentFileName}</strong>.
              If you switch to <strong className="text-gray-800">{targetFileName}</strong>, these changes will be permanently discarded.
            </p>
          </div>
          <button
            onClick={onCancel}
            className="text-gray-400 hover:text-gray-600 p-1 rounded-md transition"
            aria-label="Close dialog"
          >
            <FiX className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-center justify-end space-x-3 pt-2 border-t border-gray-100">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 bg-white hover:bg-gray-50 transition cursor-pointer"
          >
            Cancel & Keep Editing
          </button>
          <button
            type="button"
            onClick={onConfirmDiscard}
            className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-sm font-medium transition cursor-pointer shadow-xs"
          >
            Discard Changes & Switch
          </button>
        </div>
      </div>
    </div>
  );
};

export default UnsavedChangesModal;
