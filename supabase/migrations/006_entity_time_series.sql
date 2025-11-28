-- ============================================
-- Entity 기반 시계열 데이터 스키마
-- 프라이머리 키(entity_id)를 기준으로 다중 필드 관리
-- ============================================

-- ============================================
-- 기존 테이블/함수/정책 삭제 (재생성을 위해)
-- ============================================

-- 함수 삭제
DROP FUNCTION IF EXISTS upsert_entity_time_series CASCADE;
DROP FUNCTION IF EXISTS batch_insert_entity_time_series CASCADE;
DROP FUNCTION IF EXISTS get_entity_latest CASCADE;
DROP FUNCTION IF EXISTS get_entity_field_history CASCADE;
DROP FUNCTION IF EXISTS get_all_entities_field CASCADE;

-- 테이블 삭제 (CASCADE로 관련 인덱스, 정책도 함께 삭제)
DROP TABLE IF EXISTS entity_snapshots CASCADE;
DROP TABLE IF EXISTS entity_time_series CASCADE;

-- ============================================
-- 1. ENTITY_TIME_SERIES (엔티티 기반 시계열 데이터)
-- 각 엔티티(device, machine 등)의 필드별 시계열 데이터
-- ============================================
CREATE TABLE entity_time_series (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  source_id UUID NOT NULL REFERENCES api_data_sources(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,

  -- 엔티티 식별 (프라이머리 키 필드 값)
  entity_id TEXT NOT NULL,              -- device UUID, machine ID 등
  entity_field TEXT NOT NULL,           -- 프라이머리 키 필드명 (예: "deviceId", "machineId")

  -- 시계열 데이터
  timestamp TIMESTAMPTZ NOT NULL,

  -- 필드 정보
  field_name TEXT NOT NULL,             -- 측정 필드명 (예: "status", "temperature")
  field_type TEXT DEFAULT 'number',     -- 필드 타입 (number, status, event, label)

  -- 값
  value DOUBLE PRECISION,               -- 숫자 값 (매핑된 값)
  value_text TEXT,                      -- 원본 문자열 값

  -- 메타데이터
  labels JSONB DEFAULT '{}',            -- 추가 라벨 정보

  created_at TIMESTAMPTZ DEFAULT NOW(),

  -- 복합 유니크: 소스 + 엔티티 + 타임스탬프 + 필드
  CONSTRAINT unique_entity_timeseries UNIQUE (source_id, entity_id, timestamp, field_name)
);

-- ============================================
-- 2. ENTITY_SNAPSHOTS (엔티티 최신 상태 스냅샷)
-- 각 엔티티의 모든 필드 최신값 (대시보드용)
-- ============================================
CREATE TABLE entity_snapshots (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  source_id UUID NOT NULL REFERENCES api_data_sources(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,

  -- 엔티티 식별
  entity_id TEXT NOT NULL,
  entity_field TEXT NOT NULL,

  -- 모든 필드의 최신값 (JSONB)
  -- { "status": { "value": 1, "text": "connected", "updated_at": "..." },
  --   "temperature": { "value": 25, "text": "25", "updated_at": "..." } }
  field_values JSONB DEFAULT '{}',

  -- 마지막 업데이트
  last_updated_at TIMESTAMPTZ DEFAULT NOW(),

  created_at TIMESTAMPTZ DEFAULT NOW(),

  CONSTRAINT unique_entity_snapshot UNIQUE (source_id, entity_id)
);

-- ============================================
-- INDEXES (인덱스)
-- ============================================

-- Entity Time Series
CREATE INDEX idx_entity_ts_source ON entity_time_series(source_id);
CREATE INDEX idx_entity_ts_user ON entity_time_series(user_id);
CREATE INDEX idx_entity_ts_entity ON entity_time_series(source_id, entity_id);
CREATE INDEX idx_entity_ts_timestamp ON entity_time_series(timestamp DESC);
CREATE INDEX idx_entity_ts_source_entity_time ON entity_time_series(source_id, entity_id, timestamp DESC);
CREATE INDEX idx_entity_ts_source_field_time ON entity_time_series(source_id, field_name, timestamp DESC);
CREATE INDEX idx_entity_ts_full ON entity_time_series(source_id, entity_id, field_name, timestamp DESC);

-- Entity Snapshots
CREATE INDEX idx_entity_snap_source ON entity_snapshots(source_id);
CREATE INDEX idx_entity_snap_entity ON entity_snapshots(source_id, entity_id);

-- ============================================
-- RLS (Row Level Security)
-- ============================================

ALTER TABLE entity_time_series ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own entity time series"
  ON entity_time_series FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can create own entity time series"
  ON entity_time_series FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete own entity time series"
  ON entity_time_series FOR DELETE USING (auth.uid() = user_id);

ALTER TABLE entity_snapshots ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own entity snapshots"
  ON entity_snapshots FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can manage own entity snapshots"
  ON entity_snapshots FOR ALL USING (auth.uid() = user_id);

-- ============================================
-- FUNCTIONS (함수)
-- ============================================

-- 엔티티 시계열 데이터 삽입 및 스냅샷 업데이트
CREATE OR REPLACE FUNCTION upsert_entity_time_series(
  p_source_id UUID,
  p_user_id UUID,
  p_entity_id TEXT,
  p_entity_field TEXT,
  p_timestamp TIMESTAMPTZ,
  p_field_name TEXT,
  p_field_type TEXT,
  p_value DOUBLE PRECISION,
  p_value_text TEXT,
  p_labels JSONB DEFAULT '{}'
)
RETURNS UUID AS $$
DECLARE
  result_id UUID;
BEGIN
  -- 시계열 데이터 삽입
  INSERT INTO entity_time_series (
    source_id, user_id, entity_id, entity_field,
    timestamp, field_name, field_type, value, value_text, labels
  )
  VALUES (
    p_source_id, p_user_id, p_entity_id, p_entity_field,
    p_timestamp, p_field_name, p_field_type, p_value, p_value_text, p_labels
  )
  ON CONFLICT (source_id, entity_id, timestamp, field_name)
  DO UPDATE SET
    value = EXCLUDED.value,
    value_text = EXCLUDED.value_text,
    labels = entity_time_series.labels || EXCLUDED.labels
  RETURNING id INTO result_id;

  -- 스냅샷 업데이트
  INSERT INTO entity_snapshots (source_id, user_id, entity_id, entity_field, field_values, last_updated_at)
  VALUES (
    p_source_id,
    p_user_id,
    p_entity_id,
    p_entity_field,
    jsonb_build_object(
      p_field_name, jsonb_build_object(
        'value', p_value,
        'text', p_value_text,
        'type', p_field_type,
        'updated_at', p_timestamp
      )
    ),
    p_timestamp
  )
  ON CONFLICT (source_id, entity_id)
  DO UPDATE SET
    field_values = entity_snapshots.field_values || jsonb_build_object(
      p_field_name, jsonb_build_object(
        'value', p_value,
        'text', p_value_text,
        'type', p_field_type,
        'updated_at', p_timestamp
      )
    ),
    last_updated_at = GREATEST(entity_snapshots.last_updated_at, p_timestamp);

  RETURN result_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 배치 삽입 함수
CREATE OR REPLACE FUNCTION batch_insert_entity_time_series(
  p_source_id UUID,
  p_user_id UUID,
  p_entity_field TEXT,
  p_data JSONB
  -- [{ "entity_id": "uuid-123", "timestamp": "...", "field_name": "status", "field_type": "status", "value": 1, "value_text": "connected" }, ...]
)
RETURNS INTEGER AS $$
DECLARE
  inserted_count INTEGER := 0;
  record JSONB;
BEGIN
  FOR record IN SELECT * FROM jsonb_array_elements(p_data)
  LOOP
    PERFORM upsert_entity_time_series(
      p_source_id,
      p_user_id,
      record->>'entity_id',
      p_entity_field,
      (record->>'timestamp')::TIMESTAMPTZ,
      record->>'field_name',
      COALESCE(record->>'field_type', 'number'),
      (record->>'value')::DOUBLE PRECISION,
      record->>'value_text',
      COALESCE(record->'labels', '{}'::JSONB)
    );
    inserted_count := inserted_count + 1;
  END LOOP;

  RETURN inserted_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 엔티티별 최신 데이터 조회
CREATE OR REPLACE FUNCTION get_entity_latest(
  p_source_id UUID,
  p_entity_id TEXT DEFAULT NULL
)
RETURNS TABLE (
  entity_id TEXT,
  entity_field TEXT,
  field_values JSONB,
  last_updated_at TIMESTAMPTZ
) AS $$
BEGIN
  RETURN QUERY
  SELECT
    es.entity_id,
    es.entity_field,
    es.field_values,
    es.last_updated_at
  FROM entity_snapshots es
  WHERE es.source_id = p_source_id
    AND (p_entity_id IS NULL OR es.entity_id = p_entity_id)
  ORDER BY es.last_updated_at DESC;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

-- 특정 필드의 시계열 데이터 조회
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
  val_text TEXT,
  labels JSONB
) AS $$
BEGIN
  RETURN QUERY
  SELECT
    ets.timestamp AS ts,
    ets.value AS val,
    ets.value_text AS val_text,
    ets.labels
  FROM entity_time_series ets
  WHERE ets.source_id = p_source_id
    AND ets.entity_id = p_entity_id
    AND ets.field_name = p_field_name
    AND ets.timestamp BETWEEN p_start_time AND p_end_time
  ORDER BY ets.timestamp DESC
  LIMIT p_limit;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

-- 모든 엔티티의 특정 필드 최신값 조회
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
  SELECT
    es.entity_id,
    (es.field_values->p_field_name->>'value')::DOUBLE PRECISION,
    es.field_values->p_field_name->>'text',
    (es.field_values->p_field_name->>'updated_at')::TIMESTAMPTZ
  FROM entity_snapshots es
  WHERE es.source_id = p_source_id
    AND es.field_values ? p_field_name
  ORDER BY es.last_updated_at DESC;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

-- ============================================
-- REALTIME (실시간 구독)
-- ============================================
ALTER PUBLICATION supabase_realtime ADD TABLE entity_time_series;
ALTER PUBLICATION supabase_realtime ADD TABLE entity_snapshots;

-- ============================================
-- COMMENTS
-- ============================================
COMMENT ON TABLE entity_time_series IS '엔티티(장비/센서) 기반 시계열 데이터. 프라이머리 키로 엔티티를 구분하고 각 필드별 값을 저장';
COMMENT ON TABLE entity_snapshots IS '각 엔티티의 모든 필드 최신값 스냅샷. 대시보드 및 현재 상태 표시용';
COMMENT ON COLUMN entity_time_series.entity_id IS '프라이머리 키 필드의 값 (예: device UUID)';
COMMENT ON COLUMN entity_time_series.entity_field IS '프라이머리 키 필드명 (예: deviceId, machineId)';
COMMENT ON COLUMN entity_time_series.field_name IS '측정 필드명 (예: status, temperature)';
COMMENT ON COLUMN entity_time_series.field_type IS '필드 타입: number(시계열), status(상태), event(이벤트), label(라벨)';
