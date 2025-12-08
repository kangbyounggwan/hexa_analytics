-- ============================================
-- 데이터 조립 구조 (Assembled Structures)
-- 여러 API 소스의 데이터를 조합하여 저장할 구조 정의
-- ============================================

-- 1. 조립 구조 정의 테이블
CREATE TABLE IF NOT EXISTS assembled_structures (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,

  -- 기본 정보
  name TEXT NOT NULL,
  description TEXT,

  -- 루트 노드 (트리 구조 전체를 JSONB로 저장)
  -- {
  --   id: string,
  --   type: 'object' | 'array' | 'field',
  --   name: string,
  --   sourceId?: string,
  --   sourceName?: string,
  --   fieldKey?: string,
  --   children?: DataNode[]
  -- }
  root_node JSONB NOT NULL,

  -- 참조하는 소스 ID 목록 (빠른 조회용)
  source_ids UUID[] DEFAULT '{}',

  -- 상태
  is_active BOOLEAN DEFAULT true,

  -- 수집 설정
  collection_enabled BOOLEAN DEFAULT false,
  collection_interval INTEGER DEFAULT 60, -- 초 단위
  last_collected_at TIMESTAMPTZ,

  -- 타임스탬프
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 인덱스
CREATE INDEX IF NOT EXISTS idx_assembled_structures_user ON assembled_structures(user_id);
CREATE INDEX IF NOT EXISTS idx_assembled_structures_sources ON assembled_structures USING GIN(source_ids);
CREATE INDEX IF NOT EXISTS idx_assembled_structures_active ON assembled_structures(user_id, is_active);

-- 2. 조립된 데이터 저장 테이블 (실제 수집된 데이터)
CREATE TABLE IF NOT EXISTS assembled_data (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  structure_id UUID NOT NULL REFERENCES assembled_structures(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,

  -- 수집된 데이터 (조립된 JSON 구조)
  data JSONB NOT NULL,

  -- 엔티티 식별 (선택적, 특정 엔티티별 데이터 구분)
  entity_id TEXT,

  -- 타임스탬프
  collected_at TIMESTAMPTZ DEFAULT NOW()
);

-- 인덱스
CREATE INDEX IF NOT EXISTS idx_assembled_data_structure ON assembled_data(structure_id);
CREATE INDEX IF NOT EXISTS idx_assembled_data_user ON assembled_data(user_id);
CREATE INDEX IF NOT EXISTS idx_assembled_data_time ON assembled_data(structure_id, collected_at DESC);
CREATE INDEX IF NOT EXISTS idx_assembled_data_entity ON assembled_data(structure_id, entity_id);

-- 3. RLS 정책
ALTER TABLE assembled_structures ENABLE ROW LEVEL SECURITY;
ALTER TABLE assembled_data ENABLE ROW LEVEL SECURITY;

-- assembled_structures 정책
CREATE POLICY "Users can view own assembled structures"
ON assembled_structures FOR SELECT
USING (user_id = auth.uid());

CREATE POLICY "Users can create own assembled structures"
ON assembled_structures FOR INSERT
WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can update own assembled structures"
ON assembled_structures FOR UPDATE
USING (user_id = auth.uid());

CREATE POLICY "Users can delete own assembled structures"
ON assembled_structures FOR DELETE
USING (user_id = auth.uid());

-- assembled_data 정책
CREATE POLICY "Users can view own assembled data"
ON assembled_data FOR SELECT
USING (user_id = auth.uid());

CREATE POLICY "Users can create own assembled data"
ON assembled_data FOR INSERT
WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can delete own assembled data"
ON assembled_data FOR DELETE
USING (user_id = auth.uid());

-- 4. updated_at 자동 갱신 트리거
CREATE OR REPLACE FUNCTION update_assembled_structures_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trigger_assembled_structures_updated_at
  BEFORE UPDATE ON assembled_structures
  FOR EACH ROW
  EXECUTE FUNCTION update_assembled_structures_updated_at();

-- 5. source_ids 자동 추출 함수
CREATE OR REPLACE FUNCTION extract_source_ids_from_node(node JSONB)
RETURNS UUID[] AS $$
DECLARE
  result UUID[] := '{}';
  child JSONB;
  source_id UUID;
BEGIN
  -- 현재 노드에 sourceId가 있으면 추가
  IF node ? 'sourceId' AND node->>'sourceId' IS NOT NULL THEN
    BEGIN
      source_id := (node->>'sourceId')::UUID;
      IF source_id IS NOT NULL AND NOT (source_id = ANY(result)) THEN
        result := array_append(result, source_id);
      END IF;
    EXCEPTION WHEN OTHERS THEN
      -- UUID 변환 실패 시 무시
      NULL;
    END;
  END IF;

  -- children 배열이 있으면 재귀 탐색
  IF node ? 'children' AND jsonb_typeof(node->'children') = 'array' THEN
    FOR child IN SELECT * FROM jsonb_array_elements(node->'children')
    LOOP
      result := result || extract_source_ids_from_node(child);
    END LOOP;
  END IF;

  -- 중복 제거
  SELECT ARRAY(SELECT DISTINCT unnest(result)) INTO result;

  RETURN result;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- 6. source_ids 자동 설정 트리거
CREATE OR REPLACE FUNCTION set_assembled_structure_source_ids()
RETURNS TRIGGER AS $$
BEGIN
  NEW.source_ids := extract_source_ids_from_node(NEW.root_node);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trigger_set_source_ids
  BEFORE INSERT OR UPDATE ON assembled_structures
  FOR EACH ROW
  EXECUTE FUNCTION set_assembled_structure_source_ids();

-- 7. 조립 구조 저장/수정 함수
CREATE OR REPLACE FUNCTION save_assembled_structure(
  p_user_id UUID,
  p_id UUID DEFAULT NULL,
  p_name TEXT DEFAULT '새 데이터 구조',
  p_description TEXT DEFAULT NULL,
  p_root_node JSONB DEFAULT '{"id": "", "type": "object", "name": "root", "children": []}'::JSONB
)
RETURNS UUID AS $$
DECLARE
  v_id UUID;
BEGIN
  IF p_id IS NOT NULL THEN
    -- 기존 구조 업데이트
    UPDATE assembled_structures
    SET
      name = p_name,
      description = p_description,
      root_node = p_root_node
    WHERE id = p_id AND user_id = p_user_id
    RETURNING id INTO v_id;

    IF v_id IS NULL THEN
      RAISE EXCEPTION 'Structure not found or access denied';
    END IF;
  ELSE
    -- 새 구조 생성
    INSERT INTO assembled_structures (user_id, name, description, root_node)
    VALUES (p_user_id, p_name, p_description, p_root_node)
    RETURNING id INTO v_id;
  END IF;

  RETURN v_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 8. 조립 구조 목록 조회 함수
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
    s.last_collected_at,
    s.created_at,
    s.updated_at,
    array_length(s.source_ids, 1)::INTEGER as source_count
  FROM assembled_structures s
  WHERE s.user_id = p_user_id
  ORDER BY s.updated_at DESC;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 9. 조립 구조 삭제 함수
CREATE OR REPLACE FUNCTION delete_assembled_structure(
  p_user_id UUID,
  p_id UUID
)
RETURNS BOOLEAN AS $$
DECLARE
  v_deleted BOOLEAN;
BEGIN
  DELETE FROM assembled_structures
  WHERE id = p_id AND user_id = p_user_id
  RETURNING TRUE INTO v_deleted;

  RETURN COALESCE(v_deleted, FALSE);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 10. 조립된 데이터 저장 함수
CREATE OR REPLACE FUNCTION save_assembled_data(
  p_user_id UUID,
  p_structure_id UUID,
  p_data JSONB,
  p_entity_id TEXT DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
  v_id UUID;
BEGIN
  -- 구조 소유권 확인
  IF NOT EXISTS (
    SELECT 1 FROM assembled_structures
    WHERE id = p_structure_id AND user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'Structure not found or access denied';
  END IF;

  -- 데이터 저장
  INSERT INTO assembled_data (structure_id, user_id, data, entity_id)
  VALUES (p_structure_id, p_user_id, p_data, p_entity_id)
  RETURNING id INTO v_id;

  -- last_collected_at 업데이트
  UPDATE assembled_structures
  SET last_collected_at = NOW()
  WHERE id = p_structure_id;

  RETURN v_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 11. 조립된 데이터 조회 함수
CREATE OR REPLACE FUNCTION get_assembled_data(
  p_user_id UUID,
  p_structure_id UUID,
  p_limit INTEGER DEFAULT 100,
  p_entity_id TEXT DEFAULT NULL,
  p_start_time TIMESTAMPTZ DEFAULT NULL,
  p_end_time TIMESTAMPTZ DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  structure_id UUID,
  data JSONB,
  entity_id TEXT,
  collected_at TIMESTAMPTZ
) AS $$
BEGIN
  RETURN QUERY
  SELECT
    d.id,
    d.structure_id,
    d.data,
    d.entity_id,
    d.collected_at
  FROM assembled_data d
  WHERE d.structure_id = p_structure_id
    AND d.user_id = p_user_id
    AND (p_entity_id IS NULL OR d.entity_id = p_entity_id)
    AND (p_start_time IS NULL OR d.collected_at >= p_start_time)
    AND (p_end_time IS NULL OR d.collected_at <= p_end_time)
  ORDER BY d.collected_at DESC
  LIMIT p_limit;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 12. 코멘트
COMMENT ON TABLE assembled_structures IS '사용자가 정의한 데이터 조립 구조';
COMMENT ON TABLE assembled_data IS '조립 구조에 따라 수집된 실제 데이터';
COMMENT ON COLUMN assembled_structures.root_node IS '트리 구조의 루트 노드 (DataNode 타입)';
COMMENT ON COLUMN assembled_structures.source_ids IS '참조하는 데이터 소스 ID 목록 (자동 추출)';
COMMENT ON FUNCTION save_assembled_structure IS '조립 구조 저장/수정';
COMMENT ON FUNCTION get_assembled_structures IS '사용자의 조립 구조 목록 조회';
COMMENT ON FUNCTION save_assembled_data IS '조립된 데이터 저장';
COMMENT ON FUNCTION get_assembled_data IS '조립된 데이터 조회';
