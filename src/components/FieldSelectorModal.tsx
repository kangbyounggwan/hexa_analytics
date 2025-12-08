import { useState, useEffect } from 'react';
import { Plus, Trash2, X, Filter, ArrowRight, BarChart3, Activity, Tag, Bell, Hash, Zap, Key, Loader2, Database, Link2, Eye } from 'lucide-react';
import type { DataSourceConfig, ValueMapping, AnalysisField, FieldMappingType, AutoMappingConfig, ForeignKeyConfig } from '../types';
import { getRawApiResponse, getFieldConfigurations, saveFieldConfigurations } from '../services/dataSourceService';
import { supabase } from '../services/supabase';
import JoinedDataPreviewModal from './JoinedDataPreviewModal';
import './FieldSelectorModal.css';

// 매핑 타입 정보
const MAPPING_TYPE_INFO: Record<FieldMappingType, { label: string; icon: typeof BarChart3; description: string; color: string }> = {
  none: { label: '미설정', icon: Hash, description: '데이터 수집만', color: '#6b7280' },
  timeseries: { label: '시계열', icon: BarChart3, description: '숫자 값을 차트로 표시', color: '#3b82f6' },
  text_to_number: { label: '텍스트→숫자', icon: ArrowRight, description: '문자열을 숫자로 변환', color: '#8b5cf6' },
  status: { label: '상태', icon: Activity, description: '상태값 추적 (idle, running 등)', color: '#10b981' },
  event: { label: '이벤트', icon: Bell, description: '이벤트 로그 기록', color: '#f59e0b' },
  label: { label: '라벨', icon: Tag, description: '데이터 분류용 메타데이터', color: '#ec4899' },
};

// 필드 분석 결과
interface FieldAnalysis {
  path: string;
  key: string;
  depth: number;
  type: 'string' | 'number' | 'boolean' | 'object' | 'array' | 'null' | 'unknown';
  isRegular: boolean;
  occurrenceCount: number;
  totalCount: number;
  sampleValue: unknown;
  sampleValues: unknown[];
  selected: boolean;
  isLeaf: boolean;
  mappingType: FieldMappingType;
  valueMappings?: ValueMapping[];
  statusColors?: Record<string, string>;
  autoMapping?: AutoMappingConfig;
  isPrimaryKey?: boolean;
  foreignKey?: ForeignKeyConfig;
  isValueField?: boolean;
}

interface FieldSelectorModalProps {
  source: DataSourceConfig;
  allSources?: DataSourceConfig[];  // 외래 키 설정을 위한 다른 데이터 소스 목록
  onClose: () => void;
  onSave: (fields: AnalysisField[], valueField?: string) => void | Promise<void>;
}

export default function FieldSelectorModal({ source, allSources = [], onClose, onSave }: FieldSelectorModalProps) {
  const [fields, setFields] = useState<FieldAnalysis[]>([]);
  const [currentPath, setCurrentPath] = useState<string>('');
  const [showForeignKeyModal, setShowForeignKeyModal] = useState(false);
  const [fkSelectedSourceId, setFkSelectedSourceId] = useState<string | null>(null);
  const [selectedFieldPath, setSelectedFieldPath] = useState<string | null>(null);
  const [joinPreviewField, setJoinPreviewField] = useState<FieldAnalysis | null>(null);
  const [loading, setLoading] = useState(true);
  const [sampleData, setSampleData] = useState<unknown | null>(null);
  const [saving, setSaving] = useState(false);
  
  // 초기 로드된 필드 설정 (source.analysisFields 변경에 영향받지 않도록)
  const [savedFieldConfigs, setSavedFieldConfigs] = useState<AnalysisField[]>([]);
  const [configsLoaded, setConfigsLoaded] = useState(false);

  // DB에서 원본 응답 데이터와 필드 설정 로드
  useEffect(() => {
    const loadData = async () => {
      setLoading(true);
      setConfigsLoaded(false);
      try {
        // 필드 설정 로드 (field_configurations 테이블에서) - 먼저 로드
        const savedFields = await getFieldConfigurations(source.id);
        if (savedFields.length > 0) {
          setSavedFieldConfigs(savedFields);
          console.log(`[FieldSelectorModal] Loaded ${savedFields.length} field configurations from DB:`, savedFields);
        } else {
          // 기존 analysisFields에서 마이그레이션 (최초 1회)
          setSavedFieldConfigs(source.analysisFields || []);
          console.log(`[FieldSelectorModal] Using ${source.analysisFields?.length || 0} fields from source.analysisFields`);
        }
        setConfigsLoaded(true);

        // 원본 응답 로드
        const rawResponse = await getRawApiResponse(source.id);
        if (rawResponse) {
          setSampleData(rawResponse.responseBody);
        } else {
          console.log('원본 응답이 null입니다. DB에 데이터가 없을 수 있습니다.');
        }
      } catch (error) {
        console.error('데이터 로드 실패:', error);
        setSavedFieldConfigs(source.analysisFields || []);
        setConfigsLoaded(true);
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, [source.id]); // source.analysisFields는 의존성에서 제외

  // 필드 분석 - sampleData와 savedFieldConfigs가 모두 준비된 후 실행
  useEffect(() => {
    if (!sampleData || !configsLoaded) {
      console.log(`[FieldSelectorModal] Waiting for data: sampleData=${!!sampleData}, configsLoaded=${configsLoaded}`);
      return;
    }

    console.log(`[FieldSelectorModal] Analyzing fields with ${savedFieldConfigs.length} saved configs`);

    const fieldMap = new Map<string, { value: unknown; values: unknown[]; type: string; count: number }>();
    let totalItems = 0;

    const getValueType = (value: unknown): string => {
      if (value === null) return 'null';
      if (value === undefined) return 'unknown';
      if (Array.isArray(value)) return 'array';
      return typeof value;
    };

    const extractPaths = (obj: unknown, prefix: string, pathsInItem: Set<string>) => {
      if (obj === null || obj === undefined) return;

      if (Array.isArray(obj)) {
        if (obj.length > 0) {
          extractPaths(obj[0], prefix, pathsInItem);
        }
        return;
      }

      if (typeof obj === 'object') {
        Object.entries(obj as Record<string, unknown>).forEach(([key, value]) => {
          const path = prefix ? `${prefix}.${key}` : key;
          pathsInItem.add(path);

          if (!fieldMap.has(path)) {
            fieldMap.set(path, { value, values: [value], type: getValueType(value), count: 0 });
          } else {
            const existing = fieldMap.get(path)!;
            if (existing.value === null && value !== null) {
              existing.value = value;
            }
            if (!existing.values.some(v => JSON.stringify(v) === JSON.stringify(value))) {
              existing.values.push(value);
            }
          }

          if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
            extractPaths(value, path, pathsInItem);
          }
        });
      }
    };

    // DB에서 가져온 단일 표본 데이터 처리
    let dataArray: unknown = sampleData;

    if (source.dataPath) {
      const paths = source.dataPath.split('.');
      for (const path of paths) {
        if (dataArray && typeof dataArray === 'object' && path in dataArray) {
          dataArray = (dataArray as Record<string, unknown>)[path];
        }
      }
    } else {
      if (dataArray && typeof dataArray === 'object' && !Array.isArray(dataArray)) {
        const obj = dataArray as Record<string, unknown>;
        const arrayField = Object.entries(obj).find(([, value]) => Array.isArray(value) && value.length > 0);
        if (arrayField) {
          dataArray = arrayField[1];
        }
      }
    }

    if (!Array.isArray(dataArray)) {
      dataArray = [dataArray];
    }

    (dataArray as unknown[]).forEach(item => {
      if (!item || typeof item !== 'object') return;
      totalItems++;
      const pathsInItem = new Set<string>();
      extractPaths(item, '', pathsInItem);
      pathsInItem.forEach(path => {
        const field = fieldMap.get(path);
        if (field) field.count++;
      });
    });

    const parentPaths = new Set<string>();
    fieldMap.forEach((_, path) => {
      const parts = path.split('.');
      for (let i = 1; i < parts.length; i++) {
        parentPaths.add(parts.slice(0, i).join('.'));
      }
    });

    const analyzedFields: FieldAnalysis[] = [];

    fieldMap.forEach((data, path) => {
      // savedFieldConfigs에서 해당 필드 찾기 (key로 매칭)
      const existingField = savedFieldConfigs.find(f => f.key === path);
      const parts = path.split('.');
      const isLeaf = !parentPaths.has(path);

      console.log(`[FieldSelectorModal] Field "${path}": found in savedConfigs=${!!existingField}, selected=${existingField?.selected}`);

      analyzedFields.push({
        path,
        key: parts[parts.length - 1],
        depth: parts.length - 1,
        type: data.type as FieldAnalysis['type'],
        isRegular: data.count === totalItems,
        occurrenceCount: data.count,
        totalCount: totalItems,
        sampleValue: data.value,
        sampleValues: data.values.slice(0, 10),
        selected: existingField?.selected ?? false,
        isLeaf,
        mappingType: existingField?.mappingType || (existingField?.isValueField ? 'timeseries' : 'none'),
        valueMappings: existingField?.valueMappings ?? [],
        statusColors: existingField?.statusColors ?? {},
        autoMapping: existingField?.autoMapping,
        isPrimaryKey: existingField?.isPrimaryKey ?? false,
        foreignKey: existingField?.foreignKey,
        isValueField: existingField?.isValueField ?? false,
      });
    });

    analyzedFields.sort((a, b) => a.path.localeCompare(b.path));
    console.log(`[FieldSelectorModal] Total analyzed fields: ${analyzedFields.length}, selected: ${analyzedFields.filter(f => f.selected).length}`);
    setFields(analyzedFields);
  }, [sampleData, source.dataPath, savedFieldConfigs, configsLoaded]);

  const toggleField = (path: string) => {
    setFields(fields.map(f =>
      f.path === path ? { ...f, selected: !f.selected } : f
    ));
  };

  const setMappingType = (path: string, mappingType: FieldMappingType) => {
    setFields(fields.map(f => {
      if (f.path === path) {
        return {
          ...f,
          mappingType,
          isValueField: mappingType === 'timeseries' || mappingType === 'text_to_number',
        };
      }
      // 여러 필드에 시계열/텍스트→숫자 설정 가능하도록 제한 제거
      return f;
    }));
  };

  const updateMapping = (path: string, mappings: ValueMapping[]) => {
    setFields(fields.map(f =>
      f.path === path ? { ...f, valueMappings: mappings } : f
    ));
  };

  const updateStatusColors = (path: string, colors: Record<string, string>) => {
    setFields(fields.map(f =>
      f.path === path ? { ...f, statusColors: colors } : f
    ));
  };

  const toggleAutoMapping = (path: string, enabled: boolean) => {
    setFields(fields.map(f => {
      if (f.path === path) {
        if (enabled) {
          return {
            ...f,
            autoMapping: {
              enabled: true,
              strategy: 'sequential' as const,
              startValue: 0,
              maxMappings: 100,
            }
          };
        } else {
          return { ...f, autoMapping: undefined };
        }
      }
      return f;
    }));
  };

  const togglePrimaryKey = (path: string) => {
    setFields(fields.map(f => {
      if (f.path === path) {
        return { ...f, isPrimaryKey: !f.isPrimaryKey };
      }
      // 다른 필드의 PK는 유지 (여러 필드를 PK로 설정 가능)
      return f;
    }));
  };

  // 외래 키 설정
  const setForeignKey = (path: string, fkConfig: ForeignKeyConfig | undefined) => {
    setFields(fields.map(f => {
      if (f.path === path) {
        return { ...f, foreignKey: fkConfig };
      }
      return f;
    }));
    setShowForeignKeyModal(false);
  };

  // 다른 데이터 소스 목록 (외래 키 대상)
  const getAvailableForeignKeySources = () => {
    return allSources
      .filter(s => s.id !== source.id) // 현재 소스 제외
      .map(s => {
        const pkField = s.analysisFields?.find(f => f.isPrimaryKey);
        // 모든 필드 (선택 여부 관계없이) 표시
        const allFields = s.analysisFields || [];
        return {
          sourceId: s.id,
          sourceName: s.name,
          primaryKeyField: pkField?.key,
          fields: allFields,
        };
      });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const valueFieldData = fields.find(f => f.mappingType === 'timeseries' || f.mappingType === 'text_to_number');
      const analysisFields: AnalysisField[] = fields
        .filter(f => f.isLeaf)
        .map(f => ({
          key: f.path,
          type: f.type,
          selected: f.selected,
          sampleValue: f.sampleValue,
          mappingType: f.mappingType,
          valueMappings: f.valueMappings,
          statusColors: f.statusColors,
          autoMapping: f.autoMapping,
          isPrimaryKey: f.isPrimaryKey,
          foreignKey: f.foreignKey,
          isValueField: f.mappingType === 'timeseries' || f.mappingType === 'text_to_number',
        }));

      // field_configurations 테이블에 저장
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        await saveFieldConfigurations(source.id, user.id, analysisFields);
        console.log(`[FieldSelectorModal] Saved ${analysisFields.length} fields to field_configurations`);
      }

      // 기존 콜백도 호출하고 완료 대기 (DB에서 다시 로드)
      await onSave(analysisFields, valueFieldData?.path);
      
      // 모든 작업 완료 후 모달 닫기
      onClose();
    } catch (error) {
      console.error('필드 설정 저장 실패:', error);
    } finally {
      setSaving(false);
    }
  };

  const breadcrumbs = currentPath ? currentPath.split('.') : [];

  const currentLevelFields = fields.filter(f => {
    if (currentPath === '') {
      return !f.path.includes('.');
    }
    return f.path.startsWith(currentPath + '.') && f.path.split('.').length === breadcrumbs.length + 1;
  });

  const valueField = fields.find(f => f.isValueField);
  const selectedField = selectedFieldPath ? fields.find(f => f.path === selectedFieldPath) : null;
  const selectedFields = fields.filter(f => f.selected);
  const primaryKeyField = fields.find(f => f.isPrimaryKey);

  // 변환 결과 미리보기 생성
  const generatePreview = () => {
    if (!sampleData || selectedFields.length === 0) return [];

    // dataPath를 따라 데이터 배열 추출
    let dataArray: unknown = sampleData;
    if (source.dataPath) {
      const paths = source.dataPath.split('.');
      for (const path of paths) {
        if (dataArray && typeof dataArray === 'object' && path in dataArray) {
          dataArray = (dataArray as Record<string, unknown>)[path];
        }
      }
    } else {
      if (dataArray && typeof dataArray === 'object' && !Array.isArray(dataArray)) {
        const obj = dataArray as Record<string, unknown>;
        const arrayField = Object.entries(obj).find(([, value]) => Array.isArray(value) && value.length > 0);
        if (arrayField) {
          dataArray = arrayField[1];
        }
      }
    }

    if (!Array.isArray(dataArray)) {
      dataArray = [dataArray];
    }

    // 필드 값 추출 헬퍼
    const getFieldValue = (item: Record<string, unknown>, fieldPath: string): unknown => {
      const paths = fieldPath.split('.');
      let value: unknown = item;
      for (const p of paths) {
        if (value && typeof value === 'object' && p in value) {
          value = (value as Record<string, unknown>)[p];
        } else {
          return undefined;
        }
      }
      return value;
    };

    // 값 변환 헬퍼
    const convertValue = (field: FieldAnalysis, rawValue: unknown): { numeric: number; text: string } => {
      const text = rawValue !== undefined && rawValue !== null ? String(rawValue) : '';

      switch (field.mappingType) {
        case 'timeseries':
          return { numeric: typeof rawValue === 'number' ? rawValue : Number(rawValue) || 0, text };
        case 'text_to_number':
          const mapping = field.valueMappings?.find(m => m.from.toLowerCase() === text.toLowerCase());
          return { numeric: mapping ? mapping.to : 0, text };
        case 'status':
          const statusKeys = Object.keys(field.statusColors || {});
          const statusIndex = statusKeys.indexOf(text);
          return { numeric: statusIndex >= 0 ? statusIndex : statusKeys.length, text };
        case 'event':
        case 'label':
          return { numeric: 1, text };
        default:
          return { numeric: typeof rawValue === 'number' ? rawValue : 0, text };
      }
    };

    // 미리보기 데이터 생성 (최대 5개 행)
    const previewRows: Array<{ entityId?: string; fields: Record<string, { raw: unknown; converted: number }> }> = [];

    (dataArray as unknown[]).slice(0, 5).forEach((item) => {
      if (!item || typeof item !== 'object') return;
      const record = item as Record<string, unknown>;

      const row: { entityId?: string; fields: Record<string, { raw: unknown; converted: number }> } = {
        fields: {}
      };

      // 프라이머리 키
      if (primaryKeyField) {
        row.entityId = String(getFieldValue(record, primaryKeyField.path) || '');
      }

      // 선택된 필드들
      selectedFields.forEach(field => {
        if (field.isPrimaryKey) return;
        const rawValue = getFieldValue(record, field.path);
        const converted = convertValue(field, rawValue);
        row.fields[field.path] = { raw: rawValue, converted: converted.numeric };
      });

      previewRows.push(row);
    });

    return previewRows;
  };

  const previewData = generatePreview();

  // 로딩 상태
  if (loading) {
    return (
      <div className="modal-overlay" onClick={onClose}>
        <div className="modal field-selector-modal" onClick={e => e.stopPropagation()}>
          <div className="field-selector-header">
            <h2 className="field-selector-title">
              <Filter size={20} />
              분석 필드 설정
            </h2>
            <button className="btn-icon" onClick={onClose}>
              <X size={20} />
            </button>
          </div>
          <div className="field-selector-content">
            <div className="loading-state">
              <Loader2 size={32} className="spinning" />
              <p>원본 데이터 로딩 중...</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 데이터 없음 상태
  if (!sampleData) {
    return (
      <div className="modal-overlay" onClick={onClose}>
        <div className="modal field-selector-modal" onClick={e => e.stopPropagation()}>
          <div className="field-selector-header">
            <h2 className="field-selector-title">
              <Filter size={20} />
              분석 필드 설정
            </h2>
            <button className="btn-icon" onClick={onClose}>
              <X size={20} />
            </button>
          </div>
          <div className="field-selector-content">
            <div className="empty-data-state">
              <Database size={48} strokeWidth={1} />
              <p>원본 응답 데이터가 없습니다.</p>
              <p style={{ fontSize: '14px', marginTop: '8px' }}>먼저 데이터 수집을 실행해주세요.</p>
            </div>
          </div>
          <div className="field-selector-footer">
            <div></div>
            <button className="btn btn-secondary" onClick={onClose}>닫기</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal field-selector-modal" onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="field-selector-header">
          <h2 className="field-selector-title">
            <Filter size={20} />
            분석 필드 설정
          </h2>
          <button className="btn-icon" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        {/* Content Area */}
        <div className="field-selector-content">
          {/* Summary Bar */}
          <div className="field-summary-bar">
            <div className="summary-item">
              <span className="summary-label">전체 필드</span>
              <span className="summary-value">{fields.filter(f => f.isLeaf).length}개</span>
            </div>
            <div className="summary-item">
              <span className="summary-label">선택됨</span>
              <span className="summary-value highlight">{selectedFields.length}개</span>
            </div>
            {primaryKeyField && (
              <div className="summary-item">
                <span className="summary-label">프라이머리 키</span>
                <span className="summary-value">{primaryKeyField.key}</span>
              </div>
            )}
            {valueField && (
              <div className="value-field-badge">
                <BarChart3 size={16} />
                <span>값 필드: <strong>{valueField.path}</strong></span>
                {valueField.valueMappings && valueField.valueMappings.length > 0 && (
                  <span>({valueField.valueMappings.length}개 매핑)</span>
                )}
              </div>
            )}
          </div>

          {/* Main Panels */}
          <div className="field-selector-panels">
            {/* Left Panel - Field List */}
            <div className="field-list-section">
              <div className="field-breadcrumbs-bar">
                <button
                  className={`breadcrumb-btn ${currentPath === '' ? 'active' : ''}`}
                  onClick={() => setCurrentPath('')}
                >
                  Root
                </button>
                {breadcrumbs.map((crumb, idx) => {
                  const path = breadcrumbs.slice(0, idx + 1).join('.');
                  return (
                    <div key={path} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span className="breadcrumb-separator">/</span>
                      <button
                        className={`breadcrumb-btn ${currentPath === path ? 'active' : ''}`}
                        onClick={() => setCurrentPath(path)}
                      >
                        {crumb}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="field-list-scroll">
                {currentLevelFields.length > 0 ? (
                  <div className="field-list-items">
                    {currentLevelFields.map(field => (
                      <div
                        key={field.path}
                        className={`field-item-card ${field.selected ? 'selected' : ''} ${field.isValueField ? 'value-field' : ''} ${selectedFieldPath === field.path ? 'active' : ''}`}
                      >
                        {field.isLeaf ? (
                          <div
                            className="field-item-header"
                            onClick={() => {
                              if (!field.selected) {
                                toggleField(field.path);
                              }
                              setSelectedFieldPath(field.path);
                            }}
                          >
                            <input
                              type="checkbox"
                              className="field-checkbox"
                              checked={field.selected}
                              onChange={(e) => {
                                e.stopPropagation();
                                toggleField(field.path);
                                if (!field.selected) {
                                  setSelectedFieldPath(field.path);
                                }
                              }}
                              onClick={(e) => e.stopPropagation()}
                            />
                            <div className="field-info">
                              <span className="field-name">{field.key}</span>
                              <span className={`field-type-badge type-${field.type}`}>{field.type}</span>
                              {field.isPrimaryKey && (
                                <span className="pk-badge">
                                  <Key size={10} />
                                  PK
                                </span>
                              )}
                              {field.foreignKey && (
                                <span className="fk-badge">
                                  <Link2 size={10} />
                                  FK
                                </span>
                              )}
                              {field.mappingType && field.mappingType !== 'none' && (() => {
                                const info = MAPPING_TYPE_INFO[field.mappingType];
                                const Icon = info.icon;
                                return (
                                  <span className="mapping-type-tag" style={{ background: info.color }}>
                                    <Icon size={11} />
                                    {info.label}
                                  </span>
                                );
                              })()}
                            </div>
                            <span className="field-sample-value">
                              {JSON.stringify(field.sampleValue)?.slice(0, 15)}
                            </span>
                          </div>
                        ) : (
                          <div
                            className="field-item-header parent"
                            onClick={() => setCurrentPath(field.path)}
                          >
                            <div className="field-info">
                              <span className="field-name">{field.key}</span>
                              <span className={`field-type-badge type-${field.type}`}>{field.type}</span>
                            </div>
                            <span className="field-arrow">›</span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="no-fields-message">하위 필드가 없습니다.</p>
                )}
              </div>
            </div>

            {/* Right Panel - Mapping Config */}
            <div className="mapping-config-section">
              <div className="mapping-config-scroll">
            {selectedField && selectedField.isLeaf ? (
              <>
                <div className="config-header">
                  <h3>{selectedField.key}</h3>
                  <span className={`field-type-badge type-${selectedField.type}`}>{selectedField.type}</span>
                </div>

                <div className="config-card">
                  <div className="config-card-body">
                    <div className="sample-value-display">
                      <span className="label">샘플 값:</span>
                      <code>{JSON.stringify(selectedField.sampleValue)}</code>
                    </div>

                {selectedField.selected ? (
                  <>
                    <div className="config-section-block">
                      <span className="config-section-title">데이터 용도 선택</span>
                      <div className="mapping-type-grid-new">
                        {(Object.entries(MAPPING_TYPE_INFO) as [FieldMappingType, typeof MAPPING_TYPE_INFO['none']][]).map(([type, info]) => {
                          const Icon = info.icon;
                          const isSelected = selectedField.mappingType === type;
                          const isDisabled = (type === 'timeseries' && selectedField.type !== 'number') ||
                                             (type === 'text_to_number' && selectedField.type !== 'string');
                          if (type === 'none') return null;

                          return (
                            <button
                              key={type}
                              className={`mapping-type-card ${isSelected ? 'selected' : ''} ${isDisabled ? 'disabled' : ''}`}
                              onClick={() => !isDisabled && setMappingType(selectedField.path, isSelected ? 'none' : type)}
                              disabled={isDisabled}
                              style={{ '--type-color': info.color } as React.CSSProperties}
                            >
                              <Icon size={18} />
                              <span className="type-name">{info.label}</span>
                              <span className="type-description">{info.description}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="key-settings-row">
                        <button
                          className={`key-btn ${selectedField.isPrimaryKey ? 'active' : ''}`}
                          onClick={() => togglePrimaryKey(selectedField.path)}
                        >
                          <Key size={14} />
                          <span className="key-label">프라이머리 키</span>
                          {selectedField.isPrimaryKey ? (
                            <span className="key-status">설정됨</span>
                          ) : (
                            <span className="key-hint">클릭하여 설정</span>
                          )}
                        </button>

                        {/* 외래 키 버튼 - 프라이머리 키와 동시 설정 가능 */}
                        <button
                          className={`key-btn fk ${selectedField.foreignKey ? 'active' : ''}`}
                          onClick={() => setShowForeignKeyModal(true)}
                        >
                          <Link2 size={14} />
                          <span className="key-label">외래 키</span>
                          {selectedField.foreignKey ? (
                            <span className="key-status">→ {selectedField.foreignKey.targetSourceName}</span>
                          ) : (
                            <span className="key-hint">다른 소스 참조</span>
                          )}
                        </button>

                        {/* 외래 키가 설정된 경우 통합 데이터 미리보기 버튼 */}
                        {selectedField.foreignKey && (
                          <button
                            className="key-btn preview"
                            onClick={() => setJoinPreviewField(selectedField)}
                          >
                            <Eye size={14} />
                            <span className="key-label">통합 데이터</span>
                            <span className="key-hint">미리보기</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* 외래 키 설정 모달 */}
                    {showForeignKeyModal && (() => {
                      const sources = getAvailableForeignKeySources();
                      const currentFkSourceId = fkSelectedSourceId || selectedField.foreignKey?.targetSourceId || null;
                      const fkSelectedSource = sources.find(s => s.sourceId === currentFkSourceId);

                      return (
                        <div className="fk-modal-overlay">
                          <div className="fk-modal-content">
                            <div className="fk-modal-header">
                              <h4>외래 키 설정</h4>
                              <button className="fk-close-btn" onClick={() => {
                                setShowForeignKeyModal(false);
                                setFkSelectedSourceId(null);
                              }}>
                                <X size={16} />
                              </button>
                            </div>
                            <div className="fk-modal-body">
                              {sources.length > 0 ? (
                                <>
                                  <p className="fk-desc">1. 참조할 데이터 소스 선택:</p>
                                  <div className="fk-source-list">
                                    {sources.map(s => (
                                      <button
                                        key={s.sourceId}
                                        className={`fk-source-item ${currentFkSourceId === s.sourceId ? 'selected' : ''}`}
                                        onClick={() => setFkSelectedSourceId(s.sourceId)}
                                      >
                                        <Database size={16} />
                                        <span className="fk-source-name">{s.sourceName}</span>
                                        {s.primaryKeyField && (
                                          <span className="fk-pk-badge">PK: {s.primaryKeyField}</span>
                                        )}
                                      </button>
                                    ))}
                                  </div>

                                  {fkSelectedSource && (
                                    <>
                                      <p className="fk-desc" style={{ marginTop: 16 }}>2. 참조할 필드 선택:</p>
                                      <div className="fk-field-list">
                                        {fkSelectedSource.primaryKeyField && (
                                          <button
                                            className={`fk-field-item pk ${selectedField.foreignKey?.targetField === fkSelectedSource.primaryKeyField ? 'selected' : ''}`}
                                            onClick={() => setForeignKey(selectedField.path, {
                                              targetSourceId: fkSelectedSource.sourceId,
                                              targetSourceName: fkSelectedSource.sourceName,
                                              targetField: fkSelectedSource.primaryKeyField!,
                                            })}
                                          >
                                            <Key size={14} />
                                            <span>{fkSelectedSource.primaryKeyField}</span>
                                            <span className="fk-field-badge">PK</span>
                                          </button>
                                        )}
                                        {fkSelectedSource.fields
                                          .filter(f => f.key !== fkSelectedSource.primaryKeyField)
                                          .map(f => (
                                            <button
                                              key={f.key}
                                              className={`fk-field-item ${selectedField.foreignKey?.targetField === f.key ? 'selected' : ''}`}
                                              onClick={() => setForeignKey(selectedField.path, {
                                                targetSourceId: fkSelectedSource.sourceId,
                                                targetSourceName: fkSelectedSource.sourceName,
                                                targetField: f.key,
                                              })}
                                            >
                                              <Hash size={14} />
                                              <span>{f.key}</span>
                                            </button>
                                          ))}
                                        {!fkSelectedSource.primaryKeyField && fkSelectedSource.fields.length === 0 && (
                                          <p className="fk-no-fields">선택된 필드가 없습니다.</p>
                                        )}
                                      </div>
                                    </>
                                  )}

                                  {selectedField.foreignKey && (
                                    <button
                                      className="fk-remove-btn"
                                      onClick={() => setForeignKey(selectedField.path, undefined)}
                                    >
                                      <Trash2 size={14} />
                                      외래 키 해제
                                    </button>
                                  )}
                                </>
                              ) : (
                                <p className="fk-empty">
                                  다른 데이터 소스가 없습니다.
                                  <br />
                                  먼저 다른 데이터 소스를 추가하세요.
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                    {selectedField.mappingType === 'text_to_number' && (
                      <div className="config-section-block">
                        <span className="config-section-title">값 변환 규칙</span>
                        <div className="mapping-config-box">
                          <label className="auto-mapping-row">
                            <input
                              type="checkbox"
                              checked={selectedField.autoMapping?.enabled || false}
                              onChange={(e) => toggleAutoMapping(selectedField.path, e.target.checked)}
                            />
                            <Zap size={16} className={selectedField.autoMapping?.enabled ? 'active' : ''} />
                            <span className="toggle-text">자동 매핑</span>
                            <span className="toggle-hint">새로운 값 감지 시 자동으로 매핑 추가</span>
                          </label>

                          <div className="sample-values-section">
                            <span className="sample-values-label">감지된 값 (클릭하여 추가):</span>
                            <div className="sample-chips-row">
                              {selectedField.sampleValues.map((val, idx) => (
                                <button
                                  key={idx}
                                  className="sample-chip-btn"
                                  onClick={() => {
                                    const strVal = String(val);
                                    const exists = selectedField.valueMappings?.some(m => m.from === strVal);
                                    if (!exists) {
                                      updateMapping(selectedField.path, [
                                        ...(selectedField.valueMappings || []),
                                        { from: strVal, to: 0 }
                                      ]);
                                    }
                                  }}
                                >
                                  {JSON.stringify(val)}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="mapping-rows">
                            {(selectedField.valueMappings || []).map((mapping, idx) => (
                              <div key={idx} className={`mapping-row-item ${mapping.auto ? 'auto-generated' : ''}`}>
                                <input
                                  type="text"
                                  value={mapping.from}
                                  onChange={(e) => {
                                    const newMappings = [...(selectedField.valueMappings || [])];
                                    newMappings[idx] = { ...newMappings[idx], from: e.target.value, auto: false };
                                    updateMapping(selectedField.path, newMappings);
                                  }}
                                  placeholder="원본값"
                                  className="mapping-input-field"
                                />
                                <ArrowRight size={16} className="mapping-arrow-icon" />
                                <input
                                  type="number"
                                  value={mapping.to}
                                  onChange={(e) => {
                                    const newMappings = [...(selectedField.valueMappings || [])];
                                    newMappings[idx] = { ...newMappings[idx], to: Number(e.target.value) || 0, auto: false };
                                    updateMapping(selectedField.path, newMappings);
                                  }}
                                  placeholder="숫자"
                                  className="mapping-input-field number"
                                />
                                {mapping.auto && <span className="auto-tag">자동</span>}
                                <button
                                  className="remove-mapping-btn"
                                  onClick={() => {
                                    const newMappings = (selectedField.valueMappings || []).filter((_, i) => i !== idx);
                                    updateMapping(selectedField.path, newMappings);
                                  }}
                                >
                                  <Trash2 size={16} />
                                </button>
                              </div>
                            ))}
                          </div>

                          <button
                            className="add-mapping-btn"
                            onClick={() => {
                              updateMapping(selectedField.path, [
                                ...(selectedField.valueMappings || []),
                                { from: '', to: 0 }
                              ]);
                            }}
                          >
                            <Plus size={14} /> 매핑 추가
                          </button>
                        </div>
                      </div>
                    )}

                    {selectedField.mappingType === 'status' && (
                      <div className="config-section-block">
                        <span className="config-section-title">상태별 색상 설정</span>
                        <div className="mapping-config-box">
                          <label className="auto-mapping-row">
                            <input
                              type="checkbox"
                              checked={selectedField.autoMapping?.enabled || false}
                              onChange={(e) => toggleAutoMapping(selectedField.path, e.target.checked)}
                            />
                            <Zap size={16} className={selectedField.autoMapping?.enabled ? 'active' : ''} />
                            <span className="toggle-text">자동 색상</span>
                            <span className="toggle-hint">새로운 상태 감지 시 자동으로 색상 할당</span>
                          </label>

                          <div className="status-color-rows">
                            {selectedField.sampleValues.map((val, idx) => {
                              const strVal = String(val);
                              return (
                                <div key={idx} className="status-color-item">
                                  <span className="status-color-value">{strVal}</span>
                                  <input
                                    type="color"
                                    value={selectedField.statusColors?.[strVal] || '#6b7280'}
                                    onChange={(e) => {
                                      updateStatusColors(selectedField.path, {
                                        ...selectedField.statusColors,
                                        [strVal]: e.target.value
                                      });
                                    }}
                                    className="color-input"
                                  />
                                  <span
                                    className="color-swatch"
                                    style={{ background: selectedField.statusColors?.[strVal] || '#6b7280' }}
                                  />
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}

                    {selectedField.mappingType === 'timeseries' && (
                      <div className="info-display-box">
                        <BarChart3 size={24} />
                        <p>이 필드의 숫자 값이 시계열 차트에 표시됩니다.</p>
                        <span className="info-hint">숫자가 아닌 값은 0으로 처리됩니다.</span>
                      </div>
                    )}

                    {selectedField.mappingType === 'event' && (
                      <div className="info-display-box">
                        <Bell size={24} />
                        <p>이 필드의 값이 이벤트로 기록됩니다.</p>
                        <span className="info-hint">값이 변경될 때마다 이벤트 로그에 추가됩니다.</span>
                      </div>
                    )}

                    {selectedField.mappingType === 'label' && (
                      <div className="info-display-box">
                        <Tag size={24} />
                        <p>이 필드는 데이터 분류용 라벨로 사용됩니다.</p>
                        <span className="info-hint">차트 및 분석에서 그룹화 기준으로 활용됩니다.</span>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="empty-config-state">
                    <p>이 필드를 분석하려면 먼저 체크박스를 선택하세요.</p>
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => toggleField(selectedField.path)}
                    >
                      필드 선택하기
                    </button>
                  </div>
                )}
                  </div>
                </div>
              </>
            ) : (
              <div className="empty-panel-state">
                <Filter size={48} strokeWidth={1} />
                <p>왼쪽에서 필드를 선택하면<br/>여기서 매핑을 설정할 수 있습니다.</p>
              </div>
            )}
              </div>
            </div>
          </div>
        </div>

        {/* 변환 결과 미리보기 */}
        {selectedFields.length > 0 && previewData.length > 0 && (
          <div className="preview-section-new">
            <div className="preview-card">
              <div className="preview-card-header">
                <h4>변환 결과 미리보기</h4>
                <span className="preview-note">최대 5개 행 표시</span>
              </div>
              <div className="preview-table-scroll">
                <table className="preview-data-table">
                  <thead>
                    <tr>
                      {primaryKeyField && <th className="pk-col">PK ({primaryKeyField.key})</th>}
                      {selectedFields.filter(f => !f.isPrimaryKey).map(field => (
                        <th key={field.path}>
                          <div className="th-content">
                            <span className="field-name">{field.key}</span>
                            {field.mappingType !== 'none' && (
                              <span
                                className="mapping-badge"
                                style={{ background: MAPPING_TYPE_INFO[field.mappingType].color }}
                              >
                                {MAPPING_TYPE_INFO[field.mappingType].label}
                              </span>
                            )}
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {previewData.map((row, idx) => (
                      <tr key={idx}>
                        {primaryKeyField && <td className="pk-col">{row.entityId}</td>}
                        {selectedFields.filter(f => !f.isPrimaryKey).map(field => {
                          const cell = row.fields[field.path];
                          const rawStr = cell?.raw !== undefined ? JSON.stringify(cell.raw) : '-';
                          const isTimeseries = field.mappingType === 'timeseries';
                          const showConverted = field.mappingType && field.mappingType !== 'none' && field.mappingType !== 'label' && field.mappingType !== 'timeseries';
                          return (
                            <td key={field.path}>
                              <div className="cell-content">
                                <span className={isTimeseries ? 'converted-value' : 'raw-value'}>{rawStr}</span>
                                {showConverted && (
                                  <span className="converted-value">→ {cell?.converted}</span>
                                )}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="field-selector-footer">
          <div className="footer-info">
            <span><span className="count">{selectedFields.length}</span>개 필드 선택됨</span>
            {primaryKeyField && (
              <span className="pk-info">PK: <strong>{primaryKeyField.key}</strong></span>
            )}
            {valueField && (
              <span className="value-info">값 필드: <strong>{valueField.key}</strong></span>
            )}
          </div>
          <div className="footer-actions">
            <button className="btn btn-secondary" onClick={onClose} disabled={saving}>취소</button>
            <button className="btn btn-primary" onClick={handleSave} disabled={saving}>
              {saving ? <><Loader2 size={16} className="spinning" /> 저장 중...</> : '저장'}
            </button>
          </div>
        </div>
      </div>

      {/* 외래키 통합 데이터 미리보기 모달 */}
      {joinPreviewField && joinPreviewField.foreignKey && (
        <JoinedDataPreviewModal
          source={source}
          fkField={{
            key: joinPreviewField.path,
            type: joinPreviewField.type,
            selected: joinPreviewField.selected,
            foreignKey: joinPreviewField.foreignKey,
          }}
          onClose={() => setJoinPreviewField(null)}
        />
      )}
    </div>
  );
}
