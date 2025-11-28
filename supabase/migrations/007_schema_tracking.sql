-- ============================================
-- API 응답 스키마 추적 시스템
-- 원본 응답의 키 구조를 저장하고 변경 감지
-- ============================================

-- ============================================
-- 1. API_RESPONSE_SCHEMAS (API 응답 스키마 저장)
-- API 응답의 기본 구조(키)를 저장
-- ============================================
CREATE TABLE IF NOT EXISTS api_response_schemas (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  source_id UUID NOT NULL REFERENCES api_data_sources(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,

  -- 스키마 정보
  schema_hash TEXT NOT NULL,              -- 스키마의 해시값 (빠른 비교용)
  schema_structure JSONB NOT NULL,        -- 전체 스키마 구조
  -- 예: {
  --   "keys": ["id", "status", "temperature", "timestamp"],
  --   "nested": { "metadata": ["version", "source"] },
  --   "types": { "id": "string", "status": "string", "temperature": "number" }
  -- }

  -- 필드 상세 정보
  field_count INTEGER DEFAULT 0,          -- 최상위 필드 수
  nested_field_count INTEGER DEFAULT 0,   -- 중첩 필드 포함 전체 수
  sample_data JSONB,                      -- 샘플 데이터 (첫 응답)

  -- 버전 관리
  version INTEGER DEFAULT 1,              -- 스키마 버전
  is_current BOOLEAN DEFAULT TRUE,        -- 현재 활성 스키마

  -- 타임스탬프
  first_seen_at TIMESTAMPTZ DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ DEFAULT NOW(),

  created_at TIMESTAMPTZ DEFAULT NOW(),

  CONSTRAINT unique_schema_version UNIQUE (source_id, version)
);

-- ============================================
-- 2. SCHEMA_CHANGES (스키마 변경 이력)
-- 스키마 변경 내역 및 경고 기록
-- ============================================
CREATE TABLE IF NOT EXISTS schema_changes (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  source_id UUID NOT NULL REFERENCES api_data_sources(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,

  -- 변경 전/후 스키마
  previous_schema_id UUID REFERENCES api_response_schemas(id) ON DELETE SET NULL,
  new_schema_id UUID REFERENCES api_response_schemas(id) ON DELETE SET NULL,

  -- 변경 유형
  change_type TEXT NOT NULL CHECK (change_type IN (
    'keys_added',       -- 새 키 추가
    'keys_removed',     -- 키 삭제
    'keys_modified',    -- 키 수정 (타입 변경 등)
    'structure_changed' -- 구조 변경 (중첩 구조 변경)
  )),

  -- 변경 상세
  added_keys TEXT[] DEFAULT '{}',         -- 추가된 키들
  removed_keys TEXT[] DEFAULT '{}',       -- 삭제된 키들
  modified_keys JSONB DEFAULT '{}',       -- 변경된 키 { "field": { "from": "string", "to": "number" } }

  -- 변경 영향도
  severity TEXT DEFAULT 'warning' CHECK (severity IN ('info', 'warning', 'critical')),
  -- info: 새 키 추가 (하위 호환)
  -- warning: 키 삭제 또는 타입 변경
  -- critical: 핵심 필드 변경 (timestamp, value 등)

  -- 경고 상태
  is_acknowledged BOOLEAN DEFAULT FALSE,  -- 사용자 확인 여부
  acknowledged_at TIMESTAMPTZ,
  acknowledged_by UUID REFERENCES auth.users(id),

  -- 알림
  notification_sent BOOLEAN DEFAULT FALSE,

  detected_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================
-- 3. SCHEMA_FIELD_MAPPINGS (필드 매핑 설정)
-- 스키마 변경 시 필드 매핑 규칙
-- ============================================
CREATE TABLE IF NOT EXISTS schema_field_mappings (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  source_id UUID NOT NULL REFERENCES api_data_sources(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,

  -- 필드 매핑
  original_key TEXT NOT NULL,             -- 원본 키 (현재 사용)
  alternative_keys TEXT[] DEFAULT '{}',   -- 대체 키들 (이전 버전)

  -- 필드 역할
  field_role TEXT CHECK (field_role IN (
    'primary_key',    -- 엔티티 식별자
    'timestamp',      -- 시간 필드
    'value',          -- 값 필드
    'label',          -- 라벨 필드
    'metadata'        -- 메타데이터
  )),

  -- 중요도
  is_critical BOOLEAN DEFAULT FALSE,      -- 핵심 필드 여부

  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================
-- INDEXES
-- ============================================

CREATE INDEX idx_schemas_source ON api_response_schemas(source_id);
CREATE INDEX idx_schemas_current ON api_response_schemas(source_id, is_current) WHERE is_current = TRUE;
CREATE INDEX idx_schemas_hash ON api_response_schemas(source_id, schema_hash);

CREATE INDEX idx_schema_changes_source ON schema_changes(source_id);
CREATE INDEX idx_schema_changes_unack ON schema_changes(source_id, is_acknowledged) WHERE is_acknowledged = FALSE;
CREATE INDEX idx_schema_changes_severity ON schema_changes(severity, detected_at DESC);

CREATE INDEX idx_field_mappings_source ON schema_field_mappings(source_id);

-- ============================================
-- RLS (Row Level Security)
-- ============================================

ALTER TABLE api_response_schemas ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own schemas"
  ON api_response_schemas FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can manage own schemas"
  ON api_response_schemas FOR ALL USING (auth.uid() = user_id);

ALTER TABLE schema_changes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own schema changes"
  ON schema_changes FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can manage own schema changes"
  ON schema_changes FOR ALL USING (auth.uid() = user_id);

ALTER TABLE schema_field_mappings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own field mappings"
  ON schema_field_mappings FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can manage own field mappings"
  ON schema_field_mappings FOR ALL USING (auth.uid() = user_id);

-- ============================================
-- FUNCTIONS (함수)
-- ============================================

-- JSON 객체에서 스키마 추출
CREATE OR REPLACE FUNCTION extract_json_schema(p_data JSONB)
RETURNS JSONB AS $$
DECLARE
  result JSONB;
  keys TEXT[];
  types JSONB := '{}';
  nested JSONB := '{}';
  key TEXT;
  val JSONB;
BEGIN
  -- 최상위 키 추출
  SELECT array_agg(k ORDER BY k) INTO keys
  FROM jsonb_object_keys(p_data) k;

  -- 각 키의 타입 확인
  FOR key IN SELECT jsonb_object_keys(p_data)
  LOOP
    val := p_data->key;
    types := types || jsonb_build_object(
      key,
      CASE jsonb_typeof(val)
        WHEN 'object' THEN 'object'
        WHEN 'array' THEN 'array'
        WHEN 'string' THEN 'string'
        WHEN 'number' THEN 'number'
        WHEN 'boolean' THEN 'boolean'
        WHEN 'null' THEN 'null'
        ELSE 'unknown'
      END
    );

    -- 중첩 객체의 키도 추출
    IF jsonb_typeof(val) = 'object' THEN
      nested := nested || jsonb_build_object(
        key,
        (SELECT jsonb_agg(k ORDER BY k) FROM jsonb_object_keys(val) k)
      );
    END IF;
  END LOOP;

  result := jsonb_build_object(
    'keys', to_jsonb(keys),
    'types', types,
    'nested', nested
  );

  RETURN result;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- 스키마 해시 생성
CREATE OR REPLACE FUNCTION generate_schema_hash(p_schema JSONB)
RETURNS TEXT AS $$
BEGIN
  -- 키와 타입 정보로 해시 생성
  RETURN md5(p_schema::TEXT);
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- 스키마 비교 및 변경 감지
CREATE OR REPLACE FUNCTION compare_schemas(
  p_old_schema JSONB,
  p_new_schema JSONB
)
RETURNS JSONB AS $$
DECLARE
  old_keys TEXT[];
  new_keys TEXT[];
  added TEXT[];
  removed TEXT[];
  modified JSONB := '{}';
  key TEXT;
  old_type TEXT;
  new_type TEXT;
BEGIN
  -- 키 배열 추출
  SELECT array_agg(k) INTO old_keys FROM jsonb_array_elements_text(p_old_schema->'keys') k;
  SELECT array_agg(k) INTO new_keys FROM jsonb_array_elements_text(p_new_schema->'keys') k;

  -- NULL 처리
  old_keys := COALESCE(old_keys, '{}');
  new_keys := COALESCE(new_keys, '{}');

  -- 추가된 키
  SELECT array_agg(k) INTO added
  FROM unnest(new_keys) k
  WHERE k != ALL(old_keys);

  -- 삭제된 키
  SELECT array_agg(k) INTO removed
  FROM unnest(old_keys) k
  WHERE k != ALL(new_keys);

  -- 타입 변경된 키
  FOR key IN SELECT unnest(old_keys) INTERSECT SELECT unnest(new_keys)
  LOOP
    old_type := p_old_schema->'types'->>key;
    new_type := p_new_schema->'types'->>key;
    IF old_type IS DISTINCT FROM new_type THEN
      modified := modified || jsonb_build_object(
        key,
        jsonb_build_object('from', old_type, 'to', new_type)
      );
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'added', COALESCE(to_jsonb(added), '[]'::jsonb),
    'removed', COALESCE(to_jsonb(removed), '[]'::jsonb),
    'modified', modified,
    'has_changes', (
      COALESCE(array_length(added, 1), 0) > 0 OR
      COALESCE(array_length(removed, 1), 0) > 0 OR
      modified != '{}'::jsonb
    )
  );
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- 스키마 저장 및 변경 감지 (메인 함수)
CREATE OR REPLACE FUNCTION track_api_schema(
  p_source_id UUID,
  p_user_id UUID,
  p_response_data JSONB,
  p_critical_fields TEXT[] DEFAULT ARRAY['timestamp', 'value', 'id']
)
RETURNS JSONB AS $$
DECLARE
  v_schema JSONB;
  v_hash TEXT;
  v_current_schema RECORD;
  v_comparison JSONB;
  v_new_schema_id UUID;
  v_change_id UUID;
  v_severity TEXT;
  v_change_type TEXT;
  v_added TEXT[];
  v_removed TEXT[];
BEGIN
  -- 1. 현재 응답에서 스키마 추출
  v_schema := extract_json_schema(p_response_data);
  v_hash := generate_schema_hash(v_schema);

  -- 2. 현재 저장된 스키마 조회
  SELECT * INTO v_current_schema
  FROM api_response_schemas
  WHERE source_id = p_source_id AND is_current = TRUE
  LIMIT 1;

  -- 3. 스키마가 없으면 첫 저장
  IF v_current_schema IS NULL THEN
    INSERT INTO api_response_schemas (
      source_id, user_id, schema_hash, schema_structure,
      field_count, sample_data
    )
    VALUES (
      p_source_id, p_user_id, v_hash, v_schema,
      jsonb_array_length(v_schema->'keys'),
      p_response_data
    )
    RETURNING id INTO v_new_schema_id;

    RETURN jsonb_build_object(
      'status', 'created',
      'schema_id', v_new_schema_id,
      'is_first', true
    );
  END IF;

  -- 4. 해시 비교 (빠른 체크)
  IF v_current_schema.schema_hash = v_hash THEN
    -- 동일 스키마 - last_seen_at만 업데이트
    UPDATE api_response_schemas
    SET last_seen_at = NOW()
    WHERE id = v_current_schema.id;

    RETURN jsonb_build_object(
      'status', 'unchanged',
      'schema_id', v_current_schema.id
    );
  END IF;

  -- 5. 스키마 변경 감지
  v_comparison := compare_schemas(v_current_schema.schema_structure, v_schema);

  -- 변경이 없으면 (해시 충돌 가능성)
  IF NOT (v_comparison->>'has_changes')::boolean THEN
    UPDATE api_response_schemas
    SET schema_hash = v_hash, last_seen_at = NOW()
    WHERE id = v_current_schema.id;

    RETURN jsonb_build_object(
      'status', 'hash_updated',
      'schema_id', v_current_schema.id
    );
  END IF;

  -- 6. 변경 유형 및 심각도 결정
  SELECT array_agg(a) INTO v_added FROM jsonb_array_elements_text(v_comparison->'added') a;
  SELECT array_agg(r) INTO v_removed FROM jsonb_array_elements_text(v_comparison->'removed') r;

  -- 변경 유형 결정
  IF v_comparison->'modified' != '{}'::jsonb THEN
    v_change_type := 'keys_modified';
  ELSIF array_length(v_removed, 1) > 0 THEN
    v_change_type := 'keys_removed';
  ELSIF array_length(v_added, 1) > 0 THEN
    v_change_type := 'keys_added';
  ELSE
    v_change_type := 'structure_changed';
  END IF;

  -- 심각도 결정
  v_severity := 'info';
  IF array_length(v_removed, 1) > 0 THEN
    v_severity := 'warning';
    -- 핵심 필드가 삭제되었는지 확인
    IF v_removed && p_critical_fields THEN
      v_severity := 'critical';
    END IF;
  END IF;
  IF v_comparison->'modified' != '{}'::jsonb THEN
    v_severity := 'warning';
  END IF;

  -- 7. 기존 스키마 비활성화
  UPDATE api_response_schemas
  SET is_current = FALSE
  WHERE id = v_current_schema.id;

  -- 8. 새 스키마 저장
  INSERT INTO api_response_schemas (
    source_id, user_id, schema_hash, schema_structure,
    field_count, sample_data, version
  )
  VALUES (
    p_source_id, p_user_id, v_hash, v_schema,
    jsonb_array_length(v_schema->'keys'),
    p_response_data,
    v_current_schema.version + 1
  )
  RETURNING id INTO v_new_schema_id;

  -- 9. 변경 이력 기록
  INSERT INTO schema_changes (
    source_id, user_id,
    previous_schema_id, new_schema_id,
    change_type, severity,
    added_keys, removed_keys, modified_keys
  )
  VALUES (
    p_source_id, p_user_id,
    v_current_schema.id, v_new_schema_id,
    v_change_type, v_severity,
    COALESCE(v_added, '{}'),
    COALESCE(v_removed, '{}'),
    v_comparison->'modified'
  )
  RETURNING id INTO v_change_id;

  -- 10. 결과 반환
  RETURN jsonb_build_object(
    'status', 'changed',
    'schema_id', v_new_schema_id,
    'change_id', v_change_id,
    'change_type', v_change_type,
    'severity', v_severity,
    'added_keys', v_added,
    'removed_keys', v_removed,
    'modified_keys', v_comparison->'modified'
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 미확인 스키마 변경 조회
CREATE OR REPLACE FUNCTION get_pending_schema_changes(p_user_id UUID)
RETURNS TABLE (
  change_id UUID,
  source_id UUID,
  source_name TEXT,
  change_type TEXT,
  severity TEXT,
  added_keys TEXT[],
  removed_keys TEXT[],
  modified_keys JSONB,
  detected_at TIMESTAMPTZ
) AS $$
BEGIN
  RETURN QUERY
  SELECT
    sc.id as change_id,
    sc.source_id,
    ds.name as source_name,
    sc.change_type,
    sc.severity,
    sc.added_keys,
    sc.removed_keys,
    sc.modified_keys,
    sc.detected_at
  FROM schema_changes sc
  JOIN api_data_sources ds ON ds.id = sc.source_id
  WHERE sc.user_id = p_user_id
    AND sc.is_acknowledged = FALSE
  ORDER BY
    CASE sc.severity
      WHEN 'critical' THEN 1
      WHEN 'warning' THEN 2
      ELSE 3
    END,
    sc.detected_at DESC;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

-- 스키마 변경 확인 처리
CREATE OR REPLACE FUNCTION acknowledge_schema_change(
  p_change_id UUID,
  p_user_id UUID
)
RETURNS BOOLEAN AS $$
BEGIN
  UPDATE schema_changes
  SET
    is_acknowledged = TRUE,
    acknowledged_at = NOW(),
    acknowledged_by = p_user_id
  WHERE id = p_change_id AND user_id = p_user_id;

  RETURN FOUND;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 데이터 소스의 현재 스키마 조회
CREATE OR REPLACE FUNCTION get_current_schema(p_source_id UUID)
RETURNS JSONB AS $$
DECLARE
  result JSONB;
BEGIN
  SELECT jsonb_build_object(
    'schema_id', id,
    'version', version,
    'schema', schema_structure,
    'field_count', field_count,
    'first_seen', first_seen_at,
    'last_seen', last_seen_at,
    'sample', sample_data
  ) INTO result
  FROM api_response_schemas
  WHERE source_id = p_source_id AND is_current = TRUE
  LIMIT 1;

  RETURN result;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

-- ============================================
-- TRIGGERS
-- ============================================

CREATE TRIGGER update_field_mappings_updated_at
  BEFORE UPDATE ON schema_field_mappings
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ============================================
-- REALTIME
-- ============================================
ALTER PUBLICATION supabase_realtime ADD TABLE schema_changes;

-- ============================================
-- api_data_sources에 스키마 경고 필드 추가
-- ============================================
ALTER TABLE api_data_sources
ADD COLUMN IF NOT EXISTS has_schema_warning BOOLEAN DEFAULT FALSE;

ALTER TABLE api_data_sources
ADD COLUMN IF NOT EXISTS schema_warning_count INTEGER DEFAULT 0;

-- 스키마 경고 업데이트 트리거
CREATE OR REPLACE FUNCTION update_source_schema_warning()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE api_data_sources
  SET
    has_schema_warning = TRUE,
    schema_warning_count = schema_warning_count + 1
  WHERE id = NEW.source_id;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER on_schema_change_update_source
  AFTER INSERT ON schema_changes
  FOR EACH ROW EXECUTE FUNCTION update_source_schema_warning();

-- 스키마 확인 시 경고 초기화
CREATE OR REPLACE FUNCTION reset_schema_warning_on_acknowledge()
RETURNS TRIGGER AS $$
DECLARE
  pending_count INTEGER;
BEGIN
  IF NEW.is_acknowledged = TRUE AND OLD.is_acknowledged = FALSE THEN
    -- 남은 미확인 변경 수 확인
    SELECT COUNT(*) INTO pending_count
    FROM schema_changes
    WHERE source_id = NEW.source_id AND is_acknowledged = FALSE;

    IF pending_count = 0 THEN
      UPDATE api_data_sources
      SET has_schema_warning = FALSE
      WHERE id = NEW.source_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER on_schema_acknowledge_reset_warning
  AFTER UPDATE ON schema_changes
  FOR EACH ROW EXECUTE FUNCTION reset_schema_warning_on_acknowledge();
