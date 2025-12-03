import { useState, useRef, useEffect, useCallback } from 'react';
import type { DragEvent } from 'react';
import { Send, Bot, User, MessageSquare, PanelLeftClose, PanelLeftOpen, Plus, Upload, File, X, ChevronDown, LogIn, LogOut, FileText, Image, FileSpreadsheet, Trash2 } from 'lucide-react';
import { streamMessageFromClaude, getClaudeApiKey, AVAILABLE_MODELS, getSelectedModel, saveSelectedModel, processFileForUpload, type ModelId, type FileAttachment } from '../services/claudeApi';
import { getDataSourceContext, formatContextForLLM } from '../services/dataSourceService';
import {
  getChatSessions,
  createChatSession,
  deleteChatSession,
  updateChatSessionTitle,
  getMessages,
  saveMessage,
  getRecentConversations,
  formatConversationsForAI,
  type ChatSession,
  type ChatMessage,
} from '../services/supabase';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useAuth } from '../App';

// 비로그인 사용자 제한 설정
const GUEST_MESSAGE_LIMIT = 3; // 세션당 메시지 제한

interface AttachedFile {
  name: string;
  type: string;
  isImage: boolean;
  size: number;
}

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  attachments?: AttachedFile[];
}

export default function HomePage() {
  const { user, showLoginModal, logout } = useAuth();
  const [isArchiveOpen, setIsArchiveOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [selectedModel, setSelectedModel] = useState<ModelId>(() => getSelectedModel());
  const [showModelDropdown, setShowModelDropdown] = useState(false);

  // API 키는 환경 변수에서만 가져옴
  const apiKey = getClaudeApiKey() || '';

  const [messages, setMessages] = useState<Message[]>([
    {
      id: '1',
      role: 'assistant',
      content: '안녕하세요! 저는 Claude AI 기반 데이터 분석 어시스턴트입니다.\n연결된 데이터 소스를 기반으로 인사이트를 분석해 드릴 수 있어요. 무엇을 도와드릴까요?',
      timestamp: new Date()
    }
  ]);
  const [inputValue, setInputValue] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [streamingContent, setStreamingContent] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // 비로그인 사용자 메시지 카운트 (백그라운드)
  const [sessionMessageCount, setSessionMessageCount] = useState(0);
  const isLimitReached = !user && sessionMessageCount >= GUEST_MESSAGE_LIMIT;

  // 채팅 세션 관리
  const [chatSessions, setChatSessions] = useState<ChatSession[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [conversationContext, setConversationContext] = useState<string>('');

  // 채팅 세션 목록 불러오기
  useEffect(() => {
    if (!user) {
      setChatSessions([]);
      setCurrentSessionId(null);
      return;
    }

    const loadSessions = async () => {
      try {
        const sessions = await getChatSessions(user.id);
        setChatSessions(sessions);
      } catch (error) {
        console.error('Failed to load chat sessions:', error);
      }
    };

    loadSessions();
  }, [user]);

  // 최근 대화 컨텍스트 로드 (AI 주입용)
  useEffect(() => {
    if (!user) {
      setConversationContext('');
      return;
    }

    const loadConversationContext = async () => {
      try {
        const conversations = await getRecentConversations(user.id, 20);
        const contextStr = formatConversationsForAI(conversations);
        setConversationContext(contextStr);
      } catch (error) {
        console.error('Failed to load conversation context:', error);
      }
    };

    loadConversationContext();
  }, [user]);

  // 세션 선택 시 메시지 불러오기
  const handleSelectSession = async (sessionId: string) => {
    if (!user) return;
    setCurrentSessionId(sessionId);

    try {
      const dbMessages = await getMessages(sessionId);
      const loadedMessages: Message[] = dbMessages.map((m: ChatMessage) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        timestamp: new Date(m.created_at),
      }));

      // 초기 인사 메시지 + 불러온 메시지
      setMessages([
        {
          id: '1',
          role: 'assistant',
          content: '안녕하세요! 저는 Claude AI 기반 데이터 분석 어시스턴트입니다.\n연결된 데이터 소스를 기반으로 인사이트를 분석해 드릴 수 있어요. 무엇을 도와드릴까요?',
          timestamp: new Date()
        },
        ...loadedMessages
      ]);
    } catch (error) {
      console.error('Failed to load messages:', error);
    }
  };

  // 새 대화 시작
  const handleNewChat = () => {
    setCurrentSessionId(null);
    setMessages([
      {
        id: '1',
        role: 'assistant',
        content: '안녕하세요! 저는 Claude AI 기반 데이터 분석 어시스턴트입니다.\n연결된 데이터 소스를 기반으로 인사이트를 분석해 드릴 수 있어요. 무엇을 도와드릴까요?',
        timestamp: new Date()
      }
    ]);
  };

  // 세션 삭제
  const handleDeleteSession = async (sessionId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm('이 대화를 삭제하시겠습니까?')) return;

    try {
      await deleteChatSession(sessionId);
      setChatSessions(prev => prev.filter(s => s.id !== sessionId));
      if (currentSessionId === sessionId) {
        handleNewChat();
      }
    } catch (error) {
      console.error('Failed to delete session:', error);
    }
  };

  // 상대적 날짜 포맷
  const formatRelativeDate = (dateStr: string) => {
    const date = new Date(dateStr);
    const now = new Date();
    const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays === 0) return '오늘';
    if (diffDays === 1) return '어제';
    if (diffDays < 7) return `${diffDays}일 전`;
    if (diffDays < 30) return `${Math.floor(diffDays / 7)}주 전`;
    return date.toLocaleDateString('ko-KR');
  };

  // AI를 통해 대화 제목 생성 (비동기, UI 블로킹 없음)
  const generateSessionTitle = async (sessionId: string, userMessage: string, aiResponse: string) => {
    try {
      const titlePrompt = `다음 대화의 내용을 바탕으로 15자 이내의 간결한 한국어 제목을 만들어주세요.
제목만 출력하고 다른 설명은 하지 마세요. 따옴표나 기호 없이 제목 텍스트만 출력하세요.

사용자: ${userMessage.substring(0, 200)}
AI: ${aiResponse.substring(0, 300)}

제목:`;

      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({
          model: 'claude-3-5-haiku-20241022', // 빠른 모델 사용
          max_tokens: 50,
          messages: [{ role: 'user', content: titlePrompt }],
        }),
      });

      if (!response.ok) {
        throw new Error('Title generation failed');
      }

      const data = await response.json();
      const generatedTitle = data.content?.[0]?.text?.trim() || '새 대화';

      // 제목이 너무 길면 자르기
      const finalTitle = generatedTitle.length > 30
        ? generatedTitle.substring(0, 30) + '...'
        : generatedTitle;

      // DB 업데이트
      await updateChatSessionTitle(sessionId, finalTitle);

      // 로컬 상태 업데이트
      setChatSessions(prev =>
        prev.map(s => s.id === sessionId ? { ...s, title: finalTitle } : s)
      );

      console.log('[Title Generated]', finalTitle);
    } catch (error) {
      console.error('Failed to generate session title:', error);
      // 실패 시 첫 메시지로 대체
      const fallbackTitle = userMessage.length > 25
        ? userMessage.substring(0, 25) + '...'
        : userMessage;

      try {
        await updateChatSessionTitle(sessionId, fallbackTitle);
        setChatSessions(prev =>
          prev.map(s => s.id === sessionId ? { ...s, title: fallbackTitle } : s)
        );
      } catch {
        // 무시
      }
    }
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isTyping]);

  // 드롭다운 외부 클릭 시 닫기
  useEffect(() => {
    const handleClickOutside = () => {
      setShowModelDropdown(false);
      setShowUserMenu(false);
    };
    if (showModelDropdown || showUserMenu) {
      document.addEventListener('click', handleClickOutside);
      return () => document.removeEventListener('click', handleClickOutside);
    }
  }, [showModelDropdown, showUserMenu]);

  // Drag & Drop Handlers
  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    // Only turn off if leaving the main container
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const droppedFiles = Array.from(e.dataTransfer.files);
      setFiles(prev => [...prev, ...droppedFiles]);
    }
  };

  const removeFile = (index: number) => {
    setFiles(prev => prev.filter((_, i) => i !== index));
  };

  const handleModelChange = (model: ModelId) => {
    setSelectedModel(model);
    saveSelectedModel(model);
    setShowModelDropdown(false);
  };

  const handleSend = useCallback(async () => {
    if (!inputValue.trim() && files.length === 0) return;

    // 비로그인 사용자 제한 확인 - 3회 소모 시 로그인 모달 표시
    if (!user && sessionMessageCount >= GUEST_MESSAGE_LIMIT) {
      showLoginModal();
      return;
    }

    // API 키 확인 (환경 변수에서 가져옴)
    if (!apiKey) {
      const errorResponse: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: '서비스 설정 오류: API 키가 구성되지 않았습니다. 관리자에게 문의하세요.',
        timestamp: new Date()
      };
      setMessages(prev => [...prev, errorResponse]);
      return;
    }

    // 파일 처리
    let processedFiles: FileAttachment[] = [];
    const attachedFiles: AttachedFile[] = [];
    
    if (files.length > 0) {
      try {
        // 파일들을 병렬로 처리
        processedFiles = await Promise.all(files.map(f => processFileForUpload(f)));
        
        // 첨부 파일 메타데이터 저장
        files.forEach((f, idx) => {
          attachedFiles.push({
            name: f.name,
            type: f.type,
            isImage: processedFiles[idx]?.isImage || false,
            size: f.size,
          });
        });
      } catch (error) {
        console.error('파일 처리 오류:', error);
      }
    }

    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: inputValue,
      timestamp: new Date(),
      attachments: attachedFiles.length > 0 ? attachedFiles : undefined,
    };

    const currentFiles = [...files]; // 파일 참조 보관
    setMessages(prev => [...prev, userMessage]);
    setInputValue('');
    setFiles([]);
    setIsTyping(true);
    setStreamingContent('');

    try {
      // Claude API 호출을 위한 메시지 히스토리 구성
      const chatHistory = [...messages, userMessage]
        .filter(m => m.id !== '1') // 초기 인사 메시지 제외
        .map(m => ({
          role: m.role,
          content: m.content
        }));

      let fullResponse = '';

      // 시스템 프롬프트 구성
      let systemPrompt: string | undefined = undefined;

      // 로그인 사용자: 세션 생성/업데이트 및 메시지 저장
      let sessionId = currentSessionId;
      let isNewSession = false;
      if (user) {
        try {
          // 새 대화인 경우 세션 생성 (임시 제목 사용)
          if (!sessionId) {
            isNewSession = true;
            const tempTitle = '새 대화...';
            const newSession = await createChatSession(user.id, tempTitle);
            sessionId = newSession.id;
            setCurrentSessionId(sessionId);
            setChatSessions(prev => [newSession, ...prev]);
          }

          // 사용자 메시지 DB 저장
          await saveMessage(sessionId, 'user', inputValue);
        } catch (error) {
          console.error('Failed to save user message:', error);
        }

        // 로그인 사용자: 데이터 소스 컨텍스트 + 이전 대화 컨텍스트 주입
        try {
          const dataContext = await getDataSourceContext(user.id);
          const contextMarkdown = formatContextForLLM(dataContext);

          systemPrompt = `당신은 Factory AX - 산업 데이터 분석 AI 플랫폼의 어시스턴트입니다.
사용자의 요청에 따라 다음 작업을 수행할 수 있습니다:
- 데이터 분석 및 인사이트 제공
- 온톨로지/데이터 구조 설계 및 최적화 제안
- API 디자인 및 데이터 모델링 조언
- 이상 징후 탐지 및 예측
- 보고서 작성 지원

${contextMarkdown}
${conversationContext}

## 지침
- 위 데이터 소스 정보를 기반으로 구체적이고 실용적인 답변을 제공하세요.
- 연결된 데이터가 없는 경우, [API 연결] 메뉴에서 데이터 소스를 먼저 추가하도록 안내하세요.
- 필드명, 데이터 타입, 관계 정보를 정확히 참조하세요.
- 샘플 데이터를 활용하여 구체적인 예시를 들어 설명하세요.
- 이전 대화 기록이 있다면 맥락을 파악하여 일관성 있게 답변하세요.
- 한국어로 친절하게 답변하세요.`;
        } catch (error) {
          console.warn('[HomePage] Failed to load data source context:', error);
        }
      }

      await streamMessageFromClaude(
        apiKey,
        chatHistory,
        selectedModel,
        (chunk) => {
          fullResponse += chunk;
          setStreamingContent(fullResponse);
        },
        systemPrompt, // 데이터 소스 컨텍스트 포함
        undefined, // contextOptions
        currentFiles.length > 0 ? processedFiles : undefined // 파일 첨부
      );

      // 스트리밍 완료 후 메시지 추가
      const aiResponse: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: fullResponse,
        timestamp: new Date()
      };
      setMessages(prev => [...prev, aiResponse]);
      setStreamingContent('');

      // 로그인 사용자: AI 응답 DB 저장 + 새 세션이면 제목 생성
      if (user && sessionId) {
        try {
          await saveMessage(sessionId, 'assistant', fullResponse);

          // 새 세션인 경우 AI에게 제목 생성 요청
          if (isNewSession) {
            generateSessionTitle(sessionId, inputValue, fullResponse);
          }
        } catch (error) {
          console.error('Failed to save AI response:', error);
        }
      }

      // 비로그인 사용자 메시지 카운트 증가
      if (!user) {
        const newCount = sessionMessageCount + 1;
        setSessionMessageCount(newCount);

        // 3회 소모 시 자동으로 로그인 모달 표시
        if (newCount >= GUEST_MESSAGE_LIMIT) {
          showLoginModal();
        }
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : '알 수 없는 오류가 발생했습니다.';
      const aiResponse: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: `오류가 발생했습니다: ${errorMessage}\n\nAPI 키를 확인하거나 다시 시도해주세요.`,
        timestamp: new Date()
      };
      setMessages(prev => [...prev, aiResponse]);
      setStreamingContent('');
    } finally {
      setIsTyping(false);
    }
  }, [inputValue, files, apiKey, messages, selectedModel, user, sessionMessageCount, showLoginModal, currentSessionId, conversationContext]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleSuggestionClick = (text: string) => {
    setInputValue(text);
  };

  const suggestions = [
    "📊 지난달 매출 추이 분석해줘",
    "⚠️ 어제 발생한 이상 데이터 있어?",
    "📈 다음 달 예상 트래픽 예측해줘",
    "📝 주간 리포트 생성해줘"
  ];

  return (
    <div className="chat-layout">
      {/* Archive Sidebar Panel */}
      <div className={`archive-panel ${isArchiveOpen ? 'open' : ''}`}>
        <div className="archive-header">
          <button className="new-chat-btn" onClick={handleNewChat}>
            <Plus size={16} />
            <span>새로운 분석 시작</span>
          </button>
        </div>
        <div className="archive-content">
          <div className="archive-label">최근 대화 ({chatSessions.length})</div>
          <ul className="archive-list">
            {chatSessions.length === 0 ? (
              <li className="archive-empty">
                {user ? '저장된 대화가 없습니다' : '로그인하면 대화가 저장됩니다'}
              </li>
            ) : (
              chatSessions.map((session) => (
                <li
                  key={session.id}
                  className={`archive-item ${currentSessionId === session.id ? 'active' : ''}`}
                  onClick={() => handleSelectSession(session.id)}
                >
                  <MessageSquare size={16} className="archive-icon" />
                  <div className="archive-info">
                    <span className="archive-title">{session.title}</span>
                    <span className="archive-date">{formatRelativeDate(session.updated_at)}</span>
                  </div>
                  <button
                    className="archive-delete-btn"
                    onClick={(e) => handleDeleteSession(session.id, e)}
                    title="삭제"
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      </div>

      {/* Main Chat Area with Drag Events */}
      <div 
        className="chat-main"
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {/* Drag Overlay */}
        {isDragging && (
          <div className="drag-overlay">
            <div className="drag-content">
              <Upload size={48} />
              <h3>파일을 여기에 놓으세요</h3>
              <p>CSV, Excel, JSON 파일을 분석할 수 있습니다</p>
            </div>
          </div>
        )}

        <header className="chat-header-toolbar">
          <button
            className="toggle-archive-btn"
            onClick={() => setIsArchiveOpen(!isArchiveOpen)}
            title={isArchiveOpen ? '대화 목록 닫기' : '대화 목록 열기'}
          >
            {isArchiveOpen ? <PanelLeftClose size={20} /> : <PanelLeftOpen size={20} />}
          </button>
          {isArchiveOpen ? null : (
            <span className="toolbar-title">
              {currentSessionId
                ? chatSessions.find(s => s.id === currentSessionId)?.title || '대화'
                : '새로운 대화'}
            </span>
          )}
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '12px' }}>
            {/* User Button in Header */}
            {user ? (
              <div style={{ position: 'relative' }}>
                <button
                  className="header-user-btn"
                  onClick={(e) => { e.stopPropagation(); setShowUserMenu(!showUserMenu); }}
                  title={user.email || '사용자'}
                >
                  <div className="header-user-avatar">
                    {user.email?.charAt(0).toUpperCase()}
                  </div>
                </button>
                {showUserMenu && (
                  <div className="header-user-menu">
                    <div className="header-user-email">{user.email}</div>
                    <button onClick={() => { logout(); setShowUserMenu(false); }}>
                      <LogOut size={16} />
                      로그아웃
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <button className="header-login-btn" onClick={showLoginModal}>
                <LogIn size={16} />
                <span>로그인</span>
              </button>
            )}
          </div>
        </header>

        <div className="chat-messages-container">
          <div className="chat-messages">
            {messages.map((msg) => (
              <div key={msg.id} className={`message-wrapper ${msg.role}`}>
                <div className={`avatar ${msg.role}`}>
                  {msg.role === 'assistant' ? <Bot size={20} /> : <User size={20} />}
                </div>
                <div className="message-bubble">
                  {/* 첨부 파일 표시 (사용자 메시지에만) */}
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="message-attachments">
                      {msg.attachments.map((file, idx) => (
                        <div key={idx} className={`attachment-item ${file.isImage ? 'image' : 'document'}`}>
                          <div className="attachment-icon">
                            {file.isImage ? (
                              <Image size={16} />
                            ) : file.name.endsWith('.csv') || file.name.endsWith('.xlsx') ? (
                              <FileSpreadsheet size={16} />
                            ) : (
                              <FileText size={16} />
                            )}
                          </div>
                          <div className="attachment-info">
                            <span className="attachment-name">{file.name}</span>
                            <span className="attachment-size">
                              {file.size < 1024 
                                ? `${file.size} B` 
                                : file.size < 1024 * 1024 
                                  ? `${(file.size / 1024).toFixed(1)} KB`
                                  : `${(file.size / (1024 * 1024)).toFixed(1)} MB`
                              }
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {/* 메시지 내용 */}
                  {msg.content && (
                <div className="message-content markdown-body">
                  {msg.role === 'assistant' ? (
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>
                      {msg.content}
                    </ReactMarkdown>
                  ) : (
                    msg.content
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {/* 스트리밍 중인 메시지 표시 */}
            {isTyping && (
              <div className="message-wrapper assistant">
                <div className="avatar assistant">
                  <Bot size={20} />
                </div>
                <div className="message-content markdown-body">
                  {streamingContent ? (
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>
                      {streamingContent}
                    </ReactMarkdown>
                  ) : (
                    <div className="typing-dots">
                      <div className="typing-dot"></div>
                      <div className="typing-dot"></div>
                      <div className="typing-dot"></div>
                    </div>
                  )}
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>
        </div>

        <div className="chat-input-area">
          {/* File Preview List */}
          {files.length > 0 && (
            <div className="file-preview-list">
              {files.map((file, index) => (
                <div key={index} className="file-chip">
                  <File size={14} />
                  <span className="file-name">{file.name}</span>
                  <button onClick={() => removeFile(index)} className="remove-file-btn">
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="suggestions">
            {suggestions.map((suggestion, idx) => (
              <button 
                key={idx} 
                className="suggestion-chip"
                onClick={() => handleSuggestionClick(suggestion)}
              >
                {suggestion}
              </button>
            ))}
          </div>
          
          {/* Model Selector - 입력창 위에 배치 */}
          <div style={{ maxWidth: '1000px', margin: '0 auto 8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ position: 'relative' }}>
              <button
                onClick={(e) => { e.stopPropagation(); setShowModelDropdown(!showModelDropdown); }}
                title="모델 선택"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  background: 'var(--bg-secondary, #f5f5f5)',
                  border: '1px solid var(--border, #e0e0e0)',
                  borderRadius: '16px',
                  cursor: 'pointer',
                  fontSize: '13px',
                  color: 'var(--text-secondary, #666)',
                  whiteSpace: 'nowrap',
                  transition: 'all 0.2s',
                }}
              >
                <Bot size={14} />
                <span>{AVAILABLE_MODELS.find(m => m.id === selectedModel)?.name || 'Model'}</span>
                <ChevronDown size={14} style={{ opacity: 0.6 }} />
              </button>
              {showModelDropdown && (
                <div
                  style={{
                    position: 'absolute',
                    bottom: '100%',
                    left: 0,
                    marginBottom: '8px',
                    background: 'white',
                    border: '1px solid var(--border, #e0e0e0)',
                    borderRadius: '12px',
                    boxShadow: '0 4px 20px rgba(0,0,0,0.15)',
                    minWidth: '240px',
                    zIndex: 1000,
                    overflow: 'hidden',
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  {AVAILABLE_MODELS.map(model => (
                    <button
                      key={model.id}
                      onClick={() => handleModelChange(model.id)}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'flex-start',
                        width: '100%',
                        padding: '12px 16px',
                        border: 'none',
                        background: selectedModel === model.id ? 'var(--bg-secondary, #f5f5f5)' : 'transparent',
                        cursor: 'pointer',
                        textAlign: 'left',
                        transition: 'background 0.15s',
                      }}
                      onMouseEnter={(e) => {
                        if (selectedModel !== model.id) {
                          e.currentTarget.style.background = 'var(--bg-hover, #fafafa)';
                        }
                      }}
                      onMouseLeave={(e) => {
                        if (selectedModel !== model.id) {
                          e.currentTarget.style.background = 'transparent';
                        }
                      }}
                    >
                      <span style={{ fontWeight: 500, color: 'var(--text-primary, #333)', fontSize: '14px' }}>{model.name}</span>
                      <span style={{ fontSize: '12px', color: 'var(--text-muted, #999)', marginTop: '2px' }}>{model.description}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

          </div>

          <div className="input-wrapper" onClick={isLimitReached ? showLoginModal : undefined}>
            <input
              type="text"
              className="chat-input"
              placeholder={isLimitReached ? "로그인 후 계속 대화할 수 있습니다" : "데이터에 대해 무엇이든 물어보세요..."}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={isLimitReached ? showLoginModal : handleKeyDown}
              style={isLimitReached ? { cursor: 'pointer' } : undefined}
              readOnly={isLimitReached}
            />
            <button
              className="send-btn"
              onClick={isLimitReached ? showLoginModal : handleSend}
              disabled={(!inputValue.trim() && files.length === 0) || isTyping}
            >
              {isLimitReached ? <LogIn size={18} /> : <Send size={18} />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
