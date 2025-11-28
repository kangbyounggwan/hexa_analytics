-- ============================================
-- Factory AX 데이터 소스 및 수집 데이터 스키마
-- API 연결 설정 및 시계열 데이터 저장
-- ============================================

-- ============================================
-- 1. API_DATA_SOURCES (API 데이터 소스 설정)
-- 사용자가 연결한 외부 API 설정 저장
-- ============================================
CREATE TABLE IF NOT EXISTS api_data_sources (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,

  -- 기본 정보
  name TEXT NOT NULL,
  description TEXT,

  -- API 연결 설정
  url TEXT NOT NULL,
  method TEXT DEFAULT 'GET' CHECK (method IN ('GET', 'POST', 'PUT', 'PATCH')),
  headers JSONB DEFAULT '{}',        -- { "Content-Type": "application/json" }
  body TEXT,                          -- POST 요청 시 body

  -- 인증 설정
  auth_type TEXT DEFAULT 'none' CHECK (auth_type IN ('none', 'bearer', 'apiKey', 'basic', 'oauth2')),
  auth_config JSONB DEFAULT '{}',    -- 암호화된 인증 정보
  -- auth_config 예시:
  -- bearer: { "token": "..." }
  -- apiKey: { "key": "...", "header": "X-API-Key" }
  -- basic: { "username": "...", "password": "..." }
  -- oauth2: { "client_id": "...", "client_secret": "...", "token_url": "..." }

  -- 데이터 매핑 설정
  data_path TEXT DEFAULT '',          -- JSON 경로 (예: "data.items", "results[0]")
  timestamp_field TEXT,               -- 타임스탬프 필드명
  value_field TEXT,                   -- 값 필드명
  use_current_time BOOLEAN DEFAULT FALSE, -- 수집 시점 시간 사용 여부

  -- 값 변환 매핑 (문자열 → 숫자)
  value_mappings JSONB DEFAULT '[]',  -- [{ "from": "ON", "to": 1 }, { "from": "OFF", "to": 0 }]

  -- 분석 필드 설정
  analysis_fields JSONB DEFAULT '[]', -- [{ "key": "temperature", "type": "number", "selected": true }]

  -- 수집 스케줄
  fetch_interval INTEGER DEFAULT 60,  -- 수집 간격 (초)
  is_active BOOLEAN DEFAULT FALSE,    -- 활성화 상태

  -- 상태 정보
  status TEXT DEFAULT 'disconnected' CHECK (status IN ('connected', 'disconnected', 'error', 'fetching')),
  last_sync_at TIMESTAMPTZ,
  last_error TEXT,
  error_count INTEGER DEFAULT 0,      -- 연속 에러 횟수

  -- 통계
  total_records INTEGER DEFAULT 0,    -- 총 수집 레코드 수
  successful_fetches INTEGER DEFAULT 0,
  failed_fetches INTEGER DEFAULT 0,

  -- 메타데이터
  tags TEXT[] DEFAULT '{}',           -- 태그
  metadata JSONB DEFAULT '{}',

  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================
-- 2. TIME_SERIES_DATA (시계열 데이터 저장)
-- 수집된 시계열 데이터 저장 (파티셔닝 고려)
-- ============================================
CREATE TABLE IF NOT EXISTS time_series_data (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  source_id UUID NOT NULL REFERENCES api_data_sources(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,

  -- 시계열 데이터
  timestamp TIMESTAMPTZ NOT NULL,
  value DOUBLE PRECISION,             -- 숫자 값
  value_text TEXT,                    -- 문자열 값 (원본)

  -- 다중 필드 지원
  field_name TEXT DEFAULT 'value',    -- 필드명 (여러 필드 수집 시)

  -- 원본 데이터
  raw_data JSONB,                     -- 원본 API 응답 (선택)

  -- 품질 정보
  quality TEXT DEFAULT 'good' CHECK (quality IN ('good', 'suspect', 'bad', 'interpolated')),

  -- 메타데이터
  labels JSONB DEFAULT '{}',          -- 추가 라벨 { "unit": "°C", "sensor": "temp-01" }

  created_at TIMESTAMPTZ DEFAULT NOW(),

  -- 복합 인덱스용 (source + timestamp + field 조합 유니크)
  CONSTRAINT unique_timeseries_point UNIQUE (source_id, timestamp, field_name)
);

-- ============================================
-- 3. RAW_API_RESPONSES (원본 API 응답 저장)
-- 디버깅 및 재처리용 원본 응답 저장
-- ============================================
CREATE TABLE IF NOT EXISTS raw_api_responses (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  source_id UUID NOT NULL REFERENCES api_data_sources(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,

  -- 요청 정보
  request_url TEXT,
  request_method TEXT,
  request_headers JSONB,
  request_body TEXT,

  -- 응답 정보
  response_status INTEGER,
  response_headers JSONB,
  response_body JSONB,                -- JSON 응답
  response_body_text TEXT,            -- 텍스트 응답 (JSON 아닌 경우)

  -- 처리 정보
  records_extracted INTEGER DEFAULT 0, -- 추출된 레코드 수
  processing_time_ms INTEGER,         -- 처리 시간

  -- 에러 정보
  error_message TEXT,

  fetched_at TIMESTAMPTZ DEFAULT NOW(),

  -- 보존 기간 관리용
  expires_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '7 days')
);

-- ============================================
-- 4. DATA_SOURCE_SCHEDULES (수집 스케줄 관리)
-- cron 기반 스케줄 관리
-- ============================================
CREATE TABLE IF NOT EXISTS data_source_schedules (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  source_id UUID NOT NULL REFERENCES api_data_sources(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,

  -- 스케줄 설정
  schedule_type TEXT DEFAULT 'interval' CHECK (schedule_type IN ('interval', 'cron', 'manual')),
  interval_seconds INTEGER DEFAULT 60,
  cron_expression TEXT,               -- cron 표현식 (예: "0 */5 * * *")
  timezone TEXT DEFAULT 'Asia/Seoul',

  -- 실행 정보
  next_run_at TIMESTAMPTZ,
  last_run_at TIMESTAMPTZ,
  last_run_status TEXT,
  last_run_duration_ms INTEGER,

  is_enabled BOOLEAN DEFAULT TRUE,

  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================
-- 5. DATA_AGGREGATIONS (집계 데이터)
-- 시간별/일별/월별 집계 데이터 (성능 최적화)
-- ============================================
CREATE TABLE IF NOT EXISTS data_aggregations (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  source_id UUID NOT NULL REFERENCES api_data_sources(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,

  field_name TEXT DEFAULT 'value',

  -- 집계 기간
  period_type TEXT NOT NULL CHECK (period_type IN ('minute', 'hour', 'day', 'week', 'month')),
  period_start TIMESTAMPTZ NOT NULL,
  period_end TIMESTAMPTZ NOT NULL,

  -- 집계 통계
  count INTEGER DEFAULT 0,
  sum DOUBLE PRECISION,
  avg DOUBLE PRECISION,
  min DOUBLE PRECISION,
  max DOUBLE PRECISION,
  stddev DOUBLE PRECISION,

  -- 추가 통계
  first_value DOUBLE PRECISION,
  last_value DOUBLE PRECISION,
  median DOUBLE PRECISION,

  created_at TIMESTAMPTZ DEFAULT NOW(),

  CONSTRAINT unique_aggregation UNIQUE (source_id, field_name, period_type, period_start)
);

-- ============================================
-- 6. DATA_ALERTS (데이터 알림 설정)
-- 임계값 기반 알림
-- ============================================
CREATE TABLE IF NOT EXISTS data_alerts (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  source_id UUID NOT NULL REFERENCES api_data_sources(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,

  name TEXT NOT NULL,
  description TEXT,
  field_name TEXT DEFAULT 'value',

  -- 조건 설정
  condition_type TEXT NOT NULL CHECK (condition_type IN (
    'above', 'below', 'equal', 'not_equal',
    'above_avg', 'below_avg',           -- 평균 대비
    'rate_of_change',                   -- 변화율
    'no_data'                           -- 데이터 없음
  )),
  threshold DOUBLE PRECISION,
  threshold_duration INTEGER,          -- 지속 시간 (초)

  -- 알림 설정
  notification_channels TEXT[] DEFAULT '{}', -- ['email', 'webhook', 'slack']
  webhook_url TEXT,
  cooldown_minutes INTEGER DEFAULT 15, -- 재알림 대기 시간

  -- 상태
  is_enabled BOOLEAN DEFAULT TRUE,
  last_triggered_at TIMESTAMPTZ,
  trigger_count INTEGER DEFAULT 0,

  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================
-- 7. ALERT_HISTORY (알림 이력)
-- ============================================
CREATE TABLE IF NOT EXISTS alert_history (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  alert_id UUID NOT NULL REFERENCES data_alerts(id) ON DELETE CASCADE,
  source_id UUID REFERENCES api_data_sources(id) ON DELETE SET NULL,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,

  -- 트리거 정보
  triggered_value DOUBLE PRECISION,
  threshold_value DOUBLE PRECISION,
  condition_met TEXT,

  -- 알림 상태
  notification_sent BOOLEAN DEFAULT FALSE,
  notification_channels TEXT[],
  notification_error TEXT,

  -- 해결 정보
  resolved_at TIMESTAMPTZ,
  resolved_by UUID REFERENCES auth.users(id),
  resolution_note TEXT,

  triggered_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================
-- INDEXES (인덱스)
-- ============================================

-- API Data Sources
CREATE INDEX idx_api_sources_user ON api_data_sources(user_id);
CREATE INDEX idx_api_sources_status ON api_data_sources(status);
CREATE INDEX idx_api_sources_active ON api_data_sources(user_id, is_active);
CREATE INDEX idx_api_sources_tags ON api_data_sources USING GIN (tags);

-- Time Series Data (가장 중요!)
CREATE INDEX idx_timeseries_source ON time_series_data(source_id);
CREATE INDEX idx_timeseries_user ON time_series_data(user_id);
CREATE INDEX idx_timeseries_timestamp ON time_series_data(timestamp DESC);
CREATE INDEX idx_timeseries_source_time ON time_series_data(source_id, timestamp DESC);
CREATE INDEX idx_timeseries_source_field_time ON time_series_data(source_id, field_name, timestamp DESC);
CREATE INDEX idx_timeseries_labels ON time_series_data USING GIN (labels);

-- Raw API Responses
CREATE INDEX idx_raw_responses_source ON raw_api_responses(source_id);
CREATE INDEX idx_raw_responses_fetched ON raw_api_responses(fetched_at DESC);
CREATE INDEX idx_raw_responses_expires ON raw_api_responses(expires_at);

-- Schedules
CREATE INDEX idx_schedules_source ON data_source_schedules(source_id);
CREATE INDEX idx_schedules_next_run ON data_source_schedules(next_run_at) WHERE is_enabled = TRUE;

-- Aggregations
CREATE INDEX idx_aggregations_source ON data_aggregations(source_id);
CREATE INDEX idx_aggregations_period ON data_aggregations(source_id, period_type, period_start DESC);

-- Alerts
CREATE INDEX idx_alerts_source ON data_alerts(source_id);
CREATE INDEX idx_alerts_enabled ON data_alerts(user_id, is_enabled);

-- Alert History
CREATE INDEX idx_alert_history_alert ON alert_history(alert_id);
CREATE INDEX idx_alert_history_user ON alert_history(user_id);
CREATE INDEX idx_alert_history_triggered ON alert_history(triggered_at DESC);

-- ============================================
-- RLS (Row Level Security)
-- ============================================

-- API Data Sources
ALTER TABLE api_data_sources ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own data sources"
  ON api_data_sources FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can create own data sources"
  ON api_data_sources FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own data sources"
  ON api_data_sources FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete own data sources"
  ON api_data_sources FOR DELETE USING (auth.uid() = user_id);

-- Time Series Data
ALTER TABLE time_series_data ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own time series"
  ON time_series_data FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can create own time series"
  ON time_series_data FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete own time series"
  ON time_series_data FOR DELETE USING (auth.uid() = user_id);

-- Raw API Responses
ALTER TABLE raw_api_responses ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own raw responses"
  ON raw_api_responses FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can create own raw responses"
  ON raw_api_responses FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete own raw responses"
  ON raw_api_responses FOR DELETE USING (auth.uid() = user_id);

-- Schedules
ALTER TABLE data_source_schedules ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own schedules"
  ON data_source_schedules FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can manage own schedules"
  ON data_source_schedules FOR ALL USING (auth.uid() = user_id);

-- Aggregations
ALTER TABLE data_aggregations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own aggregations"
  ON data_aggregations FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can manage own aggregations"
  ON data_aggregations FOR ALL USING (auth.uid() = user_id);

-- Alerts
ALTER TABLE data_alerts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own alerts"
  ON data_alerts FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can manage own alerts"
  ON data_alerts FOR ALL USING (auth.uid() = user_id);

-- Alert History
ALTER TABLE alert_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own alert history"
  ON alert_history FOR SELECT USING (auth.uid() = user_id);

-- ============================================
-- FUNCTIONS (함수)
-- ============================================

-- 시계열 데이터 삽입 (upsert)
CREATE OR REPLACE FUNCTION upsert_time_series(
  p_source_id UUID,
  p_user_id UUID,
  p_timestamp TIMESTAMPTZ,
  p_value DOUBLE PRECISION,
  p_field_name TEXT DEFAULT 'value',
  p_raw_data JSONB DEFAULT NULL,
  p_labels JSONB DEFAULT '{}'
)
RETURNS UUID AS $$
DECLARE
  result_id UUID;
BEGIN
  INSERT INTO time_series_data (source_id, user_id, timestamp, value, field_name, raw_data, labels)
  VALUES (p_source_id, p_user_id, p_timestamp, p_value, p_field_name, p_raw_data, p_labels)
  ON CONFLICT (source_id, timestamp, field_name)
  DO UPDATE SET
    value = EXCLUDED.value,
    raw_data = COALESCE(EXCLUDED.raw_data, time_series_data.raw_data),
    labels = time_series_data.labels || EXCLUDED.labels
  RETURNING id INTO result_id;

  RETURN result_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 배치 삽입 함수
CREATE OR REPLACE FUNCTION batch_insert_time_series(
  p_source_id UUID,
  p_user_id UUID,
  p_data JSONB  -- [{ "timestamp": "...", "value": 123, "field_name": "temp" }, ...]
)
RETURNS INTEGER AS $$
DECLARE
  inserted_count INTEGER := 0;
  record JSONB;
BEGIN
  FOR record IN SELECT * FROM jsonb_array_elements(p_data)
  LOOP
    INSERT INTO time_series_data (source_id, user_id, timestamp, value, field_name, raw_data)
    VALUES (
      p_source_id,
      p_user_id,
      (record->>'timestamp')::TIMESTAMPTZ,
      (record->>'value')::DOUBLE PRECISION,
      COALESCE(record->>'field_name', 'value'),
      record->'raw_data'
    )
    ON CONFLICT (source_id, timestamp, field_name) DO NOTHING;

    inserted_count := inserted_count + 1;
  END LOOP;

  -- 소스 통계 업데이트
  UPDATE api_data_sources
  SET
    total_records = total_records + inserted_count,
    last_sync_at = NOW(),
    status = 'connected'
  WHERE id = p_source_id;

  RETURN inserted_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 시간 범위 데이터 조회
CREATE OR REPLACE FUNCTION get_time_series_range(
  p_source_id UUID,
  p_field_name TEXT DEFAULT 'value',
  p_start_time TIMESTAMPTZ DEFAULT NOW() - INTERVAL '24 hours',
  p_end_time TIMESTAMPTZ DEFAULT NOW(),
  p_limit INTEGER DEFAULT 1000
)
RETURNS TABLE (
  ts TIMESTAMPTZ,
  val DOUBLE PRECISION,
  lbl JSONB
) AS $$
BEGIN
  RETURN QUERY
  SELECT
    tsd.timestamp AS ts,
    tsd.value AS val,
    tsd.labels AS lbl
  FROM time_series_data tsd
  WHERE tsd.source_id = p_source_id
    AND tsd.field_name = p_field_name
    AND tsd.timestamp BETWEEN p_start_time AND p_end_time
  ORDER BY tsd.timestamp DESC
  LIMIT p_limit;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

-- 집계 데이터 생성/갱신
CREATE OR REPLACE FUNCTION update_aggregation(
  p_source_id UUID,
  p_user_id UUID,
  p_field_name TEXT,
  p_period_type TEXT,
  p_period_start TIMESTAMPTZ
)
RETURNS UUID AS $$
DECLARE
  p_period_end TIMESTAMPTZ;
  result_id UUID;
  stats RECORD;
BEGIN
  -- 기간 종료 시점 계산
  p_period_end := CASE p_period_type
    WHEN 'minute' THEN p_period_start + INTERVAL '1 minute'
    WHEN 'hour' THEN p_period_start + INTERVAL '1 hour'
    WHEN 'day' THEN p_period_start + INTERVAL '1 day'
    WHEN 'week' THEN p_period_start + INTERVAL '1 week'
    WHEN 'month' THEN p_period_start + INTERVAL '1 month'
  END;

  -- 통계 계산
  SELECT
    COUNT(*)::INTEGER as cnt,
    SUM(value) as sum_val,
    AVG(value) as avg_val,
    MIN(value) as min_val,
    MAX(value) as max_val,
    STDDEV(value) as stddev_val,
    (ARRAY_AGG(value ORDER BY timestamp ASC))[1] as first_val,
    (ARRAY_AGG(value ORDER BY timestamp DESC))[1] as last_val
  INTO stats
  FROM time_series_data
  WHERE source_id = p_source_id
    AND field_name = p_field_name
    AND timestamp >= p_period_start
    AND timestamp < p_period_end;

  -- Upsert 집계 데이터
  INSERT INTO data_aggregations (
    source_id, user_id, field_name, period_type, period_start, period_end,
    count, sum, avg, min, max, stddev, first_value, last_value
  )
  VALUES (
    p_source_id, p_user_id, p_field_name, p_period_type, p_period_start, p_period_end,
    stats.cnt, stats.sum_val, stats.avg_val, stats.min_val, stats.max_val,
    stats.stddev_val, stats.first_val, stats.last_val
  )
  ON CONFLICT (source_id, field_name, period_type, period_start)
  DO UPDATE SET
    count = EXCLUDED.count,
    sum = EXCLUDED.sum,
    avg = EXCLUDED.avg,
    min = EXCLUDED.min,
    max = EXCLUDED.max,
    stddev = EXCLUDED.stddev,
    first_value = EXCLUDED.first_value,
    last_value = EXCLUDED.last_value
  RETURNING id INTO result_id;

  RETURN result_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 오래된 원본 응답 정리
CREATE OR REPLACE FUNCTION cleanup_expired_raw_responses()
RETURNS INTEGER AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  DELETE FROM raw_api_responses
  WHERE expires_at < NOW();

  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 데이터 소스 상태 업데이트
CREATE OR REPLACE FUNCTION update_source_status(
  p_source_id UUID,
  p_status TEXT,
  p_error TEXT DEFAULT NULL
)
RETURNS void AS $$
BEGIN
  UPDATE api_data_sources
  SET
    status = p_status,
    last_error = p_error,
    error_count = CASE
      WHEN p_status = 'error' THEN error_count + 1
      ELSE 0
    END,
    successful_fetches = CASE
      WHEN p_status = 'connected' THEN successful_fetches + 1
      ELSE successful_fetches
    END,
    failed_fetches = CASE
      WHEN p_status = 'error' THEN failed_fetches + 1
      ELSE failed_fetches
    END,
    last_sync_at = NOW(),
    updated_at = NOW()
  WHERE id = p_source_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ============================================
-- TRIGGERS (트리거)
-- ============================================

-- updated_at 자동 갱신
CREATE TRIGGER update_api_sources_updated_at
  BEFORE UPDATE ON api_data_sources
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_schedules_updated_at
  BEFORE UPDATE ON data_source_schedules
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_alerts_updated_at
  BEFORE UPDATE ON data_alerts
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ============================================
-- REALTIME (실시간 구독)
-- ============================================
ALTER PUBLICATION supabase_realtime ADD TABLE api_data_sources;
ALTER PUBLICATION supabase_realtime ADD TABLE time_series_data;
ALTER PUBLICATION supabase_realtime ADD TABLE data_alerts;
ALTER PUBLICATION supabase_realtime ADD TABLE alert_history;
