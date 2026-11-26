import React, { useRef, useEffect } from 'react';
import Editor from '@monaco-editor/react';
import { FiCode, FiFolder, FiAlertCircle, FiRefreshCw } from 'react-icons/fi';

/**
 * Reusable Monaco Code Editor Component
 * Pure presentation & editor runtime component.
 */
const CodeEditor = ({
  file,
  value = '',
  onChange,
  language = 'plaintext',
  isLoading = false,
  errorMessage = '',
  onSaveShortcut,
  onRetry,
  onFocus,
  onBlur,
  onMount,
  readOnly = false,
  height = '100%',
}) => {
  const editorRef = useRef(null);
  const onSaveShortcutRef = useRef(onSaveShortcut);
  const onFocusRef = useRef(onFocus);
  const onBlurRef = useRef(onBlur);
  const onMountRef = useRef(onMount);

  // Keep callback refs updated
  useEffect(() => {
    onSaveShortcutRef.current = onSaveShortcut;
    onFocusRef.current = onFocus;
    onBlurRef.current = onBlur;
    onMountRef.current = onMount;
  }, [onSaveShortcut, onFocus, onBlur, onMount]);

  // Handle editor mount and attach shortcut commands & focus/blur listeners
  const handleEditorDidMount = (editor, monaco) => {
    editorRef.current = editor;

    if (onMountRef.current) {
      onMountRef.current(editor, monaco);
    }

    // Register Ctrl+S / Cmd+S within the Monaco Editor instance
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      if (onSaveShortcutRef.current) {
        onSaveShortcutRef.current();
      }
    });

    // Attach Monaco focus / blur listeners (Phase 7)
    const focusDisposable = editor.onDidFocusEditorText(() => {
      if (onFocusRef.current) {
        onFocusRef.current();
      }
    });

    const blurDisposable = editor.onDidBlurEditorText(() => {
      if (onBlurRef.current) {
        onBlurRef.current();
      }
    });

    editor.onDidDispose(() => {
      focusDisposable.dispose();
      blurDisposable.dispose();
    });

    // Ensure proper initial layout sizing
    editor.layout();
  };

  // Empty state: No file selected
  if (!file) {
    return (
      <div className="flex-1 w-full min-w-0 min-h-0 flex flex-col items-center justify-center p-6 sm:p-8 bg-white rounded-b-xl text-center min-h-[380px]">
        <div className="w-16 h-16 rounded-2xl bg-indigo-50 text-indigo-500 flex items-center justify-center mb-4 shadow-2xs">
          <FiCode className="w-8 h-8" />
        </div>
        <h3 className="text-base font-semibold text-gray-900 mb-1">No File Selected</h3>
        <p className="text-sm text-gray-500 max-w-sm mb-4 leading-relaxed">
          Select a file from the explorer on the left to view or edit its contents in the code editor.
        </p>
        <div className="inline-flex items-center space-x-1.5 px-3 py-1 bg-gray-50 border border-gray-200 text-gray-600 rounded-lg text-xs font-mono">
          <span>Supports JS, TS, HTML, CSS, JSON, Java, Markdown, Python & more</span>
        </div>
      </div>
    );
  }

  // Folder selected: Folders cannot be edited as code files
  if (file.type === 'FOLDER') {
    return (
      <div className="flex-1 w-full min-w-0 min-h-0 flex flex-col items-center justify-center p-6 sm:p-8 bg-white rounded-b-xl text-center min-h-[380px]">
        <div className="w-16 h-16 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mb-4 shadow-2xs">
          <FiFolder className="w-8 h-8" />
        </div>
        <h3 className="text-base font-semibold text-gray-900 mb-1">{file.name}</h3>
        <p className="text-sm text-gray-500 max-w-sm mb-4 leading-relaxed">
          This is a folder. Folders cannot hold direct file content. Select a file inside it to view or edit code.
        </p>
      </div>
    );
  }

  // Loading state
  if (isLoading) {
    return (
      <div className="flex-1 w-full min-w-0 min-h-0 flex flex-col items-center justify-center p-8 sm:p-12 bg-white rounded-b-xl text-center min-h-[380px]">
        <div className="flex items-center space-x-3 text-indigo-600 mb-2">
          <FiRefreshCw className="w-6 h-6 animate-spin" />
          <span className="text-sm font-medium text-gray-700">Loading {file.name}...</span>
        </div>
        <p className="text-xs text-gray-400">Fetching latest file content from database</p>
      </div>
    );
  }

  // Error state
  if (errorMessage) {
    return (
      <div className="flex-1 w-full min-w-0 min-h-0 flex flex-col items-center justify-center p-6 sm:p-8 bg-white rounded-b-xl text-center min-h-[380px]">
        <div className="w-14 h-14 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mb-4">
          <FiAlertCircle className="w-7 h-7" />
        </div>
        <h3 className="text-base font-semibold text-gray-900 mb-1">Failed to Load File</h3>
        <p className="text-sm text-red-600 max-w-sm mb-5 leading-relaxed">{errorMessage}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center space-x-2 px-4 py-2 bg-indigo-600 text-white rounded-lg text-xs font-medium hover:bg-indigo-700 transition cursor-pointer"
          >
            <FiRefreshCw className="w-3.5 h-3.5" />
            <span>Try Again</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="editor-container flex-1 relative w-full h-full min-w-0 min-h-0 bg-white overflow-hidden">
      <Editor
        height={height || '100%'}
        width="100%"
        language={language}
        value={value}
        onChange={(val) => onChange && onChange(val ?? '')}
        path={file ? `file:///${file._id}/${file.name}` : undefined}
        theme="vs"
        loading={
          <div className="flex items-center justify-center h-full text-xs text-gray-400">
            <FiRefreshCw className="w-4 h-4 animate-spin mr-2 text-indigo-600" />
            Initializing editor...
          </div>
        }
        onMount={handleEditorDidMount}
        options={{
          selectOnLineNumbers: true,
          roundedSelection: false,
          readOnly,
          cursorStyle: 'line',
          automaticLayout: true,
          fontSize: 13,
          fontFamily:
            "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
          lineNumbers: 'on',
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          wordWrap: 'on',
          tabSize: 2,
          renderWhitespace: 'selection',
          smoothScrolling: true,
          folding: true,
          renderLineHighlight: 'all',
          padding: { top: 12, bottom: 12 },
        }}
      />
    </div>
  );
};

export default CodeEditor;
