// Claude API Service
import {
  filterMessagesHybrid,
  buildSystemPromptWithContext,
  getContextStatus,
  estimateTokens,
  type ChatMessage as ContextMessage,
  type ContextConfig,
} from '../utils/contextManager';

const CLAUDE_API_URL = 'https://api.anthropic.com/v1/messages';

// MCP 모드용 Supabase Edge Function URL
const getMcpEndpoint = () => {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
  return `${supabaseUrl}/functions/v1/mcp-chat`;
};

// 사용 가능한 모델 목록
export const AVAILABLE_MODELS = [
  { id: 'claude-sonnet-4-20250514', name: 'Claude Sonnet 4', description: '최신 균형 모델', provider: 'anthropic' },
  { id: 'claude-3-5-sonnet-20241022', name: 'Claude 3.5 Sonnet', description: '빠르고 효율적', provider: 'anthropic' },
  { id: 'claude-3-5-haiku-20241022', name: 'Claude 3.5 Haiku', description: '가장 빠름', provider: 'anthropic' },
  { id: 'claude-3-opus-20240229', name: 'Claude 3 Opus', description: '가장 강력함', provider: 'anthropic' },
  { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash', description: 'Google 최신 모델', provider: 'google' },
  { id: 'gemini-1.5-pro', name: 'Gemini 1.5 Pro', description: 'Google 고성능', provider: 'google' },
  { id: 'gemini-1.5-flash', name: 'Gemini 1.5 Flash', description: 'Google 빠른 응답', provider: 'google' },
] as const;

export type ModelId = typeof AVAILABLE_MODELS[number]['id'];
export type ModelProvider = 'anthropic' | 'google';

// 모델의 provider 확인
export function getModelProvider(modelId: ModelId): ModelProvider {
  const model = AVAILABLE_MODELS.find(m => m.id === modelId);
  return (model?.provider as ModelProvider) || 'anthropic';
}

// 멀티모달 콘텐츠 타입
interface TextContent {
  type: 'text';
  text: string;
}

interface ImageContent {
  type: 'image';
  source: {
    type: 'base64';
    media_type: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';
    data: string;
  };
}

type MessageContent = TextContent | ImageContent;

interface ClaudeMessage {
  role: 'user' | 'assistant';
  content: string | MessageContent[];
}

// 파일 첨부 정보
export interface FileAttachment {
  name: string;
  type: string;
  data: string; // base64 for images, text content for documents
  isImage: boolean;
}

// 컨텍스트 관련 re-export
export { getContextStatus, estimateTokens };
export type { ContextConfig };

interface ClaudeResponse {
  id: string;
  content: Array<{
    type: 'text';
    text: string;
  }>;
  model: string;
  stop_reason: string;
}

// 기본 시스템 프롬프트
const DEFAULT_SYSTEM_PROMPT = '당신은 데이터 분석 전문 AI 어시스턴트입니다. 사용자의 데이터 분석 요청에 도움을 주세요. 한국어로 응답하세요.';

// 컨텍스트 관리 옵션
export interface ContextOptions {
  enableContextManagement?: boolean;  // 컨텍스트 관리 활성화 (기본: true)
  conversationSummary?: string;       // 이전 대화 요약 (있는 경우)
  customConfig?: Partial<ContextConfig>; // 커스텀 컨텍스트 설정
}

// MCP 모드 옵션
export interface McpOptions {
  enabled: boolean;
  authToken: string; // Supabase auth token
}

// 일반 응답 (non-streaming) - 컨텍스트 관리 포함
export async function sendMessageToClaude(
  apiKey: string,
  messages: ClaudeMessage[],
  model: ModelId = 'claude-sonnet-4-20250514',
  systemPrompt?: string,
  contextOptions?: ContextOptions
): Promise<string> {
  const {
    enableContextManagement = true,
    conversationSummary,
    customConfig,
  } = contextOptions || {};

  // 컨텍스트 관리 적용
  let processedMessages = messages;
  let finalSystemPrompt = systemPrompt || DEFAULT_SYSTEM_PROMPT;

  if (enableContextManagement) {
    // 메시지를 컨텍스트 윈도우에 맞게 필터링
    // content가 string인 것만 컨텍스트 관리에 사용
    const contextMessages: ContextMessage[] = messages
      .filter(m => typeof m.content === 'string')
      .map(m => ({
        role: m.role,
        content: m.content as string,
      }));

    processedMessages = filterMessagesHybrid(contextMessages, model, customConfig);

    // 요약이 있으면 시스템 프롬프트에 추가
    if (conversationSummary) {
      finalSystemPrompt = buildSystemPromptWithContext(finalSystemPrompt, conversationSummary);
    }

    // 컨텍스트 상태 로깅 (개발용)
    if (import.meta.env.DEV) {
      const status = getContextStatus(contextMessages, model);
      console.log('[Context]', {
        original: messages.length,
        filtered: processedMessages.length,
        tokens: `${status.currentTokens}/${status.maxTokens}`,
        usage: `${status.usagePercent}%`,
      });
    }
  }

  const response = await fetch(CLAUDE_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      system: finalSystemPrompt,
      messages: processedMessages.map(msg => ({
        role: msg.role,
        content: msg.content,
      })),
    }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error?.message || `API 오류: ${response.status}`);
  }

  const data: ClaudeResponse = await response.json();
  return data.content[0]?.text || '응답을 받지 못했습니다.';
}

// 파일 첨부가 포함된 메시지 콘텐츠 생성
function buildMessageContent(text: string, files?: FileAttachment[]): string | MessageContent[] {
  if (!files || files.length === 0) {
    return text;
  }

  const content: MessageContent[] = [];

  // 이미지 파일들 먼저 추가
  for (const file of files) {
    if (file.isImage) {
      content.push({
        type: 'image',
        source: {
          type: 'base64',
          media_type: file.type as 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp',
          data: file.data,
        },
      });
    }
  }

  // 문서 파일 내용을 텍스트에 추가
  let fullText = text;
  const docFiles = files.filter(f => !f.isImage);
  
  if (docFiles.length > 0) {
    const docContents = docFiles.map(f => 
      `\n\n--- 첨부 파일: ${f.name} ---\n${f.data}\n--- 파일 끝 ---`
    ).join('');
    fullText = text + docContents;
  }

  content.push({ type: 'text', text: fullText });

  return content;
}

// MCP 모드로 메시지 전송 (Supabase Edge Function 경유)
export async function sendMessageWithMcp(
  apiKey: string,
  messages: ClaudeMessage[],
  model: ModelId = 'claude-sonnet-4-20250514',
  authToken: string
): Promise<string> {
  const response = await fetch(getMcpEndpoint(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${authToken}`,
    },
    body: JSON.stringify({
      messages: messages.map(msg => ({
        role: msg.role,
        content: typeof msg.content === 'string' ? msg.content : msg.content,
      })),
      model,
      claudeApiKey: apiKey,
    }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || `MCP API 오류: ${response.status}`);
  }

  const data = await response.json();
  return data.content || '응답을 받지 못했습니다.';
}

// Gemini API 스트리밍 호출
async function streamMessageFromGemini(
  apiKey: string,
  messages: ClaudeMessage[],
  model: string,
  onChunk: (text: string) => void,
  systemPrompt?: string
): Promise<void> {
  const GEMINI_API_URL = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?key=${apiKey}`;

  // Gemini 형식으로 메시지 변환
  const contents = messages.map(msg => ({
    role: msg.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: typeof msg.content === 'string' ? msg.content : '[멀티모달 콘텐츠]' }]
  }));

  const requestBody: Record<string, unknown> = {
    contents,
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: 8192,
    }
  };

  // system prompt가 있으면 추가
  if (systemPrompt) {
    requestBody.systemInstruction = {
      parts: [{ text: systemPrompt }]
    };
  }

  const response = await fetch(GEMINI_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(requestBody),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error?.message || `Gemini API 오류: ${response.status}`);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('스트림을 읽을 수 없습니다.');
  }

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });

    // Gemini는 JSON 배열로 응답 (줄바꿈으로 구분된 JSON)
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed === '[' || trimmed === ']' || trimmed === ',') continue;

      // 앞뒤 쉼표 제거
      const cleanLine = trimmed.replace(/^,|,$/g, '');
      if (!cleanLine) continue;

      try {
        const json = JSON.parse(cleanLine);
        const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          onChunk(text);
        }
      } catch {
        // JSON 파싱 실패 시 무시
      }
    }
  }
}

// 스트리밍 응답 - 컨텍스트 관리 및 파일 첨부 포함
export async function streamMessageFromClaude(
  apiKey: string,
  messages: ClaudeMessage[],
  model: ModelId = 'claude-sonnet-4-20250514',
  onChunk: (text: string) => void,
  systemPrompt?: string,
  contextOptions?: ContextOptions,
  files?: FileAttachment[],
  mcpOptions?: McpOptions
): Promise<void> {
  // Provider 확인
  const provider = getModelProvider(model);

  // Google Gemini 모델인 경우
  if (provider === 'google') {
    const geminiKey = getGeminiApiKey();
    if (!geminiKey) {
      throw new Error('Gemini API 키가 설정되지 않았습니다.');
    }
    await streamMessageFromGemini(geminiKey, messages, model, onChunk, systemPrompt);
    return;
  }

  // MCP 모드가 활성화된 경우 (Claude만)
  if (mcpOptions?.enabled && mcpOptions.authToken) {
    try {
      const response = await sendMessageWithMcp(apiKey, messages, model, mcpOptions.authToken);
      // MCP는 스트리밍을 지원하지 않으므로 전체 응답을 한 번에 전달
      onChunk(response);
      return;
    } catch (error) {
      console.error('[MCP Error]', error);
      throw error;
    }
  }
  const {
    enableContextManagement = true,
    conversationSummary,
    customConfig,
  } = contextOptions || {};

  // 컨텍스트 관리 적용
  let processedMessages = messages;
  let finalSystemPrompt = systemPrompt || DEFAULT_SYSTEM_PROMPT;

  if (enableContextManagement) {
    const contextMessages: ContextMessage[] = messages.map(m => ({
      role: m.role,
      content: typeof m.content === 'string' ? m.content : '[멀티모달 콘텐츠]',
    }));

    const filteredMessages = filterMessagesHybrid(contextMessages, model, customConfig);
    
    // 필터링된 메시지 인덱스에 맞춰 원본 메시지 매핑
    processedMessages = filteredMessages.map((fm) => {
      const originalIdx = messages.findIndex(m =>
        (typeof m.content === 'string' ? m.content : '[멀티모달 콘텐츠]') === fm.content
      );
      return originalIdx >= 0 ? messages[originalIdx] : { role: fm.role, content: fm.content };
    });

    if (conversationSummary) {
      finalSystemPrompt = buildSystemPromptWithContext(finalSystemPrompt, conversationSummary);
    }

    if (import.meta.env.DEV) {
      const status = getContextStatus(contextMessages, model);
      console.log('[Context Stream]', {
        original: messages.length,
        filtered: processedMessages.length,
        tokens: `${status.currentTokens}/${status.maxTokens}`,
        usage: `${status.usagePercent}%`,
      });
    }
  }

  // 마지막 사용자 메시지에 파일 첨부 적용
  const finalMessages = processedMessages.map((msg, idx) => {
    // 마지막 user 메시지에만 파일 첨부
    if (idx === processedMessages.length - 1 && msg.role === 'user' && files && files.length > 0) {
      const textContent = typeof msg.content === 'string' ? msg.content : '';
      return {
        role: msg.role,
        content: buildMessageContent(textContent, files),
      };
    }
    return {
      role: msg.role,
      content: msg.content,
    };
  });

  const response = await fetch(CLAUDE_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      stream: true,
      system: finalSystemPrompt,
      messages: finalMessages,
    }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error?.message || `API 오류: ${response.status}`);
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error('스트림을 읽을 수 없습니다.');

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      if (line.startsWith('data: ')) {
        const data = line.slice(6);
        if (data === '[DONE]') continue;

        try {
          const parsed = JSON.parse(data);
          if (parsed.type === 'content_block_delta' && parsed.delta?.text) {
            onChunk(parsed.delta.text);
          }
        } catch {
          // JSON 파싱 실패 시 무시
        }
      }
    }
  }
}

// API 키 저장/불러오기
const CLAUDE_MODEL_STORAGE = 'claude-model';

export function getClaudeApiKey(): string | null {
  // 환경 변수에서만 가져옴 (서비스 자체 API 키 사용)
  return import.meta.env.VITE_CLAUDE_API_KEY || null;
}

export function getGeminiApiKey(): string | null {
  // 환경 변수에서만 가져옴 (서비스 자체 API 키 사용)
  return import.meta.env.VITE_GEMINI_API_KEY || null;
}

export function saveSelectedModel(model: ModelId): void {
  localStorage.setItem(CLAUDE_MODEL_STORAGE, model);
}

export function getSelectedModel(): ModelId {
  const saved = localStorage.getItem(CLAUDE_MODEL_STORAGE);
  if (saved && AVAILABLE_MODELS.some(m => m.id === saved)) {
    return saved as ModelId;
  }
  return 'claude-sonnet-4-20250514';
}

// 파일을 FileAttachment로 변환하는 유틸리티 함수
export async function processFileForUpload(file: File): Promise<FileAttachment> {
  const isImage = file.type.startsWith('image/');
  
  if (isImage) {
    // 이미지: Base64로 인코딩
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const base64 = (reader.result as string).split(',')[1]; // data:image/...;base64, 제거
        resolve({
          name: file.name,
          type: file.type,
          data: base64,
          isImage: true,
        });
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }
  
  // 문서 파일: 텍스트로 읽기
  const extension = file.name.split('.').pop()?.toLowerCase();
  
  if (extension === 'json') {
    // JSON 파일
    const text = await file.text();
    try {
      const parsed = JSON.parse(text);
      return {
        name: file.name,
        type: file.type,
        data: JSON.stringify(parsed, null, 2),
        isImage: false,
      };
    } catch {
      return {
        name: file.name,
        type: file.type,
        data: text,
        isImage: false,
      };
    }
  }
  
  if (extension === 'csv') {
    // CSV 파일
    const text = await file.text();
    return {
      name: file.name,
      type: file.type,
      data: text,
      isImage: false,
    };
  }
  
  if (extension === 'xlsx' || extension === 'xls') {
    // Excel 파일 - 브라우저에서 직접 파싱이 어려우므로 안내 메시지
    return {
      name: file.name,
      type: file.type,
      data: `[Excel 파일: ${file.name}]\n참고: Excel 파일은 CSV로 변환 후 업로드하시면 더 정확한 분석이 가능합니다.`,
      isImage: false,
    };
  }
  
  if (extension === 'txt' || extension === 'md' || extension === 'log') {
    // 텍스트 파일
    const text = await file.text();
    return {
      name: file.name,
      type: file.type,
      data: text,
      isImage: false,
    };
  }
  
  // 기타 파일
  try {
    const text = await file.text();
    return {
      name: file.name,
      type: file.type,
      data: text.slice(0, 50000), // 최대 50KB 텍스트
      isImage: false,
    };
  } catch {
    return {
      name: file.name,
      type: file.type,
      data: `[지원되지 않는 파일 형식: ${file.name}]`,
      isImage: false,
    };
  }
}
