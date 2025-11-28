-- ============================================
-- 백그라운드 데이터 수집 설정
-- ============================================

-- 1. pg_cron 확장 활성화 (Supabase에서 이미 활성화되어 있을 수 있음)
-- CREATE EXTENSION IF NOT EXISTS pg_cron;

-- 2. pg_net 확장 활성화 (Edge Function 호출용)
CREATE EXTENSION IF NOT EXISTS pg_net;

-- 3. 에러 카운트 증가 함수
CREATE OR REPLACE FUNCTION increment_error_count(source_id UUID)
RETURNS INTEGER AS $$
DECLARE
  new_count INTEGER;
BEGIN
  UPDATE api_data_sources
  SET error_count = error_count + 1
  WHERE id = source_id
  RETURNING error_count INTO new_count;

  RETURN new_count;
END;
$$ LANGUAGE plpgsql;

-- 4. 데이터 수집 트리거 함수
CREATE OR REPLACE FUNCTION trigger_data_collection()
RETURNS void AS $$
DECLARE
  edge_function_url TEXT;
  service_role_key TEXT;
BEGIN
  -- Edge Function URL (프로젝트 설정에 맞게 수정 필요)
  edge_function_url := current_setting('app.settings.edge_function_url', true);
  service_role_key := current_setting('app.settings.service_role_key', true);

  -- Edge Function이 설정되지 않은 경우 스킵
  IF edge_function_url IS NULL OR edge_function_url = '' THEN
    RAISE NOTICE 'Edge Function URL not configured';
    RETURN;
  END IF;

  -- pg_net을 사용하여 Edge Function 호출
  PERFORM net.http_post(
    url := edge_function_url || '/functions/v1/collect-data',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || service_role_key,
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb
  );
END;
$$ LANGUAGE plpgsql;

-- 5. 수집 이력 테이블 (선택적)
CREATE TABLE IF NOT EXISTS collection_logs (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  source_id UUID REFERENCES api_data_sources(id) ON DELETE CASCADE,
  collected_at TIMESTAMPTZ DEFAULT NOW(),
  records_count INTEGER DEFAULT 0,
  status TEXT DEFAULT 'success', -- 'success', 'error'
  error_message TEXT,
  duration_ms INTEGER
);

-- 인덱스
CREATE INDEX IF NOT EXISTS idx_collection_logs_source ON collection_logs(source_id);
CREATE INDEX IF NOT EXISTS idx_collection_logs_time ON collection_logs(collected_at DESC);

-- RLS 정책
ALTER TABLE collection_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their collection logs"
ON collection_logs FOR SELECT
USING (
  source_id IN (
    SELECT id FROM api_data_sources WHERE user_id = auth.uid()
  )
);

-- 6. 수집 상태 뷰 (Security Invoker - RLS 적용됨)
CREATE OR REPLACE VIEW collection_status
WITH (security_invoker = true) AS
SELECT
  ads.id,
  ads.name,
  ads.is_active,
  ads.fetch_interval,
  ads.last_sync_at,
  ads.status,
  ads.error_count,
  ads.last_error,
  CASE
    WHEN ads.last_sync_at IS NULL THEN '수집 대기'
    WHEN NOW() > (ads.last_sync_at + (ads.fetch_interval || ' seconds')::INTERVAL) THEN '수집 예정'
    ELSE '정상'
  END as collection_state,
  ads.last_sync_at + (ads.fetch_interval || ' seconds')::INTERVAL as next_collection_at
FROM api_data_sources ads
WHERE ads.is_active = true
  AND ads.user_id = auth.uid();

-- ============================================
-- pg_cron 작업 등록 (Supabase Dashboard에서 수동 설정 필요)
-- ============================================
--
-- Supabase Dashboard > Database > Extensions > pg_cron 활성화 후
-- SQL Editor에서 아래 실행:
--
-- SELECT cron.schedule(
--   'collect-data-job',           -- 작업 이름
--   '* * * * *',                  -- 매 1분마다 실행
--   $$SELECT trigger_data_collection()$$
-- );
--
-- 작업 확인:
-- SELECT * FROM cron.job;
--
-- 작업 삭제:
-- SELECT cron.unschedule('collect-data-job');
-- ============================================

COMMENT ON FUNCTION trigger_data_collection IS '백그라운드 데이터 수집을 트리거하는 함수. pg_cron에서 주기적으로 호출됨.';
