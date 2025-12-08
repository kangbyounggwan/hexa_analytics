import { useState, useEffect, useRef, useCallback } from 'react';
import { Plus, Trash2, RefreshCw, Play, Pause, CheckCircle, XCircle, AlertCircle, Settings, Clock, Database, Filter, LogIn, Cloud } from 'lucide-react';
import type { TimeSeriesData, DataSourceConfig, ValueMapping } from '../types';
import DataSourceConfigForm from '../components/DataSourceConfigForm';
import RawDataViewer from '../components/RawDataViewer';
import FieldSelectorModal from '../components/FieldSelectorModal';
import AssistantSidebar from '../components/AssistantSidebar';
import { useAuth } from '../App';
import {
  getDataSources,
  createDataSource,
  updateDataSource as updateDataSourceDB,
  deleteDataSource,
  saveEntityTimeSeriesData,
  getEntityTimeSeriesCount,
  subscribeToDataSources,
  saveRawApiResponse,
  getFieldConfigurations,
} from '../services/dataSourceService';

export default function ConnectPage() {
  const { user, showLoginModal } = useAuth();
  const [dataSources, setDataSources] = useState<DataSourceConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingData, setEditingData] = useState<Partial<DataSourceConfig> | undefined>(undefined);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string; data?: unknown; rawData?: unknown } | null>(null);
  const [testing, setTesting] = useState(false);
  const intervalsRef = useRef<Map<string, ReturnType<typeof setInterval>>>(new Map());
  const dataSourcesRef = useRef<DataSourceConfig[]>([]);
  const [dataCountMap, setDataCountMap] = useState<Record<string, number>>({});
  const [viewingDataId, setViewingDataId] = useState<string | null>(null);
  const [fieldSelectorId, setFieldSelectorId] = useState<string | null>(null);
  const [isFormDirty, setIsFormDirty] = useState(false);

  // DB에서 데이터 소스 로드
  const loadDataSources = useCallback(async () => {
    if (!user) return;

    try {
      setLoading(true);

      const sources = await getDataSources(user.id);

      // 카드 목록 표시
      setDataSources(sources);
      setLoading(false);

      // 백그라운드에서 데이터 개수 조회 (병렬)
      const counts: Record<string, number> = {};
      await Promise.all(
        sources.map(async (source) => {
          try {
            const count = await getEntityTimeSeriesCount(source.id);
            counts[source.id] = count;
          } catch (err) {
            console.error(`데이터 개수 조회 실패 (${source.id}):`, err);
            counts[source.id] = 0;
          }
        })
      );
      setDataCountMap(counts);
    } catch (error) {
      console.error('데이터 소스 로드 실패:', error);
      setLoading(false);
    }
  }, [user]);

  // 로그인 안 된 경우 모달 표시
  useEffect(() => {
    if (!user) {
      showLoginModal();
    }
  }, [user, showLoginModal]);

  // 초기 로드 및 실시간 구독
  useEffect(() => {
    if (!user) {
      setDataSources([]);
      setLoading(false);
      return;
    }

    loadDataSources();

    const unsubscribe = subscribeToDataSources(user.id, (sources) => {
      setDataSources(prev => {
        return sources.map(source => {
          const existing = prev.find(p => p.id === source.id);
          return existing ? { ...source, data: existing.data, rawData: existing.rawData } : source;
        });
      });
    });

    return () => unsubscribe();
  }, [user, loadDataSources]);

  // dataSourcesRef를 항상 최신 상태로 유지
  useEffect(() => {
    dataSourcesRef.current = dataSources;
  }, [dataSources]);

  // 활성화된 데이터 소스에 대해 주기적 fetch 설정
  // isActive 상태와 연결 상태 변경만 추적
  const activeSourcesKey = dataSources
    .filter(s => s.isActive && s.status !== 'error')
    .map(s => `${s.id}:${s.interval || 60}`)
    .sort()
    .join(',');

  useEffect(() => {
    if (!user) return;

    const currentSources = dataSourcesRef.current;

    // 현재 활성화되고 에러가 아닌 소스 ID 목록
    const activeSourceIds = new Set(
      currentSources.filter(s => s.isActive && s.status !== 'error').map(s => s.id)
    );

    // 비활성화되거나 에러인 소스의 인터벌 정리
    intervalsRef.current.forEach((intervalId, sourceId) => {
      if (!activeSourceIds.has(sourceId)) {
        clearInterval(intervalId);
        intervalsRef.current.delete(sourceId);
      }
    });

    // 활성화되고 연결된 소스에 대해 인터벌 설정
    currentSources.forEach((config) => {
      // isActive이고 에러 상태가 아닌 경우만 백그라운드 수집
      if (config.isActive && config.status !== 'error' && !intervalsRef.current.has(config.id)) {
        // 첫 fetch 실행
        fetchData(config.id);

        // 주기적 fetch 설정
        const intervalId = setInterval(() => {
          fetchData(config.id);
        }, (config.interval || 60) * 1000);

        intervalsRef.current.set(config.id, intervalId);
      }
    });

    // cleanup에서 인터벌 정리하지 않음 (activeSourcesKey 변경 시에만 정리)
  }, [activeSourcesKey, user]);

  // 컴포넌트 언마운트 시에만 인터벌 정리
  useEffect(() => {
    return () => {
      intervalsRef.current.forEach((intervalId) => clearInterval(intervalId));
      intervalsRef.current.clear();
    };
  }, []);

  const updateLocalSource = (id: string, updates: Partial<DataSourceConfig>) => {
    setDataSources(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s));
  };

  const buildHeaders = (config: Omit<DataSourceConfig, 'id'>, includeContentType = true): HeadersInit => {
    const headers: Record<string, string> = { ...config.headers };

    if (includeContentType) {
      headers['Content-Type'] = 'application/json';
    }

    switch (config.authType) {
      case 'bearer':
        headers['Authorization'] = `Bearer ${config.authValue}`;
        break;
      case 'apiKey':
        headers['X-API-Key'] = config.authValue;
        break;
      case 'basic':
        headers['Authorization'] = `Basic ${btoa(config.authValue)}`;
        break;
    }

    return headers;
  };

  const applyValueMapping = (value: unknown, mappings: ValueMapping[]): number => {
    if (typeof value === 'number') return value;
    if (typeof value === 'string' && !isNaN(Number(value))) return Number(value);

    if (typeof value === 'string' && mappings.length > 0) {
      const mapping = mappings.find(m => m.from.toLowerCase() === value.toLowerCase());
      if (mapping) return mapping.to;
    }

    return 0;
  };

  // dataPath를 따라 데이터 배열 추출
  const extractDataArray = (response: unknown, dataPath: string): unknown[] => {
    let data = response;

    if (dataPath) {
      const paths = dataPath.split('.');
      for (const path of paths) {
        if (data && typeof data === 'object' && path in data) {
          data = (data as Record<string, unknown>)[path];
        }
      }
    }

    if (!Array.isArray(data)) {
      data = [data];
    }

    return data as unknown[];
  };

  // 필드 값 추출 (중첩 경로 지원)
  const getFieldValue = (item: Record<string, unknown>, fieldPath: string): unknown => {
    const paths = fieldPath.split('.');
    let value: unknown = item;

    for (const path of paths) {
      if (value && typeof value === 'object' && path in value) {
        value = (value as Record<string, unknown>)[path];
      } else {
        return undefined;
      }
    }

    return value;
  };

  // 엔티티 기반 시계열 데이터 추출 결과 타입
  interface EntityExtractResult {
    entityField: string | null;  // 프라이머리 키 필드명
    data: Array<{
      entityId: string;
      timestamp: string;
      fieldName: string;
      fieldType: string;
      value: number;
      valueText: string;
    }>;
  }

  // analysisFields 설정에 따라 엔티티 기반 시계열 데이터 추출
  const extractEntityData = (
    response: unknown,
    config: DataSourceConfig,
    useCurrentTime: boolean
  ): EntityExtractResult => {
    const result: EntityExtractResult = { entityField: null, data: [] };
    const dataArray = extractDataArray(response, config.dataPath);
    const currentTime = new Date().toISOString();

    // 분석 필드가 없으면 빈 결과 반환
    if (!config.analysisFields || config.analysisFields.length === 0) {
      return result;
    }

    // 선택된 분석 필드들 처리
    const selectedFields = config.analysisFields.filter(f => f.selected);

    // 프라이머리 키 필드 찾기
    const primaryKeyField = selectedFields.find(f => f.isPrimaryKey);
    result.entityField = primaryKeyField?.key || null;

    dataArray.forEach((item, index) => {
      const record = item as Record<string, unknown>;

      // 타임스탬프 결정 (1분 단위로 반올림하여 중복 방지)
      let timestamp: string;
      if (useCurrentTime) {
        const time = new Date(currentTime);
        time.setSeconds(0, index); // 초=0, 밀리초=index (레코드 구분용)
        timestamp = time.toISOString();
      } else {
        const rawTs = String(getFieldValue(record, config.timestampField) || currentTime);
        const time = new Date(rawTs);
        time.setMilliseconds(index); // 레코드 구분용
        timestamp = time.toISOString();
      }

      // 프라이머리 키 값 (엔티티 ID)
      const pkValue = primaryKeyField ? getFieldValue(record, primaryKeyField.key) : null;
      const entityId = (pkValue !== null && pkValue !== undefined && pkValue !== '')
        ? String(pkValue)
        : `entity_${index}`;

      // 각 필드별로 데이터 변환
      selectedFields.forEach(field => {
        // 프라이머리 키는 엔티티 ID로만 사용
        if (field.isPrimaryKey) return;

        const rawValue = getFieldValue(record, field.key);
        
        // label 타입은 항상 저장 (null이어도 저장)
        // 다른 타입은 undefined면 건너뜀
        if (rawValue === undefined && field.mappingType !== 'label') return;
        if (rawValue === null && field.mappingType !== 'label' && field.mappingType !== 'event') return;

        let numericValue: number;
        const fieldType = field.mappingType || 'number';

        switch (field.mappingType) {
          case 'timeseries':
            numericValue = typeof rawValue === 'number' ? rawValue : Number(rawValue) || 0;
            break;

          case 'text_to_number':
            numericValue = applyValueMapping(rawValue, field.valueMappings || []);
            break;

          case 'status':
            if (field.statusColors) {
              const statusKeys = Object.keys(field.statusColors);
              const statusIndex = statusKeys.indexOf(String(rawValue));
              numericValue = statusIndex >= 0 ? statusIndex : statusKeys.length;
            } else {
              numericValue = 0;
            }
            break;

          case 'event':
            // event는 존재 여부(1) 또는 null일 때 0
            numericValue = rawValue !== null && rawValue !== undefined ? 1 : 0;
            break;

          case 'label':
            // label은 텍스트 저장이 목적, 숫자값은 0 (있으면 1, 없으면 0)
            numericValue = rawValue !== null && rawValue !== undefined ? 1 : 0;
            break;

          default:
            if (typeof rawValue === 'number') {
              numericValue = rawValue;
            } else {
              return;
            }
        }

        result.data.push({
          entityId,
          timestamp,
          fieldName: field.key,
          fieldType,
          value: numericValue,
          valueText: rawValue === null ? 'null' : rawValue === undefined ? '' : String(rawValue),
        });
      });
    });

    return result;
  };

  // 중첩 경로를 객체로 변환하는 헬퍼 함수
  const setNestedValue = (obj: Record<string, unknown>, path: string, value: unknown): void => {
    const keys = path.split('.');
    let current = obj;

    for (let i = 0; i < keys.length - 1; i++) {
      const key = keys[i];
      if (!(key in current) || typeof current[key] !== 'object' || current[key] === null) {
        current[key] = {};
      }
      current = current[key] as Record<string, unknown>;
    }

    current[keys[keys.length - 1]] = value;
  };

  // 테스트용 데이터 추출 (선택된 필드 표시)
  const extractPreviewData = (response: unknown, config: Omit<DataSourceConfig, 'id'>): Record<string, unknown>[] => {
    const dataArray = extractDataArray(response, config.dataPath);
    const currentTime = new Date().toISOString();

    // 선택된 필드 목록 (analysisFields에서 selected가 true인 것들)
    const selectedFields = (config.analysisFields || []).filter(f => f.selected);

    return dataArray.slice(0, 5).map((item, index) => {
      const record = item as Record<string, unknown>;
      const result: Record<string, unknown> = {};

      // 타임스탬프
      if (config.useCurrentTime) {
        const time = new Date(currentTime);
        time.setMilliseconds(time.getMilliseconds() + index);
        result.timestamp = time.toISOString();
      } else if (config.timestampField) {
        result.timestamp = getFieldValue(record, config.timestampField);
      }

      // 선택된 필드들 추출
      if (selectedFields.length > 0) {
        for (const field of selectedFields) {
          const value = getFieldValue(record, field.key);
          // 중첩 경로를 객체로 변환 (예: "position.x" -> { position: { x: value } })
          setNestedValue(result, field.key, value);
        }
      } else {
        // 선택된 필드가 없으면 원본 레코드 반환
        return { timestamp: result.timestamp, ...record };
      }

      return result;
    });
  };

  // 레거시 extractData (테스트용)
  const extractData = (response: unknown, config: Omit<DataSourceConfig, 'id'>, useCurrentTime = false): TimeSeriesData[] => {
    const dataArray = extractDataArray(response, config.dataPath);
    const currentTime = new Date().toISOString();

    return dataArray.map((item, index) => {
      const record = item as Record<string, unknown>;
      let timestamp: string;
      if (useCurrentTime) {
        const time = new Date(currentTime);
        time.setMilliseconds(time.getMilliseconds() + index);
        timestamp = time.toISOString();
      } else {
        timestamp = String(getFieldValue(record, config.timestampField) || currentTime);
      }

      const rawValue = getFieldValue(record, config.valueField);
      const value = applyValueMapping(rawValue, config.valueMappings || []);

      return {
        timestamp,
        value,
        rawValue,
        label: (record.label || record.name || record.id) as string | undefined,
      };
    });
  };

  const fetchData = async (sourceId: string) => {
    if (!user) return;

    const source = dataSourcesRef.current.find((s) => s.id === sourceId);
    if (!source) return;

    try {
      const headers = buildHeaders(source, source.method === 'POST');
      const options: RequestInit = {
        method: source.method,
        headers,
      };

      if (source.method === 'POST' && source.body) {
        options.body = source.body;
      }

      const response = await fetch(source.url, options);

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const json = await response.json();
      const fetchTimestamp = new Date().toISOString();

      // ========================================
      // 1. 필드 설정 로드 (field_configurations 테이블에서)
      // ========================================
      let analysisFieldsFromDB = await getFieldConfigurations(source.id);
      
      // DB에 설정이 없으면 기존 source.analysisFields 사용 (마이그레이션 전)
      if (analysisFieldsFromDB.length === 0 && source.analysisFields && source.analysisFields.length > 0) {
        analysisFieldsFromDB = source.analysisFields;
      }

      // ========================================
      // 2. 자동 매핑 처리 (먼저 실행하여 매핑 업데이트)
      // ========================================
      let updatedAnalysisFields = analysisFieldsFromDB;
      const rawDataArray = extractDataArray(json, source.dataPath);

      if (analysisFieldsFromDB && analysisFieldsFromDB.length > 0) {
        updatedAnalysisFields = analysisFieldsFromDB.map(field => {
          if (!field.autoMapping?.enabled) return field;

          if (field.mappingType === 'text_to_number') {
            const existingMappings = field.valueMappings || [];
            const maxMappings = field.autoMapping.maxMappings || 100;

            if (existingMappings.length >= maxMappings) return field;

            const newMappings = [...existingMappings];
            let addedNew = false;

            (rawDataArray as Record<string, unknown>[]).forEach(item => {
              const rawValue = getFieldValue(item as Record<string, unknown>, field.key);
              if (rawValue === undefined || rawValue === null) return;

              const strValue = String(rawValue);
              const alreadyMapped = newMappings.some(m => m.from === strValue);

              if (!alreadyMapped && newMappings.length < maxMappings) {
                const nextNumber = (field.autoMapping?.startValue || 0) + newMappings.length;
                newMappings.push({ from: strValue, to: nextNumber, auto: true });
                addedNew = true;
              }
            });

            if (addedNew) {
              return { ...field, valueMappings: newMappings };
            }
          }

          if (field.mappingType === 'status') {
            const existingColors = field.statusColors || {};
            const defaultColors = ['#6b7280', '#10b981', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899'];

            const newColors = { ...existingColors };
            let addedNew = false;
            let colorIndex = Object.keys(existingColors).length;

            (rawDataArray as Record<string, unknown>[]).forEach(item => {
              const rawValue = getFieldValue(item as Record<string, unknown>, field.key);
              if (rawValue === undefined || rawValue === null) return;

              const strValue = String(rawValue);
              if (!(strValue in newColors)) {
                newColors[strValue] = defaultColors[colorIndex % defaultColors.length];
                colorIndex++;
                addedNew = true;
              }
            });

            if (addedNew) {
              return { ...field, statusColors: newColors };
            }
          }

          return field;
        });

      }

      // ========================================
      // 2. 분석 필드별 시계열 데이터 추출 및 저장
      // ========================================
      const sourceWithUpdatedFields: DataSourceConfig = {
        ...source,
        analysisFields: updatedAnalysisFields,
      };

      // 엔티티 기반 데이터 추출
      const entityResult = extractEntityData(json, sourceWithUpdatedFields, source.useCurrentTime);

      // 엔티티 기반으로 DB에 저장 (비동기 - 완료 대기 안함)
      if (entityResult.data.length > 0) {
        saveEntityTimeSeriesData(
          sourceId,
          user.id,
          entityResult.entityField || '_index',
          entityResult.data.map(item => ({
            entityId: item.entityId,
            timestamp: item.timestamp,
            fieldName: item.fieldName,
            fieldType: item.fieldType,
            value: item.value,
            valueText: item.valueText,
          }))
        ).catch(err => console.error('[FetchData] Save entity time series error:', err));
      }

      // 첫 수집 시에만 원본 응답을 DB에 저장 (비동기 - 완료 대기 안함)
      saveRawApiResponse(
        sourceId,
        user.id,
        {
          url: source.url,
          method: source.method,
          headers: source.headers,
          body: source.body,
        },
        {
          status: 200,
          body: json,
        },
        entityResult.data.length
      ).catch(err => console.error('[FetchData] Save raw API response error:', err));

      // 로컬 상태 업데이트 (즉시 반영) - analysisFields는 field_configurations 테이블에서 관리
      updateLocalSource(sourceId, {
        status: 'connected',
        lastSync: fetchTimestamp,
        lastError: undefined,
      });

      // DB 업데이트 (비동기 - 완료 대기 안함) - analysisFields 제외
      updateDataSourceDB(sourceId, {
        status: 'connected',
        lastSync: fetchTimestamp,
        lastError: undefined,
      }).catch(() => {});
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : '알 수 없는 오류';

      // 오류 발생 시 백그라운드 수집 즉시 중지
      if (intervalsRef.current.has(sourceId)) {
        clearInterval(intervalsRef.current.get(sourceId));
        intervalsRef.current.delete(sourceId);
      }

      await updateDataSourceDB(sourceId, {
        status: 'error',
        lastError: errorMessage,
      }).catch(() => {});

      updateLocalSource(sourceId, {
        status: 'error',
        lastError: errorMessage,
      });
    }
  };

  const handleTest = async (config: Omit<DataSourceConfig, 'id'>) => {
    setTesting(true);
    setTestResult(null);

    try {
      const headers = buildHeaders(config, config.method === 'POST');

      const options: RequestInit = {
        method: config.method,
        headers,
      };

      if (config.method === 'POST' && config.body) {
        options.body = config.body;
      }

      const response = await fetch(config.url, options);
      const json = await response.json();

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      // API가 success: false를 반환하는 경우 처리
      if (json.success === false) {
        throw new Error(json.message || json.error || 'API 오류');
      }

      // 편집 중인 경우 DB에서 최신 필드 설정 가져오기
      let configWithFields = config;
      if (editingId) {
        try {
          const savedFields = await getFieldConfigurations(editingId);
          if (savedFields && savedFields.length > 0) {
            configWithFields = {
              ...config,
              analysisFields: savedFields,
            };
          }
        } catch {
          // 필드 설정 로드 실패 시 무시
        }
      }

      // 선택된 필드 기반 미리보기 데이터
      const previewData = extractPreviewData(json, configWithFields);
      const dataArray = extractDataArray(json, configWithFields.dataPath);
      const selectedFieldCount = (configWithFields.analysisFields || []).filter(f => f.selected).length;

      // 편집 중인 경우 표본 데이터 업데이트 (verbose: true로 비교 로그 출력)
      let schemaWarningCount = 0;
      if (editingId && user) {
        try {
          schemaWarningCount = await saveRawApiResponse(
            editingId,
            user.id,
            {
              url: config.url,
              method: config.method,
              headers: config.headers,
              body: config.body,
            },
            {
              status: response.status,
              body: json,
            },
            dataArray.length,
            { verbose: true }
          );
          // 로컬 상태 업데이트
          updateLocalSource(editingId, { schemaWarningCount });
        } catch {
          // 무시
        }
      }

      setTestResult({
        success: true,
        message: `성공! ${dataArray.length}개의 레코드, ${selectedFieldCount}개의 선택된 필드`,
        data: previewData,
        rawData: json,
      });
    } catch (error) {
      setTestResult({
        success: false,
        message: error instanceof Error ? error.message : '연결 실패',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async (config: Omit<DataSourceConfig, 'id'>) => {
    if (!user) return;

    try {
      if (editingId) {
        const updated = await updateDataSourceDB(editingId, config);
        updateLocalSource(editingId, updated);
      } else {
        const created = await createDataSource(user.id, config);
        setDataSources(prev => [created, ...prev]);
      }
      resetForm();
    } catch (error) {
      console.error('데이터 소스 저장 실패:', error);
      alert('저장에 실패했습니다. 다시 시도해주세요.');
    }
  };

  const resetForm = () => {
    setShowForm(false);
    setEditingId(null);
    setEditingData(undefined);
    setTestResult(null);
    setIsFormDirty(false);
  };

  const handleCloseModal = () => {
    if (isFormDirty) {
      if (window.confirm('정말 설정을 취소하시겠습니까?\n작성 중인 내용은 저장되지 않습니다.')) {
        resetForm();
      }
    } else {
      resetForm();
    }
  };

  const handleEdit = (source: DataSourceConfig) => {
    setEditingId(source.id);
    setEditingData(source);
    setShowForm(true);
  };

  const handleDelete = async (id: string) => {
    if (!confirm('정말 삭제하시겠습니까?')) return;

    try {
      if (intervalsRef.current.has(id)) {
        clearInterval(intervalsRef.current.get(id));
        intervalsRef.current.delete(id);
      }

      await deleteDataSource(id);
      setDataSources(prev => prev.filter(s => s.id !== id));
    } catch (error) {
      console.error('삭제 실패:', error);
      alert('삭제에 실패했습니다.');
    }
  };

  const toggleActive = async (id: string, currentActive: boolean) => {
    try {
      await updateDataSourceDB(id, { isActive: !currentActive });
      updateLocalSource(id, { isActive: !currentActive });

      if (!currentActive) {
        fetchData(id);
      }
    } catch (error) {
      console.error('상태 변경 실패:', error);
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'connected':
        return <CheckCircle className="status-icon connected" size={20} />;
      case 'error':
        return <XCircle className="status-icon error" size={20} />;
      case 'fetching':
        return <RefreshCw className="status-icon fetching spinning" size={20} />;
      default:
        return <AlertCircle className="status-icon disconnected" size={20} />;
    }
  };

  const getStatusText = (status: string) => {
    switch (status) {
      case 'connected':
        return '연결됨';
      case 'error':
        return '오류';
      case 'fetching':
        return '가져오는 중...';
      default:
        return '비활성';
    }
  };

  if (!user) {
    return (
      <div className="page">
        <div className="login-required-state">
          <LogIn size={64} strokeWidth={1.5} />
          <h2>로그인이 필요합니다</h2>
          <p>API 연결 설정을 사용하려면 먼저 로그인해 주세요.<br/>데이터 소스 설정과 수집된 데이터가 계정에 안전하게 저장됩니다.</p>
          <button className="btn btn-primary btn-lg" onClick={showLoginModal}>
            <LogIn size={20} />
            로그인하기
          </button>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="page">
        <div className="loading-state">
          <RefreshCw size={48} className="spinning" />
          <p>데이터 소스를 불러오는 중...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>API 연결 설정</h1>
          <p>외부 데이터 소스를 연결하여 실시간 데이터를 수집하세요</p>
        </div>
        <button className="btn btn-primary" onClick={() => {
          setEditingId(null);
          setEditingData(undefined);
          setShowForm(true);
        }}>
          <Plus size={20} />
          <span>새 데이터 소스</span>
        </button>
      </header>

      {showForm && (
        <div className="modal-overlay" onClick={handleCloseModal}>
          <div className="modal modal-lg" onClick={(e) => e.stopPropagation()}>
            <h2>{editingId ? '데이터 소스 수정' : '새 데이터 소스 추가'}</h2>
            <DataSourceConfigForm
              initialData={editingData}
              onSubmit={handleSubmit}
              onCancel={handleCloseModal}
              onTest={handleTest}
              isTesting={testing}
              testResult={testResult}
              onDirtyChange={setIsFormDirty}
            />
          </div>
        </div>
      )}

      <div className="source-list">
        {dataSources.length === 0 ? (
          <div className="empty-state">
            <AlertCircle size={48} strokeWidth={1.5} />
            <h3>연결된 데이터 소스가 없습니다</h3>
            <p>새로운 소스를 추가하여 데이터 수집을 시작해보세요</p>
          </div>
        ) : (
          <div className="card-grid">
            {dataSources.map((source) => (
              <div key={source.id} className="source-card">
                <div className="source-header">
                  <div className="source-status-badge">
                    {getStatusIcon(source.status)}
                    <span className={`status-text ${source.status}`}>{getStatusText(source.status)}</span>
                  </div>
                  <div className="source-actions-top">
                    <button
                      className="btn-icon danger"
                      onClick={() => handleDelete(source.id)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>

                <h3 className="source-title">{source.name}</h3>
                <div className="source-url-box">
                  <span className="method-badge">{source.method}</span>
                  <span className="url-text">{source.url}</span>
                </div>

                <div className="source-meta-grid">
                  {source.isActive && (
                    <>
                      <div className="meta-item highlight">
                        <Cloud size={14} />
                        <span>백그라운드 수집</span>
                      </div>
                      <div className="meta-item">
                        <Clock size={14} />
                        <span>{source.interval || 60}초 간격</span>
                      </div>
                    </>
                  )}
                  {source.lastSync && (
                    <div className="meta-item">
                      <RefreshCw size={14} />
                      <span>{new Date(source.lastSync).toLocaleTimeString('ko-KR')}</span>
                    </div>
                  )}
                  {source.isActive && source.lastSync && (
                    <div className="meta-item next-sync">
                      <span>다음: {new Date(new Date(source.lastSync).getTime() + (source.interval || 60) * 1000).toLocaleTimeString('ko-KR')}</span>
                    </div>
                  )}
                </div>

                {source.status === 'error' && source.lastError && (
                  <div className="error-message-box">
                    <AlertCircle size={14} />
                    <span>{source.lastError}</span>
                  </div>
                )}

                {/* 매핑 경고 표시 */}
                {source.mappingStatus === 'error' && source.mappingIssues && source.mappingIssues.length > 0 && (
                  <div className="mapping-alert mapping-alert-error">
                    <AlertCircle size={14} />
                    <div className="mapping-alert-content">
                      <span className="mapping-alert-title">매핑 오류</span>
                      <span className="mapping-alert-desc">
                        {source.mappingIssues.filter(i => i.severity === 'error').length}개 필드에서 문제 발생
                      </span>
                    </div>
                    <button
                      className="btn-link-sm"
                      onClick={() => setFieldSelectorId(source.id)}
                    >
                      확인
                    </button>
                  </div>
                )}

                {source.mappingStatus === 'warning' && source.mappingIssues && source.mappingIssues.length > 0 && (
                  <div className="mapping-alert mapping-alert-warning">
                    <AlertCircle size={14} />
                    <div className="mapping-alert-content">
                      <span className="mapping-alert-title">매핑 주의</span>
                      <span className="mapping-alert-desc">
                        {source.mappingIssues.length}개 필드 변경 감지
                      </span>
                    </div>
                    <button
                      className="btn-link-sm"
                      onClick={() => setFieldSelectorId(source.id)}
                    >
                      확인
                    </button>
                  </div>
                )}

                {/* 스키마 경고 표시 */}
                {source.schemaWarningCount !== undefined && source.schemaWarningCount > 0 && (
                  <div className="mapping-alert mapping-alert-warning">
                    <AlertCircle size={14} />
                    <div className="mapping-alert-content">
                      <span className="mapping-alert-title">스키마 변경 감지</span>
                      <span className="mapping-alert-desc">
                        API 응답 필드가 표본과 {source.schemaWarningCount}개 다름
                      </span>
                    </div>
                    <button
                      className="btn-link-sm"
                      onClick={() => setFieldSelectorId(source.id)}
                    >
                      확인
                    </button>
                  </div>
                )}

                <div className="source-footer-actions">
                  <button
                    className={`btn btn-sm ${source.isActive ? 'btn-warning' : 'btn-primary'}`}
                    onClick={() => toggleActive(source.id, source.isActive)}
                  >
                    {source.isActive ? <Pause size={14} /> : <Play size={14} />}
                    {source.isActive ? '일시정지' : '수집 시작'}
                  </button>
                  <button className="btn btn-secondary btn-sm" onClick={() => handleEdit(source)}>
                    <Settings size={14} />
                    설정
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => fetchData(source.id)}
                    disabled={source.status === 'fetching'}
                  >
                     <RefreshCw size={14} className={source.status === 'fetching' ? 'spinning' : ''} />
                  </button>
                </div>

                <div className="data-preview-bar">
                   {dataCountMap[source.id] > 0 ? (
                     <span className="data-count-badge">{dataCountMap[source.id]} Data</span>
                   ) : (
                     <span className="data-count-badge empty">시계열 없음</span>
                   )}
                   <div className="preview-actions">
                      <button
                        className="btn-link-sm"
                        onClick={() => {
                          setViewingDataId(source.id);
                        }}
                        title="데이터 뷰어 (표본 + 시계열)"
                      >
                        <Database size={14} />
                      </button>
                      <button className="btn-link-sm" onClick={() => setFieldSelectorId(source.id)}>
                        <Filter size={14} />
                      </button>
                   </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {viewingDataId && (
        <RawDataViewer
          source={dataSources.find(s => s.id === viewingDataId)!}
          onClose={() => setViewingDataId(null)}
        />
      )}

      {fieldSelectorId && (() => {
        const fieldSource = dataSources.find(s => s.id === fieldSelectorId);
        if (!fieldSource) return null;

        return (
          <FieldSelectorModal
            source={fieldSource}
            allSources={dataSources}
            onClose={() => setFieldSelectorId(null)}
            onSave={async () => {
              // field_configurations 테이블에 저장은 FieldSelectorModal에서 이미 처리됨
              // DB에서 최신 필드 설정을 다시 로드
              try {
                const savedFields = await getFieldConfigurations(fieldSelectorId);
                const valueFieldData = savedFields.find(f => f.mappingType === 'timeseries' || f.mappingType === 'text_to_number');

                updateLocalSource(fieldSelectorId, {
                  analysisFields: savedFields,
                  valueField: valueFieldData?.key || '',
                  valueMappings: valueFieldData?.valueMappings || [],
                });
              } catch {
                // 필드 설정 로드 실패 시 무시
              }
            }}
          />
        );
      })()}

      <section className="info-section">
        <h2>API 응답 형식 예시</h2>
        <div className="info-grid">
          <div className="info-card">
            <h4>기본 형식</h4>
            <p>dataPath: 비움, timestampField: timestamp, valueField: value</p>
            <code>{`[
  {"timestamp": "2024-01-01T00:00:00Z", "value": 100},
  {"timestamp": "2024-01-02T00:00:00Z", "value": 150}
]`}</code>
          </div>
          <div className="info-card">
            <h4>중첩 형식</h4>
            <p>dataPath: data.items</p>
            <code>{`{
  "status": "ok",
  "data": {
    "items": [{"time": "...", "val": 100}]
  }
}`}</code>
          </div>
        </div>
      </section>
      <AssistantSidebar context="connect" />
    </div>
  );
}
