import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useSocket } from '../../context/SocketContext';
import { getWorkspaceMessages } from '../../services/chatService';
import {
  FiSend,
  FiMessageSquare,
  FiAlertCircle,
  FiX,
  FiClock,
  FiUser,
  FiCornerDownLeft,
} from 'react-icons/fi';

const MAX_MESSAGE_LENGTH = 2000;
const TYPING_DEBOUNCE_MS = 1500;

/**
 * Format timestamp into human-readable string.
 * Example: '10:45 AM' or 'Nov 24, 10:45 AM'
 */
const formatMessageTime = (isoString) => {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (isNaN(date.getTime())) return '';

  const now = new Date();
  const isSameDay =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  if (isSameDay) {
    return timeStr;
  }
  const dateStr = date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `${dateStr}, ${timeStr}`;
};

/**
 * ChatPanel Component (Phase 8)
 * 
 * Provides real-time workspace messaging, history loading, auto-scroll,
 * typing indicators, and message persistence.
 */
const ChatPanel = ({
  workspaceId,
  currentUser,
  presenceUsers = {},
  onClose = null,
}) => {
  const {
    socket,
    isConnected,
    emitChatSend,
    emitChatTypingStart,
    emitChatTypingStop,
  } = useSocket();

  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState('');

  // Map of userId -> userName for members currently typing in chat
  const [typingUsers, setTypingUsers] = useState({});

  const messagesEndRef = useRef(null);
  const messagesContainerRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const isTypingRef = useRef(false);

  // Scroll to bottom helper
  const scrollToBottom = useCallback((smooth = true) => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({
        behavior: smooth ? 'smooth' : 'auto',
        block: 'nearest',
      });
    }
  }, []);

  // Fetch initial message history
  const loadMessageHistory = useCallback(async () => {
    if (!workspaceId) return;

    try {
      setLoading(true);
      setError('');
      const data = await getWorkspaceMessages(workspaceId, { limit: 50 });
      if (data && Array.isArray(data.messages)) {
        setMessages(data.messages);
      }
    } catch (err) {
      console.error('[ChatPanel] Error fetching message history:', err);
      setError(
        err.response?.data?.message || 'Failed to load chat history. Please try again.'
      );
    } finally {
      setLoading(false);
      // Immediate scroll to bottom after initial load
      setTimeout(() => scrollToBottom(false), 50);
    }
  }, [workspaceId, scrollToBottom]);

  useEffect(() => {
    loadMessageHistory();
  }, [loadMessageHistory]);

  // Subscribe to real-time chat socket events
  useEffect(() => {
    if (!socket) return;

    // Handle incoming chat message
    const onChatMessage = (incomingMsg) => {
      if (!incomingMsg || incomingMsg.workspaceId !== workspaceId) return;

      setMessages((prev) => {
        // Prevent duplicate message IDs
        if (prev.some((m) => m._id === incomingMsg._id)) {
          return prev;
        }
        return [...prev, incomingMsg];
      });

      // Clear typing indicator for the sender if present
      if (incomingMsg.sender?._id) {
        setTypingUsers((prev) => {
          if (!prev[incomingMsg.sender._id]) return prev;
          const next = { ...prev };
          delete next[incomingMsg.sender._id];
          return next;
        });
      }

      // Check if user is scrolled near the bottom; if so, auto-scroll down
      const container = messagesContainerRef.current;
      const shouldAutoScroll =
        !container ||
        container.scrollHeight - container.scrollTop - container.clientHeight < 120 ||
        incomingMsg.sender?._id === currentUser?._id;

      if (shouldAutoScroll) {
        setTimeout(() => scrollToBottom(true), 50);
      }
    };

    // Handle typing indicator updates
    const onChatTyping = (payload) => {
      if (!payload || payload.workspaceId !== workspaceId) return;
      const { userId, userName, isTyping } = payload;

      // Ignore current user's own typing broadcasts
      if (userId === currentUser?._id) return;

      setTypingUsers((prev) => {
        const next = { ...prev };
        if (isTyping) {
          next[userId] = userName || 'Collaborator';
        } else {
          delete next[userId];
        }
        return next;
      });
    };

    socket.on('chat:message', onChatMessage);
    socket.on('chat:typing', onChatTyping);

    return () => {
      socket.off('chat:message', onChatMessage);
      socket.off('chat:typing', onChatTyping);
    };
  }, [socket, workspaceId, currentUser?._id, scrollToBottom]);

  // Clean up typing indicator timers on unmount
  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
      if (isTypingRef.current && workspaceId) {
        emitChatTypingStop(workspaceId);
        isTypingRef.current = false;
      }
    };
  }, [workspaceId, emitChatTypingStop]);

  // Handle typing input changes with debounce
  const handleInputChange = (e) => {
    const text = e.target.value;
    setInputText(text);
    if (sendError) setSendError('');

    if (!isConnected || !workspaceId) return;

    if (text.trim().length > 0) {
      // Emit typing start if not already marked typing
      if (!isTypingRef.current) {
        isTypingRef.current = true;
        emitChatTypingStart(workspaceId);
      }

      // Reset debounce timer
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }

      typingTimeoutRef.current = setTimeout(() => {
        if (isTypingRef.current) {
          emitChatTypingStop(workspaceId);
          isTypingRef.current = false;
        }
      }, TYPING_DEBOUNCE_MS);
    } else {
      // Input was cleared: emit stop immediately
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
      if (isTypingRef.current) {
        emitChatTypingStop(workspaceId);
        isTypingRef.current = false;
      }
    }
  };

  // Handle message sending
  const handleSendMessage = async (e) => {
    if (e) e.preventDefault();

    const trimmed = inputText.trim();
    if (!trimmed || isSending) return;

    if (trimmed.length > MAX_MESSAGE_LENGTH) {
      setSendError(`Message exceeds maximum limit of ${MAX_MESSAGE_LENGTH} characters`);
      return;
    }

    if (!isConnected) {
      setSendError('Cannot send message: Real-time connection is offline');
      return;
    }

    // Stop typing state immediately on send
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }
    if (isTypingRef.current) {
      emitChatTypingStop(workspaceId);
      isTypingRef.current = false;
    }

    try {
      setIsSending(true);
      setSendError('');

      const response = await emitChatSend(workspaceId, trimmed);

      if (response && response.success) {
        setInputText('');
        scrollToBottom(true);
      } else {
        setSendError(response?.message || 'Failed to send message');
      }
    } catch (err) {
      console.error('[ChatPanel] Error sending message:', err);
      setSendError('Failed to send message. Please try again.');
    } finally {
      setIsSending(false);
    }
  };

  // Handle Enter key for quick send (Shift+Enter creates a new line)
  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  // Helper to construct typing banner text
  const typingUserNames = Object.values(typingUsers);
  let typingBannerText = '';
  if (typingUserNames.length === 1) {
    typingBannerText = `${typingUserNames[0]} is typing...`;
  } else if (typingUserNames.length === 2) {
    typingBannerText = `${typingUserNames[0]} and ${typingUserNames[1]} are typing...`;
  } else if (typingUserNames.length > 2) {
    typingBannerText = `${typingUserNames[0]} and ${typingUserNames.length - 1} others are typing...`;
  }

  return (
    <div className="flex flex-col h-full bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden min-w-0">
      {/* Chat Header */}
      <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between bg-gray-50/70">
        <div className="flex items-center space-x-2.5">
          <div className="p-2 bg-indigo-50 text-indigo-600 rounded-lg">
            <FiMessageSquare className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-gray-900 leading-none">
              Workspace Chat
            </h3>
            <span className="text-[11px] text-gray-500 font-medium">
              {isConnected ? (
                <span className="inline-flex items-center space-x-1 text-emerald-600">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                  <span>Live</span>
                </span>
              ) : (
                <span className="inline-flex items-center space-x-1 text-gray-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-gray-300"></span>
                  <span>Offline</span>
                </span>
              )}
            </span>
          </div>
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition cursor-pointer"
            title="Close chat"
          >
            <FiX className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Message List Body */}
      <div
        ref={messagesContainerRef}
        className="flex-1 p-4 overflow-y-auto space-y-3 min-h-0 bg-slate-50/40"
      >
        {loading ? (
          <div className="h-full flex flex-col items-center justify-center py-12 text-gray-400 space-y-2">
            <svg className="animate-spin h-6 w-6 text-indigo-600" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
            </svg>
            <span className="text-xs font-medium">Loading chat history...</span>
          </div>
        ) : error ? (
          <div className="h-full flex flex-col items-center justify-center py-8 px-4 text-center">
            <div className="p-3 bg-red-50 text-red-600 rounded-full mb-2">
              <FiAlertCircle className="w-5 h-5" />
            </div>
            <p className="text-xs text-red-600 mb-3">{error}</p>
            <button
              type="button"
              onClick={loadMessageHistory}
              className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-medium transition cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center py-12 px-4 text-center text-gray-400">
            <div className="w-12 h-12 rounded-full bg-indigo-50 text-indigo-400 flex items-center justify-center mb-2">
              <FiMessageSquare className="w-6 h-6" />
            </div>
            <p className="text-sm font-medium text-gray-700">No messages yet</p>
            <p className="text-xs text-gray-400 mt-1 max-w-xs">
              Be the first to say hello to your workspace collaborators!
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMe = msg.sender?._id === currentUser?._id;
            const senderName = isMe ? 'You' : msg.sender?.name || 'Collaborator';
            const initials = (msg.sender?.name || 'U')
              .split(' ')
              .map((n) => n[0])
              .join('')
              .toUpperCase()
              .slice(0, 2);

            return (
              <div
                key={msg._id}
                className={`flex flex-col ${isMe ? 'items-end' : 'items-start'} max-w-full`}
              >
                {/* Sender Name & Timestamp */}
                <div className="flex items-center space-x-1.5 mb-1 px-1 text-[11px] text-gray-400">
                  <span className={`font-semibold ${isMe ? 'text-indigo-600' : 'text-gray-700'}`}>
                    {senderName}
                  </span>
                  <span>•</span>
                  <span>{formatMessageTime(msg.createdAt)}</span>
                </div>

                {/* Message Bubble */}
                <div className={`flex items-end gap-2 max-w-[85%] ${isMe ? 'flex-row-reverse' : 'flex-row'}`}>
                  {!isMe && (
                    <div
                      className="w-7 h-7 rounded-full bg-slate-200 text-slate-700 font-semibold text-[11px] flex items-center justify-center shrink-0 shadow-2xs"
                      title={msg.sender?.email || msg.sender?.name}
                    >
                      {initials}
                    </div>
                  )}

                  <div
                    className={`rounded-2xl px-3.5 py-2 text-xs leading-relaxed wrap-break-word ${
                      isMe
                        ? 'bg-indigo-600 text-white rounded-br-xs shadow-2xs'
                        : 'bg-white text-gray-900 border border-gray-200 rounded-bl-xs shadow-2xs'
                    }`}
                  >
                    <p className="whitespace-pre-wrap select-text">{msg.content}</p>
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Typing Indicator Bar */}
      {typingBannerText && (
        <div className="px-4 py-1.5 bg-indigo-50/70 border-t border-indigo-100/60 flex items-center space-x-2 text-xs text-indigo-700 font-medium animate-pulse">
          <span className="flex space-x-1">
            <span className="w-1.5 h-1.5 bg-indigo-600 rounded-full animate-bounce [animation-delay:-0.3s]"></span>
            <span className="w-1.5 h-1.5 bg-indigo-600 rounded-full animate-bounce [animation-delay:-0.15s]"></span>
            <span className="w-1.5 h-1.5 bg-indigo-600 rounded-full animate-bounce"></span>
          </span>
          <span className="text-[11px]">{typingBannerText}</span>
        </div>
      )}

      {/* Error notification banner */}
      {sendError && (
        <div className="px-4 py-2 bg-red-50 border-t border-red-200 flex items-center justify-between text-xs text-red-700">
          <div className="flex items-center space-x-1.5">
            <FiAlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{sendError}</span>
          </div>
          <button
            type="button"
            onClick={() => setSendError('')}
            className="p-0.5 text-red-500 hover:text-red-700"
          >
            <FiX className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Chat Input Footer */}
      <form
        onSubmit={handleSendMessage}
        className="p-3 border-t border-gray-200 bg-white space-y-1.5"
      >
        <div className="relative flex items-center">
          <textarea
            rows={2}
            value={inputText}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            placeholder={
              isConnected ? 'Type a message... (Press Enter to send)' : 'Connecting to chat...'
            }
            disabled={!isConnected || isSending}
            maxLength={MAX_MESSAGE_LENGTH}
            className="w-full resize-none pr-12 pl-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-hidden disabled:bg-gray-50 disabled:text-gray-400 transition"
          />

          <button
            type="submit"
            disabled={!isConnected || isSending || !inputText.trim()}
            className="absolute right-2.5 bottom-2.5 p-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-gray-200 disabled:text-gray-400 text-white rounded-lg transition shadow-2xs cursor-pointer flex items-center justify-center"
            title="Send message"
          >
            {isSending ? (
              <svg className="animate-spin h-3.5 w-3.5 text-white" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
              </svg>
            ) : (
              <FiSend className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        <div className="flex items-center justify-between text-[10px] text-gray-400 px-1">
          <span className="flex items-center space-x-1">
            <FiCornerDownLeft className="w-3 h-3" />
            <span>Enter to send, Shift+Enter for new line</span>
          </span>
          <span
            className={
              inputText.length > 1800
                ? 'text-amber-600 font-semibold'
                : 'text-gray-400'
            }
          >
            {inputText.length} / {MAX_MESSAGE_LENGTH}
          </span>
        </div>
      </form>
    </div>
  );
};

export default ChatPanel;
