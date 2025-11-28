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
  forecast: TimeSeriesData[];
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
}
