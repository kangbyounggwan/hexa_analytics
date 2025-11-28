-- ============================================
-- 스키마-매핑 연결 및 호환성 검증
-- raw_api_responses와 analysis_fields 연결
-- ============================================

-- ============================================
-- 1. api_data_sources에 스키마 참조 및 경고 상태 추가
-- ============================================

-- 현재 사용 중인 원본 응답 ID (표본)
ALTER TABLE api_data_sources
ADD COLUMN IF NOT EXISTS base_response_id UUID REFERENCES raw_api_responses(id) ON DELETE SET NULL;

-- 매핑 검증 상태
ALTER TABLE api_data_sources
ADD COLUMN IF NOT EXISTS mapping_status TEXT DEFAULT 'valid'
CHECK (mapping_status IN ('valid', 'warning', 'error', 'unchecked'));

-- 매핑 검증 상세 정보
ALTER TABLE api_data_sources
ADD COLUMN IF NOT EXISTS mapping_issues JSONB DEFAULT '[]';
-- 예: [
--   { "field": "status", "issue": "type_changed", "from": "string", "to": "number", "severity": "warning" },
--   { "field": "deviceId", "issue": "field_removed", "severity": "error" }
-- ]

-- 마지막 검증 시간
ALTER TABLE api_data_sources
ADD COLUMN IF NOT EXISTS mapping_validated_at TIMESTAMPTZ;

-- ============================================
-- 2. 매핑 호환성 검증 함수
-- ============================================

-- 필드 매핑 호환성 검사
CREATE OR REPLACE FUNCTION validate_field_mapping(
  p_source_id UUID
)
RETURNS JSONB AS $$
DECLARE
  v_base_response JSONB;
  v_current_response JSONB;
  v_analysis_fields JSONB;
  v_data_path TEXT;
  v_issues JSONB := '[]'::jsonb;
  v_status TEXT := 'valid';
  v_field JSONB;
  v_field_key TEXT;
  v_base_schema JSONB;
  v_current_schema JSONB;
  v_base_type TEXT;
  v_current_type TEXT;
  v_base_exists BOOLEAN;
  v_current_exists BOOLEAN;
BEGIN
  -- 1. 기본 정보 조회
  SELECT
    ads.analysis_fields,
    ads.data_path,
    base_raw.response_body,
    current_raw.response_body
  INTO
    v_analysis_fields,
    v_data_path,
    v_base_response,
    v_current_response
  FROM api_data_sources ads
  LEFT JOIN raw_api_responses base_raw ON base_raw.id = ads.base_response_id
  LEFT JOIN LATERAL (
    SELECT response_body
    FROM raw_api_responses
    WHERE source_id = p_source_id
    ORDER BY fetched_at DESC
    LIMIT 1
  ) current_raw ON true
  WHERE ads.id = p_source_id;

  -- 기준 응답이 없으면 unchecked
  IF v_base_response IS NULL THEN
    RETURN jsonb_build_object(
      'status', 'unchecked',
      'issues', '[]'::jsonb,
      'message', '기준 응답 데이터가 없습니다'
    );
  END IF;

  -- 현재 응답이 없으면 기준 응답 사용
  IF v_current_response IS NULL THEN
    v_current_response := v_base_response;
  END IF;

  -- 2. 스키마 추출
  v_base_schema := extract_json_schema(v_base_response);
  v_current_schema := extract_json_schema(v_current_response);

  -- 3. 각 매핑된 필드 검증
  IF v_analysis_fields IS NOT NULL THEN
    FOR v_field IN SELECT * FROM jsonb_array_elements(v_analysis_fields)
    LOOP
      -- 선택된 필드만 검증
      IF (v_field->>'selected')::boolean = true THEN
        v_field_key := v_field->>'key';

        -- 기준 스키마에서 필드 존재 여부
        v_base_exists := v_base_schema->'types' ? v_field_key;
        v_base_type := v_base_schema->'types'->>v_field_key;

        -- 현재 스키마에서 필드 존재 여부
        v_current_exists := v_current_schema->'types' ? v_field_key;
        v_current_type := v_current_schema->'types'->>v_field_key;

        -- 필드가 삭제됨 (ERROR)
        IF v_base_exists AND NOT v_current_exists THEN
          v_issues := v_issues || jsonb_build_object(
            'field', v_field_key,
            'issue', 'field_removed',
            'severity', 'error',
            'message', '필드가 API 응답에서 삭제되었습니다',
            'isPrimaryKey', COALESCE((v_field->>'isPrimaryKey')::boolean, false)
          );
          v_status := 'error';

        -- 타입이 변경됨 (WARNING 또는 ERROR)
        ELSIF v_base_exists AND v_current_exists AND v_base_type != v_current_type THEN
          -- PK나 값 필드의 타입 변경은 ERROR
          IF (v_field->>'isPrimaryKey')::boolean = true OR (v_field->>'isValueField')::boolean = true THEN
            v_issues := v_issues || jsonb_build_object(
              'field', v_field_key,
              'issue', 'type_changed',
              'from', v_base_type,
              'to', v_current_type,
              'severity', 'error',
              'message', '핵심 필드의 타입이 변경되었습니다'
            );
            v_status := 'error';
          ELSE
            v_issues := v_issues || jsonb_build_object(
              'field', v_field_key,
              'issue', 'type_changed',
              'from', v_base_type,
              'to', v_current_type,
              'severity', 'warning',
              'message', '필드 타입이 변경되었습니다 (매핑 재설정 권장)'
            );
            IF v_status != 'error' THEN
              v_status := 'warning';
            END IF;
          END IF;

        -- 기준에 없던 필드가 매핑됨 (새로 추가된 응답에만 있음)
        ELSIF NOT v_base_exists AND v_current_exists THEN
          v_issues := v_issues || jsonb_build_object(
            'field', v_field_key,
            'issue', 'field_new',
            'severity', 'warning',
            'message', '기준 응답에 없는 새 필드입니다'
          );
          IF v_status != 'error' THEN
            v_status := 'warning';
          END IF;
        END IF;
      END IF;
    END LOOP;
  END IF;

  -- 4. 결과 저장
  UPDATE api_data_sources
  SET
    mapping_status = v_status,
    mapping_issues = v_issues,
    mapping_validated_at = NOW()
  WHERE id = p_source_id;

  RETURN jsonb_build_object(
    'status', v_status,
    'issues', v_issues,
    'base_schema', v_base_schema,
    'current_schema', v_current_schema
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ============================================
-- 3. 기준 응답 설정 함수
-- ============================================

-- 현재 응답을 기준으로 설정
CREATE OR REPLACE FUNCTION set_base_response(
  p_source_id UUID
)
RETURNS UUID AS $$
DECLARE
  v_response_id UUID;
BEGIN
  -- 최신 원본 응답 ID 조회
  SELECT id INTO v_response_id
  FROM raw_api_responses
  WHERE source_id = p_source_id
  ORDER BY fetched_at DESC
  LIMIT 1;

  IF v_response_id IS NULL THEN
    RAISE EXCEPTION '원본 응답 데이터가 없습니다';
  END IF;

  -- 기준 응답 설정
  UPDATE api_data_sources
  SET
    base_response_id = v_response_id,
    mapping_status = 'valid',
    mapping_issues = '[]'::jsonb,
    mapping_validated_at = NOW()
  WHERE id = p_source_id;

  RETURN v_response_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ============================================
-- 4. 데이터 수집 시 자동 검증 트리거
-- ============================================

-- 새 응답 저장 시 매핑 검증
CREATE OR REPLACE FUNCTION trigger_validate_mapping_on_response()
RETURNS TRIGGER AS $$
BEGIN
  -- 기준 응답이 설정된 소스만 검증
  IF EXISTS (
    SELECT 1 FROM api_data_sources
    WHERE id = NEW.source_id AND base_response_id IS NOT NULL
  ) THEN
    PERFORM validate_field_mapping(NEW.source_id);
  ELSE
    -- 첫 응답이면 자동으로 기준 설정
    UPDATE api_data_sources
    SET base_response_id = NEW.id
    WHERE id = NEW.source_id AND base_response_id IS NULL;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 트리거 생성 (기존 있으면 교체)
DROP TRIGGER IF EXISTS on_raw_response_validate_mapping ON raw_api_responses;
CREATE TRIGGER on_raw_response_validate_mapping
  AFTER INSERT ON raw_api_responses
  FOR EACH ROW EXECUTE FUNCTION trigger_validate_mapping_on_response();

-- ============================================
-- 5. 매핑 이슈 요약 조회 함수
-- ============================================

CREATE OR REPLACE FUNCTION get_mapping_status_summary(p_user_id UUID)
RETURNS TABLE (
  source_id UUID,
  source_name TEXT,
  mapping_status TEXT,
  error_count INTEGER,
  warning_count INTEGER,
  issues JSONB
) AS $$
BEGIN
  RETURN QUERY
  SELECT
    ads.id as source_id,
    ads.name as source_name,
    ads.mapping_status,
    (SELECT COUNT(*)::INTEGER FROM jsonb_array_elements(ads.mapping_issues) i WHERE i->>'severity' = 'error') as error_count,
    (SELECT COUNT(*)::INTEGER FROM jsonb_array_elements(ads.mapping_issues) i WHERE i->>'severity' = 'warning') as warning_count,
    ads.mapping_issues as issues
  FROM api_data_sources ads
  WHERE ads.user_id = p_user_id
    AND ads.mapping_status != 'valid'
  ORDER BY
    CASE ads.mapping_status
      WHEN 'error' THEN 1
      WHEN 'warning' THEN 2
      ELSE 3
    END,
    ads.name;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

-- ============================================
-- 6. 매핑 이슈 확인(무시) 처리
-- ============================================

CREATE OR REPLACE FUNCTION acknowledge_mapping_issues(
  p_source_id UUID,
  p_user_id UUID
)
RETURNS BOOLEAN AS $$
BEGIN
  -- 현재 스키마를 새 기준으로 설정
  PERFORM set_base_response(p_source_id);

  RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ============================================
-- INDEXES
-- ============================================

CREATE INDEX IF NOT EXISTS idx_sources_mapping_status
ON api_data_sources(mapping_status) WHERE mapping_status != 'valid';

CREATE INDEX IF NOT EXISTS idx_sources_base_response
ON api_data_sources(base_response_id) WHERE base_response_id IS NOT NULL;
