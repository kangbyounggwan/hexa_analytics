export interface TimeSeriesData {
  timestamp: string;
  value: number;
  rawValue?: unknown; // 원본 값
  label?: string;      // 필드명
  entityId?: string;   // 엔티티 ID (프라이머리 키 값)
}

export interface DataSource {
  id: string;
  name: string;
  url: string;
  apiKey?: string;
  status: 'connected' | 'disconnected' | 'error';
  lastSync?: string;
  data?: TimeSeriesData[];
}

export interface AnalysisResult {
  id: string;
  sourceId: string;
  sourceName: string;
  createdAt: string;
  stats: {
    mean: number;
    median: number;
    stdDev: number;
    min: number;
    max: number;
    trend: 'up' | 'down' | 'stable';
    changePercent: number;
  };
  anomalies: TimeSeriesData[];
  forecast?: TimeSeriesData[];
  // AI 분석 관련 필드
  aiInsights?: string[];
  aiSuggestedActions?: string[];
  aiDescription?: string;
  isAiGenerated?: boolean;
}

export interface Report {
  id: string;
  title: string;
  createdAt: string;
  analysisIds: string[];
  summary: string;
  insights: string[];
}

// --- Connect Page Types ---

export interface ValueMapping {
  from: string;
  to: number;
  auto?: boolean; // 자동 생성 여부
}

// 자동 매핑 설정
export interface AutoMappingConfig {
  enabled: boolean;
  strategy: 'sequential' | 'hash';  // 숫자 할당 전략
  startValue?: number;              // sequential 시작값 (기본 0)
  maxMappings?: number;             // 최대 매핑 개수 (기본 100)
}

export interface RawDataEntry {
  timestamp: string;
  data: unknown;
}

// 필드 매핑 타입
export type FieldMappingType =
  | 'none'           // 미설정
  | 'timeseries'     // 숫자 시계열 (차트 표시)
  | 'text_to_number' // 문자열 → 숫자 변환
  | 'status'         // 상태값 (이산 상태 추적)
  | 'event'          // 이벤트 로그
  | 'label';         // 라벨/메타데이터

// 외래 키 설정
export interface ForeignKeyConfig {
  targetSourceId: string;             // 참조할 데이터 소스 ID
  targetSourceName?: string;          // 참조할 데이터 소스 이름 (표시용)
  targetField: string;                // 참조할 필드 (보통 프라이머리 키)
}

export interface AnalysisField {
  key: string;
  type: 'string' | 'number' | 'boolean' | 'object' | 'array' | 'null' | 'unknown';
  selected: boolean;
  sampleValue?: unknown;
  // 매핑 설정
  mappingType?: FieldMappingType;     // 필드 용도
  valueMappings?: ValueMapping[];      // text_to_number용 변환 규칙
  statusColors?: Record<string, string>; // status용 색상 매핑
  autoMapping?: AutoMappingConfig;    // 자동 매핑 설정
  isPrimaryKey?: boolean;             // 고유 식별자(프라이머리 키) 필드
  foreignKey?: ForeignKeyConfig;      // 외래 키 설정
  // 레거시 호환
  isValueField?: boolean;
}

// 매핑 이슈 타입
export interface MappingIssue {
  field: string;
  issue: 'field_removed' | 'type_changed' | 'field_new';
  severity: 'error' | 'warning';
  message: string;
  from?: string;
  to?: string;
  isPrimaryKey?: boolean;
}

export interface DataSourceConfig {
  id: string;
  name: string;
  url: string;
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: string;
  authType: 'none' | 'bearer' | 'apiKey' | 'basic';
  authValue: string;
  dataPath: string; // JSON 경로 (예: data.items, results)
  timestampField: string;
  valueField: string;
  valueMappings: ValueMapping[]; // 문자열→숫자 변환 규칙
  interval: number; // 요청 간격 (초)
  isActive: boolean;
  useCurrentTime: boolean; // 수집 시점의 시간을 타임스탬프로 사용
  status: 'connected' | 'disconnected' | 'error' | 'fetching';
  lastSync?: string;
  lastError?: string;
  data?: TimeSeriesData[];
  rawData?: RawDataEntry[]; // 원본 API 응답 저장
  analysisFields?: AnalysisField[]; // 분석 대상 필드
  // 매핑 검증 상태
  mappingStatus?: 'valid' | 'warning' | 'error' | 'unchecked';
  mappingIssues?: MappingIssue[];
  // 스키마 경고 (필드 변경 감지)
  schemaWarningCount?: number;
}

// --- Analysis Archive Types ---

// 분석 템플릿 타입
export type AnalysisTemplateType =
  // 시계열 분석
  | 'field_diff'          // 두 필드 차이 (A - B)
  | 'field_ratio'         // 두 필드 비율 (A / B)
  | 'threshold_check'     // 임계값 체크
  | 'moving_average'      // 이동평균
  | 'anomaly_detection'   // 이상치 탐지
  | 'correlation'         // 상관관계 분석
  | 'custom_formula'      // 사용자 정의 공식
  // 정적 데이터 분석 (알람, 상태, 이벤트)
  | 'event_state_correlation'   // 이벤트-상태 상관관계 (이벤트 발생 시 상태 변화 분석)
  | 'alarm_pattern'             // 알람 패턴 분석 (알람 발생 빈도, 시간대 분석)
  | 'state_transition'          // 상태 전이 분석 (상태 변화 패턴)
  | 'event_sequence'            // 이벤트 시퀀스 분석 (이벤트 발생 순서 패턴)
  | 'alarm_state_impact';       // 알람-상태 영향 분석 (알람이 상태에 미치는 영향)

// 필드 선택자 (패턴 기반)
export interface FieldSelector {
  sourceId?: string;          // 특정 데이터소스 ID (선택적)
  sourceName?: string;        // 데이터소스 이름 (표시용)
  fieldName: string;          // 필드 이름
}

// 분석 템플릿 설정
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

  // correlation용
  correlationFields?: FieldSelector[];

  // custom_formula용
  formula?: string;
  variables?: Record<string, FieldSelector>;

  // 정적 데이터 분석용
  // event_state_correlation: 이벤트 발생 전후 상태 변화 분석
  eventField?: FieldSelector;         // 이벤트/알람 필드
  stateField?: FieldSelector;         // 상태 필드
  windowBefore?: number;              // 이벤트 전 분석 윈도우 (분)
  windowAfter?: number;               // 이벤트 후 분석 윈도우 (분)

  // alarm_pattern: 알람 패턴 분석
  alarmField?: FieldSelector;         // 알람 필드
  groupBy?: 'hour' | 'day' | 'week';  // 그룹화 단위

  // state_transition: 상태 전이 분석
  // stateField 재사용

  // event_sequence: 이벤트 시퀀스 분석
  eventFields?: FieldSelector[];      // 분석할 이벤트 필드들
  sequenceWindow?: number;            // 시퀀스 분석 윈도우 (분)
}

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

// 템플릿 실행 결과
export interface TemplateExecutionResult {
  id: string;
  templateId: string;
  templateName: string;
  executedAt: string;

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
