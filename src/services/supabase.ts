import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn('Supabase 환경 변수가 설정되지 않았습니다.');
}

export const supabase = createClient(
  supabaseUrl || '',
  supabaseAnonKey || '',
  {
    auth: {
      persistSession: true,
      storageKey: 'factory-ax-auth',
      storage: window.localStorage,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }
);

// 타입 정의
export interface ChatSession {
  id: string;
  user_id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface ChatMessage {
  id: string;
  session_id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
}

// ============ 인증 관련 함수 ============

// 이메일 회원가입
export async function signUp(email: string, password: string) {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
  });
  if (error) throw error;
  return data;
}

// 이메일 로그인
export async function signIn(email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });
  if (error) throw error;
  return data;
}

// 로그아웃
export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

// 현재 사용자 가져오기
export async function getCurrentUser() {
  const { data: { user } } = await supabase.auth.getUser();
  return user;
}

// 세션 상태 구독
export function onAuthStateChange(callback: (user: unknown) => void) {
  return supabase.auth.onAuthStateChange((_event, session) => {
    callback(session?.user || null);
  });
}

// ============ 채팅 세션 관련 함수 ============

// 새 채팅 세션 생성
export async function createChatSession(userId: string, title: string = '새 대화') {
  const { data, error } = await supabase
    .from('chat_sessions')
    .insert({ user_id: userId, title })
    .select()
    .single();
  if (error) throw error;
  return data as ChatSession;
}

// 사용자의 채팅 세션 목록 가져오기
export async function getChatSessions(userId: string) {
  const { data, error } = await supabase
    .from('chat_sessions')
    .select('*')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return data as ChatSession[];
}

// 채팅 세션 제목 업데이트
export async function updateChatSessionTitle(sessionId: string, title: string) {
  const { error } = await supabase
    .from('chat_sessions')
    .update({ title, updated_at: new Date().toISOString() })
    .eq('id', sessionId);
  if (error) throw error;
}

// 채팅 세션 삭제
export async function deleteChatSession(sessionId: string) {
  const { error } = await supabase
    .from('chat_sessions')
    .delete()
    .eq('id', sessionId);
  if (error) throw error;
}

// ============ 메시지 관련 함수 ============

// 메시지 저장
export async function saveMessage(sessionId: string, role: 'user' | 'assistant', content: string) {
  const { data, error } = await supabase
    .from('chat_messages')
    .insert({ session_id: sessionId, role, content })
    .select()
    .single();
  if (error) throw error;

  // 세션 업데이트 시간 갱신
  await supabase
    .from('chat_sessions')
    .update({ updated_at: new Date().toISOString() })
    .eq('id', sessionId);

  return data as ChatMessage;
}

// 세션의 모든 메시지 가져오기
export async function getMessages(sessionId: string) {
  const { data, error } = await supabase
    .from('chat_messages')
    .select('*')
    .eq('session_id', sessionId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return data as ChatMessage[];
}

// ============ 실시간 구독 ============

// 메시지 실시간 구독
export function subscribeToMessages(sessionId: string, callback: (message: ChatMessage) => void) {
  const channel = supabase
    .channel(`messages:${sessionId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'chat_messages',
        filter: `session_id=eq.${sessionId}`,
      },
      (payload) => {
        callback(payload.new as ChatMessage);
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

// 채팅 세션 실시간 구독
export function subscribeToChatSessions(userId: string, callback: (sessions: ChatSession[]) => void) {
  const channel = supabase
    .channel(`sessions:${userId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'chat_sessions',
        filter: `user_id=eq.${userId}`,
      },
      async () => {
        // 변경 시 전체 세션 목록 다시 가져오기
        const sessions = await getChatSessions(userId);
        callback(sessions);
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

// ============ AI 컨텍스트용 함수 ============

// 최근 N개 대화 세션과 메시지를 가져오기 (AI 컨텍스트 주입용)
export async function getRecentConversations(userId: string, limit: number = 20): Promise<{
  sessions: Array<{
    id: string;
    title: string;
    messages: ChatMessage[];
    created_at: string;
  }>;
}> {
  // 최근 세션 가져오기
  const { data: sessions, error: sessionsError } = await supabase
    .from('chat_sessions')
    .select('*')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
    .limit(limit);

  if (sessionsError) throw sessionsError;
  if (!sessions || sessions.length === 0) {
    return { sessions: [] };
  }

  // 각 세션의 메시지 가져오기 (최근 10개씩만)
  const sessionsWithMessages = await Promise.all(
    sessions.map(async (session) => {
      const { data: messages, error: messagesError } = await supabase
        .from('chat_messages')
        .select('*')
        .eq('session_id', session.id)
        .order('created_at', { ascending: false })
        .limit(10);

      if (messagesError) {
        console.warn(`Failed to fetch messages for session ${session.id}:`, messagesError);
        return { ...session, messages: [] };
      }

      return {
        id: session.id,
        title: session.title,
        created_at: session.created_at,
        messages: (messages || []).reverse() as ChatMessage[], // 시간순 정렬
      };
    })
  );

  return { sessions: sessionsWithMessages };
}

// 최근 대화를 AI 시스템 프롬프트용 문자열로 포맷팅
export function formatConversationsForAI(conversations: Awaited<ReturnType<typeof getRecentConversations>>): string {
  if (conversations.sessions.length === 0) {
    return '';
  }

  let context = `\n## 이전 대화 기록 (최근 ${conversations.sessions.length}개 세션)\n\n`;
  context += `아래는 사용자와의 이전 대화 내용입니다. 이 맥락을 참고하여 일관성 있게 답변하세요.\n\n`;

  for (const session of conversations.sessions) {
    if (session.messages.length === 0) continue;

    const date = new Date(session.created_at).toLocaleDateString('ko-KR');
    context += `### ${session.title} (${date})\n`;

    for (const msg of session.messages) {
      const role = msg.role === 'user' ? '사용자' : 'AI';
      // 메시지가 너무 길면 요약
      const content = msg.content.length > 500
        ? msg.content.substring(0, 500) + '...(생략)'
        : msg.content;
      context += `- **${role}**: ${content}\n`;
    }
    context += '\n';
  }

  return context;
}
