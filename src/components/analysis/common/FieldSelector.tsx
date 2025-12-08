import { Filter, Eye, EyeOff, X, Target, Database } from 'lucide-react';
import './FieldSelector.css';

// 기본 필드 정보 타입
export interface BaseFieldInfo {
  sourceId: string;
  sourceName: string;
  fieldName: string;
  mappingType?: string;
  dataCount?: number;
}

// 선택된 필드 정보 타입
export interface SelectedFieldInfo extends BaseFieldInfo {
  color: string;
  visible: boolean;
  yAxisId?: 'left' | 'right';
}

// 필드 타입별 색상
export const FIELD_TYPE_COLORS: Record<string, string> = {
  status: '#10b981',
  event: '#f59e0b',
  text_to_number: '#8b5cf6',
  alarm: '#ef4444',
  label: '#ec4899',
  number: '#3b82f6',
  timestamp: '#06b6d4',
  timeseries: '#3b82f6',
  ignore: '#94a3b8',
  unknown: '#64748b',
};

// 필드 타입 약어
export const FIELD_TYPE_ABBR: Record<string, string> = {
  status: 'S',
  event: 'E',
  text_to_number: 'T',
  alarm: 'A',
  label: 'L',
  number: 'N',
  timestamp: 'TS',
  timeseries: 'TS',
  ignore: '-',
  unknown: '?',
};

// 차트 색상 팔레트
export const CHART_COLORS = [
  '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6',
  '#ec4899', '#06b6d4', '#84cc16', '#f97316', '#6366f1'
];

interface FieldSelectorProps<T extends BaseFieldInfo> {
  title?: string;
  // 필드 데이터
  availableFields: T[];
  selectedFields: SelectedFieldInfo[];

  // 소스별 그룹화 (선택적)
  fieldsBySource?: Record<string, { sourceName: string; fields: T[] }>;

  // 필드 타입 표시 여부
  showFieldType?: boolean;

  // Y축 전환 기능 (시계열용)
  showYAxisToggle?: boolean;

  // 콜백
  onFieldToggle: (field: T) => void;
  onFieldVisibilityToggle: (index: number) => void;
  onFieldYAxisToggle?: (index: number) => void;
  onSelectAll: () => void;
  onSelectAllInSource?: (sourceId: string) => void;
}

export default function FieldSelector<T extends BaseFieldInfo>({
  title = '분석 필드',
  availableFields,
  selectedFields,
  fieldsBySource,
  showFieldType = false,
  showYAxisToggle = false,
  onFieldToggle,
  onFieldVisibilityToggle,
  onFieldYAxisToggle,
  onSelectAll,
  onSelectAllInSource,
}: FieldSelectorProps<T>) {
  const isFieldSelected = (field: T) =>
    selectedFields.some(f => f.sourceId === field.sourceId && f.fieldName === field.fieldName);

  const getSelectedField = (field: T) =>
    selectedFields.find(f => f.sourceId === field.sourceId && f.fieldName === field.fieldName);

  const renderFieldChip = (field: T) => {
    const isSelected = isFieldSelected(field);
    const sf = getSelectedField(field);
    const typeColor = showFieldType ? FIELD_TYPE_COLORS[field.mappingType || ''] || '#64748b' : undefined;

    return (
      <button
        key={`${field.sourceId}-${field.fieldName}`}
        className={`field-chip-sm ${isSelected ? 'selected' : ''}`}
        onClick={() => onFieldToggle(field)}
        style={isSelected ? { borderColor: sf?.color, background: `${sf?.color}15` } : {}}
      >
        {isSelected && <span className="color-dot-sm" style={{ background: sf?.color }} />}
        {showFieldType && (
          <span className="field-type-badge" style={{ background: typeColor }}>
            {FIELD_TYPE_ABBR[field.mappingType || 'unknown'] || '?'}
          </span>
        )}
        <span>{field.fieldName}</span>
      </button>
    );
  };

  return (
    <section className="card field-selector-compact">
      <div className="field-selector-header">
        <h3>
          <Filter size={16} />
          {title}
          <span className="badge-sm">{selectedFields.length}/{availableFields.length}</span>
        </h3>
        <button className="btn btn-ghost btn-xs" onClick={onSelectAll}>
          {selectedFields.length === availableFields.length ? '해제' : '모두'}
        </button>
      </div>
      <div className="field-chips-wrapper">
        {/* 소스별로 그룹화하여 표시 */}
        {fieldsBySource ? (
          Object.entries(fieldsBySource).map(([sourceId, { sourceName, fields }]) => {
            const selectedInSource = selectedFields.filter(f => f.sourceId === sourceId).length;
            const allSelected = selectedInSource === fields.length;
            return (
              <div key={sourceId} className="source-field-group">
                <div
                  className="source-group-header"
                  onClick={() => onSelectAllInSource?.(sourceId)}
                  title={allSelected ? '모두 해제' : '모두 선택'}
                >
                  <Database size={14} />
                  <span>{sourceName}</span>
                  {selectedInSource > 0 && (
                    <span className="source-selected-count">{selectedInSource}/{fields.length}</span>
                  )}
                  <span className="source-field-count">{fields.length}</span>
                </div>
                <div className="field-chips-compact">
                  {fields.map(field => renderFieldChip(field))}
                </div>
              </div>
            );
          })
        ) : (
          <div className="field-chips-compact">
            {availableFields.map(field => renderFieldChip(field))}
          </div>
        )}

        {/* 선택된 필드 컨트롤 */}
        {selectedFields.length > 0 && (
          <div className="selected-fields-bar">
            {selectedFields.map((sf, idx) => {
              const typeColor = showFieldType ? FIELD_TYPE_COLORS[sf.mappingType || ''] || '#64748b' : undefined;
              return (
                <div key={`${sf.sourceId}-${sf.fieldName}`} className="field-control-chip">
                  <span className="color-dot-sm" style={{ background: sf.color }} />
                  {showFieldType && (
                    <span className="field-type-badge-sm" style={{ background: typeColor }}>
                      {FIELD_TYPE_ABBR[sf.mappingType || 'unknown'] || '?'}
                    </span>
                  )}
                  <span className="field-name-sm">{sf.fieldName}</span>
                  <button
                    className={`ctrl-btn ${sf.visible ? '' : 'off'}`}
                    onClick={() => onFieldVisibilityToggle(idx)}
                    title={sf.visible ? '숨기기' : '표시'}
                  >
                    {sf.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                  </button>
                  {showYAxisToggle && onFieldYAxisToggle && (
                    <button
                      className={`ctrl-btn ${sf.yAxisId === 'right' ? 'on' : ''}`}
                      onClick={() => onFieldYAxisToggle(idx)}
                      title="Y축 전환"
                    >
                      <Target size={12} />
                    </button>
                  )}
                  <button
                    className="ctrl-btn remove"
                    onClick={() => onFieldToggle(sf as unknown as T)}
                  >
                    <X size={12} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
