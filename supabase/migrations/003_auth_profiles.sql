-- ============================================
-- Factory AX 인증 및 사용자 프로필 마이그레이션
-- 생성일: 2024
-- ============================================

-- ============================================
-- 1. USER PROFILES (사용자 프로필)
-- auth.users 확장 정보 저장
-- ============================================
CREATE TABLE IF NOT EXISTS user_profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT,
  display_name TEXT,
  avatar_url TEXT,

  -- 사용자 설정
  preferred_language TEXT DEFAULT 'ko',
  timezone TEXT DEFAULT 'Asia/Seoul',
  theme TEXT DEFAULT 'light' CHECK (theme IN ('light', 'dark', 'system')),

  -- 구독/요금제 정보
  plan TEXT DEFAULT 'free' CHECK (plan IN ('free', 'pro', 'enterprise')),
  plan_expires_at TIMESTAMPTZ,

  -- 사용량 추적
  api_calls_today INTEGER DEFAULT 0,
  api_calls_month INTEGER DEFAULT 0,
  last_api_call_at TIMESTAMPTZ,

  -- 메타데이터
  metadata JSONB DEFAULT '{}',

  -- 타임스탬프
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  last_sign_in_at TIMESTAMPTZ
);

-- ============================================
-- 2. USER SESSIONS (로그인 세션 기록)
-- 로그인 히스토리 및 디바이스 추적
-- ============================================
CREATE TABLE IF NOT EXISTS user_sessions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,

  -- 세션 정보
  session_token TEXT,

  -- 디바이스/클라이언트 정보
  ip_address INET,
  user_agent TEXT,
  device_type TEXT,  -- 'desktop', 'mobile', 'tablet'
  browser TEXT,
  os TEXT,

  -- 위치 정보 (선택)
  country TEXT,
  city TEXT,

  -- 세션 상태
  is_active BOOLEAN DEFAULT TRUE,
  signed_in_at TIMESTAMPTZ DEFAULT NOW(),
  signed_out_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,

  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================
-- 3. PASSWORD RESET TOKENS (비밀번호 재설정)
-- 커스텀 비밀번호 재설정 토큰 관리
-- ============================================
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,  -- 해시된 토큰

  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,

  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================
-- 4. EMAIL VERIFICATION (이메일 인증)
-- 이메일 인증 토큰 관리
-- ============================================
CREATE TABLE IF NOT EXISTS email_verifications (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL,

  verified_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,

  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================
-- 5. OAUTH CONNECTIONS (소셜 로그인 연결)
-- 소셜 계정 연결 정보
-- ============================================
CREATE TABLE IF NOT EXISTS oauth_connections (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,

  provider TEXT NOT NULL,  -- 'google', 'github', 'kakao', 'naver'
  provider_user_id TEXT NOT NULL,
  provider_email TEXT,

  access_token TEXT,  -- 암호화 권장
  refresh_token TEXT,  -- 암호화 권장
  token_expires_at TIMESTAMPTZ,

  raw_user_data JSONB,

  connected_at TIMESTAMPTZ DEFAULT NOW(),
  last_used_at TIMESTAMPTZ,

  UNIQUE(provider, provider_user_id)
);

-- ============================================
-- 6. API KEYS (API 키 관리)
-- 외부 API 접근용 키
-- ============================================
CREATE TABLE IF NOT EXISTS api_keys (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,

  name TEXT NOT NULL,  -- 키 이름 (구분용)
  key_hash TEXT NOT NULL,  -- 해시된 API 키
  key_prefix TEXT NOT NULL,  -- 키 앞부분 (표시용, 예: 'fax_...')

  -- 권한 설정
  scopes TEXT[] DEFAULT ARRAY['read'],  -- 허용된 범위

  -- 제한 설정
  rate_limit INTEGER DEFAULT 1000,  -- 시간당 요청 제한
  allowed_ips TEXT[],  -- 허용된 IP 목록 (null이면 전체 허용)

  -- 사용 추적
  last_used_at TIMESTAMPTZ,
  usage_count INTEGER DEFAULT 0,

  -- 만료/비활성화
  expires_at TIMESTAMPTZ,
  is_active BOOLEAN DEFAULT TRUE,
  revoked_at TIMESTAMPTZ,

  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================
-- 7. AUDIT LOG (감사 로그)
-- 중요 사용자 활동 기록
-- ============================================
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,

  action TEXT NOT NULL,  -- 'sign_in', 'sign_out', 'password_change', 'api_key_created', etc.
  resource_type TEXT,  -- 'user', 'session', 'api_key', etc.
  resource_id UUID,

  -- 상세 정보
  details JSONB DEFAULT '{}',

  -- 요청 정보
  ip_address INET,
  user_agent TEXT,

  -- 결과
  status TEXT DEFAULT 'success',  -- 'success', 'failure'
  error_message TEXT,

  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================
-- INDEXES (인덱스)
-- ============================================

-- User Profiles
CREATE INDEX idx_profiles_email ON user_profiles(email);
CREATE INDEX idx_profiles_plan ON user_profiles(plan);

-- User Sessions
CREATE INDEX idx_sessions_user ON user_sessions(user_id);
CREATE INDEX idx_sessions_active ON user_sessions(user_id, is_active);
CREATE INDEX idx_sessions_signed_in ON user_sessions(signed_in_at DESC);

-- Password Reset
CREATE INDEX idx_password_reset_user ON password_reset_tokens(user_id);
CREATE INDEX idx_password_reset_expires ON password_reset_tokens(expires_at);

-- Email Verification
CREATE INDEX idx_email_verify_user ON email_verifications(user_id);
CREATE INDEX idx_email_verify_email ON email_verifications(email);

-- OAuth Connections
CREATE INDEX idx_oauth_user ON oauth_connections(user_id);
CREATE INDEX idx_oauth_provider ON oauth_connections(provider);

-- API Keys
CREATE INDEX idx_api_keys_user ON api_keys(user_id);
CREATE INDEX idx_api_keys_prefix ON api_keys(key_prefix);
CREATE INDEX idx_api_keys_active ON api_keys(user_id, is_active);

-- Audit Logs
CREATE INDEX idx_audit_user ON audit_logs(user_id);
CREATE INDEX idx_audit_action ON audit_logs(action);
CREATE INDEX idx_audit_created ON audit_logs(created_at DESC);
CREATE INDEX idx_audit_resource ON audit_logs(resource_type, resource_id);

-- ============================================
-- RLS (Row Level Security)
-- ============================================

-- User Profiles
ALTER TABLE user_profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own profile"
  ON user_profiles FOR SELECT
  USING (auth.uid() = id);

CREATE POLICY "Users can update own profile"
  ON user_profiles FOR UPDATE
  USING (auth.uid() = id);

CREATE POLICY "Profile created on signup"
  ON user_profiles FOR INSERT
  WITH CHECK (auth.uid() = id);

-- User Sessions
ALTER TABLE user_sessions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own sessions"
  ON user_sessions FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can delete own sessions"
  ON user_sessions FOR DELETE
  USING (auth.uid() = user_id);

-- Password Reset (서비스 롤만 접근)
ALTER TABLE password_reset_tokens ENABLE ROW LEVEL SECURITY;

-- Email Verification (서비스 롤만 접근)
ALTER TABLE email_verifications ENABLE ROW LEVEL SECURITY;

-- OAuth Connections
ALTER TABLE oauth_connections ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own oauth connections"
  ON oauth_connections FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can delete own oauth connections"
  ON oauth_connections FOR DELETE
  USING (auth.uid() = user_id);

-- API Keys
ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own api keys"
  ON api_keys FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can create own api keys"
  ON api_keys FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own api keys"
  ON api_keys FOR UPDATE
  USING (auth.uid() = user_id);

CREATE POLICY "Users can delete own api keys"
  ON api_keys FOR DELETE
  USING (auth.uid() = user_id);

-- Audit Logs (읽기만 가능)
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own audit logs"
  ON audit_logs FOR SELECT
  USING (auth.uid() = user_id);

-- ============================================
-- FUNCTIONS (함수)
-- ============================================

-- 새 사용자 가입 시 프로필 자동 생성
CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.user_profiles (id, email, display_name)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1))
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 트리거: 새 사용자 생성 시 프로필 생성
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_user();

-- API 사용량 증가 함수
CREATE OR REPLACE FUNCTION increment_api_usage(user_uuid UUID)
RETURNS void AS $$
BEGIN
  UPDATE user_profiles
  SET
    api_calls_today = api_calls_today + 1,
    api_calls_month = api_calls_month + 1,
    last_api_call_at = NOW()
  WHERE id = user_uuid;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 일일 API 사용량 리셋 함수 (cron job으로 실행)
CREATE OR REPLACE FUNCTION reset_daily_api_usage()
RETURNS void AS $$
BEGIN
  UPDATE user_profiles SET api_calls_today = 0;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 월간 API 사용량 리셋 함수 (cron job으로 실행)
CREATE OR REPLACE FUNCTION reset_monthly_api_usage()
RETURNS void AS $$
BEGIN
  UPDATE user_profiles SET api_calls_month = 0;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 감사 로그 기록 함수
CREATE OR REPLACE FUNCTION log_audit_event(
  p_user_id UUID,
  p_action TEXT,
  p_resource_type TEXT DEFAULT NULL,
  p_resource_id UUID DEFAULT NULL,
  p_details JSONB DEFAULT '{}',
  p_ip_address INET DEFAULT NULL,
  p_user_agent TEXT DEFAULT NULL,
  p_status TEXT DEFAULT 'success',
  p_error_message TEXT DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
  log_id UUID;
BEGIN
  INSERT INTO audit_logs (user_id, action, resource_type, resource_id, details, ip_address, user_agent, status, error_message)
  VALUES (p_user_id, p_action, p_resource_type, p_resource_id, p_details, p_ip_address, p_user_agent, p_status, p_error_message)
  RETURNING id INTO log_id;

  RETURN log_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ============================================
-- TRIGGERS (트리거)
-- ============================================

-- updated_at 자동 갱신
CREATE TRIGGER update_profiles_updated_at
  BEFORE UPDATE ON user_profiles
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ============================================
-- REALTIME (실시간 구독)
-- ============================================
ALTER PUBLICATION supabase_realtime ADD TABLE user_profiles;
