import React, { useState, useEffect, useCallback, useRef } from 'react';
import { FiClock, FiAlertCircle, FiEye, FiEdit3 } from 'react-icons/fi';
import fileService from '../../services/fileService';
import { getMonacoLanguage } from '../../utils/languageHelper';
import { useSocket } from '../../context/SocketContext';
import CodeEditor from './CodeEditor';
import EditorToolbar from './EditorToolbar';

/**
 * EditorPane Container Component (Phases 5 & 7)
 * Handles data fetching, draft state management, save logic,
 * active file tracking, editor focus/blur, and debounced typing notifications.
 */
const EditorPane = ({
  workspaceId,
  selectedFile,
  onFileContentSaved,
  onUnsavedStatusChange,
  presenceUsers = {},
  currentUser,
}) => {
  const [loadedContent, setLoadedContent] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState('saved'); // 'saved' | 'unsaved' | 'saving' | 'error'
  const [errorMessage, setErrorMessage] = useState('');

  const {
    socket,
    isConnected,
    emitFileActive,
    emitFileInactive,
    emitEditorFocus,
    emitEditorBlur,
    emitTypingStart,
    emitTypingStop,
    emitCodeChange,
  } = useSocket();

  // Debounced typing & code sync refs
  const typingTimerRef = useRef(null);
  const isTypingRef = useRef(false);
  const currentFileIdRef = useRef(null);

  // Phase 9: Real-Time Code Sync refs
  const codeChangeTimerRef = useRef(null);
  const lastRemoteContentRef = useRef(null);
  const loadedContentRef = useRef(loadedContent);
  const editorInstanceRef = useRef(null);

  // Keep loadedContentRef updated with current DB baseline
  useEffect(() => {
    loadedContentRef.current = loadedContent;
  }, [loadedContent]);

  // Clean up pending code sync timer on file switch or unmount
  useEffect(() => {
    return () => {
      if (codeChangeTimerRef.current) {
        clearTimeout(codeChangeTimerRef.current);
        codeChangeTimerRef.current = null;
      }
    };
  }, [selectedFile?._id]);

  // Phase 9: Listen for real-time code updates from collaborators
  useEffect(() => {
    if (!socket || !workspaceId || !selectedFile || selectedFile.type !== 'FILE') return;

    const onCodeUpdate = (payload) => {
      if (!payload) return;

      // Filter: payload must match the currently active workspace and file
      if (payload.workspaceId !== workspaceId || payload.fileId !== selectedFile._id) {
        return;
      }

      // Ignore if update originated from this client
      if (payload.userId === currentUser?._id) return;

      // Track remote content to avoid echoing back in handleContentChange
      lastRemoteContentRef.current = payload.content;

      // Preserve cursor position if editor is mounted
      const editor = editorInstanceRef.current;
      let prevPos = null;
      if (editor) {
        try {
          prevPos = editor.getPosition();
        } catch (e) {}
      }

      setDraftContent(payload.content);

      if (editor && prevPos) {
        setTimeout(() => {
          try {
            editor.setPosition(prevPos);
          } catch (e) {}
        }, 0);
      }

      // Maintain unsaved status: if remote draft differs from DB baseline, mark as unsaved
      if (payload.content !== loadedContentRef.current) {
        setSaveStatus('unsaved');
        if (onUnsavedStatusChange) onUnsavedStatusChange(true);
      } else {
        setSaveStatus('saved');
        if (onUnsavedStatusChange) onUnsavedStatusChange(false);
      }
    };

    socket.on('file:code-update', onCodeUpdate);

    return () => {
      socket.off('file:code-update', onCodeUpdate);
    };
  }, [socket, workspaceId, selectedFile?._id, selectedFile?.type, currentUser?._id, onUnsavedStatusChange]);

  // Detect language based on selected file name
  const language = selectedFile?.name ? getMonacoLanguage(selectedFile.name) : 'plaintext';

  // Phase 7: Active File Tracking on selection change
  useEffect(() => {
    if (!workspaceId || !selectedFile || selectedFile.type !== 'FILE') {
      if (currentFileIdRef.current && workspaceId) {
        emitFileInactive(workspaceId);
        currentFileIdRef.current = null;
      }
      return;
    }

    currentFileIdRef.current = selectedFile._id;
    emitFileActive(workspaceId, selectedFile._id);

    return () => {
      // Clear pending typing timer on unmount / file change
      if (typingTimerRef.current) {
        clearTimeout(typingTimerRef.current);
        typingTimerRef.current = null;
      }
      if (isTypingRef.current && workspaceId && currentFileIdRef.current) {
        emitTypingStop(workspaceId, currentFileIdRef.current);
        isTypingRef.current = false;
      }
      if (workspaceId && currentFileIdRef.current) {
        emitFileInactive(workspaceId);
      }
    };
  }, [workspaceId, selectedFile?._id, selectedFile?.type, emitFileActive, emitFileInactive, emitTypingStop]);

  // Load file content whenever selectedFile changes
  useEffect(() => {
    let isMounted = true;

    if (!selectedFile || selectedFile.type === 'FOLDER') {
      setLoadedContent('');
      setDraftContent('');
      setSaveStatus('saved');
      setErrorMessage('');
      if (onUnsavedStatusChange) onUnsavedStatusChange(false);
      return;
    }

    const loadContent = async () => {
      try {
        setIsLoading(true);
        setErrorMessage('');
        const freshFile = await fileService.getFileById(selectedFile._id);

        if (isMounted) {
          const content = freshFile.content !== undefined ? freshFile.content : '';
          setLoadedContent(content);
          setDraftContent(content);
          setSaveStatus('saved');
          if (onUnsavedStatusChange) onUnsavedStatusChange(false);
        }
      } catch (err) {
        console.error('Error fetching file content:', err);
        if (isMounted) {
          const status = err.response?.status;
          let msg = 'Failed to load file content.';
          if (status === 404) {
            msg = 'File not found. It may have been deleted.';
          } else if (status === 403) {
            msg = 'Access denied. You do not have permission to view this file.';
          } else if (err.response?.data?.message) {
            msg = err.response.data.message;
          }
          setErrorMessage(msg);
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    };

    loadContent();

    return () => {
      isMounted = false;
    };
  }, [selectedFile?._id, selectedFile?.type, onUnsavedStatusChange]);

  // Handle draft changes inside editor & trigger debounced typing and code sync
  const handleContentChange = (newValue) => {
    // Phase 9: If this change event was triggered by applying remote content, do not echo back
    if (lastRemoteContentRef.current !== null && newValue === lastRemoteContentRef.current) {
      lastRemoteContentRef.current = null;
      return;
    }
    lastRemoteContentRef.current = null;

    setDraftContent(newValue);
    if (newValue !== loadedContentRef.current) {
      setSaveStatus('unsaved');
      if (onUnsavedStatusChange) onUnsavedStatusChange(true);
    } else {
      setSaveStatus('saved');
      if (onUnsavedStatusChange) onUnsavedStatusChange(false);
    }

    // Phase 7: Debounced Typing Indicator (1.5s inactivity timeout)
    if (workspaceId && selectedFile && selectedFile.type === 'FILE') {
      if (!isTypingRef.current) {
        isTypingRef.current = true;
        emitTypingStart(workspaceId, selectedFile._id);
      }

      if (typingTimerRef.current) {
        clearTimeout(typingTimerRef.current);
      }

      typingTimerRef.current = setTimeout(() => {
        if (isTypingRef.current) {
          isTypingRef.current = false;
          emitTypingStop(workspaceId, selectedFile._id);
        }
      }, 1500);
    }

    // Phase 9: Real-Time Code Sync with 250ms debounce
    if (workspaceId && selectedFile && selectedFile.type === 'FILE' && isConnected) {
      if (codeChangeTimerRef.current) {
        clearTimeout(codeChangeTimerRef.current);
      }

      codeChangeTimerRef.current = setTimeout(() => {
        emitCodeChange(workspaceId, selectedFile._id, newValue);
      }, 250);
    }
  };

  // Editor Focus & Blur Handlers
  const handleEditorFocus = useCallback(() => {
    if (workspaceId && selectedFile && selectedFile.type === 'FILE') {
      emitEditorFocus(workspaceId, selectedFile._id);
    }
  }, [workspaceId, selectedFile, emitEditorFocus]);

  const handleEditorBlur = useCallback(() => {
    if (workspaceId && selectedFile && selectedFile.type === 'FILE') {
      // Clear typing on blur
      if (typingTimerRef.current) {
        clearTimeout(typingTimerRef.current);
        typingTimerRef.current = null;
      }
      if (isTypingRef.current) {
        isTypingRef.current = false;
        emitTypingStop(workspaceId, selectedFile._id);
      }
      emitEditorBlur(workspaceId, selectedFile._id);
    }
  }, [workspaceId, selectedFile, emitTypingStop, emitEditorBlur]);

  // Discard draft changes and revert to loaded content baseline
  const handleDiscard = () => {
    if (codeChangeTimerRef.current) {
      clearTimeout(codeChangeTimerRef.current);
      codeChangeTimerRef.current = null;
    }
    setDraftContent(loadedContent);
    setSaveStatus('saved');
    setErrorMessage('');
    if (onUnsavedStatusChange) onUnsavedStatusChange(false);

    // Sync reverted content to collaborators
    if (workspaceId && selectedFile && selectedFile.type === 'FILE' && isConnected) {
      emitCodeChange(workspaceId, selectedFile._id, loadedContent);
    }
  };

  // Save content to backend (manual Save button or shortcut)
  const handleSave = useCallback(async () => {
    if (!selectedFile || selectedFile.type === 'FOLDER' || isSaving) return;

    // Clear pending debounce timer
    if (codeChangeTimerRef.current) {
      clearTimeout(codeChangeTimerRef.current);
      codeChangeTimerRef.current = null;
    }

    try {
      setIsSaving(true);
      setSaveStatus('saving');
      setErrorMessage('');

      // Snapshot the exact content being sent to the database
      const contentToSave = draftContent;

      const updatedFile = await fileService.updateFile(selectedFile._id, {
        content: contentToSave,
      });

      // Update baseline to newly saved content
      setLoadedContent(contentToSave);
      loadedContentRef.current = contentToSave;

      // Avoid accidentally overwriting newer drafts with an older save response
      setDraftContent((currentDraft) => {
        if (currentDraft === contentToSave) {
          setSaveStatus('saved');
          if (onUnsavedStatusChange) onUnsavedStatusChange(false);
        } else {
          setSaveStatus('unsaved');
          if (onUnsavedStatusChange) onUnsavedStatusChange(true);
        }
        return currentDraft;
      });

      // Sync confirmed content to collaborators
      emitCodeChange(workspaceId, selectedFile._id, contentToSave);

      if (onFileContentSaved) {
        onFileContentSaved(updatedFile);
      }
    } catch (err) {
      console.error('Error saving file:', err);
      setSaveStatus('error');
      const msg = err.response?.data?.message || 'Failed to save file changes.';
      setErrorMessage(msg);
    } finally {
      setIsSaving(false);
    }
  }, [selectedFile, draftContent, isSaving, workspaceId, emitCodeChange, onFileContentSaved, onUnsavedStatusChange]);

  // Keyboard shortcut Ctrl+S / Cmd+S window listener
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (saveStatus === 'unsaved' && !isSaving && selectedFile && selectedFile.type === 'FILE') {
          handleSave();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleSave, saveStatus, isSaving, selectedFile]);

  // Find other collaborators on the currently selected file
  const fileCollaborators = Object.values(presenceUsers).filter(
    (u) =>
      u.userId !== currentUser?._id &&
      u.isOnline &&
      u.activeFile?.fileId === selectedFile?._id
  );

  const fileTypingUsers = fileCollaborators.filter((u) => u.isTyping);

  // Line count calculation for status bar
  const lineCount = (draftContent.match(/\n/g) || []).length + 1;

  return (
    <div className="w-full min-w-0 min-h-0 flex-1 flex flex-col bg-white rounded-xl border border-gray-200 shadow-xs overflow-hidden h-[540px] sm:h-[600px] lg:h-[680px] min-h-[420px]">
      {/* Editor Toolbar with Active File & Status Badges */}
      <EditorToolbar
        file={selectedFile}
        language={language}
        saveStatus={saveStatus}
        saving={isSaving}
        onSave={handleSave}
        onDiscard={handleDiscard}
      />

      {/* Collaborator Presence & Typing Status Bar */}
      {selectedFile && selectedFile.type === 'FILE' && (fileCollaborators.length > 0 || fileTypingUsers.length > 0) && (
        <div className="px-4 py-1.5 bg-indigo-50/60 border-b border-indigo-100 flex items-center justify-between text-xs text-indigo-800">
          <div className="flex items-center space-x-2">
            {fileTypingUsers.length > 0 ? (
              <span className="inline-flex items-center space-x-1.5 font-medium animate-pulse text-indigo-700">
                <FiEdit3 className="w-3.5 h-3.5" />
                <span>
                  {fileTypingUsers.map((u) => u.name).join(', ')}{' '}
                  {fileTypingUsers.length === 1 ? 'is' : 'are'} typing in this file...
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center space-x-1.5 text-indigo-600">
                <FiEye className="w-3.5 h-3.5" />
                <span>
                  {fileCollaborators.map((u) => u.name).join(', ')}{' '}
                  {fileCollaborators.length === 1 ? 'is' : 'are'} also viewing this file
                </span>
              </span>
            )}
          </div>
          <div className="flex items-center -space-x-1.5">
            {fileCollaborators.map((collab) => (
              <div
                key={collab.userId}
                className="w-5 h-5 rounded-full bg-indigo-600 text-white font-medium text-[10px] flex items-center justify-center border border-white shadow-2xs"
                title={`${collab.name} (${collab.activeFile?.status || 'VIEWING'})`}
              >
                {collab.name?.charAt(0).toUpperCase()}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Error alert banner if save or load error occurs */}
      {errorMessage && (
        <div className="px-4 py-2 bg-red-50 border-b border-red-200 text-xs text-red-700 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <FiAlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage('')}
            className="text-red-500 hover:text-red-700 font-bold ml-2"
          >
            ×
          </button>
        </div>
      )}

      {/* Monaco Code Editor Canvas */}
      <CodeEditor
        file={selectedFile}
        value={draftContent}
        onChange={handleContentChange}
        language={language}
        isLoading={isLoading}
        errorMessage={errorMessage && !draftContent ? errorMessage : ''}
        onSaveShortcut={handleSave}
        onFocus={handleEditorFocus}
        onBlur={handleEditorBlur}
        onMount={(editor) => {
          editorInstanceRef.current = editor;
        }}
        onRetry={() => {
          setErrorMessage('');
          if (selectedFile) {
            setIsLoading(true);
            fileService
              .getFileById(selectedFile._id)
              .then((f) => {
                const c = f.content !== undefined ? f.content : '';
                setLoadedContent(c);
                setDraftContent(c);
                setSaveStatus('saved');
              })
              .catch((err) => setErrorMessage(err.response?.data?.message || 'Failed to load file'))
              .finally(() => setIsLoading(false));
          }
        }}
        readOnly={isSaving}
      />

      {/* Editor Footer Status Bar */}
      {selectedFile && selectedFile.type === 'FILE' && !isLoading && (
        <div className="px-4 py-2 bg-gray-50 border-t border-gray-200 flex items-center justify-between text-xs text-gray-500 shrink-0">
          <div className="flex items-center space-x-3 font-mono text-[11px]">
            <span>
              {lineCount} {lineCount === 1 ? 'line' : 'lines'}
            </span>
            <span>•</span>
            <span>{draftContent.length} chars</span>
          </div>
          <div className="flex items-center space-x-1 text-gray-400 text-[11px]">
            <FiClock className="w-3 h-3" />
            <span>
              Last modified:{' '}
              {selectedFile.updatedAt
                ? new Date(selectedFile.updatedAt).toLocaleTimeString()
                : 'Recently'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

export default EditorPane;
