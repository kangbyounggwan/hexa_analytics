// ============================================
// AI 대화 컨텍스트 관리 유틸리티
// ============================================

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  timestamp?: number;
  tokenCount?: number;
}

export interface ContextConfig {
  maxTokens: number;        // 최대 토큰 수
  maxMessages: number;      // 최대 메시지 수
  reserveForResponse: number; // 응답용 예약 토큰
  systemPromptTokens: number; // 시스템 프롬프트 토큰
}

// 모델별 기본 설정
export const MODEL_CONTEXT_CONFIGS: Record<string, ContextConfig> = {
  'claude-sonnet-4-20250514': {
    maxTokens: 16000,
    maxMessages: 30,
    reserveForResponse: 4096,
    systemPromptTokens: 500,
  },
  'claude-3-5-sonnet-20241022': {
    maxTokens: 16000,
    maxMessages: 30,
    reserveForResponse: 4096,
    systemPromptTokens: 500,
  },
  'claude-3-5-haiku-20241022': {
    maxTokens: 8000,
    maxMessages: 20,
    reserveForResponse: 4096,
    systemPromptTokens: 500,
  },
  'claude-3-opus-20240229': {
    maxTokens: 32000,
    maxMessages: 50,
    reserveForResponse: 4096,
    systemPromptTokens: 500,
  },
};

// 기본 설정
const DEFAULT_CONFIG: ContextConfig = {
  maxTokens: 12000,
  maxMessages: 25,
  reserveForResponse: 4096,
  systemPromptTokens: 500,
};

/**
 * 텍스트의 대략적인 토큰 수 추정
 * Claude는 대략 4글자 = 1토큰 (영어), 한글은 1.5-2글자 = 1토큰
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;

  // 한글 문자 수
  const koreanChars = (text.match(/[\u3131-\uD79D]/g) || []).length;
  // 영문/숫자/공백 등
  const otherChars = text.length - koreanChars;

  // 한글: 약 1.5자당 1토큰, 영문: 약 4자당 1토큰
  const koreanTokens = Math.ceil(koreanChars / 1.5);
  const otherTokens = Math.ceil(otherChars / 4);

  return koreanTokens + otherTokens;
}

/**
 * 메시지 배열의 총 토큰 수 계산
 */
export function calculateTotalTokens(messages: ChatMessage[]): number {
  return messages.reduce((total, msg) => {
    return total + (msg.tokenCount || estimateTokens(msg.content));
  }, 0);
}

/**
 * 컨텍스트 윈도우에 맞게 메시지 필터링 (토큰 기반)
 */
export function filterMessagesByTokens(
  messages: ChatMessage[],
  config: ContextConfig = DEFAULT_CONFIG
): ChatMessage[] {
  const availableTokens = config.maxTokens - config.reserveForResponse - config.systemPromptTokens;

  const result: ChatMessage[] = [];
  let currentTokens = 0;

  // 최신 메시지부터 역순으로 추가
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    const msgTokens = msg.tokenCount || estimateTokens(msg.content);

    if (currentTokens + msgTokens > availableTokens) {
      break;
    }

    result.unshift({ ...msg, tokenCount: msgTokens });
    currentTokens += msgTokens;
  }

  return result;
}

/**
 * 컨텍스트 윈도우에 맞게 메시지 필터링 (메시지 수 기반)
 */
export function filterMessagesByCount(
  messages: ChatMessage[],
  maxCount: number = DEFAULT_CONFIG.maxMessages
): ChatMessage[] {
  if (messages.length <= maxCount) {
    return messages;
  }
  return messages.slice(-maxCount);
}

/**
 * 하이브리드 방식: 토큰 + 메시지 수 제한
 * 실무에서 가장 권장하는 방식
 */
export function filterMessagesHybrid(
  messages: ChatMessage[],
  modelId?: string,
  customConfig?: Partial<ContextConfig>
): ChatMessage[] {
  const baseConfig = modelId ? MODEL_CONTEXT_CONFIGS[modelId] : DEFAULT_CONFIG;
  const config = { ...DEFAULT_CONFIG, ...baseConfig, ...customConfig };

  // 1단계: 메시지 수 제한
  let filtered = filterMessagesByCount(messages, config.maxMessages);

  // 2단계: 토큰 제한
  filtered = filterMessagesByTokens(filtered, config);

  return filtered;
}

/**
 * 대화 요약을 포함한 컨텍스트 생성
 * 오래된 대화는 요약하고, 최근 대화는 전체 포함
 */
export interface ContextWithSummary {
  summary: string | null;       // 이전 대화 요약 (있는 경우)
  recentMessages: ChatMessage[]; // 최근 메시지
  totalTokens: number;
  droppedMessages: number;       // 제외된 메시지 수
}

export function createContextWithSummary(
  messages: ChatMessage[],
  modelId?: string,
  existingSummary?: string
): ContextWithSummary {
  const config = modelId ? MODEL_CONTEXT_CONFIGS[modelId] : DEFAULT_CONFIG;
  const recentMessages = filterMessagesHybrid(messages, modelId);
  const droppedMessages = messages.length - recentMessages.length;

  return {
    summary: droppedMessages > 0 ? existingSummary || null : null,
    recentMessages,
    totalTokens: calculateTotalTokens(recentMessages) + config.systemPromptTokens,
    droppedMessages,
  };
}

/**
 * 시스템 프롬프트에 이전 대화 요약 추가
 */
export function buildSystemPromptWithContext(
  basePrompt: string,
  summary?: string | null
): string {
  if (!summary) {
    return basePrompt;
  }

  return `${basePrompt}

---
[이전 대화 요약]
${summary}
---

위 요약은 이전 대화의 맥락입니다. 현재 대화에서 참고하세요.`;
}

/**
 * 컨텍스트 상태 정보 반환
 */
export interface ContextStatus {
  currentTokens: number;
  maxTokens: number;
  currentMessages: number;
  maxMessages: number;
  usagePercent: number;
  isNearLimit: boolean;
}

export function getContextStatus(
  messages: ChatMessage[],
  modelId?: string
): ContextStatus {
  const config = modelId ? MODEL_CONTEXT_CONFIGS[modelId] : DEFAULT_CONFIG;
  const currentTokens = calculateTotalTokens(messages);
  const availableTokens = config.maxTokens - config.reserveForResponse;
  const usagePercent = Math.round((currentTokens / availableTokens) * 100);

  return {
    currentTokens,
    maxTokens: availableTokens,
    currentMessages: messages.length,
    maxMessages: config.maxMessages,
    usagePercent,
    isNearLimit: usagePercent > 80,
  };
}

/**
 * 대화 요약 생성을 위한 프롬프트 생성
 * (Claude API로 요약 요청 시 사용)
 */
export function createSummaryPrompt(messages: ChatMessage[]): string {
  const conversation = messages
    .map(m => `${m.role === 'user' ? '사용자' : 'AI'}: ${m.content}`)
    .join('\n\n');

  return `다음 대화를 3-5문장으로 핵심만 요약해주세요. 중요한 결정사항, 논의된 주제, 사용자의 요구사항을 포함해주세요.

대화 내용:
${conversation}

요약:`;
}
