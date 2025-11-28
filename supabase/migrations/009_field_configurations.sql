-- ============================================
-- 필드 설정 테이블 (분석 필드 용도 선택)
-- 소스당 1개 row에 선택된 필드 설정을 JSONB로 저장
-- ============================================

-- 기존 테이블 삭제 (있다면)
DROP TABLE IF EXISTS field_configurations CASCADE;

-- ============================================
-- FIELD_CONFIGURATIONS (소스별 필드 설정)
-- 각 데이터 소스당 1개 row, 선택된 필드 설정을 JSONB로 저장
-- ============================================
CREATE TABLE IF NOT EXISTS field_configurations (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  source_id UUID NOT NULL REFERENCES api_data_sources(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,

  -- 선택된 필드 설정 (JSONB)
  -- [{ "key": "device_uuid", "type": "string", "isPrimaryKey": true, "mappingType": "none" }, ...]
  selected_fields JSONB DEFAULT '[]',

  -- 메타데이터
  field_count INTEGER GENERATED ALWAYS AS (jsonb_array_length(selected_fields)) STORED,
  
  -- 타임스탬프
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),

  -- 소스당 1개만 존재
  CONSTRAINT unique_source_config UNIQUE (source_id)
);

-- ============================================
-- INDEXES
-- ============================================
CREATE INDEX idx_field_config_source ON field_configurations(source_id);
CREATE INDEX idx_field_config_user ON field_configurations(user_id);

-- ============================================
-- RLS (Row Level Security)
-- ============================================
ALTER TABLE field_configurations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own field configs"
  ON field_configurations FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can manage own field configs"
  ON field_configurations FOR ALL USING (auth.uid() = user_id);

-- ============================================
-- FUNCTIONS
-- ============================================

-- 필드 설정 저장 (UPSERT)
CREATE OR REPLACE FUNCTION save_field_configurations(
  p_source_id UUID,
  p_user_id UUID,
  p_fields JSONB
  -- [{ "key": "device_uuid", "type": "string", "selected": true, "isPrimaryKey": true, "mappingType": "none", ... }]
)
RETURNS INTEGER AS $$
DECLARE
  v_selected_fields JSONB;
  v_count INTEGER;
BEGIN
  -- 선택된 필드만 필터링
  SELECT jsonb_agg(f)
  INTO v_selected_fields
  FROM jsonb_array_elements(p_fields) f
  WHERE (f->>'selected')::boolean = true;

  -- NULL이면 빈 배열로
  v_selected_fields := COALESCE(v_selected_fields, '[]'::jsonb);
  v_count := jsonb_array_length(v_selected_fields);

  -- UPSERT
  INSERT INTO field_configurations (source_id, user_id, selected_fields, updated_at)
  VALUES (p_source_id, p_user_id, v_selected_fields, NOW())
  ON CONFLICT (source_id)
  DO UPDATE SET
    selected_fields = v_selected_fields,
    updated_at = NOW();

  RETURN v_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 필드 설정 조회
CREATE OR REPLACE FUNCTION get_field_configurations(
  p_source_id UUID
)
RETURNS JSONB AS $$
BEGIN
  RETURN COALESCE(
    (SELECT selected_fields FROM field_configurations WHERE source_id = p_source_id),
    '[]'::jsonb
  );
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

-- 기존 analysis_fields 데이터 마이그레이션
DO $$
DECLARE
  v_source RECORD;
  v_selected_fields JSONB;
BEGIN
  -- 기존 api_data_sources에서 analysis_fields가 있는 소스 처리
  FOR v_source IN 
    SELECT id, user_id, analysis_fields 
    FROM api_data_sources 
    WHERE analysis_fields IS NOT NULL 
      AND analysis_fields != '[]'::jsonb
  LOOP
    -- 선택된 필드만 필터링
    SELECT jsonb_agg(f)
    INTO v_selected_fields
    FROM jsonb_array_elements(v_source.analysis_fields) f
    WHERE (f->>'selected')::boolean = true;

    -- 선택된 필드가 있으면 저장
    IF v_selected_fields IS NOT NULL AND jsonb_array_length(v_selected_fields) > 0 THEN
      INSERT INTO field_configurations (source_id, user_id, selected_fields)
      VALUES (v_source.id, v_source.user_id, v_selected_fields)
      ON CONFLICT (source_id) DO NOTHING;
    END IF;
  END LOOP;

  RAISE NOTICE 'Migration completed: analysis_fields -> field_configurations (selected only)';
END;
$$;

-- ============================================
-- COMMENTS
-- ============================================
COMMENT ON TABLE field_configurations IS '데이터 소스별 선택된 필드 설정. 소스당 1개 row, JSONB로 저장';
COMMENT ON COLUMN field_configurations.selected_fields IS '선택된 필드 배열 [{ key, type, isPrimaryKey, mappingType, valueMappings, ... }]';
COMMENT ON COLUMN field_configurations.field_count IS '선택된 필드 수 (자동 계산)';
