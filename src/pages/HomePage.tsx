import { useState, useRef, useEffect, useCallback } from 'react';
import type { DragEvent } from 'react';
import { Send, Bot, User, MessageSquare, PanelLeftClose, PanelLeftOpen, Plus, Upload, File, X, Settings, Key, ChevronDown, LogIn, LogOut, FileText, Image, FileSpreadsheet } from 'lucide-react';
import { streamMessageFromClaude, getClaudeApiKey, saveClaudeApiKey, AVAILABLE_MODELS, getSelectedModel, saveSelectedModel, processFileForUpload, type ModelId, type FileAttachment } from '../services/claudeApi';
import { supabase } from '../services/supabase';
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
  const [showApiKeyModal, setShowApiKeyModal] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [apiKey, setApiKey] = useState(() => {
    return getClaudeApiKey() || '';
  });
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [selectedModel, setSelectedModel] = useState<ModelId>(() => getSelectedModel());
  const [showModelDropdown, setShowModelDropdown] = useState(false);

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

  const chatArchives = [
    { id: 1, title: '지난달 매출 분석', date: '오늘' },
    { id: 2, title: 'Sensor-A 이상 징후', date: '어제' },
    { id: 3, title: '주간 리포트 생성', date: '지난주' },
    { id: 4, title: '데이터 연결 오류 해결', date: '지난주' },
  ];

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

  const handleSaveApiKey = () => {
    if (apiKeyInput.trim()) {
      saveClaudeApiKey(apiKeyInput.trim());
      setApiKey(apiKeyInput.trim());
      setShowApiKeyModal(false);
      setApiKeyInput('');
    }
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

    // API 키 확인
    if (!apiKey) {
      setShowApiKeyModal(true);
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

      // MCP 모드 옵션 구성 (로그인 사용자는 자동으로 MCP 사용)
      let mcpOptions = undefined;
      if (user) {
        const { data: sessionData } = await supabase.auth.getSession();
        if (sessionData.session?.access_token) {
          mcpOptions = {
            enabled: true,
            authToken: sessionData.session.access_token,
          };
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
        undefined, // systemPrompt
        undefined, // contextOptions
        currentFiles.length > 0 ? processedFiles : undefined, // 파일 첨부
        mcpOptions // MCP 옵션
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
  }, [inputValue, files, apiKey, messages, selectedModel, user, sessionMessageCount, showLoginModal]);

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
      {/* API Key Modal */}
      {showApiKeyModal && (
        <div className="modal-overlay" onClick={() => setShowApiKeyModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2><Key size={20} /> Claude API 키 설정</h2>
            </div>
            <div className="form-group">
              <label htmlFor="api-key">API 키</label>
              <input
                id="api-key"
                type="password"
                value={apiKeyInput}
                onChange={e => setApiKeyInput(e.target.value)}
                placeholder="sk-ant-api03-..."
                className="form-input"
                autoFocus
              />
              <p className="form-hint">
                Anthropic에서 발급받은 Claude API 키를 입력하세요.
                <br />키는 로컬 브라우저에만 저장됩니다.
              </p>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setShowApiKeyModal(false)}>
                취소
              </button>
              <button
                className="btn btn-primary"
                onClick={handleSaveApiKey}
                disabled={!apiKeyInput.trim()}
              >
                저장
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Archive Sidebar Panel */}
      <div className={`archive-panel ${isArchiveOpen ? 'open' : ''}`}>
        <div className="archive-header">
          <button className="new-chat-btn">
            <Plus size={16} />
            <span>새로운 분석 시작</span>
          </button>
        </div>
        <div className="archive-content">
          <div className="archive-label">최근 대화</div>
          <ul className="archive-list">
            {chatArchives.map((item) => (
              <li key={item.id} className="archive-item">
                <MessageSquare size={16} className="archive-icon" />
                <div className="archive-info">
                  <span className="archive-title">{item.title}</span>
                  <span className="archive-date">{item.date}</span>
                </div>
              </li>
            ))}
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
          {isArchiveOpen ? null : <span className="toolbar-title">새로운 대화</span>}
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '12px' }}>
            {apiKey && (
              <span style={{ fontSize: '12px', color: 'var(--success)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <Key size={14} /> API 연결됨
              </span>
            )}
            <button
              className="btn-icon"
              onClick={() => {
                setApiKeyInput(apiKey);
                setShowApiKeyModal(true);
              }}
              title="API 키 설정"
            >
              <Settings size={18} />
            </button>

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
