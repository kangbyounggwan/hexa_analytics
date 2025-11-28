-- ============================================
-- Entity Time Series JSONB 방식으로 변경
-- 기존 EAV 방식(필드별 Row) → JSONB 방식(Row 1개에 모든 필드)
-- ============================================

-- ============================================
-- 기존 테이블/함수 삭제
-- ============================================

-- 기존 함수 삭제
DROP FUNCTION IF EXISTS upsert_entity_time_series CASCADE;
DROP FUNCTION IF EXISTS batch_insert_entity_time_series CASCADE;
DROP FUNCTION IF EXISTS get_entity_latest CASCADE;
DROP FUNCTION IF EXISTS get_entity_field_history CASCADE;
DROP FUNCTION IF EXISTS get_all_entities_field CASCADE;

-- 기존 테이블 삭제
DROP TABLE IF EXISTS entity_snapshots CASCADE;
DROP TABLE IF EXISTS entity_time_series CASCADE;
DROP TABLE IF EXISTS time_series_data CASCADE;

-- ============================================
-- 새 테이블: JSONB 방식
-- ============================================

-- entity_time_series (JSONB 방식)
-- 동일 entity + timestamp에 모든 필드를 하나의 Row에 저장
CREATE TABLE entity_time_series (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  source_id UUID NOT NULL REFERENCES api_data_sources(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,

  -- 엔티티 식별
  entity_id TEXT NOT NULL,              -- device UUID, machine ID 등
  entity_field TEXT NOT NULL,           -- 프라이머리 키 필드명

  -- 시계열
  timestamp TIMESTAMPTZ NOT NULL,

  -- 모든 필드값을 JSONB로 저장
  -- 예: {
  --   "status": { "value": 0, "text": "disconnected", "type": "status" },
  --   "temperature": { "value": 25.5, "text": "25.5", "type": "number" },
  --   "humidity": { "value": 60, "text": "60", "type": "number" }
  -- }
  fields JSONB NOT NULL DEFAULT '{}',

  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================
-- 인덱스
-- ============================================

-- 유니크 인덱스: 동일 entity + timestamp는 하나의 Row만
CREATE UNIQUE INDEX idx_entity_ts_unique
  ON entity_time_series(source_id, entity_id, timestamp);

-- 시간 범위 조회용
CREATE INDEX idx_entity_ts_timestamp
  ON entity_time_series(source_id, timestamp DESC);

-- 엔티티별 조회용
CREATE INDEX idx_entity_ts_entity
  ON entity_time_series(source_id, entity_id, timestamp DESC);

-- JSONB 필드 검색용 GIN 인덱스
CREATE INDEX idx_entity_ts_fields
  ON entity_time_series USING GIN (fields);

-- user_id 조회용
CREATE INDEX idx_entity_ts_user
  ON entity_time_series(user_id);

-- ============================================
-- RLS (Row Level Security)
-- ============================================

ALTER TABLE entity_time_series ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own entity time series"
  ON entity_time_series FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own entity time series"
  ON entity_time_series FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own entity time series"
  ON entity_time_series FOR UPDATE
  USING (auth.uid() = user_id);

CREATE POLICY "Users can delete own entity time series"
  ON entity_time_series FOR DELETE
  USING (auth.uid() = user_id);

-- ============================================
-- 함수: 특정 필드 히스토리 조회
-- ============================================

CREATE OR REPLACE FUNCTION get_entity_field_history(
  p_source_id UUID,
  p_entity_id TEXT,
  p_field_name TEXT,
  p_start_time TIMESTAMPTZ DEFAULT NOW() - INTERVAL '24 hours',
  p_end_time TIMESTAMPTZ DEFAULT NOW(),
  p_limit INTEGER DEFAULT 1000
)
RETURNS TABLE (
  ts TIMESTAMPTZ,
  val DOUBLE PRECISION,
  val_text TEXT
) AS $$
BEGIN
  RETURN QUERY
  SELECT
    ets.timestamp AS ts,
    (ets.fields->p_field_name->>'value')::DOUBLE PRECISION AS val,
    ets.fields->p_field_name->>'text' AS val_text
  FROM entity_time_series ets
  WHERE ets.source_id = p_source_id
    AND ets.entity_id = p_entity_id
    AND ets.fields ? p_field_name
    AND ets.timestamp BETWEEN p_start_time AND p_end_time
  ORDER BY ets.timestamp DESC
  LIMIT p_limit;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

-- ============================================
-- 함수: 모든 엔티티의 특정 필드 최신값
-- ============================================

CREATE OR REPLACE FUNCTION get_all_entities_field(
  p_source_id UUID,
  p_field_name TEXT
)
RETURNS TABLE (
  entity_id TEXT,
  value DOUBLE PRECISION,
  value_text TEXT,
  updated_at TIMESTAMPTZ
) AS $$
BEGIN
  RETURN QUERY
  SELECT DISTINCT ON (ets.entity_id)
    ets.entity_id,
    (ets.fields->p_field_name->>'value')::DOUBLE PRECISION,
    ets.fields->p_field_name->>'text',
    ets.timestamp
  FROM entity_time_series ets
  WHERE ets.source_id = p_source_id
    AND ets.fields ? p_field_name
  ORDER BY ets.entity_id, ets.timestamp DESC;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

-- ============================================
-- 함수: 엔티티 최신 상태 조회
-- ============================================

CREATE OR REPLACE FUNCTION get_entity_latest(
  p_source_id UUID,
  p_entity_id TEXT DEFAULT NULL
)
RETURNS TABLE (
  entity_id TEXT,
  entity_field TEXT,
  fields JSONB,
  last_timestamp TIMESTAMPTZ
) AS $$
BEGIN
  RETURN QUERY
  SELECT DISTINCT ON (ets.entity_id)
    ets.entity_id,
    ets.entity_field,
    ets.fields,
    ets.timestamp AS last_timestamp
  FROM entity_time_series ets
  WHERE ets.source_id = p_source_id
    AND (p_entity_id IS NULL OR ets.entity_id = p_entity_id)
  ORDER BY ets.entity_id, ets.timestamp DESC;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

-- ============================================
-- Realtime 구독
-- ============================================

-- 이미 추가된 경우 에러 무시
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE entity_time_series;
EXCEPTION WHEN duplicate_object THEN
  NULL;
END $$;

-- ============================================
-- 코멘트
-- ============================================

COMMENT ON TABLE entity_time_series IS '엔티티(장비/센서) 기반 시계열 데이터. JSONB fields에 모든 필드값을 하나의 Row에 저장';
COMMENT ON COLUMN entity_time_series.entity_id IS '프라이머리 키 필드의 값 (예: device UUID)';
COMMENT ON COLUMN entity_time_series.entity_field IS '프라이머리 키 필드명 (예: deviceId, machineId)';
COMMENT ON COLUMN entity_time_series.fields IS '모든 필드값 JSONB. 예: {"status": {"value": 0, "text": "off", "type": "status"}}';
