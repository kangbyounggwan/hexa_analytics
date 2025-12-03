// Supabase 데이터 소스 서비스
import { supabase } from './supabase';
import type { DataSourceConfig, AnalysisField } from '../types';

// ============================================
// 데이터 소스 CRUD
// ============================================

// DB 테이블 타입
interface ApiDataSourceRow {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
  auth_type: string;
  auth_config: Record<string, string>;
  data_path: string;
  timestamp_field: string | null;
  value_field: string | null;
  use_current_time: boolean;
  value_mappings: Array<{ from: string; to: number; auto?: boolean }>;
  analysis_fields: Array<{
    key: string;
    type: string;
    selected: boolean;
    sampleValue?: unknown;
    mappingType?: string;
    valueMappings?: Array<{ from: string; to: number; auto?: boolean }>;
    statusColors?: Record<string, string>;
    autoMapping?: {
      enabled: boolean;
      strategy: string;
      startValue?: number;
      maxMappings?: number;
    };
    isPrimaryKey?: boolean;
    foreignKey?: {
      targetSourceId: string;
      targetSourceName?: string;
      targetField: string;
    };
    isValueField?: boolean;
  }>;
  fetch_interval: number;
  is_active: boolean;
  status: string;
  last_sync_at: string | null;
  last_error: string | null;
  error_count: number;
  total_records: number;
  created_at: string;
  updated_at: string;
  // 매핑 검증 상태
  mapping_status: string | null;
  mapping_issues: Array<{
    field: string;
    issue: string;
    severity: string;
    message: string;
    from?: string;
    to?: string;
    isPrimaryKey?: boolean;
  }> | null;
}

// DB Row -> 앱 타입 변환
function rowToDataSourceConfig(row: ApiDataSourceRow): DataSourceConfig {
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    method: row.method as 'GET' | 'POST',
    headers: row.headers || {},
    body: row.body || undefined,
    authType: row.auth_type as DataSourceConfig['authType'],
    authValue: row.auth_config?.token || row.auth_config?.key || row.auth_config?.value || '',
    dataPath: row.data_path || '',
    timestampField: row.timestamp_field || '',
    valueField: row.value_field || '',
    useCurrentTime: row.use_current_time,
    valueMappings: row.value_mappings || [],
    analysisFields: (row.analysis_fields || []).map(f => ({
      ...f,
      type: f.type as AnalysisField['type'],
      mappingType: f.mappingType as AnalysisField['mappingType'],
      autoMapping: f.autoMapping ? {
        ...f.autoMapping,
        strategy: f.autoMapping.strategy as 'sequential' | 'hash',
      } : undefined,
      foreignKey: f.foreignKey,
    })),
    interval: row.fetch_interval,
    isActive: row.is_active,
    status: row.status as DataSourceConfig['status'],
    lastSync: row.last_sync_at || undefined,
    lastError: row.last_error || undefined,
    // 매핑 검증 상태
    mappingStatus: (row.mapping_status as DataSourceConfig['mappingStatus']) || 'unchecked',
    mappingIssues: (row.mapping_issues || []).map(issue => ({
      field: issue.field,
      issue: issue.issue as 'field_removed' | 'type_changed' | 'field_new',
      severity: issue.severity as 'error' | 'warning',
      message: issue.message,
      from: issue.from,
      to: issue.to,
      isPrimaryKey: issue.isPrimaryKey,
    })),
  };
}

// 앱 타입 -> DB Row 변환
function dataSourceConfigToRow(config: Omit<DataSourceConfig, 'id'>, userId: string): Partial<ApiDataSourceRow> {
  // auth_config 구성
  let authConfig: Record<string, string> = {};
  if (config.authValue) {
    switch (config.authType) {
      case 'bearer':
        authConfig = { token: config.authValue };
        break;
      case 'apiKey':
        authConfig = { key: config.authValue };
        break;
      case 'basic':
        authConfig = { value: config.authValue };
        break;
      default:
        authConfig = {};
    }
  }

  return {
    user_id: userId,
    name: config.name,
    url: config.url,
    method: config.method,
    headers: config.headers || {},
    body: config.body || null,
    auth_type: config.authType,
    auth_config: authConfig,
    data_path: config.dataPath || '',
    timestamp_field: config.timestampField || null,
    value_field: config.valueField || null,
    use_current_time: config.useCurrentTime || false,
    value_mappings: config.valueMappings || [],
    analysis_fields: config.analysisFields || [],
    fetch_interval: config.interval || 60,
    is_active: config.isActive || false,
    status: config.status || 'disconnected',
    last_error: config.lastError || null,
  };
}

// 사용자의 모든 데이터 소스 조회
export async function getDataSources(userId: string): Promise<DataSourceConfig[]> {
  const t0 = performance.now();
  console.log('[getDataSources] Querying Supabase...');

  const { data, error } = await supabase
    .from('api_data_sources')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  console.log(`[getDataSources] Supabase query: ${(performance.now() - t0).toFixed(0)}ms`);

  if (error) {
    console.error('데이터 소스 조회 오류:', error);
    throw error;
  }

  const t1 = performance.now();
  const result = (data || []).map(rowToDataSourceConfig);
  console.log(`[getDataSources] Map to config: ${(performance.now() - t1).toFixed(0)}ms`);

  return result;
}

// 데이터 소스 생성
export async function createDataSource(
  userId: string,
  config: Omit<DataSourceConfig, 'id'>
): Promise<DataSourceConfig> {
  const row = dataSourceConfigToRow(config, userId);

  const { data, error } = await supabase
    .from('api_data_sources')
    .insert(row)
    .select()
    .single();

  if (error) {
    console.error('데이터 소스 생성 오류:', error);
    throw error;
  }

  return rowToDataSourceConfig(data);
}

// 데이터 소스 업데이트
export async function updateDataSource(
  sourceId: string,
  updates: Partial<DataSourceConfig>
): Promise<DataSourceConfig> {
  // 앱 타입 -> DB 컬럼명 매핑
  const dbUpdates: Record<string, unknown> = {};

  if (updates.name !== undefined) dbUpdates.name = updates.name;
  if (updates.url !== undefined) dbUpdates.url = updates.url;
  if (updates.method !== undefined) dbUpdates.method = updates.method;
  if (updates.headers !== undefined) dbUpdates.headers = updates.headers;
  if (updates.body !== undefined) dbUpdates.body = updates.body;
  if (updates.authType !== undefined) dbUpdates.auth_type = updates.authType;
  if (updates.authValue !== undefined) {
    // auth_config 업데이트
    let authConfig: Record<string, string> = {};
    if (updates.authValue) {
      const authType = updates.authType || 'none';
      switch (authType) {
        case 'bearer':
          authConfig = { token: updates.authValue };
          break;
        case 'apiKey':
          authConfig = { key: updates.authValue };
          break;
        case 'basic':
          authConfig = { value: updates.authValue };
          break;
      }
    }
    dbUpdates.auth_config = authConfig;
  }
  if (updates.dataPath !== undefined) dbUpdates.data_path = updates.dataPath;
  if (updates.timestampField !== undefined) dbUpdates.timestamp_field = updates.timestampField;
  if (updates.valueField !== undefined) dbUpdates.value_field = updates.valueField;
  if (updates.useCurrentTime !== undefined) dbUpdates.use_current_time = updates.useCurrentTime;
  if (updates.valueMappings !== undefined) dbUpdates.value_mappings = updates.valueMappings;
  if (updates.analysisFields !== undefined) dbUpdates.analysis_fields = updates.analysisFields;
  if (updates.interval !== undefined) dbUpdates.fetch_interval = updates.interval;
  if (updates.isActive !== undefined) dbUpdates.is_active = updates.isActive;
  if (updates.status !== undefined) dbUpdates.status = updates.status;
  if (updates.lastSync !== undefined) dbUpdates.last_sync_at = updates.lastSync;
  if (updates.lastError !== undefined) dbUpdates.last_error = updates.lastError;

  dbUpdates.updated_at = new Date().toISOString();

  const { data, error } = await supabase
    .from('api_data_sources')
    .update(dbUpdates)
    .eq('id', sourceId)
    .select()
    .single();

  if (error) {
    console.error('데이터 소스 업데이트 오류:', error);
    throw error;
  }

  return rowToDataSourceConfig(data);
}

// 데이터 소스 삭제
export async function deleteDataSource(sourceId: string): Promise<void> {
  const { error } = await supabase
    .from('api_data_sources')
    .delete()
    .eq('id', sourceId);

  if (error) {
    console.error('데이터 소스 삭제 오류:', error);
    throw error;
  }
}

// ============================================
// 시계열 데이터 CRUD
// ============================================

// 시계열 데이터 저장 (JSONB 방식)
// 필드 값 타입
export interface FieldValue {
  value: number;           // 변환된 숫자값
  text: string;            // 원본 문자열
  type: string;            // 필드 타입 (number, status, event, label)
}

// 엔티티 기반 시계열 데이터 타입 (입력용)
export interface EntityTimeSeriesItem {
  entityId: string;        // 프라이머리 키 값 (device UUID 등)
  timestamp: string;
  fieldName: string;       // 필드명 (status, temperature 등)
  fieldType: string;       // 필드 타입 (number, status, event, label)
  value: number;           // 변환된 숫자값
  valueText: string;       // 원본 문자열
}

// 엔티티 기반 시계열 데이터 저장 (JSONB 방식)
export async function saveEntityTimeSeriesData(
  sourceId: string,
  userId: string,
  entityField: string,     // 프라이머리 키 필드명 (deviceId 등)
  data: EntityTimeSeriesItem[]
): Promise<number> {
  if (data.length === 0) return 0;

  // 동일 entity_id + timestamp 기준으로 그룹핑하여 fields JSONB 생성
  const grouped = new Map<string, {
    entityId: string;
    timestamp: string;
    fields: Record<string, FieldValue>;
  }>();

  for (const item of data) {
    const key = `${item.entityId}|${item.timestamp}`;
    if (!grouped.has(key)) {
      grouped.set(key, {
        entityId: item.entityId,
        timestamp: item.timestamp,
        fields: {},
      });
    }
    const group = grouped.get(key)!;
    group.fields[item.fieldName] = {
      value: item.value,
      text: item.valueText,
      type: item.fieldType,
    };
  }

  // Row 배열로 변환
  const rows = Array.from(grouped.values()).map(g => ({
    source_id: sourceId,
    user_id: userId,
    entity_id: g.entityId,
    entity_field: entityField,
    timestamp: g.timestamp,
    fields: g.fields,
  }));

  console.log(`[SaveEntityData] Saving ${rows.length} rows`);

  // entity_time_series 테이블에 저장 (JSONB 방식)
  const { error } = await supabase
    .from('entity_time_series')
    .upsert(rows, {
      onConflict: 'source_id,entity_id,timestamp',
      ignoreDuplicates: true, // 중복은 무시
    });

  if (error) {
    console.error('엔티티 시계열 데이터 저장 오류:', error);
    throw error;
  }

  return rows.length;
}

// 엔티티 시계열 데이터 조회 (JSONB 방식)
export interface EntityTimeSeriesRow {
  entityId: string;
  entityField: string;
  timestamp: string;
  fields: Record<string, FieldValue>;
}

export async function getEntityTimeSeriesData(
  sourceId: string,
  options: {
    entityId?: string;
    startTime?: string;
    endTime?: string;
    limit?: number;
  } = {}
): Promise<EntityTimeSeriesRow[]> {
  const { entityId, startTime, endTime, limit = 100 } = options;

  let query = supabase
    .from('entity_time_series')
    .select('entity_id, entity_field, timestamp, fields')
    .eq('source_id', sourceId)
    .order('timestamp', { ascending: false })
    .limit(limit);

  if (entityId) {
    query = query.eq('entity_id', entityId);
  }
  if (startTime) {
    query = query.gte('timestamp', startTime);
  }
  if (endTime) {
    query = query.lte('timestamp', endTime);
  }

  const { data, error } = await query;

  if (error) {
    console.error('엔티티 시계열 데이터 조회 오류:', error);
    throw error;
  }

  console.log(`[getEntityTimeSeriesData] sourceId: ${sourceId}, rows: ${data?.length || 0}`);
  if (data && data.length > 0) {
    console.log(`[getEntityTimeSeriesData] sample row fields:`, data[0].fields);
  }

  return (data || []).map(row => ({
    entityId: row.entity_id,
    entityField: row.entity_field,
    timestamp: row.timestamp,
    fields: row.fields as Record<string, FieldValue>,
  }));
}

// 시계열 데이터 개수 조회 (최근 50개 제한)
export async function getEntityTimeSeriesCount(sourceId: string): Promise<number> {
  const { data, error } = await supabase
    .from('entity_time_series')
    .select('id')
    .eq('source_id', sourceId)
    .order('timestamp', { ascending: false })
    .limit(50);

  if (error) {
    console.error('시계열 데이터 개수 조회 오류:', error);
    return 0;
  }

  return data?.length || 0;
}

// 특정 필드만 조회 (JSONB에서 추출)
export async function getEntityFieldHistory(
  sourceId: string,
  entityId: string,
  fieldName: string,
  options: {
    startTime?: string;
    endTime?: string;
    limit?: number;
  } = {}
): Promise<Array<{ timestamp: string; value: number; text: string }>> {
  const { startTime, endTime, limit = 1000 } = options;

  let query = supabase
    .from('entity_time_series')
    .select('timestamp, fields')
    .eq('source_id', sourceId)
    .eq('entity_id', entityId)
    .order('timestamp', { ascending: false })
    .limit(limit);

  if (startTime) {
    query = query.gte('timestamp', startTime);
  }
  if (endTime) {
    query = query.lte('timestamp', endTime);
  }

  const { data, error } = await query;

  if (error) {
    console.error('필드 히스토리 조회 오류:', error);
    throw error;
  }

  return (data || [])
    .filter(row => {
      const fields = row.fields as Record<string, FieldValue>;
      return fields && fields[fieldName];
    })
    .map(row => {
      const fields = row.fields as Record<string, FieldValue>;
      return {
        timestamp: row.timestamp,
        value: fields[fieldName].value,
        text: fields[fieldName].text,
      };
    });
}

// 시계열 데이터 삭제 (소스별)
export async function deleteTimeSeriesData(sourceId: string): Promise<void> {
  const { error } = await supabase
    .from('entity_time_series')
    .delete()
    .eq('source_id', sourceId);

  if (error) {
    console.error('시계열 데이터 삭제 오류:', error);
    throw error;
  }
}

// ============================================
// 원본 API 응답 저장
// ============================================

// 원본 API 응답 저장 (첫 수집 시에만 1개 저장)
export async function saveRawApiResponse(
  sourceId: string,
  userId: string,
  request: {
    url: string;
    method: string;
    headers?: Record<string, string>;
    body?: string;
  },
  response: {
    status: number;
    headers?: Record<string, string>;
    body: unknown;
  },
  recordsExtracted: number = 0
): Promise<void> {
  // 이미 표본이 있으면 저장하지 않음
  const { data: existing } = await supabase
    .from('raw_api_responses')
    .select('id')
    .eq('source_id', sourceId)
    .limit(1);

  if (existing && existing.length > 0) {
    console.log(`[SaveRawApiResponse] Already exists, skipping`);
    return;
  }

  console.log(`[SaveRawApiResponse] No existing sample, inserting...`);

  const { error } = await supabase
    .from('raw_api_responses')
    .insert({
      source_id: sourceId,
      user_id: userId,
      request_url: request.url,
      request_method: request.method,
      request_headers: request.headers || {},
      request_body: request.body || null,
      response_status: response.status,
      response_headers: response.headers || {},
      response_body: response.body,
      records_extracted: recordsExtracted,
      fetched_at: new Date().toISOString(),
    });

  if (error) {
    console.error('원본 응답 저장 오류:', error);
  }
}

// 원본 API 응답 조회 (표본 1개)
export async function getRawApiResponse(sourceId: string): Promise<{
  responseBody: unknown;
  fetchedAt: string;
} | null> {
  const { data, error } = await supabase
    .from('raw_api_responses')
    .select('response_body, fetched_at')
    .eq('source_id', sourceId)
    .order('fetched_at', { ascending: true })
    .limit(1);

  if (error) {
    console.error('원본 응답 조회 오류:', error);
    return null;
  }

  if (!data || data.length === 0) {
    console.log('원본 응답 데이터 없음:', sourceId);
    return null;
  }

  return {
    responseBody: data[0].response_body,
    fetchedAt: data[0].fetched_at,
  };
}

// 원본 API 응답 존재 여부 확인
export async function hasRawApiResponse(sourceId: string): Promise<boolean> {
  const { data } = await supabase
    .from('raw_api_responses')
    .select('id')
    .eq('source_id', sourceId)
    .limit(1);

  return !!(data && data.length > 0);
}

// ============================================
// 실시간 구독
// ============================================

// 데이터 소스 변경 구독 (디바운스 적용)
export function subscribeToDataSources(
  userId: string,
  callback: (sources: DataSourceConfig[]) => void
) {
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let isProcessing = false;

  const channel = supabase
    .channel(`data_sources:${userId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'api_data_sources',
        filter: `user_id=eq.${userId}`,
      },
      async (payload) => {
        // INSERT, DELETE 이벤트만 처리 (UPDATE는 로컬에서 처리)
        if (payload.eventType === 'UPDATE') {
          return;
        }

        // 디바운스: 여러 변경이 빠르게 발생하면 마지막 것만 처리
        if (debounceTimer) {
          clearTimeout(debounceTimer);
        }

        debounceTimer = setTimeout(async () => {
          if (isProcessing) return;
          isProcessing = true;

          try {
            const sources = await getDataSources(userId);
            callback(sources);
          } catch (error) {
            console.error('구독 콜백 오류:', error);
          } finally {
            isProcessing = false;
          }
        }, 1000);
      }
    )
    .subscribe();

  return () => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
    }
    supabase.removeChannel(channel);
  };
}

// 시계열 데이터 변경 구독 (JSONB 방식)
export function subscribeToTimeSeriesData(
  sourceId: string,
  callback: (data: EntityTimeSeriesRow) => void
) {
  const channel = supabase
    .channel(`timeseries:${sourceId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'entity_time_series',
        filter: `source_id=eq.${sourceId}`,
      },
      (payload) => {
        const row = payload.new as {
          entity_id: string;
          entity_field: string;
          timestamp: string;
          fields: Record<string, FieldValue>;
        };
        callback({
          entityId: row.entity_id,
          entityField: row.entity_field,
          timestamp: row.timestamp,
          fields: row.fields,
        });
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

// ============================================
// 매핑 검증 API
// ============================================

export interface MappingIssue {
  field: string;
  issue: 'field_removed' | 'type_changed' | 'field_new';
  severity: 'error' | 'warning';
  message: string;
  from?: string;
  to?: string;
  isPrimaryKey?: boolean;
}

export interface MappingValidationResult {
  status: 'valid' | 'warning' | 'error' | 'unchecked';
  issues: MappingIssue[];
  message?: string;
}

// 매핑 검증 실행
export async function validateFieldMapping(sourceId: string): Promise<MappingValidationResult> {
  const { data, error } = await supabase.rpc('validate_field_mapping', {
    p_source_id: sourceId,
  });

  if (error) {
    console.error('매핑 검증 오류:', error);
    return { status: 'unchecked', issues: [] };
  }

  return {
    status: data?.status || 'unchecked',
    issues: data?.issues || [],
  };
}

// 기준 응답 설정 (현재 응답을 기준으로)
export async function setBaseResponse(sourceId: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('set_base_response', {
    p_source_id: sourceId,
  });

  if (error) {
    console.error('기준 응답 설정 오류:', error);
    return null;
  }

  return data;
}

// 매핑 이슈 확인 처리 (현재 스키마를 새 기준으로)
export async function acknowledgeMappingIssues(sourceId: string, userId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('acknowledge_mapping_issues', {
    p_source_id: sourceId,
    p_user_id: userId,
  });

  if (error) {
    console.error('매핑 이슈 확인 오류:', error);
    return false;
  }

  return data;
}

// 매핑 상태 요약 조회
export async function getMappingStatusSummary(userId: string): Promise<Array<{
  sourceId: string;
  sourceName: string;
  mappingStatus: string;
  errorCount: number;
  warningCount: number;
  issues: MappingIssue[];
}>> {
  const { data, error } = await supabase.rpc('get_mapping_status_summary', {
    p_user_id: userId,
  });

  if (error) {
    console.error('매핑 상태 요약 조회 오류:', error);
    return [];
  }

  return (data || []).map((row: {
    source_id: string;
    source_name: string;
    mapping_status: string;
    error_count: number;
    warning_count: number;
    issues: MappingIssue[];
  }) => ({
    sourceId: row.source_id,
    sourceName: row.source_name,
    mappingStatus: row.mapping_status,
    errorCount: row.error_count,
    warningCount: row.warning_count,
    issues: row.issues,
  }));
}

// ============================================
// 필드 설정 (field_configurations) CRUD
// 소스당 1개 row, 선택된 필드만 JSONB로 저장
// ============================================

// 필드 설정 저장 (선택된 필드만 저장)
export async function saveFieldConfigurations(
  sourceId: string,
  userId: string,
  fields: AnalysisField[]
): Promise<number> {
  // 선택된 필드만 필터링
  const selectedFields = fields.filter(f => f.selected);
  console.log(`[saveFieldConfigurations] Total fields: ${fields.length}, Selected fields: ${selectedFields.length}`);
  console.log(`[saveFieldConfigurations] Selected fields details:`, selectedFields.map(f => ({
    key: f.key,
    type: f.type,
    selected: f.selected,
    isPrimaryKey: f.isPrimaryKey,
    mappingType: f.mappingType,
    valueMappingsCount: f.valueMappings?.length || 0,
  })));

  const { data, error } = await supabase.rpc('save_field_configurations', {
    p_source_id: sourceId,
    p_user_id: userId,
    p_fields: fields, // 전체 전달, DB에서 selected만 필터링
  });

  console.log(`[saveFieldConfigurations] RPC response:`, { data, error });

  if (error) {
    console.error('[saveFieldConfigurations] 필드 설정 저장 오류:', error);
    throw error;
  }

  console.log(`[saveFieldConfigurations] Saved ${data} fields successfully`);
  return data || 0;
}

// 시계열 태그 필드 데이터 조회 (timeseries로 태그된 필드만)
export interface TimeSeriesFieldData {
  sourceId: string;
  sourceName: string;
  entityId: string;
  fieldName: string;
  timestamp: string;
  value: number;
  text: string;
}

export async function getTimeSeriesTaggedData(
  sourceId: string,
  options: {
    entityId?: string;
    startTime?: string;
    endTime?: string;
    limit?: number;
  } = {}
): Promise<TimeSeriesFieldData[]> {
  const { entityId, startTime, endTime, limit = 500 } = options;

  // 1. 필드 설정에서 timeseries로 태그된 필드 조회
  const fieldConfigs = await getFieldConfigurations(sourceId);
  const timeseriesFields = fieldConfigs.filter(f => f.mappingType === 'timeseries');

  if (timeseriesFields.length === 0) {
    console.log(`[getTimeSeriesTaggedData] No timeseries fields found for source: ${sourceId}`);
    return [];
  }

  console.log(`[getTimeSeriesTaggedData] Timeseries fields:`, timeseriesFields.map(f => f.key));

  // 2. entity_time_series에서 데이터 조회
  let query = supabase
    .from('entity_time_series')
    .select('source_id, entity_id, timestamp, fields')
    .eq('source_id', sourceId)
    .order('timestamp', { ascending: true })
    .limit(limit);

  if (entityId) {
    query = query.eq('entity_id', entityId);
  }
  if (startTime) {
    query = query.gte('timestamp', startTime);
  }
  if (endTime) {
    query = query.lte('timestamp', endTime);
  }

  const { data, error } = await query;

  if (error) {
    console.error('시계열 태그 데이터 조회 오류:', error);
    throw error;
  }

  // 3. timeseries 필드만 추출하여 반환
  const result: TimeSeriesFieldData[] = [];
  const timeseriesFieldNames = new Set(timeseriesFields.map(f => f.key));

  for (const row of data || []) {
    const fields = row.fields as Record<string, FieldValue>;
    for (const [fieldName, fieldValue] of Object.entries(fields)) {
      if (timeseriesFieldNames.has(fieldName)) {
        result.push({
          sourceId: row.source_id,
          sourceName: '', // 나중에 채움
          entityId: row.entity_id,
          fieldName,
          timestamp: row.timestamp,
          value: fieldValue.value,
          text: fieldValue.text,
        });
      }
    }
  }

  console.log(`[getTimeSeriesTaggedData] Found ${result.length} timeseries data points`);
  return result;
}

// 모든 소스에서 시계열 태그 필드 데이터 조회
export async function getAllTimeSeriesTaggedData(
  userId: string,
  options: {
    startTime?: string;
    endTime?: string;
    limit?: number;
  } = {}
): Promise<{
  sourceId: string;
  sourceName: string;
  fieldName: string;
  data: Array<{
    entityId: string;
    timestamp: string;
    value: number;
    text: string;
  }>;
}[]> {
  // 1. 사용자의 모든 데이터 소스 조회
  const sources = await getDataSources(userId);
  const connectedSources = sources.filter(s => s.status === 'connected');

  const result: {
    sourceId: string;
    sourceName: string;
    fieldName: string;
    data: Array<{
      entityId: string;
      timestamp: string;
      value: number;
      text: string;
    }>;
  }[] = [];

  // 2. 각 소스별로 timeseries 필드 데이터 조회
  for (const source of connectedSources) {
    const fieldConfigs = await getFieldConfigurations(source.id);
    const timeseriesFields = fieldConfigs.filter(f => f.mappingType === 'timeseries');

    if (timeseriesFields.length === 0) continue;

    const tsData = await getTimeSeriesTaggedData(source.id, options);

    // 필드별로 그룹핑
    const fieldDataMap = new Map<string, Array<{
      entityId: string;
      timestamp: string;
      value: number;
      text: string;
    }>>();

    for (const item of tsData) {
      if (!fieldDataMap.has(item.fieldName)) {
        fieldDataMap.set(item.fieldName, []);
      }
      fieldDataMap.get(item.fieldName)!.push({
        entityId: item.entityId,
        timestamp: item.timestamp,
        value: item.value,
        text: item.text,
      });
    }

    for (const [fieldName, data] of fieldDataMap) {
      result.push({
        sourceId: source.id,
        sourceName: source.name,
        fieldName,
        data,
      });
    }
  }

  return result;
}

// 필드 설정 조회 (선택된 필드만 반환)
export async function getFieldConfigurations(sourceId: string): Promise<AnalysisField[]> {
  console.log(`[getFieldConfigurations] Fetching for source: ${sourceId}`);
  
  const { data, error } = await supabase.rpc('get_field_configurations', {
    p_source_id: sourceId,
  });

  console.log(`[getFieldConfigurations] RPC response:`, { data, error });

  if (error) {
    console.error('[getFieldConfigurations] 필드 설정 조회 오류:', error);
    return [];
  }

  if (!data || !Array.isArray(data)) {
    console.log('[getFieldConfigurations] No data or not array, returning empty');
    return [];
  }
  
  console.log(`[getFieldConfigurations] Raw data from DB:`, JSON.stringify(data, null, 2));

  return data.map((f: {
    key: string;
    type: string;
    isPrimaryKey?: boolean;
    mappingType?: string;
    valueMappings?: Array<{ from: string; to: number; auto?: boolean }>;
    statusColors?: Record<string, string>;
    autoMapping?: {
      enabled: boolean;
      strategy: string;
      startValue?: number;
      maxMappings?: number;
    };
    foreignKey?: {
      targetSourceId: string;
      targetSourceName?: string;
      targetField: string;
    };
    sampleValue?: unknown;
  }) => ({
    key: f.key,
    type: (f.type || 'string') as AnalysisField['type'],
    selected: true, // DB에는 선택된 것만 저장되므로 항상 true
    isPrimaryKey: f.isPrimaryKey || false,
    mappingType: (f.mappingType || 'none') as AnalysisField['mappingType'],
    valueMappings: f.valueMappings || [],
    statusColors: f.statusColors || {},
    autoMapping: f.autoMapping ? {
      ...f.autoMapping,
      strategy: f.autoMapping.strategy as 'sequential' | 'hash',
    } : undefined,
    foreignKey: f.foreignKey,
    sampleValue: f.sampleValue,
  }));
}

// ============================================
// LLM 컨텍스트 생성
// ============================================

export interface DataSourceContextItem {
  id: string;
  name: string;
  url: string;
  method: string;
  status: 'connected' | 'disconnected' | 'error';
  lastSync: string | null;
  dataCount: number;
  fetchInterval: number;
  dataPath: string;
  fields: Array<{
    key: string;
    type: string;
    mappingType: string;
    isPrimaryKey: boolean;
    sampleValue: unknown;
    foreignKey?: {
      targetSourceId: string;
      targetSourceName?: string;
      targetField: string;
    };
  }>;
  sampleData: unknown[] | null;
  relationships: Array<{
    field: string;
    targetSource: string;
    targetField: string;
  }>;
}

export interface DataSourceContext {
  totalSources: number;
  connectedSources: number;
  sources: DataSourceContextItem[];
  generatedAt: string;
}

/**
 * LLM에게 전달할 데이터 소스 컨텍스트 생성
 * - 연결된 API 목록, 필드 구조, 샘플 데이터, 관계 정보 포함
 */
export async function getDataSourceContext(userId: string): Promise<DataSourceContext> {
  const t0 = performance.now();
  console.log('[getDataSourceContext] START');

  // 1. 모든 데이터 소스 조회
  const sources = await getDataSources(userId);

  // 2. 각 소스별 상세 정보 수집 (병렬 처리)
  const contextItems = await Promise.all(
    sources.map(async (source): Promise<DataSourceContextItem> => {
      // 필드 설정 조회
      const fields = await getFieldConfigurations(source.id);

      // 데이터 개수 조회
      let dataCount = 0;
      try {
        dataCount = await getEntityTimeSeriesCount(source.id);
      } catch {
        console.warn(`[getDataSourceContext] Failed to get count for ${source.id}`);
      }

      // 샘플 데이터 조회 (원본 API 응답에서)
      let sampleData: unknown[] | null = null;
      try {
        const rawResponse = await getRawApiResponse(source.id);
        if (rawResponse?.responseBody) {
          // dataPath를 따라 데이터 추출
          let data = rawResponse.responseBody;
          if (source.dataPath) {
            const paths = source.dataPath.split('.');
            for (const path of paths) {
              if (data && typeof data === 'object' && path in (data as Record<string, unknown>)) {
                data = (data as Record<string, unknown>)[path] as Record<string, unknown>;
              }
            }
          }
          // 배열이면 처음 2개만
          if (Array.isArray(data)) {
            sampleData = data.slice(0, 2);
          } else if (data) {
            sampleData = [data];
          }
        }
      } catch {
        console.warn(`[getDataSourceContext] Failed to get sample for ${source.id}`);
      }

      // 관계(Foreign Key) 정보 추출
      const relationships = fields
        .filter(f => f.foreignKey)
        .map(f => ({
          field: f.key,
          targetSource: f.foreignKey!.targetSourceName || f.foreignKey!.targetSourceId,
          targetField: f.foreignKey!.targetField,
        }));

      return {
        id: source.id,
        name: source.name,
        url: source.url,
        method: source.method,
        status: source.status as 'connected' | 'disconnected' | 'error',
        lastSync: source.lastSync || null,
        dataCount,
        fetchInterval: source.interval,
        dataPath: source.dataPath,
        fields: fields.map(f => ({
          key: f.key,
          type: f.type,
          mappingType: f.mappingType || 'none',
          isPrimaryKey: f.isPrimaryKey || false,
          sampleValue: f.sampleValue,
          foreignKey: f.foreignKey,
        })),
        sampleData,
        relationships,
      };
    })
  );

  const context: DataSourceContext = {
    totalSources: sources.length,
    connectedSources: sources.filter(s => s.status === 'connected').length,
    sources: contextItems,
    generatedAt: new Date().toISOString(),
  };

  console.log(`[getDataSourceContext] DONE in ${(performance.now() - t0).toFixed(0)}ms`);
  return context;
}

/**
 * LLM System Prompt용 마크다운 포맷 생성
 */
export function formatContextForLLM(context: DataSourceContext): string {
  if (context.totalSources === 0) {
    return `## 연결된 데이터 소스
현재 연결된 데이터 소스가 없습니다. 사용자에게 [API 연결] 메뉴에서 데이터 소스를 추가하도록 안내하세요.`;
  }

  let markdown = `## 연결된 데이터 소스 (${context.connectedSources}/${context.totalSources}개 활성)\n\n`;

  for (const source of context.sources) {
    const statusEmoji = source.status === 'connected' ? '🟢' : source.status === 'error' ? '🔴' : '⚪';

    markdown += `### ${statusEmoji} ${source.name}\n`;
    markdown += `- **ID**: \`${source.id}\`\n`;
    markdown += `- **URL**: \`${source.method} ${source.url}\`\n`;
    markdown += `- **상태**: ${source.status === 'connected' ? '연결됨' : source.status === 'error' ? '오류' : '비활성'}\n`;

    if (source.lastSync) {
      markdown += `- **마지막 동기화**: ${new Date(source.lastSync).toLocaleString('ko-KR')}\n`;
    }

    markdown += `- **수집 간격**: ${source.fetchInterval}초\n`;
    markdown += `- **수집된 데이터**: ${source.dataCount.toLocaleString()}건\n`;

    if (source.dataPath) {
      markdown += `- **데이터 경로**: \`${source.dataPath}\`\n`;
    }

    // 필드 구조
    if (source.fields.length > 0) {
      markdown += `\n**필드 구조:**\n`;
      markdown += `| 필드명 | 타입 | 매핑 | PK | 샘플값 |\n`;
      markdown += `|--------|------|------|----|---------|\n`;

      for (const field of source.fields) {
        const pk = field.isPrimaryKey ? '✓' : '';
        const sample = field.sampleValue !== undefined
          ? String(field.sampleValue).substring(0, 20)
          : '-';
        markdown += `| ${field.key} | ${field.type} | ${field.mappingType} | ${pk} | ${sample} |\n`;
      }
    }

    // 관계 정보
    if (source.relationships.length > 0) {
      markdown += `\n**관계 (Foreign Keys):**\n`;
      for (const rel of source.relationships) {
        markdown += `- \`${rel.field}\` → \`${rel.targetSource}.${rel.targetField}\`\n`;
      }
    }

    // 샘플 데이터
    if (source.sampleData && source.sampleData.length > 0) {
      markdown += `\n**샘플 데이터:**\n`;
      markdown += '```json\n';
      markdown += JSON.stringify(source.sampleData, null, 2);
      markdown += '\n```\n';
    }

    markdown += '\n---\n\n';
  }

  return markdown;
}
