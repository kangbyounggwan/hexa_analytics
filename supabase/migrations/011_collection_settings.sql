-- ============================================
-- 수집 설정 확장 (Collection Settings)
-- 다양한 수집 주기의 데이터 소스를 조합하기 위한 설정
-- ============================================

-- 1. assembled_structures에 수집 설정 컬럼 추가
ALTER TABLE assembled_structures
ADD COLUMN IF NOT EXISTS collection_settings JSONB DEFAULT '{}'::JSONB;

-- collection_settings 구조:
-- {
--   "triggerType": "interval" | "source_based",    -- 트리거 방식
--   "triggerSourceId": "uuid" | null,              -- source_based일 때 기준 소스
--   "triggerInterval": 300,                        -- interval일 때 저장 간격(초)
--   "accumulationRules": [                         -- 데이터 축적 규칙
--     {
--       "sourceId": "uuid",
--       "nodeId": "uuid",                          -- 해당하는 노드 ID
--       "mode": "latest" | "accumulate",           -- 최신값만 or 축적
--       "maxItems": 30                             -- accumulate일 때 최대 항목 수
--     }
--   ],
--   "entityIdField": "nodeId" | null               -- 엔티티 구분 필드 (선택)
-- }

COMMENT ON COLUMN assembled_structures.collection_settings IS '수집 설정 (트리거 방식, 축적 규칙 등)';

-- 2. 수집 설정 업데이트 함수
CREATE OR REPLACE FUNCTION update_collection_settings(
  p_user_id UUID,
  p_structure_id UUID,
  p_collection_enabled BOOLEAN,
  p_collection_settings JSONB
)
RETURNS BOOLEAN AS $$
DECLARE
  v_updated BOOLEAN;
BEGIN
  UPDATE assembled_structures
  SET
    collection_enabled = p_collection_enabled,
    collection_settings = p_collection_settings
  WHERE id = p_structure_id AND user_id = p_user_id
  RETURNING TRUE INTO v_updated;

  RETURN COALESCE(v_updated, FALSE);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

COMMENT ON FUNCTION update_collection_settings IS '수집 설정 업데이트';

-- 3. 조립 구조 목록 조회 함수 수정 (collection_settings 포함)
CREATE OR REPLACE FUNCTION get_assembled_structures(p_user_id UUID)
RETURNS TABLE (
  id UUID,
  name TEXT,
  description TEXT,
  root_node JSONB,
  source_ids UUID[],
  is_active BOOLEAN,
  collection_enabled BOOLEAN,
  collection_interval INTEGER,
  collection_settings JSONB,
  last_collected_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  source_count INTEGER
) AS $$
BEGIN
  RETURN QUERY
  SELECT
    s.id,
    s.name,
    s.description,
    s.root_node,
    s.source_ids,
    s.is_active,
    s.collection_enabled,
    s.collection_interval,
    COALESCE(s.collection_settings, '{}'::JSONB) as collection_settings,
    s.last_collected_at,
    s.created_at,
    s.updated_at,
    array_length(s.source_ids, 1)::INTEGER as source_count
  FROM assembled_structures s
  WHERE s.user_id = p_user_id
  ORDER BY s.updated_at DESC;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
