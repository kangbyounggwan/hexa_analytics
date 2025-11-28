# 통합 데이터 아키텍처 설계

## 1. 핵심 개념

### 1.1 목표
- API 연결 = **매핑 구조 정의** (데이터 스키마)
- 외래키 연결 = **완전한 하나의 데이터**로 통합
- JSON 기반 = **온톨로지 계층** 구성 용이

### 1.2 온톨로지란?
데이터 간의 **의미적 관계와 계층 구조**를 명확하게 정의하는 것

```
온톨로지 필수 요소:
├── Class (분류): 엔티티의 유형 (설비, 센서, 작업자...)
├── Instance (개체): 실제 데이터 (설비-001, 센서-A...)
├── Property (속성): 엔티티가 가진 값 (온도, 상태...)
├── Relationship (관계): 엔티티 간 연결 (belongs_to, has_part...)
└── Hierarchy (계층): 상위-하위 구조 (공장 > 라인 > 설비 > 센서)
```

---

## 2. 데이터 구조 설계

### 2.1 인터벌 기반 중첩

**문제**: 설비(300초)와 센서(30초)의 수집 주기가 다름
**해결**: 부모 인터벌 기준으로 자식 데이터를 배열로 중첩

```
설비 레코드 1개 (t=0, 인터벌 300초)
└── 센서 레코드 10개 (t=0, 30, 60, 90, 120, 150, 180, 210, 240, 270)
```

### 2.2 통합 데이터 JSON 구조

```json
{
  "@context": {
    "@vocab": "https://factory-ax.io/ontology/",
    "equipment": "Equipment",
    "sensor": "Sensor"
  },
  "@type": "equipment",
  "@id": "equipment-001",

  "timestamp": "2024-01-15T10:00:00Z",
  "interval": 300,

  "properties": {
    "status": { "value": "running", "type": "status" },
    "error_code": { "value": null, "type": "event" },
    "operator_id": { "value": "user-123", "type": "label" }
  },

  "relations": {
    "hasSensor": [
      {
        "@type": "sensor",
        "@id": "sensor-001",
        "foreignKey": { "field": "equipment_id", "value": "equipment-001" },
        "interval": 30,
        "timeseries": [
          { "t": "2024-01-15T10:00:00Z", "temperature": 45.2, "pressure": 101.3 },
          { "t": "2024-01-15T10:00:30Z", "temperature": 45.5, "pressure": 101.2 },
          { "t": "2024-01-15T10:01:00Z", "temperature": 45.8, "pressure": 101.1 }
        ]
      },
      {
        "@type": "sensor",
        "@id": "sensor-002",
        "foreignKey": { "field": "equipment_id", "value": "equipment-001" },
        "interval": 30,
        "timeseries": [
          { "t": "2024-01-15T10:00:00Z", "vibration": 0.02 },
          { "t": "2024-01-15T10:00:30Z", "vibration": 0.03 }
        ]
      }
    ]
  },

  "_meta": {
    "source_id": "equipment-api-uuid",
    "schema_version": 1,
    "collected_at": "2024-01-15T10:05:00Z"
  }
}
```

---

## 3. 온톨로지 필수 구조

### 3.1 Class 정의 테이블: `ontology_classes`

엔티티 유형(Class) 정의

```sql
CREATE TABLE ontology_classes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id),

  -- Class 식별
  name TEXT NOT NULL,              -- 'Equipment', 'Sensor', 'Worker'
  label TEXT,                      -- 표시명: '설비', '센서', '작업자'
  description TEXT,

  -- 계층 정보
  parent_class_id UUID REFERENCES ontology_classes(id),  -- 상위 Class
  level INTEGER DEFAULT 0,         -- 계층 깊이

  -- 연결된 데이터 소스
  source_id UUID REFERENCES api_data_sources(id),
  primary_key_field TEXT,          -- PK 필드명

  -- 수집 설정
  interval_seconds INTEGER,

  -- 메타
  icon TEXT,                       -- 아이콘 (lucide icon name)
  color TEXT,                      -- 테마 색상

  created_at TIMESTAMPTZ DEFAULT NOW(),

  UNIQUE(user_id, name)
);
```

### 3.2 Relationship 정의 테이블: `ontology_relationships`

Class 간의 관계 정의

```sql
CREATE TABLE ontology_relationships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id),

  -- 관계 정의
  name TEXT NOT NULL,              -- 'hasSensor', 'belongsTo', 'operates'
  label TEXT,                      -- 표시명

  -- 연결
  from_class_id UUID NOT NULL REFERENCES ontology_classes(id),
  to_class_id UUID NOT NULL REFERENCES ontology_classes(id),

  -- 관계 유형
  relationship_type TEXT NOT NULL, -- 'has_part', 'belongs_to', 'references'
  cardinality TEXT DEFAULT 'many_to_one',  -- 'one_to_one', 'one_to_many', 'many_to_one', 'many_to_many'

  -- FK 매핑
  foreign_key_field TEXT,          -- 자식의 FK 필드명
  reference_field TEXT,            -- 부모의 참조 필드 (보통 PK)

  -- 데이터 통합 방식
  aggregation_type TEXT DEFAULT 'nested',  -- 'nested', 'latest', 'aggregated'

  created_at TIMESTAMPTZ DEFAULT NOW()
);
```

### 3.3 통합 데이터 테이블: `unified_entities`

실제 통합된 데이터 저장

```sql
CREATE TABLE unified_entities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id),

  -- 온톨로지 연결
  class_id UUID NOT NULL REFERENCES ontology_classes(id),

  -- 엔티티 식별
  entity_id TEXT NOT NULL,         -- PK 값 (equipment-001)

  -- 시간
  timestamp TIMESTAMPTZ NOT NULL,
  interval_seconds INTEGER,

  -- 데이터 (JSONB)
  properties JSONB NOT NULL DEFAULT '{}',   -- 자신의 속성들
  relations JSONB NOT NULL DEFAULT '{}',    -- FK로 연결된 자식 데이터

  -- JSON-LD 컨텍스트 (온톨로지 메타)
  context JSONB DEFAULT '{}',

  -- 메타
  source_id UUID REFERENCES api_data_sources(id),
  created_at TIMESTAMPTZ DEFAULT NOW(),

  -- 유니크
  UNIQUE(class_id, entity_id, timestamp)
);

-- 인덱스
CREATE INDEX idx_unified_user ON unified_entities(user_id);
CREATE INDEX idx_unified_class ON unified_entities(class_id);
CREATE INDEX idx_unified_entity ON unified_entities(entity_id);
CREATE INDEX idx_unified_timestamp ON unified_entities(timestamp DESC);
CREATE INDEX idx_unified_properties ON unified_entities USING GIN(properties);
CREATE INDEX idx_unified_relations ON unified_entities USING GIN(relations);
```

---

## 4. 데이터 흐름

### 4.1 스키마 정의 (1회)

```
1. API 연결 설정
   └── 필드 매핑 정의 (timeseries, status, event, label)

2. 온톨로지 Class 생성
   └── Class 이름, 상위 Class, 연결된 소스 지정

3. Relationship 정의
   └── FK 관계 설정 (어떤 필드가 어떤 Class를 참조하는지)
```

### 4.2 데이터 수집 (주기적)

```
1. 각 API 개별 수집 (기존 entity_time_series에 저장)
   ├── 센서 API: 30초마다
   └── 설비 API: 300초마다

2. 통합 데이터 생성 (부모 인터벌 기준)
   ├── 설비 데이터 수집 시점에 트리거
   ├── FK로 연결된 센서 데이터 조회 (최근 300초)
   ├── 관계 정의에 따라 중첩
   └── unified_entities에 저장
```

### 4.3 통합 생성 로직

```typescript
interface UnifiedEntity {
  classId: string;
  entityId: string;
  timestamp: string;
  intervalSeconds: number;
  properties: Record<string, PropertyValue>;
  relations: Record<string, RelatedEntity[]>;
}

async function buildUnifiedEntity(
  classId: string,
  entityId: string,
  timestamp: string
): Promise<UnifiedEntity> {

  // 1. Class 정보 조회
  const classInfo = await getOntologyClass(classId);

  // 2. 해당 엔티티의 속성 데이터 조회
  const properties = await getEntityProperties(
    classInfo.sourceId,
    entityId,
    timestamp
  );

  // 3. 이 Class와 연결된 Relationship 조회
  const relationships = await getClassRelationships(classId);

  // 4. 각 관계별로 자식 데이터 조회 및 중첩
  const relations: Record<string, RelatedEntity[]> = {};

  for (const rel of relationships) {
    const childClass = await getOntologyClass(rel.toClassId);

    // 부모 인터벌 범위 내의 자식 데이터 조회
    const childData = await getChildEntities(
      childClass.sourceId,
      rel.foreignKeyField,
      entityId,
      timestamp,
      classInfo.intervalSeconds  // 부모 인터벌 범위
    );

    relations[rel.name] = childData;
  }

  return {
    classId,
    entityId,
    timestamp,
    intervalSeconds: classInfo.intervalSeconds,
    properties,
    relations
  };
}
```

---

## 5. 쿼리 예시

### 5.1 특정 설비의 통합 데이터 조회

```sql
SELECT
  e.entity_id,
  e.timestamp,
  e.properties,
  e.relations->'hasSensor' as sensors,
  c.name as class_name,
  c.label as class_label
FROM unified_entities e
JOIN ontology_classes c ON e.class_id = c.id
WHERE c.name = 'Equipment'
  AND e.entity_id = 'equipment-001'
ORDER BY e.timestamp DESC
LIMIT 10;
```

### 5.2 중첩된 센서에서 시계열 추출

```sql
SELECT
  e.entity_id as equipment_id,
  e.timestamp as equipment_time,
  sensor->>'@id' as sensor_id,
  ts->>'t' as sensor_time,
  (ts->>'temperature')::numeric as temperature
FROM unified_entities e,
     jsonb_array_elements(e.relations->'hasSensor') as sensor,
     jsonb_array_elements(sensor->'timeseries') as ts
WHERE e.class_id = (SELECT id FROM ontology_classes WHERE name = 'Equipment')
ORDER BY e.timestamp DESC, ts->>'t';
```

### 5.3 온톨로지 계층 조회

```sql
-- 계층 구조 조회 (재귀)
WITH RECURSIVE class_tree AS (
  SELECT id, name, label, parent_class_id, level, 0 as depth
  FROM ontology_classes
  WHERE parent_class_id IS NULL

  UNION ALL

  SELECT c.id, c.name, c.label, c.parent_class_id, c.level, ct.depth + 1
  FROM ontology_classes c
  JOIN class_tree ct ON c.parent_class_id = ct.id
)
SELECT * FROM class_tree ORDER BY depth, name;
```

---

## 6. TypeScript 타입 정의

```typescript
// 온톨로지 Class
interface OntologyClass {
  id: string;
  name: string;           // 'Equipment', 'Sensor'
  label: string;          // '설비', '센서'
  parentClassId?: string;
  level: number;
  sourceId?: string;      // 연결된 API 소스
  primaryKeyField?: string;
  intervalSeconds?: number;
  icon?: string;
  color?: string;
}

// 온톨로지 Relationship
interface OntologyRelationship {
  id: string;
  name: string;           // 'hasSensor'
  label: string;          // '센서 보유'
  fromClassId: string;
  toClassId: string;
  relationshipType: 'has_part' | 'belongs_to' | 'references';
  cardinality: 'one_to_one' | 'one_to_many' | 'many_to_one' | 'many_to_many';
  foreignKeyField: string;
  referenceField: string;
  aggregationType: 'nested' | 'latest' | 'aggregated';
}

// 속성 값
interface PropertyValue {
  value: unknown;
  type: 'timeseries' | 'status' | 'event' | 'label' | 'none';
  text?: string;          // 원본 문자열
}

// 통합 엔티티
interface UnifiedEntity {
  id: string;
  classId: string;
  entityId: string;
  timestamp: string;
  intervalSeconds: number;
  properties: Record<string, PropertyValue>;
  relations: Record<string, UnifiedEntity[]>;  // 중첩된 자식 엔티티
  context?: Record<string, unknown>;           // JSON-LD 컨텍스트
}
```

---

## 7. 구현 순서

### Phase 1: 온톨로지 테이블 생성
- [ ] `ontology_classes` 테이블 생성
- [ ] `ontology_relationships` 테이블 생성
- [ ] `unified_entities` 테이블 생성

### Phase 2: 온톨로지 관리 UI
- [ ] Class 생성/편집 UI (API 소스 연결)
- [ ] Relationship 정의 UI (FK 매핑)
- [ ] 계층 구조 시각화

### Phase 3: 통합 데이터 서비스
- [ ] `buildUnifiedEntity()` 함수 구현
- [ ] API 수집 시 자동 통합 트리거
- [ ] 통합 데이터 조회 API

### Phase 4: 분석 페이지 연동
- [ ] 온톨로지 기반 데이터 탐색
- [ ] 통합 데이터에서 시계열 추출
- [ ] 관계 기반 분석

---

## 8. 온톨로지 구조 정의 방식

### 8.1 접근 방식: **LLM 추천 + 사용자 확정**

```
┌─────────────────────────────────────────────────────────────┐
│  1. 사용자가 API 연결 & 필드 매핑 완료                        │
│     └── 여러 데이터 소스의 스키마 정보 수집됨                  │
└─────────────────────────────────────────────────────────────┘
                              ▼
┌─────────────────────────────────────────────────────────────┐
│  2. LLM이 스키마 분석 & 온톨로지 추천                         │
│     ├── 필드명, 타입, FK 관계 분석                           │
│     ├── Class 자동 추천 (설비, 센서, 작업자...)              │
│     ├── Relationship 자동 추천 (has_part, belongs_to...)    │
│     └── 계층 구조 제안                                       │
└─────────────────────────────────────────────────────────────┘
                              ▼
┌─────────────────────────────────────────────────────────────┐
│  3. 사용자가 검토 & 수정 & 확정                              │
│     ├── 추천된 구조 시각적으로 확인                          │
│     ├── Class 이름/라벨 수정                                │
│     ├── 관계 추가/삭제/수정                                  │
│     └── 최종 확정 버튼                                       │
└─────────────────────────────────────────────────────────────┘
```

### 8.2 왜 이 방식인가?

| 방식 | 장점 | 단점 |
|------|------|------|
| **사용자가 직접 정의** | 정확한 도메인 지식 반영 | 복잡함, 진입장벽 높음 |
| **LLM이 자동 결정** | 빠름, 쉬움 | 도메인 맥락 부족, 오류 가능 |
| **LLM 추천 + 사용자 확정** ✓ | 빠르면서 정확함 | - |

### 8.3 LLM 프롬프트 설계

```typescript
interface OntologyRecommendationRequest {
  dataSources: Array<{
    id: string;
    name: string;
    description?: string;
    primaryKeyField?: string;
    interval: number;
    fields: Array<{
      key: string;
      type: string;
      mappingType: string;
      sampleValues: unknown[];
      foreignKey?: {
        targetSourceId: string;
        targetSourceName: string;
        targetField: string;
      };
    }>;
  }>;
  userContext?: string;  // 사용자가 입력한 도메인 설명 (선택)
}
```

**LLM 프롬프트 예시:**

```
당신은 산업 데이터 온톨로지 전문가입니다.

아래 데이터 소스들의 스키마를 분석하여 온톨로지 구조를 추천해주세요.

## 데이터 소스 정보:

### 소스 1: "3D 프린터 상태 API"
- PK: device_uuid
- 인터벌: 300초
- 필드:
  - device_uuid (string, PK)
  - status (string, status 매핑)
  - error_message (string, event 매핑)
  - connected (boolean)

### 소스 2: "프린터 센서 API"
- PK: sensor_id
- 인터벌: 30초
- FK: equipment_id → 소스1.device_uuid
- 필드:
  - sensor_id (string, PK)
  - equipment_id (string, FK)
  - temperature (number, timeseries 매핑)
  - humidity (number, timeseries 매핑)

## 요청사항:
1. 각 소스를 어떤 Class로 정의할지 추천
2. Class 간의 Relationship 추천
3. 계층 구조 추천
4. 추천 이유 설명

## 출력 형식 (JSON):
{
  "classes": [...],
  "relationships": [...],
  "hierarchy": [...],
  "reasoning": "..."
}
```

### 8.4 LLM 응답 예시

```json
{
  "classes": [
    {
      "sourceId": "source-1-uuid",
      "name": "Printer",
      "label": "3D 프린터",
      "description": "3D 프린터 장비",
      "icon": "printer",
      "color": "#3b82f6",
      "confidence": 0.95
    },
    {
      "sourceId": "source-2-uuid",
      "name": "PrinterSensor",
      "label": "프린터 센서",
      "description": "프린터에 부착된 환경 센서",
      "icon": "thermometer",
      "color": "#10b981",
      "confidence": 0.92
    }
  ],
  "relationships": [
    {
      "name": "hasSensor",
      "label": "센서 보유",
      "fromClass": "Printer",
      "toClass": "PrinterSensor",
      "type": "has_part",
      "cardinality": "one_to_many",
      "foreignKeyField": "equipment_id",
      "referenceField": "device_uuid",
      "confidence": 0.98
    }
  ],
  "hierarchy": [
    { "level": 0, "class": "Printer", "parent": null },
    { "level": 1, "class": "PrinterSensor", "parent": "Printer" }
  ],
  "reasoning": "device_uuid와 equipment_id의 FK 관계, 인터벌 차이(300초 vs 30초), 필드명 패턴을 분석한 결과, 프린터-센서의 has_part 관계로 판단됩니다. 센서 데이터가 더 빈번하게 수집되므로 프린터 하위에 중첩하는 것이 적합합니다."
}
```

### 8.5 UI 흐름

```
┌────────────────────────────────────────────────────────────────┐
│  온톨로지 설정 마법사                                           │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  Step 1: 데이터 소스 확인                                      │
│  ┌──────────────────────────────────────────────────────────┐ │
│  │ ✓ 3D 프린터 상태 API (PK: device_uuid, 300초)            │ │
│  │ ✓ 프린터 센서 API (PK: sensor_id, FK→프린터, 30초)       │ │
│  └──────────────────────────────────────────────────────────┘ │
│                                                                │
│  [선택사항] 도메인 설명 입력:                                   │
│  ┌──────────────────────────────────────────────────────────┐ │
│  │ 3D 프린터 팜 모니터링 시스템입니다. 각 프린터마다         │ │
│  │ 온도/습도 센서가 부착되어 있습니다.                       │ │
│  └──────────────────────────────────────────────────────────┘ │
│                                                                │
│                    [AI 분석 시작] ←────────────────────────── │
│                                                                │
└────────────────────────────────────────────────────────────────┘
                              ▼
┌────────────────────────────────────────────────────────────────┐
│  Step 2: AI 추천 결과 검토                                     │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  📊 추천된 온톨로지 구조:                                      │
│                                                                │
│  ┌─────────────────────────────────────────────────────────┐  │
│  │                                                         │  │
│  │    🖨️ Printer (3D 프린터)                              │  │
│  │    └── 🌡️ PrinterSensor (프린터 센서)                  │  │
│  │        ├── temperature (시계열)                        │  │
│  │        └── humidity (시계열)                           │  │
│  │                                                         │  │
│  └─────────────────────────────────────────────────────────┘  │
│                                                                │
│  💡 AI 분석: "FK 관계와 인터벌 차이를 기반으로 프린터-센서     │
│     계층 구조를 추천합니다. 센서 데이터는 프린터 데이터에      │
│     중첩되어 저장됩니다."                                      │
│                                                                │
│  ┌─ Classes ─────────────────────────────────────────────────┐│
│  │ Name          Label        Icon    Color   [Edit][Delete] ││
│  │ Printer       3D 프린터    🖨️      #3b82f6  [✏️] [🗑️]    ││
│  │ PrinterSensor 프린터 센서  🌡️      #10b981  [✏️] [🗑️]    ││
│  │                                    [+ Class 추가]         ││
│  └───────────────────────────────────────────────────────────┘│
│                                                                │
│  ┌─ Relationships ───────────────────────────────────────────┐│
│  │ Printer ──hasSensor──▶ PrinterSensor (1:N)  [✏️] [🗑️]   ││
│  │                                    [+ 관계 추가]          ││
│  └───────────────────────────────────────────────────────────┘│
│                                                                │
│            [이전]                    [확정 및 저장]            │
│                                                                │
└────────────────────────────────────────────────────────────────┘
```

### 8.6 Class 편집 모달

```
┌────────────────────────────────────────────────────────────────┐
│  Class 편집: Printer                                    [X]   │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  이름 (영문):  [Printer_____________]                         │
│  라벨 (표시명): [3D 프린터____________]                        │
│  설명:         [3D 프린터 장비_______]                        │
│                                                                │
│  연결된 소스:  [3D 프린터 상태 API ▼]                         │
│  PK 필드:      device_uuid (자동 감지)                        │
│  인터벌:       300초                                          │
│                                                                │
│  아이콘:  [🖨️] [📦] [🔧] [⚙️] [📊] ...                       │
│  색상:    [■ #3b82f6] [색상 선택...]                          │
│                                                                │
│                              [취소]  [저장]                    │
│                                                                │
└────────────────────────────────────────────────────────────────┘
```

### 8.7 구현 계획

#### Phase 1: 기본 UI (LLM 없이)
```
- [ ] 온톨로지 설정 페이지 생성
- [ ] Class 수동 생성/편집/삭제 UI
- [ ] Relationship 수동 정의 UI
- [ ] 계층 구조 시각화 (트리 뷰)
- [ ] DB 테이블 생성 (ontology_classes, ontology_relationships)
```

#### Phase 2: LLM 추천 기능
```
- [ ] 스키마 분석 프롬프트 설계
- [ ] Claude API 연동 (또는 다른 LLM)
- [ ] 추천 결과 파싱 및 표시
- [ ] 신뢰도(confidence) 표시
- [ ] 추천 이유 표시
```

#### Phase 3: 사용자 확정 흐름
```
- [ ] 추천 결과 편집 UI
- [ ] 드래그&드롭으로 계층 수정
- [ ] 일괄 확정 기능
- [ ] 변경 이력 저장
```

#### Phase 4: 고급 기능
```
- [ ] 온톨로지 템플릿 (제조, 물류, 빌딩 등)
- [ ] 온톨로지 내보내기/가져오기
- [ ] 버전 관리
- [ ] 다른 사용자와 공유
```

### 8.8 LLM 연동 서비스

```typescript
// services/ontologyAIService.ts

import Anthropic from '@anthropic-ai/sdk';

interface OntologyRecommendation {
  classes: RecommendedClass[];
  relationships: RecommendedRelationship[];
  hierarchy: HierarchyNode[];
  reasoning: string;
}

interface RecommendedClass {
  sourceId: string;
  name: string;
  label: string;
  description: string;
  icon: string;
  color: string;
  confidence: number;  // 0-1
}

interface RecommendedRelationship {
  name: string;
  label: string;
  fromClass: string;
  toClass: string;
  type: 'has_part' | 'belongs_to' | 'references';
  cardinality: string;
  foreignKeyField: string;
  referenceField: string;
  confidence: number;
}

export async function recommendOntology(
  dataSources: DataSourceConfig[],
  userContext?: string
): Promise<OntologyRecommendation> {

  const client = new Anthropic();

  const prompt = buildOntologyPrompt(dataSources, userContext);

  const response = await client.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 4096,
    messages: [
      { role: 'user', content: prompt }
    ],
    system: `당신은 산업 데이터 온톨로지 전문가입니다.
데이터 스키마를 분석하여 최적의 온톨로지 구조를 추천합니다.
항상 JSON 형식으로 응답하세요.`
  });

  const content = response.content[0];
  if (content.type !== 'text') {
    throw new Error('Unexpected response type');
  }

  // JSON 파싱
  const jsonMatch = content.text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error('Failed to parse JSON from response');
  }

  return JSON.parse(jsonMatch[0]) as OntologyRecommendation;
}

function buildOntologyPrompt(
  dataSources: DataSourceConfig[],
  userContext?: string
): string {
  let prompt = `## 데이터 소스 스키마 분석 요청\n\n`;

  if (userContext) {
    prompt += `### 사용자 설명:\n${userContext}\n\n`;
  }

  prompt += `### 데이터 소스 목록:\n\n`;

  for (const source of dataSources) {
    const pkField = source.analysisFields?.find(f => f.isPrimaryKey);
    const fkFields = source.analysisFields?.filter(f => f.foreignKey);

    prompt += `#### ${source.name}\n`;
    prompt += `- ID: ${source.id}\n`;
    prompt += `- PK: ${pkField?.key || '없음'}\n`;
    prompt += `- 인터벌: ${source.interval}초\n`;

    if (fkFields && fkFields.length > 0) {
      prompt += `- FK: ${fkFields.map(f =>
        `${f.key} → ${f.foreignKey?.targetSourceName}.${f.foreignKey?.targetField}`
      ).join(', ')}\n`;
    }

    prompt += `- 필드:\n`;
    for (const field of source.analysisFields || []) {
      if (field.selected) {
        prompt += `  - ${field.key} (${field.type}, ${field.mappingType || 'none'})\n`;
      }
    }
    prompt += `\n`;
  }

  prompt += `### 요청사항:
1. 각 소스를 적절한 Class로 분류
2. FK 관계를 기반으로 Relationship 정의
3. 인터벌 차이를 고려한 계층 구조 제안
4. 추천 이유 설명

### 출력 형식:
\`\`\`json
{
  "classes": [
    {
      "sourceId": "...",
      "name": "영문클래스명",
      "label": "한글라벨",
      "description": "설명",
      "icon": "lucide아이콘명",
      "color": "#hex색상",
      "confidence": 0.0-1.0
    }
  ],
  "relationships": [
    {
      "name": "관계명",
      "label": "한글라벨",
      "fromClass": "부모Class",
      "toClass": "자식Class",
      "type": "has_part|belongs_to|references",
      "cardinality": "one_to_many|many_to_one|...",
      "foreignKeyField": "FK필드",
      "referenceField": "참조필드",
      "confidence": 0.0-1.0
    }
  ],
  "hierarchy": [
    { "level": 0, "class": "최상위Class", "parent": null },
    { "level": 1, "class": "하위Class", "parent": "상위Class" }
  ],
  "reasoning": "추천 이유 설명"
}
\`\`\``;

  return prompt;
}
```

### 8.9 사용자 흐름 요약

```
1. API 연결 완료 (기존 기능)
   ↓
2. "온톨로지 설정" 버튼 클릭
   ↓
3. [선택] 도메인 설명 입력 (더 정확한 추천을 위해)
   ↓
4. "AI 분석" 버튼 클릭
   ↓
5. LLM이 스키마 분석 & 온톨로지 추천
   ↓
6. 사용자가 추천 결과 검토
   ├── 만족 → 7로
   └── 수정 필요 → Class/Relationship 편집 → 7로
   ↓
7. "확정" 버튼 클릭
   ↓
8. 온톨로지 저장 & 통합 데이터 수집 시작
```

---

## 9. 예시 시나리오

### 시나리오: 3D 프린터 모니터링

```
온톨로지 구조:
Factory (공장)
└── PrinterGroup (프린터 그룹)
    └── Printer (3D 프린터) - 300초 인터벌
        ├── PrintJob (출력 작업) - belongs_to
        └── PrinterSensor (센서) - 30초 인터벌
            ├── temperature (온도) - timeseries
            ├── humidity (습도) - timeseries
            └── status (상태) - status
```

```
통합 데이터 (Printer 기준):
{
  "@type": "Printer",
  "@id": "printer-001",
  "timestamp": "2024-01-15T10:00:00Z",
  "properties": {
    "name": { "value": "Ultimaker S5", "type": "label" },
    "status": { "value": "printing", "type": "status" }
  },
  "relations": {
    "hasSensor": [
      {
        "@type": "PrinterSensor",
        "@id": "sensor-temp-001",
        "timeseries": [
          { "t": "10:00:00", "temperature": 215.2 },
          { "t": "10:00:30", "temperature": 215.5 },
          ...
        ]
      }
    ],
    "hasJob": [
      {
        "@type": "PrintJob",
        "@id": "job-123",
        "properties": {
          "filename": "model.stl",
          "progress": 45.2
        }
      }
    ]
  }
}
```
