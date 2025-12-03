import { useState, useRef, useEffect } from 'react';
import {
  MessageSquare, Send, X, Loader2, Sparkles,
  ChevronRight, Lightbulb, BarChart3,
  TrendingUp, AlertTriangle, FileText, Plus
} from 'lucide-react';
import { useAuth } from '../App';
import { useStore } from '../store/useStore';
import { getAllTimeSeriesTaggedData, getDataSources } from '../services/dataSourceService';
import type { DataSourceConfig } from '../types';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  analysisResult?: AnalysisRecommendation;
}

interface AnalysisRecommendation {
  type: 'recommendation';
  title: string;
  description: string;
  insights: string[];
  suggestedActions: string[];
  canAddToReport: boolean;
}

interface AssistantSidebarProps {
  context?: 'analysis' | 'connect' | 'reports';
  onAnalysisAdd?: (analysis: AnalysisRecommendation) => void;
}

export default function AssistantSidebar({ context = 'analysis', onAnalysisAdd }: AssistantSidebarProps) {
  const { user } = useAuth();
  const { addAnalysis, analyses } = useStore();

  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [dataSources, setDataSources] = useState<DataSourceConfig[]>([]);
  const [timeseriesData, setTimeseriesData] = useState<any[]>([]);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // 초기 데이터 로드
  useEffect(() => {
    if (user?.id && isOpen) {
      loadContextData();
    }
  }, [user?.id, isOpen]);

  // 메시지 스크롤
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // 사이드바 열릴 때 메인 콘텐츠 밀기
  useEffect(() => {
    const mainContent = document.querySelector('.main-content');
    if (mainContent) {
      if (isOpen) {
        mainContent.classList.add('assistant-open');
      } else {
        mainContent.classList.remove('assistant-open');
      }
    }
    return () => {
      mainContent?.classList.remove('assistant-open');
    };
  }, [isOpen]);

  const loadContextData = async () => {
    if (!user?.id) return;
    try {
      const [sources, tsData] = await Promise.all([
        getDataSources(user.id),
        getAllTimeSeriesTaggedData(user.id, { limit: 500 })
      ]);
      setDataSources(sources);
      setTimeseriesData(tsData);
    } catch (error) {
      console.error('컨텍스트 데이터 로드 실패:', error);
    }
  };

  const generateSystemPrompt = () => {
    const connectedSources = dataSources.filter(s => s.status === 'connected');

    let prompt = `당신은 Factory AX 산업 데이터 분석 플랫폼의 AI 어시스턴트입니다.
사용자가 데이터 분석을 쉽게 할 수 있도록 도와주세요.

## 현재 컨텍스트: ${context === 'analysis' ? '시계열 분석' : context === 'connect' ? 'API 연결' : '보고서'}

## 연결된 데이터 소스 (${connectedSources.length}개)
${connectedSources.map(s => `- ${s.name}: ${s.url}`).join('\n') || '연결된 데이터 소스가 없습니다.'}

## 사용 가능한 시계열 필드 (${timeseriesData.length}개)
${timeseriesData.slice(0, 10).map(f => `- ${f.sourceName} > ${f.fieldName}: ${f.data?.length || 0}개 데이터포인트`).join('\n')}
${timeseriesData.length > 10 ? `... 외 ${timeseriesData.length - 10}개 필드` : ''}

## 기존 분석 결과 (${analyses.length}개)
${analyses.slice(0, 5).map(a => `- ${a.sourceName}: 평균 ${a.stats.mean.toFixed(2)}, 추세 ${a.stats.trend}`).join('\n')}

## 당신의 역할
1. 사용자의 데이터를 분석하고 인사이트를 제공합니다.
2. 적절한 분석 방법을 추천합니다 (이동평균, 이상치 탐지, 상관관계 등).
3. 분석 결과를 보고서에 추가할 수 있도록 구조화된 형태로 제공합니다.

## 응답 형식
분석 추천이나 인사이트를 제공할 때는 다음 JSON 블록을 포함하세요:
\`\`\`analysis
{
  "title": "분석 제목",
  "description": "분석 설명",
  "insights": ["인사이트1", "인사이트2"],
  "suggestedActions": ["권장 조치1", "권장 조치2"]
}
\`\`\`

일반 대화에는 JSON 블록 없이 자연스럽게 답변하세요.
한국어로 답변하세요.`;

    return prompt;
  };

  const parseAnalysisFromResponse = (content: string): AnalysisRecommendation | null => {
    const match = content.match(/```analysis\n([\s\S]*?)\n```/);
    if (match) {
      try {
        const parsed = JSON.parse(match[1]);
        return {
          type: 'recommendation',
          title: parsed.title || '분석 결과',
          description: parsed.description || '',
          insights: parsed.insights || [],
          suggestedActions: parsed.suggestedActions || [],
          canAddToReport: true
        };
      } catch (e) {
        console.error('분석 결과 파싱 실패:', e);
      }
    }
    return null;
  };

  const cleanResponseContent = (content: string): string => {
    return content.replace(/```analysis\n[\s\S]*?\n```/g, '').trim();
  };

  const handleSend = async () => {
    if (!input.trim() || loading) return;

    const userMessage: Message = {
      id: crypto.randomUUID(),
      role: 'user',
      content: input.trim(),
      timestamp: new Date()
    };

    setMessages(prev => [...prev, userMessage]);
    setInput('');
    setLoading(true);

    try {
      const apiKey = import.meta.env.VITE_CLAUDE_API_KEY;

      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true'
        },
        body: JSON.stringify({
          model: 'claude-sonnet-4-20250514',
          max_tokens: 2048,
          system: generateSystemPrompt(),
          messages: [
            ...messages.map(m => ({ role: m.role, content: m.content })),
            { role: 'user', content: userMessage.content }
          ]
        })
      });

      if (!response.ok) throw new Error('API 요청 실패');

      const data = await response.json();
      const rawContent = data.content[0]?.text || '';

      const analysisResult = parseAnalysisFromResponse(rawContent);
      const cleanContent = cleanResponseContent(rawContent);

      const assistantMessage: Message = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: cleanContent || rawContent,
        timestamp: new Date(),
        analysisResult: analysisResult || undefined
      };

      setMessages(prev => [...prev, assistantMessage]);
    } catch (error) {
      console.error('AI 응답 오류:', error);
      setMessages(prev => [...prev, {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: '죄송합니다. 오류가 발생했습니다. 다시 시도해주세요.',
        timestamp: new Date()
      }]);
    } finally {
      setLoading(false);
    }
  };

  const handleAddToReport = (analysis: AnalysisRecommendation) => {
    if (onAnalysisAdd) {
      onAnalysisAdd(analysis);
    }

    // 스토어에 분석 결과 추가
    const newAnalysis = {
      id: crypto.randomUUID(),
      sourceId: 'ai-assistant',
      sourceName: `AI 분석: ${analysis.title}`,
      createdAt: new Date().toISOString(),
      data: [],
      stats: {
        mean: 0,
        median: 0,
        stdDev: 0,
        min: 0,
        max: 0,
        trend: 'stable' as const,
        changePercent: 0
      },
      anomalies: [],
      aiInsights: analysis.insights,
      aiSuggestedActions: analysis.suggestedActions,
      aiDescription: analysis.description,
      isAiGenerated: true
    };

    addAnalysis(newAnalysis);

    // 사용자에게 알림
    setMessages(prev => [...prev, {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: `✅ "${analysis.title}" 분석이 보고서에 추가되었습니다. 보고서 탭에서 이 분석을 포함한 보고서를 생성할 수 있습니다.`,
      timestamp: new Date()
    }]);
  };

  const quickPrompts = [
    { icon: Lightbulb, text: '데이터 분석 추천해줘', prompt: '현재 연결된 데이터를 분석해서 유용한 인사이트를 찾아줘' },
    { icon: TrendingUp, text: '트렌드 분석', prompt: '시계열 데이터의 트렌드를 분석하고 향후 예측을 해줘' },
    { icon: AlertTriangle, text: '이상치 탐지', prompt: '데이터에서 이상치나 비정상적인 패턴을 찾아줘' },
    { icon: BarChart3, text: '통계 요약', prompt: '전체 데이터의 통계적 요약을 제공해줘' },
  ];

  if (!user) return null;

  return (
    <>
      {/* 토글 버튼 */}
      <button
        className={`assistant-toggle ${isOpen ? 'open' : ''}`}
        onClick={() => setIsOpen(!isOpen)}
        title="AI 어시스턴트"
      >
        {isOpen ? <ChevronRight size={20} /> : <MessageSquare size={20} />}
        {!isOpen && <span className="toggle-label">AI 분석</span>}
      </button>

      {/* 사이드바 */}
      <aside className={`assistant-sidebar ${isOpen ? 'open' : ''}`}>
        <div className="assistant-header">
          <div className="header-title">
            <Sparkles size={18} className="sparkle-icon" />
            <span>AI 분석 어시스턴트</span>
          </div>
          <button className="btn-close-sidebar" onClick={() => setIsOpen(false)}>
            <X size={18} />
          </button>
        </div>

        {/* 빠른 프롬프트 */}
        {messages.length === 0 && (
          <div className="quick-prompts">
            <p className="quick-prompts-title">무엇을 도와드릴까요?</p>
            {quickPrompts.map((qp, idx) => (
              <button
                key={idx}
                className="quick-prompt-btn"
                onClick={() => {
                  setInput(qp.prompt);
                  setTimeout(() => handleSend(), 100);
                }}
              >
                <qp.icon size={16} />
                <span>{qp.text}</span>
              </button>
            ))}
          </div>
        )}

        {/* 메시지 영역 */}
        <div className="assistant-messages">
          {messages.map(msg => (
            <div key={msg.id} className={`message ${msg.role}`}>
              <div className="message-content">
                {msg.content}
              </div>

              {/* 분석 결과 카드 */}
              {msg.analysisResult && (
                <div className="analysis-card">
                  <div className="analysis-card-header">
                    <FileText size={16} />
                    <span>{msg.analysisResult.title}</span>
                  </div>
                  <p className="analysis-description">{msg.analysisResult.description}</p>

                  {msg.analysisResult.insights.length > 0 && (
                    <div className="analysis-section">
                      <h5>주요 인사이트</h5>
                      <ul>
                        {msg.analysisResult.insights.map((insight, i) => (
                          <li key={i}>{insight}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {msg.analysisResult.suggestedActions.length > 0 && (
                    <div className="analysis-section">
                      <h5>권장 조치</h5>
                      <ul>
                        {msg.analysisResult.suggestedActions.map((action, i) => (
                          <li key={i}>{action}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <button
                    className="btn btn-primary btn-sm add-to-report-btn"
                    onClick={() => handleAddToReport(msg.analysisResult!)}
                  >
                    <Plus size={14} />
                    보고서에 추가
                  </button>
                </div>
              )}

              <span className="message-time">
                {msg.timestamp.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
          ))}

          {loading && (
            <div className="message assistant">
              <div className="message-content loading">
                <Loader2 size={16} className="spinning" />
                <span>분석 중...</span>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* 입력 영역 */}
        <div className="assistant-input-area">
          <textarea
            ref={inputRef}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder="분석하고 싶은 내용을 입력하세요..."
            rows={2}
            disabled={loading}
          />
          <button
            className="btn-send"
            onClick={handleSend}
            disabled={!input.trim() || loading}
          >
            <Send size={18} />
          </button>
        </div>
      </aside>

      <style>{`
        /* 토글 버튼 - 고급스러운 플로팅 버튼 */
        .assistant-toggle {
          position: fixed;
          right: 20px;
          bottom: 24px;
          z-index: 1000;
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 14px 20px;
          background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 50%, #a855f7 100%);
          color: white;
          border: none;
          border-radius: 50px;
          cursor: pointer;
          box-shadow:
            0 4px 15px rgba(99, 102, 241, 0.4),
            0 8px 30px rgba(139, 92, 246, 0.3),
            inset 0 1px 0 rgba(255, 255, 255, 0.2);
          transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
          font-weight: 600;
        }

        .assistant-toggle:hover {
          transform: translateY(-3px) scale(1.02);
          box-shadow:
            0 6px 20px rgba(99, 102, 241, 0.5),
            0 12px 40px rgba(139, 92, 246, 0.4),
            inset 0 1px 0 rgba(255, 255, 255, 0.3);
        }

        .assistant-toggle.open {
          right: 400px;
          padding: 12px;
          border-radius: 50%;
        }

        .toggle-label {
          font-size: 14px;
          font-weight: 600;
          white-space: nowrap;
          letter-spacing: 0.3px;
        }

        /* 사이드바 - 불투명한 패널 */
        .assistant-sidebar {
          position: fixed;
          right: -400px;
          top: 0;
          bottom: 0;
          width: 400px;
          background: #ffffff;
          border-left: 2px solid var(--border-light);
          display: flex;
          flex-direction: column;
          z-index: 999;
          transition: right 0.4s cubic-bezier(0.4, 0, 0.2, 1);
          box-shadow: -8px 0 40px rgba(0, 0, 0, 0.12);
        }

        .assistant-sidebar.open {
          right: 0;
        }


        /* 헤더 - 그라디언트 배경 */
        .assistant-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 20px 24px;
          background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 50%, #a855f7 100%);
          color: white;
          position: relative;
          overflow: hidden;
        }

        .assistant-header::before {
          content: '';
          position: absolute;
          top: -50%;
          right: -50%;
          width: 100%;
          height: 200%;
          background: radial-gradient(circle, rgba(255,255,255,0.1) 0%, transparent 70%);
          pointer-events: none;
        }

        .header-title {
          display: flex;
          align-items: center;
          gap: 10px;
          font-weight: 700;
          font-size: 16px;
          position: relative;
          z-index: 1;
        }

        .sparkle-icon {
          animation: sparkle 2s ease-in-out infinite;
          filter: drop-shadow(0 0 4px rgba(255, 255, 255, 0.5));
        }

        @keyframes sparkle {
          0%, 100% { opacity: 1; transform: scale(1) rotate(0deg); }
          50% { opacity: 0.8; transform: scale(1.15) rotate(10deg); }
        }

        .btn-close-sidebar {
          background: rgba(255,255,255,0.15);
          backdrop-filter: blur(10px);
          border: 1px solid rgba(255,255,255,0.2);
          color: white;
          width: 36px;
          height: 36px;
          border-radius: 10px;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: all 0.2s ease;
          position: relative;
          z-index: 1;
        }

        .btn-close-sidebar:hover {
          background: rgba(255,255,255,0.25);
          transform: scale(1.05);
        }

        /* 빠른 프롬프트 영역 */
        .quick-prompts {
          padding: 24px;
          background: linear-gradient(180deg, rgba(99, 102, 241, 0.05) 0%, transparent 100%);
          border-bottom: 1px solid var(--border-light);
        }

        .quick-prompts-title {
          font-size: 13px;
          font-weight: 600;
          color: var(--text-muted);
          margin-bottom: 16px;
          text-transform: uppercase;
          letter-spacing: 0.5px;
        }

        .quick-prompt-btn {
          display: flex;
          align-items: center;
          gap: 12px;
          width: 100%;
          padding: 14px 16px;
          background: var(--bg-card);
          border: 2px solid var(--border-light);
          border-radius: 12px;
          cursor: pointer;
          font-size: 14px;
          font-weight: 500;
          color: var(--text-main);
          margin-bottom: 10px;
          transition: all 0.2s ease;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
        }

        .quick-prompt-btn:hover {
          border-color: #8b5cf6;
          background: linear-gradient(135deg, rgba(99, 102, 241, 0.08) 0%, rgba(139, 92, 246, 0.08) 100%);
          transform: translateX(4px);
          box-shadow: 0 4px 12px rgba(99, 102, 241, 0.15);
        }

        .quick-prompt-btn svg {
          color: #8b5cf6;
          flex-shrink: 0;
        }

        .quick-prompt-btn:last-child {
          margin-bottom: 0;
        }

        /* 메시지 영역 */
        .assistant-messages {
          flex: 1;
          overflow-y: auto;
          padding: 20px;
          display: flex;
          flex-direction: column;
          gap: 16px;
          background: var(--bg-body);
        }

        .assistant-messages::-webkit-scrollbar {
          width: 6px;
        }

        .assistant-messages::-webkit-scrollbar-track {
          background: transparent;
        }

        .assistant-messages::-webkit-scrollbar-thumb {
          background: var(--border-medium);
          border-radius: 3px;
        }

        .message {
          max-width: 88%;
          display: flex;
          flex-direction: column;
          gap: 6px;
          animation: messageIn 0.3s ease-out;
        }

        @keyframes messageIn {
          from {
            opacity: 0;
            transform: translateY(10px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        .message.user {
          align-self: flex-end;
        }

        .message.assistant {
          align-self: flex-start;
        }

        .message-content {
          padding: 14px 18px;
          border-radius: 18px;
          font-size: 14px;
          line-height: 1.6;
          white-space: pre-wrap;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06);
        }

        .message.user .message-content {
          background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%);
          color: white;
          border-bottom-right-radius: 6px;
        }

        .message.assistant .message-content {
          background: var(--bg-card);
          color: var(--text-main);
          border: 1px solid var(--border-light);
          border-bottom-left-radius: 6px;
        }

        .message-content.loading {
          display: flex;
          align-items: center;
          gap: 10px;
          color: var(--text-muted);
          background: var(--bg-card);
          border: 1px solid var(--border-light);
        }

        .message-time {
          font-size: 11px;
          color: var(--text-muted);
          padding: 0 6px;
          font-weight: 500;
        }

        .message.user .message-time {
          text-align: right;
        }

        /* 분석 카드 - 고급스러운 디자인 */
        .analysis-card {
          background: linear-gradient(135deg, rgba(99, 102, 241, 0.05) 0%, rgba(139, 92, 246, 0.08) 100%);
          border: 2px solid rgba(139, 92, 246, 0.3);
          border-radius: 16px;
          padding: 20px;
          margin-top: 12px;
          box-shadow: 0 4px 20px rgba(139, 92, 246, 0.1);
        }

        .analysis-card-header {
          display: flex;
          align-items: center;
          gap: 10px;
          font-weight: 700;
          font-size: 15px;
          color: #7c3aed;
          margin-bottom: 12px;
          padding-bottom: 12px;
          border-bottom: 1px solid rgba(139, 92, 246, 0.2);
        }

        .analysis-card-header svg {
          padding: 6px;
          background: linear-gradient(135deg, #6366f1, #8b5cf6);
          color: white;
          border-radius: 8px;
        }

        .analysis-description {
          font-size: 13px;
          color: var(--text-secondary);
          margin-bottom: 16px;
          line-height: 1.6;
          padding: 12px;
          background: var(--bg-card);
          border-radius: 10px;
          border-left: 3px solid #8b5cf6;
        }

        .analysis-section {
          margin-bottom: 16px;
        }

        .analysis-section h5 {
          font-size: 12px;
          font-weight: 700;
          color: var(--text-main);
          margin-bottom: 10px;
          text-transform: uppercase;
          letter-spacing: 0.5px;
          display: flex;
          align-items: center;
          gap: 6px;
        }

        .analysis-section h5::before {
          content: '';
          width: 4px;
          height: 4px;
          background: #8b5cf6;
          border-radius: 50%;
        }

        .analysis-section ul {
          margin: 0;
          padding: 0;
          list-style: none;
        }

        .analysis-section li {
          font-size: 13px;
          color: var(--text-secondary);
          margin-bottom: 8px;
          line-height: 1.5;
          padding: 10px 12px;
          background: var(--bg-card);
          border-radius: 8px;
          border: 1px solid var(--border-light);
          position: relative;
          padding-left: 28px;
        }

        .analysis-section li::before {
          content: '✓';
          position: absolute;
          left: 10px;
          color: #10b981;
          font-weight: 600;
        }

        .add-to-report-btn {
          width: 100%;
          justify-content: center;
          margin-top: 12px;
          padding: 14px 20px;
          font-size: 14px;
          font-weight: 600;
          border-radius: 12px;
          background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%);
          border: none;
          box-shadow: 0 4px 15px rgba(99, 102, 241, 0.3);
          transition: all 0.2s ease;
        }

        .add-to-report-btn:hover {
          transform: translateY(-2px);
          box-shadow: 0 6px 20px rgba(99, 102, 241, 0.4);
        }

        /* 입력 영역 */
        .assistant-input-area {
          padding: 20px;
          border-top: 1px solid var(--border-light);
          display: flex;
          gap: 12px;
          background: var(--bg-card);
          box-shadow: 0 -4px 20px rgba(0, 0, 0, 0.05);
        }

        .assistant-input-area textarea {
          flex: 1;
          resize: none;
          border: 2px solid var(--border-light);
          border-radius: 14px;
          padding: 14px 16px;
          font-size: 14px;
          background: var(--bg-body);
          color: var(--text-main);
          transition: all 0.2s ease;
          font-family: inherit;
        }

        .assistant-input-area textarea:focus {
          outline: none;
          border-color: #8b5cf6;
          box-shadow: 0 0 0 3px rgba(139, 92, 246, 0.15);
        }

        .assistant-input-area textarea::placeholder {
          color: var(--text-muted);
        }

        .btn-send {
          width: 50px;
          height: 50px;
          border-radius: 14px;
          border: none;
          background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%);
          color: white;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: all 0.2s ease;
          flex-shrink: 0;
          box-shadow: 0 4px 15px rgba(99, 102, 241, 0.3);
        }

        .btn-send:hover:not(:disabled) {
          transform: translateY(-2px) scale(1.05);
          box-shadow: 0 6px 20px rgba(99, 102, 241, 0.4);
        }

        .btn-send:disabled {
          opacity: 0.5;
          cursor: not-allowed;
          transform: none;
        }

        .spinning {
          animation: spin 1s linear infinite;
        }

        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }

        /* 반응형 */
        @media (max-width: 480px) {
          .assistant-sidebar {
            width: 100%;
            right: -100%;
          }

          .assistant-toggle.open {
            right: calc(100% - 60px);
          }
        }
      `}</style>
    </>
  );
}
