-- ============================================
-- Factory AX 온톨로지 스키마 마이그레이션
-- EAV + JSONB 하이브리드 방식
-- RDF/OWL 스타일 Triple Store 패턴
-- ============================================

-- ============================================
-- 1. NAMESPACES (네임스페이스)
-- 온톨로지 출처 관리 (예: schema.org, foaf, 커스텀 등)
-- ============================================
CREATE TABLE IF NOT EXISTS ontology_namespaces (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  prefix TEXT NOT NULL UNIQUE,           -- 예: 'schema', 'foaf', 'fax' (factory ax)
  uri TEXT NOT NULL UNIQUE,              -- 예: 'https://schema.org/'
  description TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 기본 네임스페이스 삽입
INSERT INTO ontology_namespaces (prefix, uri, description) VALUES
  ('fax', 'https://factoryax.io/ontology/', 'Factory AX 기본 온톨로지'),
  ('schema', 'https://schema.org/', 'Schema.org 표준'),
  ('rdfs', 'http://www.w3.org/2000/01/rdf-schema#', 'RDF Schema'),
  ('owl', 'http://www.w3.org/2002/07/owl#', 'OWL Ontology'),
  ('xsd', 'http://www.w3.org/2001/XMLSchema#', 'XML Schema Datatypes')
ON CONFLICT (prefix) DO NOTHING;

-- ============================================
-- 2. CLASSES (온톨로지 클래스)
-- 개념/유형 정의 (예: Machine, Sensor, Process, Product)
-- ============================================
CREATE TABLE IF NOT EXISTS ontology_classes (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  namespace_id UUID REFERENCES ontology_namespaces(id),
  local_name TEXT NOT NULL,              -- 예: 'Machine', 'Sensor'
  label TEXT,                            -- 사람이 읽을 수 있는 이름
  description TEXT,
  parent_class_id UUID REFERENCES ontology_classes(id), -- 상속 (rdfs:subClassOf)
  is_abstract BOOLEAN DEFAULT FALSE,     -- 추상 클래스 여부
  metadata JSONB DEFAULT '{}',           -- 추가 메타데이터
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),

  UNIQUE(namespace_id, local_name)
);

-- ============================================
-- 3. PROPERTIES (속성/관계 정의)
-- 예: hasValue, locatedIn, produces, measuredBy
-- ============================================
CREATE TYPE property_type AS ENUM (
  'object',      -- 다른 Entity를 참조 (ObjectProperty)
  'datatype',    -- 리터럴 값 (DatatypeProperty)
  'annotation'   -- 주석/메타데이터 (AnnotationProperty)
);

CREATE TABLE IF NOT EXISTS ontology_properties (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  namespace_id UUID REFERENCES ontology_namespaces(id),
  local_name TEXT NOT NULL,              -- 예: 'hasValue', 'locatedIn'
  label TEXT,
  description TEXT,
  property_type property_type NOT NULL DEFAULT 'datatype',

  -- Domain & Range (어떤 클래스에서 어떤 타입으로)
  domain_class_id UUID REFERENCES ontology_classes(id), -- 주어 클래스
  range_class_id UUID REFERENCES ontology_classes(id),  -- 목적어 클래스 (object property)
  range_datatype TEXT,                   -- 데이터 타입 (datatype property): 'string', 'number', 'boolean', 'datetime', 'json'

  -- 제약 조건
  is_required BOOLEAN DEFAULT FALSE,
  is_unique BOOLEAN DEFAULT FALSE,       -- Functional Property
  is_symmetric BOOLEAN DEFAULT FALSE,    -- 대칭 관계
  is_transitive BOOLEAN DEFAULT FALSE,   -- 추이 관계
  inverse_property_id UUID REFERENCES ontology_properties(id), -- 역관계

  metadata JSONB DEFAULT '{}',
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),

  UNIQUE(namespace_id, local_name)
);

-- ============================================
-- 4. ENTITIES (개체 인스턴스)
-- 실제 데이터 개체 (센서 인스턴스, 장비 인스턴스 등)
-- ============================================
CREATE TABLE IF NOT EXISTS ontology_entities (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  class_id UUID NOT NULL REFERENCES ontology_classes(id),

  -- 식별자
  uri TEXT UNIQUE,                       -- 전역 고유 URI (선택)
  local_id TEXT,                         -- 로컬 식별자 (예: 센서 ID)
  label TEXT,                            -- 표시 이름

  -- 소유권
  user_id UUID REFERENCES auth.users(id),
  workspace_id UUID,                     -- 추후 워크스페이스 기능용

  -- 데이터 소스 추적
  source_type TEXT,                      -- 'manual', 'csv', 'api', 'llm_extracted'
  source_ref TEXT,                       -- 원본 참조 (파일명, API 엔드포인트 등)

  -- 빠른 검색용 캐시 (비정규화)
  cached_properties JSONB DEFAULT '{}',  -- 자주 조회하는 속성 캐시

  metadata JSONB DEFAULT '{}',
  is_deleted BOOLEAN DEFAULT FALSE,      -- 소프트 삭제
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================
-- 5. TRIPLES (관계 및 속성값)
-- RDF Triple: (Subject, Predicate, Object/Literal)
-- ============================================
CREATE TABLE IF NOT EXISTS ontology_triples (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,

  -- Subject (주어) - 항상 Entity
  subject_id UUID NOT NULL REFERENCES ontology_entities(id) ON DELETE CASCADE,

  -- Predicate (술어) - Property
  property_id UUID NOT NULL REFERENCES ontology_properties(id),

  -- Object (목적어) - Entity 또는 Literal
  object_entity_id UUID REFERENCES ontology_entities(id) ON DELETE SET NULL, -- Object Property
  object_value JSONB,                    -- Datatype Property (리터럴 값)
  object_datatype TEXT,                  -- 값 타입: 'string', 'number', 'boolean', 'datetime', 'json'
  object_lang TEXT,                      -- 언어 태그 (예: 'ko', 'en')

  -- 컨텍스트 (Named Graph 개념)
  context TEXT,                          -- 트리플이 속한 컨텍스트/그래프

  -- 신뢰도/출처
  confidence DECIMAL(3,2) DEFAULT 1.00,  -- LLM 추출 시 신뢰도 (0.00 ~ 1.00)
  source_type TEXT,                      -- 'manual', 'csv', 'llm_extracted'
  source_ref TEXT,

  -- 유효 기간 (시계열 데이터용)
  valid_from TIMESTAMPTZ,
  valid_to TIMESTAMPTZ,

  -- 소유권
  user_id UUID REFERENCES auth.users(id),

  metadata JSONB DEFAULT '{}',
  is_deleted BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),

  -- 복합 유니크 (같은 subject-property-object 조합 중복 방지, 시계열 제외)
  CONSTRAINT unique_triple UNIQUE NULLS NOT DISTINCT (
    subject_id, property_id, object_entity_id, object_value, valid_from
  )
);

-- ============================================
-- 6. DATA SOURCES (데이터 소스 관리)
-- 연결된 외부 데이터 소스 추적
-- ============================================
CREATE TABLE IF NOT EXISTS data_sources (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id),

  name TEXT NOT NULL,
  source_type TEXT NOT NULL,             -- 'csv', 'excel', 'api', 'database', 'manual'
  connection_config JSONB DEFAULT '{}',  -- 연결 정보 (암호화 권장)

  -- 스키마 매핑 정보
  schema_mapping JSONB DEFAULT '{}',     -- 컬럼 -> 온톨로지 매핑

  -- 동기화 상태
  last_sync_at TIMESTAMPTZ,
  sync_status TEXT DEFAULT 'pending',    -- 'pending', 'syncing', 'completed', 'error'
  sync_error TEXT,

  metadata JSONB DEFAULT '{}',
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================
-- 7. LLM EXTRACTION JOBS (LLM 추출 작업)
-- LLM을 통한 온톨로지 추출 작업 추적
-- ============================================
CREATE TABLE IF NOT EXISTS llm_extraction_jobs (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id),
  data_source_id UUID REFERENCES data_sources(id),

  job_type TEXT NOT NULL,                -- 'class_suggestion', 'property_extraction', 'entity_mapping'
  status TEXT DEFAULT 'pending',         -- 'pending', 'processing', 'completed', 'failed'

  input_data JSONB,                      -- 입력 데이터 샘플
  output_data JSONB,                     -- LLM 추출 결과

  model_used TEXT,                       -- 사용된 LLM 모델
  prompt_template TEXT,                  -- 사용된 프롬프트

  entities_created INTEGER DEFAULT 0,
  triples_created INTEGER DEFAULT 0,

  error_message TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================
-- INDEXES (인덱스)
-- ============================================

-- Classes
CREATE INDEX idx_classes_namespace ON ontology_classes(namespace_id);
CREATE INDEX idx_classes_parent ON ontology_classes(parent_class_id);
CREATE INDEX idx_classes_local_name ON ontology_classes(local_name);

-- Properties
CREATE INDEX idx_properties_namespace ON ontology_properties(namespace_id);
CREATE INDEX idx_properties_domain ON ontology_properties(domain_class_id);
CREATE INDEX idx_properties_range ON ontology_properties(range_class_id);
CREATE INDEX idx_properties_type ON ontology_properties(property_type);

-- Entities
CREATE INDEX idx_entities_class ON ontology_entities(class_id);
CREATE INDEX idx_entities_user ON ontology_entities(user_id);
CREATE INDEX idx_entities_local_id ON ontology_entities(local_id);
CREATE INDEX idx_entities_label ON ontology_entities(label);
CREATE INDEX idx_entities_source ON ontology_entities(source_type);
CREATE INDEX idx_entities_cached_props ON ontology_entities USING GIN (cached_properties);

-- Triples (가장 중요!)
CREATE INDEX idx_triples_subject ON ontology_triples(subject_id);
CREATE INDEX idx_triples_property ON ontology_triples(property_id);
CREATE INDEX idx_triples_object_entity ON ontology_triples(object_entity_id);
CREATE INDEX idx_triples_user ON ontology_triples(user_id);
CREATE INDEX idx_triples_context ON ontology_triples(context);
CREATE INDEX idx_triples_valid_period ON ontology_triples(valid_from, valid_to);
CREATE INDEX idx_triples_object_value ON ontology_triples USING GIN (object_value);

-- 복합 인덱스 (자주 사용되는 쿼리 패턴)
CREATE INDEX idx_triples_spo ON ontology_triples(subject_id, property_id, object_entity_id);
CREATE INDEX idx_triples_pos ON ontology_triples(property_id, object_entity_id, subject_id);

-- Data Sources
CREATE INDEX idx_data_sources_user ON data_sources(user_id);
CREATE INDEX idx_data_sources_type ON data_sources(source_type);

-- LLM Jobs
CREATE INDEX idx_llm_jobs_user ON llm_extraction_jobs(user_id);
CREATE INDEX idx_llm_jobs_status ON llm_extraction_jobs(status);

-- ============================================
-- RLS (Row Level Security)
-- ============================================

-- Namespaces: 모두 읽기 가능
ALTER TABLE ontology_namespaces ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Namespaces are viewable by everyone"
  ON ontology_namespaces FOR SELECT USING (true);
CREATE POLICY "Only authenticated users can create namespaces"
  ON ontology_namespaces FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);

-- Classes: 모두 읽기 가능, 생성자만 수정 가능
ALTER TABLE ontology_classes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Classes are viewable by everyone"
  ON ontology_classes FOR SELECT USING (true);
CREATE POLICY "Authenticated users can create classes"
  ON ontology_classes FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "Creators can update own classes"
  ON ontology_classes FOR UPDATE USING (auth.uid() = created_by OR created_by IS NULL);

-- Properties: Classes와 동일
ALTER TABLE ontology_properties ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Properties are viewable by everyone"
  ON ontology_properties FOR SELECT USING (true);
CREATE POLICY "Authenticated users can create properties"
  ON ontology_properties FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "Creators can update own properties"
  ON ontology_properties FOR UPDATE USING (auth.uid() = created_by OR created_by IS NULL);

-- Entities: 소유자만 접근 가능
ALTER TABLE ontology_entities ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own entities"
  ON ontology_entities FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can create own entities"
  ON ontology_entities FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own entities"
  ON ontology_entities FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete own entities"
  ON ontology_entities FOR DELETE USING (auth.uid() = user_id);

-- Triples: 소유자만 접근 가능
ALTER TABLE ontology_triples ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own triples"
  ON ontology_triples FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can create own triples"
  ON ontology_triples FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own triples"
  ON ontology_triples FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete own triples"
  ON ontology_triples FOR DELETE USING (auth.uid() = user_id);

-- Data Sources: 소유자만 접근 가능
ALTER TABLE data_sources ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own data sources"
  ON data_sources FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can create own data sources"
  ON data_sources FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own data sources"
  ON data_sources FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete own data sources"
  ON data_sources FOR DELETE USING (auth.uid() = user_id);

-- LLM Jobs: 소유자만 접근 가능
ALTER TABLE llm_extraction_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own llm jobs"
  ON llm_extraction_jobs FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can create own llm jobs"
  ON llm_extraction_jobs FOR INSERT WITH CHECK (auth.uid() = user_id);

-- ============================================
-- FUNCTIONS (유틸리티 함수)
-- ============================================

-- 클래스의 모든 상위 클래스 조회 (재귀)
CREATE OR REPLACE FUNCTION get_class_ancestors(class_uuid UUID)
RETURNS TABLE(id UUID, local_name TEXT, depth INTEGER) AS $$
  WITH RECURSIVE ancestors AS (
    SELECT c.id, c.local_name, c.parent_class_id, 0 AS depth
    FROM ontology_classes c WHERE c.id = class_uuid

    UNION ALL

    SELECT c.id, c.local_name, c.parent_class_id, a.depth + 1
    FROM ontology_classes c
    JOIN ancestors a ON c.id = a.parent_class_id
  )
  SELECT ancestors.id, ancestors.local_name, ancestors.depth
  FROM ancestors WHERE depth > 0
  ORDER BY depth;
$$ LANGUAGE SQL STABLE;

-- 클래스의 모든 하위 클래스 조회 (재귀)
CREATE OR REPLACE FUNCTION get_class_descendants(class_uuid UUID)
RETURNS TABLE(id UUID, local_name TEXT, depth INTEGER) AS $$
  WITH RECURSIVE descendants AS (
    SELECT c.id, c.local_name, c.parent_class_id, 0 AS depth
    FROM ontology_classes c WHERE c.id = class_uuid

    UNION ALL

    SELECT c.id, c.local_name, c.parent_class_id, d.depth + 1
    FROM ontology_classes c
    JOIN descendants d ON c.parent_class_id = d.id
  )
  SELECT descendants.id, descendants.local_name, descendants.depth
  FROM descendants WHERE depth > 0
  ORDER BY depth;
$$ LANGUAGE SQL STABLE;

-- Entity의 모든 속성을 JSONB로 조회
CREATE OR REPLACE FUNCTION get_entity_properties(entity_uuid UUID)
RETURNS JSONB AS $$
  SELECT jsonb_object_agg(
    p.local_name,
    CASE
      WHEN t.object_entity_id IS NOT NULL THEN
        jsonb_build_object('type', 'entity', 'value', t.object_entity_id, 'label', e2.label)
      ELSE
        jsonb_build_object('type', t.object_datatype, 'value', t.object_value)
    END
  )
  FROM ontology_triples t
  JOIN ontology_properties p ON t.property_id = p.id
  LEFT JOIN ontology_entities e2 ON t.object_entity_id = e2.id
  WHERE t.subject_id = entity_uuid
    AND t.is_deleted = FALSE
    AND (t.valid_to IS NULL OR t.valid_to > NOW());
$$ LANGUAGE SQL STABLE;

-- 전체 URI 생성
CREATE OR REPLACE FUNCTION get_full_uri(namespace_uuid UUID, local_name TEXT)
RETURNS TEXT AS $$
  SELECT n.uri || local_name
  FROM ontology_namespaces n
  WHERE n.id = namespace_uuid;
$$ LANGUAGE SQL STABLE;

-- ============================================
-- TRIGGERS (자동 업데이트)
-- ============================================

-- updated_at 자동 갱신 함수
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 각 테이블에 트리거 적용
CREATE TRIGGER update_namespaces_updated_at BEFORE UPDATE ON ontology_namespaces
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_classes_updated_at BEFORE UPDATE ON ontology_classes
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_properties_updated_at BEFORE UPDATE ON ontology_properties
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_entities_updated_at BEFORE UPDATE ON ontology_entities
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_triples_updated_at BEFORE UPDATE ON ontology_triples
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_data_sources_updated_at BEFORE UPDATE ON data_sources
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ============================================
-- REALTIME (실시간 구독)
-- ============================================
ALTER PUBLICATION supabase_realtime ADD TABLE ontology_entities;
ALTER PUBLICATION supabase_realtime ADD TABLE ontology_triples;
ALTER PUBLICATION supabase_realtime ADD TABLE data_sources;
ALTER PUBLICATION supabase_realtime ADD TABLE llm_extraction_jobs;

-- ============================================
-- SEED DATA: 기본 클래스 및 속성
-- ============================================

-- Factory AX 네임스페이스의 ID 가져오기
DO $$
DECLARE
  fax_ns_id UUID;
BEGIN
  SELECT id INTO fax_ns_id FROM ontology_namespaces WHERE prefix = 'fax';

  -- 기본 최상위 클래스들
  INSERT INTO ontology_classes (namespace_id, local_name, label, description) VALUES
    (fax_ns_id, 'Thing', '사물', '모든 개체의 최상위 클래스'),
    (fax_ns_id, 'Agent', '에이전트', '행위 주체 (사람, 조직, 시스템)'),
    (fax_ns_id, 'Event', '이벤트', '시간에 발생하는 사건'),
    (fax_ns_id, 'Place', '장소', '물리적 또는 가상의 위치'),
    (fax_ns_id, 'Process', '프로세스', '일련의 단계로 구성된 절차'),
    (fax_ns_id, 'Product', '제품', '생산되거나 판매되는 물건'),
    (fax_ns_id, 'Equipment', '장비', '작업에 사용되는 기계/도구'),
    (fax_ns_id, 'Sensor', '센서', '데이터를 측정하는 장치'),
    (fax_ns_id, 'Measurement', '측정값', '센서나 계측에서 얻은 값'),
    (fax_ns_id, 'Document', '문서', '정보를 담은 기록물')
  ON CONFLICT (namespace_id, local_name) DO NOTHING;

  -- 기본 속성들
  INSERT INTO ontology_properties (namespace_id, local_name, label, property_type, range_datatype, description) VALUES
    (fax_ns_id, 'name', '이름', 'datatype', 'string', '개체의 이름'),
    (fax_ns_id, 'description', '설명', 'datatype', 'string', '개체에 대한 설명'),
    (fax_ns_id, 'value', '값', 'datatype', 'number', '수치 값'),
    (fax_ns_id, 'unit', '단위', 'datatype', 'string', '측정 단위'),
    (fax_ns_id, 'timestamp', '타임스탬프', 'datatype', 'datetime', '시간 정보'),
    (fax_ns_id, 'status', '상태', 'datatype', 'string', '현재 상태')
  ON CONFLICT (namespace_id, local_name) DO NOTHING;

  INSERT INTO ontology_properties (namespace_id, local_name, label, property_type, description) VALUES
    (fax_ns_id, 'locatedIn', '위치', 'object', '어디에 위치하는지'),
    (fax_ns_id, 'partOf', '소속', 'object', '어떤 것의 일부인지'),
    (fax_ns_id, 'produces', '생산', 'object', '무엇을 생산하는지'),
    (fax_ns_id, 'consumes', '소비', 'object', '무엇을 소비하는지'),
    (fax_ns_id, 'measuredBy', '측정자', 'object', '무엇으로 측정되는지'),
    (fax_ns_id, 'relatedTo', '관련', 'object', '연관된 개체')
  ON CONFLICT (namespace_id, local_name) DO NOTHING;

END $$;
