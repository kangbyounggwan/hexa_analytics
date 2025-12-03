# 분석 아카이브 시스템 설계 계획

## 개요
사용자가 생성한 분석 기법(예: "타겟온도 vs 실제온도 차이 분석")을 저장하고,
이후 새로운 데이터에 재적용할 수 있는 분석 아카이브 시스템을 구현합니다.

## 1. 새로운 타입 정의 (types/index.ts)

```typescript
// 분석 템플릿 (저장된 분석 기법)
export interface AnalysisTemplate {
  id: string;
  name: string;                    // 예: "타겟온도 vs 실제온도 차이 분석"
  description?: string;            // 분석 설명
  createdAt: string;
  updatedAt: string;

  // 분석 구성
  analysisType: AnalysisTemplateType;
  config: AnalysisTemplateConfig;

  // 메타데이터
  tags?: string[];                 // 분류 태그
  usageCount: number;              // 사용 횟수
  lastUsed?: string;               // 마지막 사용일
}

export type AnalysisTemplateType =
  | 'field_diff'          // 두 필드 차이 (A - B)
  | 'field_ratio'         // 두 필드 비율 (A / B)
  | 'threshold_check'     // 임계값 체크
  | 'moving_average'      // 이동평균
  | 'anomaly_detection'   // 이상치 탐지
  | 'correlation'         // 상관관계 분석
  | 'custom_formula';     // 사용자 정의 공식

export interface AnalysisTemplateConfig {
  // field_diff, field_ratio용
  fieldA?: FieldSelector;
  fieldB?: FieldSelector;

  // threshold_check용
  thresholdField?: FieldSelector;
  thresholdValue?: number;
  thresholdOperator?: 'gt' | 'lt' | 'gte' | 'lte' | 'eq';

  // moving_average용
  targetField?: FieldSelector;
  period?: number;

  // anomaly_detection용
  method?: 'zscore' | 'iqr';
  sensitivity?: number;

  // custom_formula용
  formula?: string;
  variables?: Record<string, FieldSelector>;
}

// 필드 선택자 (패턴 기반으로 유연하게)
export interface FieldSelector {
  sourcePattern?: string;     // 데이터소스 이름 패턴 (정규식)
  fieldPattern: string;       // 필드 이름 패턴 (예: "*_target_temp", "axis_*_temp")
  exactMatch?: boolean;       // 정확히 일치해야 하는지
}

// 분석 실행 결과 (템플릿 기반)
export interface TemplateExecutionResult {
  id: string;
  templateId: string;
  templateName: string;
  executedAt: string;

  // 실제 사용된 필드들
  resolvedFields: {
    fieldA?: string;
    fieldB?: string;
    targetField?: string;
  };

  // 결과 데이터
  resultData: Array<{
    timestamp: string;
    value: number;
    metadata?: Record<string, unknown>;
  }>;

  // 통계 요약
  stats: {
    mean: number;
    min: number;
    max: number;
    stdDev: number;
    anomalyCount?: number;
  };
}
```

## 2. Store 확장 (store/useStore.ts)

```typescript
// AppState에 추가
analysisTemplates: AnalysisTemplate[];
templateExecutions: TemplateExecutionResult[];

// Actions 추가
addAnalysisTemplate: (template: Omit<AnalysisTemplate, 'id' | 'createdAt' | 'updatedAt' | 'usageCount'>) => void;
updateAnalysisTemplate: (id: string, updates: Partial<AnalysisTemplate>) => void;
removeAnalysisTemplate: (id: string) => void;
addTemplateExecution: (execution: TemplateExecutionResult) => void;
incrementTemplateUsage: (id: string) => void;
```

## 3. 새로운 페이지: 분석 아카이브 (pages/AnalysisArchivePage.tsx)

### 페이지 구조
```
┌─────────────────────────────────────────────────────────────┐
│  분석 아카이브                           [+ 새 분석 만들기]   │
│  저장된 분석 기법을 관리하고 새 데이터에 적용합니다              │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  ┌──────────────────┐  ┌──────────────────────────────────┐ │
│  │ 저장된 분석 (5)   │  │  [선택된 분석 상세]               │ │
│  │                  │  │                                  │ │
│  │ ● 타겟-실제 온도  │  │  이름: 타겟-실제 온도 차이        │ │
│  │   차이 분석      │  │  타입: 필드 차이 (A - B)          │ │
│  │   사용: 12회     │  │                                  │ │
│  │                  │  │  설정:                           │ │
│  │ ○ 압력 이상치    │  │  - 필드A: *_target_temp          │ │
│  │   탐지          │  │  - 필드B: *_actual_temp          │ │
│  │   사용: 5회      │  │                                  │ │
│  │                  │  │  ─────────────────────────────── │ │
│  │ ○ 온도-습도     │  │                                  │ │
│  │   상관관계       │  │  [데이터 소스 선택]              │ │
│  │   사용: 3회      │  │  ☑ CNC Machine A                │ │
│  │                  │  │  ☑ CNC Machine B                │ │
│  │                  │  │  ☐ 환경 센서                     │ │
│  │                  │  │                                  │ │
│  │                  │  │  [▶ 분석 실행]  [수정] [삭제]    │ │
│  └──────────────────┘  └──────────────────────────────────┘ │
│                                                             │
│  ┌──────────────────────────────────────────────────────────┐│
│  │  최근 실행 결과                                          ││
│  │  ───────────────────────────────────────────────────────││
│  │  2024-01-15 14:30  타겟-실제 온도 차이  평균: 2.3°C     ││
│  │  2024-01-15 10:00  압력 이상치 탐지    이상치: 3개      ││
│  │  2024-01-14 16:45  온도-습도 상관관계   r=0.85          ││
│  └──────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────┘
```

## 4. 시계열 분석 페이지에 최근 분석 5개 표시

TimeSeriesAnalysis.tsx의 분석 도구 선택 영역 하단에 추가:

```
┌─ 분석 도구 ─────────────────────────────────────────────────┐
│  트렌드 분석  │  통계 분석  │  상관관계  │  비교 분석  │ 예측  │
├─────────────────────────────────────────────────────────────┤
│  • 이동평균선  • 추세선  • 계절성 분석                       │
└─────────────────────────────────────────────────────────────┘

┌─ 저장된 분석 (최근 5개) ────────────────────────────────────┐
│  ⚡ 타겟-실제 온도 차이    ⚡ 압력 이상치 탐지              │
│  ⚡ 온도-습도 상관관계     ⚡ X축 진동 분석                 │
│  ⚡ 사이클 타임 추세                                        │
│                                    [전체보기 →]             │
└─────────────────────────────────────────────────────────────┘
```

## 5. 네비게이션 추가 (Layout.tsx)

분석 메뉴 하위에 "분석 아카이브" 추가:
```typescript
{
  to: '/analysis',
  icon: BarChart3,
  label: '분석',
  children: [
    { to: '/analysis', icon: BarChart3, label: '시계열 분석' },
    { to: '/analysis/archive', icon: Archive, label: '분석 아카이브' },  // 추가
    { to: '/analysis/ontology', icon: Network, label: '온톨로지' },
    { to: '/analysis/graph', icon: Share2, label: '그래프 분석' },
  ]
}
```

## 6. 라우트 추가 (App.tsx)

```typescript
<Route path="analysis/archive" element={<AnalysisArchivePage />} />
```

## 7. 구현 순서

### Step 1: 타입 정의
- [ ] types/index.ts에 AnalysisTemplate, FieldSelector 등 타입 추가

### Step 2: Store 확장
- [ ] useStore.ts에 analysisTemplates 상태 추가
- [ ] CRUD 액션 추가

### Step 3: 분석 아카이브 페이지 생성
- [ ] pages/AnalysisArchivePage.tsx 생성
- [ ] 템플릿 목록 표시
- [ ] 템플릿 상세 보기
- [ ] 새 분석 템플릿 생성 모달
- [ ] 분석 실행 기능

### Step 4: 시계열 분석 페이지 연동
- [ ] TimeSeriesAnalysis.tsx에 최근 5개 분석 표시 영역 추가
- [ ] 빠른 실행 기능

### Step 5: 네비게이션 및 라우팅
- [ ] Layout.tsx 네비게이션 추가
- [ ] App.tsx 라우트 추가

### Step 6: 스타일링
- [ ] 분석 아카이브 페이지 CSS
- [ ] 저장된 분석 칩 스타일

## 8. UI/UX 고려사항

1. **패턴 기반 필드 선택**: 정확한 필드명 대신 패턴 사용
   - `*_target_temp` → 모든 소스의 타겟 온도 필드 매칭
   - 새로운 데이터소스 추가 시에도 자동 적용

2. **빠른 접근**: 시계열 분석 페이지에서 최근 분석 바로 실행

3. **사용 통계**: 자주 사용하는 분석을 상단에 표시

4. **결과 히스토리**: 이전 실행 결과 비교 가능
