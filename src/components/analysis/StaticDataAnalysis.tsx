import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  PieChart, Pie, Cell
} from 'recharts';
import {
  Bell, Activity, Repeat, List, Radio, Loader2, Filter,
  AlertTriangle, X, Eye, EyeOff, Database,
  BarChart3, PieChart as PieChartIcon, GitBranch
} from 'lucide-react';
import { useStore } from '../../store/useStore';
import { useAuth } from '../../App';
import { getDataSources } from '../../services/dataSourceService';
import type { DataSourceConfig, AnalysisTemplateType } from '../../types';

// 공통 컴포넌트 임포트
import {
  AnalysisSidebar,
  EmptyState,
  ChartSection,
  CHART_COLORS,
  FIELD_TYPE_COLORS,
  FIELD_TYPE_ABBR,
  type AnalysisTool,
  type AnalysisCategory,
} from './common';

// 분석 카테고리 정의
const ANALYSIS_CATEGORIES: AnalysisCategory[] = [
  {
    id: 'pattern',
    name: '패턴 분석',
    icon: BarChart3,
    color: '#3b82f6',
    tools: [
      { type: 'alarm_pattern', name: '알람 패턴', description: '알람 발생 빈도와 시간대 분석', icon: Bell },
      { type: 'state_transition', name: '상태 전이', description: '상태 변화 패턴과 전이 확률', icon: Repeat },
      { type: 'event_sequence', name: '이벤트 시퀀스', description: '이벤트 발생 순서 패턴', icon: List },
    ]
  },
  {
    id: 'correlation',
    name: '상관관계 분석',
    icon: GitBranch,
    color: '#8b5cf6',
    tools: [
      { type: 'event_state_correlation', name: '이벤트-상태 상관관계', description: '이벤트 발생 시 상태 변화 분석', icon: Activity },
      { type: 'alarm_state_impact', name: '알람-상태 영향', description: '알람이 상태에 미치는 영향', icon: Radio },
    ]
  },
];

// 사용 가능한 플롯 타입
const AVAILABLE_PLOTS = [
  { id: 'hourly_bar', name: '시간대별 차트', icon: BarChart3, description: '시간대별 이벤트 분포' },
  { id: 'stacked_bar', name: '누적 막대그래프', icon: BarChart3, description: '상태별 누적 분포' },
  { id: 'pie_chart', name: '파이 차트', icon: PieChartIcon, description: '상태 비율 분포' },
  { id: 'confusion_matrix', name: '컨퓨전 매트릭스', icon: GitBranch, description: '상태 전이 행렬' },
] as const;

type PlotType = typeof AVAILABLE_PLOTS[number]['id'];

interface FieldInfo {
  sourceId: string;
  sourceName: string;
  fieldName: string;
  mappingType?: string;
  dataCount?: number;
}

interface SelectedFieldInfo extends FieldInfo {
  color: string;
  visible: boolean;
}

interface EncodingMap {
  fieldName: string;
  valueToCode: Record<string, number>;
  codeToValue: Record<number, string>;
  uniqueCount: number;
}

export default function StaticDataAnalysis() {
  const { addAnalysisTemplate } = useStore();
  const { user } = useAuth();

  // 기본 상태
  const [loading, setLoading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [dataSources, setDataSources] = useState<DataSourceConfig[]>([]);
  const [availableFields, setAvailableFields] = useState<FieldInfo[]>([]);

  // 선택 상태
  const [selectedFields, setSelectedFields] = useState<SelectedFieldInfo[]>([]);

  // UI 상태
  const [showStats, setShowStats] = useState(true);
  const [groupBy, setGroupBy] = useState<'hour' | 'day' | 'week'>('hour');

  // 플롯 상태
  const [activePlots, setActivePlots] = useState<PlotType[]>(['hourly_bar', 'pie_chart']);

  // 분석 도구 상태
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);
  const [activeTools, setActiveTools] = useState<AnalysisTool[]>([]);

  // 데이터 소스 로드
  const loadDataSources = useCallback(async () => {
    if (!user?.id) return;
    try {
      const sources = await getDataSources(user.id);
      setDataSources(sources);
    } catch (error) {
      console.error('데이터 소스 로드 오류:', error);
    }
  }, [user?.id]);

  // 필드 데이터 로드 - 정적 데이터만
  const loadFieldData = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const sources = await getDataSources(user.id);
      setDataSources(sources);

      const staticFieldTypes = ['status', 'event', 'alarm', 'label', 'text_to_number'];
      const fields: FieldInfo[] = [];
      sources.forEach(source => {
        if (source.analysisFields) {
          source.analysisFields.forEach(field => {
            if (staticFieldTypes.includes(field.mappingType || '')) {
              fields.push({
                sourceId: source.id,
                sourceName: source.name,
                fieldName: field.key,
                mappingType: field.mappingType || 'unknown',
                dataCount: source.rawData?.length || 0
              });
            }
          });
        }
      });
      setAvailableFields(fields);
    } catch (error) {
      console.error('필드 로드 오류:', error);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  // 초기 로드
  useEffect(() => {
    loadDataSources();
    loadFieldData();
  }, [loadDataSources, loadFieldData]);

  // 소스별로 그룹화된 필드 목록
  const fieldsBySource = useMemo(() => {
    const grouped: Record<string, { sourceName: string; fields: FieldInfo[] }> = {};
    availableFields.forEach(field => {
      if (!grouped[field.sourceId]) {
        grouped[field.sourceId] = { sourceName: field.sourceName, fields: [] };
      }
      grouped[field.sourceId].fields.push(field);
    });
    return grouped;
  }, [availableFields]);

  // 필드 토글
  const toggleField = (field: FieldInfo) => {
    const existingIndex = selectedFields.findIndex(
      f => f.sourceId === field.sourceId && f.fieldName === field.fieldName
    );
    if (existingIndex >= 0) {
      setSelectedFields(prev => prev.filter((_, i) => i !== existingIndex));
    } else {
      const color = CHART_COLORS[selectedFields.length % CHART_COLORS.length];
      setSelectedFields(prev => [...prev, { ...field, color, visible: true }]);
    }
  };

  // 필드 가시성 토글
  const toggleFieldVisibility = (index: number) => {
    setSelectedFields(prev => prev.map((f, i) =>
      i === index ? { ...f, visible: !f.visible } : f
    ));
  };

  // 소스의 모든 필드 선택/해제
  const selectAllFieldsInSource = (sourceId: string) => {
    const sourceFields = fieldsBySource[sourceId]?.fields || [];
    const selectedInSource = selectedFields.filter(f => f.sourceId === sourceId);

    if (selectedInSource.length === sourceFields.length) {
      setSelectedFields(prev => prev.filter(f => f.sourceId !== sourceId));
    } else {
      const existingOther = selectedFields.filter(f => f.sourceId !== sourceId);
      const newFields = sourceFields.map((field, idx) => ({
        ...field,
        color: CHART_COLORS[(existingOther.length + idx) % CHART_COLORS.length],
        visible: true
      }));
      setSelectedFields([...existingOther, ...newFields]);
    }
  };

  // 새로고침
  const handleRefresh = () => {
    loadFieldData();
  };

  // 분석 도구 추가
  const addTool = (category: string, toolType: string, toolName: string) => {
    const newTool: AnalysisTool = {
      id: `${toolType}_${Date.now()}`,
      category,
      type: toolType,
      name: toolName,
      config: {}
    };
    setActiveTools(prev => [...prev, newTool]);

    if (category === 'correlation' && !activePlots.includes('confusion_matrix')) {
      setActivePlots(prev => [...prev, 'confusion_matrix']);
    }
    if (category === 'pattern' && !activePlots.includes('hourly_bar')) {
      setActivePlots(prev => [...prev, 'hourly_bar']);
    }
  };

  // 분석 도구 제거
  const removeTool = (toolId: string) => {
    setActiveTools(prev => prev.filter(t => t.id !== toolId));
  };

  // 분석 저장
  const handleSaveAnalysis = async () => {
    if (selectedFields.length === 0 || activeTools.length === 0) return;

    setAnalyzing(true);
    try {
      const tool = activeTools[0];
      const analysisType = tool.type as AnalysisTemplateType;
      const sourceNames = [...new Set(selectedFields.map(f => f.sourceName))].join(', ');

      addAnalysisTemplate({
        name: `${tool.name} - ${selectedFields.map(f => f.fieldName).join(', ')}`,
        description: `${sourceNames} 데이터 분석`,
        analysisType,
        config: {
          eventField: selectedFields[0] ? {
            sourceId: selectedFields[0].sourceId,
            sourceName: selectedFields[0].sourceName,
            fieldName: selectedFields[0].fieldName
          } : undefined,
          stateField: selectedFields[1] ? {
            sourceId: selectedFields[1].sourceId,
            sourceName: selectedFields[1].sourceName,
            fieldName: selectedFields[1].fieldName
          } : undefined,
          groupBy,
        },
        tags: ['정적분석'],
      });
    } finally {
      setAnalyzing(false);
    }
  };

  // 필드별 인코딩 맵 생성
  const encodingMaps = useMemo((): EncodingMap[] => {
    return selectedFields.map(field => {
      const source = dataSources.find(s => s.id === field.sourceId);
      const rawData = source?.rawData || [];

      const uniqueValues = new Set<string>();
      rawData.forEach(entry => {
        const rowData = entry.data as Record<string, unknown> | null;
        if (rowData && typeof rowData === 'object') {
          const value = rowData[field.fieldName];
          const strValue = value === null || value === undefined ? 'null' : String(value);
          uniqueValues.add(strValue);
        }
      });

      const sortedValues = Array.from(uniqueValues).sort();
      const valueToCode: Record<string, number> = {};
      const codeToValue: Record<number, string> = {};

      sortedValues.forEach((val, idx) => {
        valueToCode[val] = idx;
        codeToValue[idx] = val;
      });

      return { fieldName: field.fieldName, valueToCode, codeToValue, uniqueCount: sortedValues.length };
    });
  }, [selectedFields, dataSources]);

  // 필드별 통계
  const fieldStats = useMemo(() => {
    return selectedFields.map((field, fieldIdx) => {
      const source = dataSources.find(s => s.id === field.sourceId);
      const rawData = source?.rawData || [];
      const rawDataCount = rawData.length;
      const encoding = encodingMaps[fieldIdx];

      const valueCounts: Record<string, number> = {};
      rawData.forEach(entry => {
        const rowData = entry.data as Record<string, unknown> | null;
        if (rowData && typeof rowData === 'object') {
          const value = rowData[field.fieldName];
          const strValue = value === null || value === undefined ? 'null' : String(value);
          valueCounts[strValue] = (valueCounts[strValue] || 0) + 1;
        }
      });

      const statusColors = ['#10b981', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4', '#84cc16'];
      const statusCounts = Object.entries(valueCounts)
        .sort((a, b) => b[1] - a[1])
        .map(([name, value], idx) => ({
          name,
          value,
          color: statusColors[idx % statusColors.length],
          code: encoding?.valueToCode[name] ?? idx
        }));

      const uniqueValues = Object.keys(valueCounts).length;
      const mostFrequent = statusCounts[0]?.name || '-';
      const mostFrequentCode = statusCounts[0]?.code ?? -1;

      let changeCount = 0;
      let prevValue: unknown = undefined;
      rawData.forEach(entry => {
        const rowData = entry.data as Record<string, unknown> | null;
        if (rowData && typeof rowData === 'object') {
          const currentValue = rowData[field.fieldName];
          if (prevValue !== undefined && prevValue !== currentValue) {
            changeCount++;
          }
          prevValue = currentValue;
        }
      });

      return {
        fieldName: field.fieldName,
        mappingType: field.mappingType,
        totalCount: rawDataCount,
        uniqueValues,
        statusCounts,
        mostFrequent,
        mostFrequentCode,
        changeCount,
        encoding,
      };
    });
  }, [selectedFields, dataSources, encodingMaps]);

  // 시간대별 이벤트 데이터
  const hourlyEventData = useMemo(() => {
    if (selectedFields.length === 0) {
      return Array.from({ length: 24 }, (_, i) => ({ hour: `${i}시`, events: 0, alarms: 0 }));
    }

    const hourCounts: Record<number, { events: number; alarms: number }> = {};
    for (let i = 0; i < 24; i++) {
      hourCounts[i] = { events: 0, alarms: 0 };
    }

    selectedFields.forEach(field => {
      const source = dataSources.find(s => s.id === field.sourceId);
      const rawData = source?.rawData || [];
      const fieldConfig = source?.analysisFields?.find(f => f.key === field.fieldName);
      const isAlarm = field.mappingType === 'event' || fieldConfig?.mappingType === 'event';

      rawData.forEach(entry => {
        const timeField = entry.timestamp;
        if (timeField) {
          try {
            const date = new Date(timeField);
            const hour = date.getHours();
            if (!isNaN(hour) && hour >= 0 && hour < 24) {
              if (isAlarm) {
                hourCounts[hour].alarms++;
              } else {
                hourCounts[hour].events++;
              }
            }
          } catch {
            // 날짜 파싱 실패 시 무시
          }
        }
      });
    });

    return Array.from({ length: 24 }, (_, i) => ({
      hour: `${i}시`,
      events: hourCounts[i].events,
      alarms: hourCounts[i].alarms,
    }));
  }, [selectedFields, dataSources]);

  return (
    <div className="static-analysis-layout">
      {/* 왼쪽 사이드바 */}
      <AnalysisSidebar
        title="정적 데이터 분석"
        categories={ANALYSIS_CATEGORIES}
        expandedCategory={expandedCategory}
        onCategoryToggle={setExpandedCategory}
        activeTools={activeTools}
        onAddTool={addTool}
        onRemoveTool={removeTool}
        loading={loading}
        analyzing={analyzing}
        onRefresh={handleRefresh}
        onSave={handleSaveAnalysis}
        saveDisabled={selectedFields.length === 0 || activeTools.length === 0}
        saveLabel="분석방법 저장"
      >
        {/* 그룹화 단위 */}
        <div className="sidebar-section">
          <label className="sidebar-label">
            <Filter size={14} />
            그룹화 단위
          </label>
          <div className="time-range-buttons">
            {(['hour', 'day', 'week'] as const).map(unit => (
              <button
                key={unit}
                className={`time-btn ${groupBy === unit ? 'active' : ''}`}
                onClick={() => setGroupBy(unit)}
              >
                {unit === 'hour' ? '시간' : unit === 'day' ? '일' : '주'}
              </button>
            ))}
          </div>
        </div>

        {/* 시각화 플롯 선택 */}
        <div className="sidebar-section">
          <label className="sidebar-label">
            <PieChartIcon size={14} />
            시각화 플롯
          </label>
          <div className="plot-grid">
            {AVAILABLE_PLOTS.map(plot => {
              const PlotIcon = plot.icon;
              const isActive = activePlots.includes(plot.id);
              return (
                <button
                  key={plot.id}
                  className={`plot-btn ${isActive ? 'active' : ''}`}
                  onClick={() => {
                    if (isActive) {
                      setActivePlots(prev => prev.filter(p => p !== plot.id));
                    } else {
                      setActivePlots(prev => [...prev, plot.id]);
                    }
                  }}
                  title={plot.description}
                >
                  <PlotIcon size={14} />
                  <span>{plot.name}</span>
                  {isActive && <X size={10} className="plot-x" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* 옵션 */}
        <div className="sidebar-section">
          <label className="sidebar-label">옵션</label>
          <label className="checkbox-option">
            <input type="checkbox" checked={showStats} onChange={e => setShowStats(e.target.checked)} />
            <span>통계 표시</span>
          </label>
        </div>
      </AnalysisSidebar>

      {/* 메인 콘텐츠 영역 */}
      <main className="analysis-main-content">
        {/* 로딩 상태 */}
        {loading && (
          <EmptyState
            icon={<Loader2 size={48} />}
            title="데이터 로딩 중..."
            loading
          />
        )}

        {/* 필드 선택 영역 */}
        {!loading && availableFields.length > 0 && (
          <section className="card field-selector-compact">
            <div className="field-selector-header">
              <h3>
                <Filter size={16} />
                분석 필드
                <span className="badge-sm">{selectedFields.length}/{availableFields.length}</span>
              </h3>
              <button className="btn btn-ghost btn-xs" onClick={() => {
                if (selectedFields.length === availableFields.length) {
                  setSelectedFields([]);
                } else {
                  const allFields = availableFields.map((field, idx) => ({
                    ...field,
                    color: CHART_COLORS[idx % CHART_COLORS.length],
                    visible: true,
                  }));
                  setSelectedFields(allFields);
                }
              }}>
                {selectedFields.length === availableFields.length ? '해제' : '모두'}
              </button>
            </div>
            <div className="field-chips-wrapper">
              {Object.entries(fieldsBySource).map(([sourceId, { sourceName, fields }]) => {
                const selectedInSource = selectedFields.filter(f => f.sourceId === sourceId).length;
                const allSelected = selectedInSource === fields.length;
                return (
                  <div key={sourceId} className="source-field-group">
                    <div
                      className="source-group-header"
                      onClick={() => selectAllFieldsInSource(sourceId)}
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
                      {fields.map((field) => {
                        const isSelected = selectedFields.some(
                          f => f.sourceId === field.sourceId && f.fieldName === field.fieldName
                        );
                        const sf = selectedFields.find(
                          f => f.sourceId === field.sourceId && f.fieldName === field.fieldName
                        );
                        const typeColor = FIELD_TYPE_COLORS[field.mappingType || ''] || '#64748b';
                        return (
                          <button
                            key={field.fieldName}
                            className={`field-chip-static ${isSelected ? 'selected' : ''}`}
                            onClick={() => toggleField(field)}
                            style={isSelected ? { borderColor: sf?.color, background: `${sf?.color}15` } : {}}
                          >
                            {isSelected && <span className="color-dot-sm" style={{ background: sf?.color }} />}
                            <span className="field-type-badge" style={{ background: typeColor }}>
                              {FIELD_TYPE_ABBR[field.mappingType || 'unknown'] || '?'}
                            </span>
                            <span>{field.fieldName}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {/* 선택된 필드 컨트롤 */}
              {selectedFields.length > 0 && (
                <div className="selected-fields-bar">
                  {selectedFields.map((sf, idx) => {
                    const typeColor = FIELD_TYPE_COLORS[sf.mappingType || ''] || '#64748b';
                    return (
                      <div key={`${sf.sourceId}-${sf.fieldName}`} className="field-control-chip">
                        <span className="color-dot-sm" style={{ background: sf.color }} />
                        <span className="field-type-badge-sm" style={{ background: typeColor }}>
                          {FIELD_TYPE_ABBR[sf.mappingType || 'unknown'] || '?'}
                        </span>
                        <span className="field-name-sm">{sf.fieldName}</span>
                        <button
                          className={`ctrl-btn ${sf.visible ? '' : 'off'}`}
                          onClick={() => toggleFieldVisibility(idx)}
                          title={sf.visible ? '숨기기' : '표시'}
                        >
                          {sf.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                        </button>
                        <button
                          className="ctrl-btn remove"
                          onClick={() => toggleField({ sourceId: sf.sourceId, sourceName: sf.sourceName, fieldName: sf.fieldName })}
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
        )}

        {/* 필드 없을 때 메시지 */}
        {!loading && availableFields.length === 0 && (
          <EmptyState
            icon={<AlertTriangle size={48} />}
            title="정적 데이터 필드가 없습니다"
            description="API 연결 페이지에서 필드를 '상태', '이벤트', '알람', '라벨' 타입으로 설정해주세요"
          />
        )}

        {/* 분석 결과 영역 */}
        {!loading && selectedFields.length > 0 && (
          <>
            {/* 통계 카드 */}
            {showStats && fieldStats.length > 0 && (
              <section className="stats-row">
                {fieldStats.map((stat, idx) => {
                  const sf = selectedFields[idx];
                  if (!sf?.visible) return null;

                  return (
                    <div key={stat.fieldName} className="stat-card" style={{ '--accent': sf.color } as React.CSSProperties}>
                      <div className="stat-card-header">
                        <span className="color-indicator" style={{ background: sf.color }} />
                        <span className="stat-field-name">{stat.fieldName}</span>
                        <span className="stat-field-type">{stat.mappingType}</span>
                      </div>
                      <div className="stat-card-body">
                        <div className="stat-row">
                          <span className="stat-label">총 레코드</span>
                          <span className="stat-value">{stat.totalCount.toLocaleString()}</span>
                        </div>
                        <div className="stat-row">
                          <span className="stat-label">고유값</span>
                          <span className="stat-value">{stat.uniqueValues}</span>
                        </div>
                        <div className="stat-row">
                          <span className="stat-label">최빈값</span>
                          <span className="stat-value highlight">
                            <span className="encoded-badge">{stat.mostFrequentCode}</span>
                            {stat.mostFrequent}
                          </span>
                        </div>
                        <div className="stat-row">
                          <span className="stat-label">상태 변화</span>
                          <span className="stat-value">{stat.changeCount}회</span>
                        </div>
                      </div>

                      {/* 인코딩 맵핑 테이블 */}
                      <div className="encoding-table">
                        <div className="encoding-table-header">
                          <span>코드</span>
                          <span>값</span>
                          <span>빈도</span>
                        </div>
                        <div className="encoding-table-body">
                          {stat.statusCounts.map((sc) => (
                            <div key={sc.code} className="encoding-row">
                              <span className="encoding-code">{sc.code}</span>
                              <span className="encoding-value" style={{ color: sc.color }}>{sc.name}</span>
                              <span className="encoding-count">{sc.value.toLocaleString()}</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* 미니 파이 차트 */}
                      <div className="stat-mini-chart">
                        <ResponsiveContainer width="100%" height={80}>
                          <PieChart>
                            <Pie
                              data={stat.statusCounts}
                              dataKey="value"
                              nameKey="name"
                              cx="50%"
                              cy="50%"
                              innerRadius={20}
                              outerRadius={35}
                            >
                              {stat.statusCounts.map((entry, i) => (
                                <Cell key={i} fill={entry.color} />
                              ))}
                            </Pie>
                          </PieChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  );
                })}
              </section>
            )}

            {/* 시간대별 이벤트 차트 */}
            {activePlots.includes('hourly_bar') && (
              <ChartSection
                title="시간대별 이벤트 분포"
                icon={<BarChart3 size={18} />}
                onRemove={() => setActivePlots(prev => prev.filter(p => p !== 'hourly_bar'))}
                actions={
                  <div className="chart-legend">
                    <span className="legend-item">
                      <span className="legend-dot" style={{ background: '#3b82f6' }} />
                      이벤트
                    </span>
                    <span className="legend-item">
                      <span className="legend-dot" style={{ background: '#ef4444' }} />
                      알람
                    </span>
                  </div>
                }
              >
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={hourlyEventData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-light)" />
                    <XAxis dataKey="hour" tick={{ fontSize: 11 }} stroke="var(--text-tertiary)" />
                    <YAxis tick={{ fontSize: 11 }} stroke="var(--text-tertiary)" />
                    <Tooltip
                      contentStyle={{
                        background: 'var(--bg-card)',
                        border: '1px solid var(--border-light)',
                        borderRadius: '8px',
                        boxShadow: '0 4px 12px rgba(0,0,0,0.1)'
                      }}
                    />
                    <Bar dataKey="events" name="이벤트" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="alarms" name="알람" fill="#ef4444" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </ChartSection>
            )}

            {/* 누적 막대그래프 */}
            {activePlots.includes('stacked_bar') && fieldStats.length > 0 && (
              <ChartSection
                title="상태별 누적 분포"
                icon={<BarChart3 size={18} />}
                onRemove={() => setActivePlots(prev => prev.filter(p => p !== 'stacked_bar'))}
              >
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart
                    data={fieldStats.map(fs => ({
                      name: fs.fieldName,
                      ...Object.fromEntries(fs.statusCounts.map(sc => [sc.name, sc.value]))
                    }))}
                    layout="vertical"
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-light)" />
                    <XAxis type="number" tick={{ fontSize: 11 }} stroke="var(--text-tertiary)" />
                    <YAxis dataKey="name" type="category" tick={{ fontSize: 11 }} stroke="var(--text-tertiary)" width={100} />
                    <Tooltip
                      contentStyle={{
                        background: 'var(--bg-card)',
                        border: '1px solid var(--border-light)',
                        borderRadius: '8px',
                      }}
                    />
                    <Legend />
                    {fieldStats[0]?.statusCounts.map((sc, idx) => (
                      <Bar key={sc.name} dataKey={sc.name} stackId="a" fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </ChartSection>
            )}

            {/* 상태 분포 파이 차트 */}
            {activePlots.includes('pie_chart') && fieldStats[0] && (
              <ChartSection
                title="상태 분포"
                icon={<PieChartIcon size={18} />}
                onRemove={() => setActivePlots(prev => prev.filter(p => p !== 'pie_chart'))}
                className="pie-section"
              >
                <ResponsiveContainer width="100%" height={300}>
                  <PieChart>
                    <Pie
                      data={fieldStats[0].statusCounts}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      outerRadius={100}
                      label={({ name, percent }) => `${name ?? ''} ${((percent ?? 0) * 100).toFixed(0)}%`}
                    >
                      {fieldStats[0].statusCounts.map((entry, i) => (
                        <Cell key={i} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              </ChartSection>
            )}

            {/* 컨퓨전 매트릭스 (상태 전이 행렬) */}
            {activePlots.includes('confusion_matrix') && fieldStats[0] && (
              <ChartSection
                title="상태 전이 행렬 (컨퓨전 매트릭스)"
                icon={<GitBranch size={18} />}
                onRemove={() => setActivePlots(prev => prev.filter(p => p !== 'confusion_matrix'))}
              >
                <div className="confusion-matrix-container">
                  {(() => {
                    const statesWithCodes = fieldStats[0].statusCounts.map(sc => ({
                      name: sc.name,
                      code: sc.code
                    }));
                    const matrix: Record<string, Record<string, number>> = {};
                    statesWithCodes.forEach(from => {
                      matrix[from.name] = {};
                      statesWithCodes.forEach(to => {
                        matrix[from.name][to.name] = 0;
                      });
                    });

                    const source = dataSources.find(s => s.id === selectedFields[0].sourceId);
                    const rawData = source?.rawData || [];
                    let prevState: string | null = null;
                    rawData.forEach(entry => {
                      const rowData = entry.data as Record<string, unknown> | null;
                      if (rowData && typeof rowData === 'object') {
                        const currentState = String(rowData[selectedFields[0].fieldName] ?? 'null');
                        if (prevState && matrix[prevState] && matrix[prevState][currentState] !== undefined) {
                          matrix[prevState][currentState]++;
                        }
                        prevState = currentState;
                      }
                    });

                    const maxValue = Math.max(...statesWithCodes.flatMap(from => statesWithCodes.map(to => matrix[from.name]?.[to.name] || 0)), 1);

                    return (
                      <div className="matrix-grid" style={{ gridTemplateColumns: `100px repeat(${statesWithCodes.length}, 80px)` }}>
                        <div className="matrix-corner">From ↓ / To →</div>
                        {statesWithCodes.map(to => (
                          <div key={`header-${to.code}`} className="matrix-header">
                            <span className="matrix-code">{to.code}</span>
                            <span className="matrix-label" title={to.name}>{to.name.length > 6 ? to.name.slice(0, 6) + '…' : to.name}</span>
                          </div>
                        ))}
                        {statesWithCodes.map(from => (
                          <React.Fragment key={`row-${from.code}`}>
                            <div className="matrix-row-header">
                              <span className="matrix-code">{from.code}</span>
                              <span className="matrix-label" title={from.name}>{from.name.length > 6 ? from.name.slice(0, 6) + '…' : from.name}</span>
                            </div>
                            {statesWithCodes.map(to => {
                              const value = matrix[from.name]?.[to.name] || 0;
                              const intensity = value / maxValue;
                              return (
                                <div
                                  key={`${from.code}-${to.code}`}
                                  className="matrix-cell"
                                  style={{
                                    background: `rgba(59, 130, 246, ${intensity * 0.8})`,
                                    color: intensity > 0.5 ? 'white' : 'var(--text-main)'
                                  }}
                                  title={`[${from.code}] ${from.name} → [${to.code}] ${to.name}: ${value}회`}
                                >
                                  {value}
                                </div>
                              );
                            })}
                          </React.Fragment>
                        ))}
                      </div>
                    );
                  })()}
                </div>
                {/* 인코딩 레전드 */}
                <div className="matrix-legend">
                  <span className="legend-title">코드 매핑:</span>
                  {fieldStats[0].statusCounts.map(sc => (
                    <span key={sc.code} className="legend-chip" style={{ borderColor: sc.color }}>
                      <span className="legend-code">{sc.code}</span>
                      <span className="legend-text">{sc.name}</span>
                    </span>
                  ))}
                </div>
              </ChartSection>
            )}
          </>
        )}
      </main>

      <style>{`
        /* 메인 레이아웃 */
        .static-analysis-layout {
          display: flex;
          gap: 24px;
          min-height: calc(100vh - 220px);
        }

        /* 메인 콘텐츠 영역 */
        .analysis-main-content {
          flex: 1;
          display: flex;
          flex-direction: column;
          gap: 20px;
          min-width: 0;
        }

        /* 플롯 그리드 */
        .plot-grid {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .plot-btn {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 8px 12px;
          border: 1px solid var(--border-light);
          background: var(--bg-body);
          border-radius: 20px;
          font-size: 12px;
          font-weight: 500;
          color: var(--text-secondary);
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .plot-btn:hover {
          border-color: var(--primary);
          color: var(--primary);
        }

        .plot-btn.active {
          background: var(--primary-bg);
          border-color: var(--primary);
          color: var(--primary);
        }

        .plot-btn .plot-x {
          margin-left: 2px;
          opacity: 0.6;
        }

        /* 필드 선택 영역 */
        .field-selector-compact {
          padding: 0;
          background: var(--bg-card);
          border: 1px solid var(--border-light);
          border-radius: 16px;
          box-shadow: 0 4px 20px rgba(0, 0, 0, 0.05);
          overflow: hidden;
        }

        .field-selector-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 16px 20px;
          background: linear-gradient(135deg, #1e293b 0%, #334155 100%);
          color: white;
        }

        .field-selector-header h3 {
          display: flex;
          align-items: center;
          gap: 10px;
          margin: 0;
          font-size: 15px;
          font-weight: 700;
          color: white;
        }

        .field-selector-header .btn-ghost {
          color: white;
          border-color: rgba(255, 255, 255, 0.3);
          background: transparent;
          border: 1px solid rgba(255, 255, 255, 0.3);
          padding: 6px 12px;
          border-radius: 8px;
          font-size: 12px;
          font-weight: 500;
          cursor: pointer;
        }

        .badge-sm {
          background: rgba(255, 255, 255, 0.2);
          color: white;
          padding: 4px 10px;
          border-radius: 12px;
          font-size: 10px;
          font-weight: 600;
        }

        .field-chips-wrapper {
          padding: 20px;
        }

        .source-field-group {
          margin-bottom: 16px;
        }

        .source-group-header {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 8px 12px;
          background: var(--bg-secondary);
          border-radius: 8px;
          margin-bottom: 10px;
          cursor: pointer;
        }

        .source-group-header svg {
          color: var(--primary);
        }

        .source-group-header > span:first-of-type {
          flex: 1;
          font-size: 13px;
          font-weight: 600;
        }

        .source-selected-count {
          font-size: 11px;
          font-weight: 600;
          color: var(--primary);
          background: var(--primary-bg);
          padding: 2px 8px;
          border-radius: 8px;
        }

        .source-field-count {
          font-size: 11px;
          color: var(--text-tertiary);
          background: var(--bg-body);
          padding: 2px 8px;
          border-radius: 8px;
        }

        .field-chips-compact {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .field-chip-static {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 8px 12px;
          background: var(--bg-body);
          border: 2px solid var(--border-light);
          border-radius: 10px;
          cursor: pointer;
          font-size: 12px;
          font-weight: 500;
          transition: all 0.2s ease;
        }

        .field-chip-static:hover {
          border-color: var(--primary);
        }

        .field-chip-static.selected {
          font-weight: 600;
        }

        .color-dot-sm {
          width: 10px;
          height: 10px;
          border-radius: 50%;
        }

        .field-type-badge {
          width: 18px;
          height: 18px;
          border-radius: 4px;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 10px;
          font-weight: 700;
          color: white;
        }

        .field-type-badge-sm {
          width: 16px;
          height: 16px;
          border-radius: 4px;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 9px;
          font-weight: 700;
          color: white;
        }

        .selected-fields-bar {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          margin-top: 16px;
          padding-top: 16px;
          border-top: 1px solid var(--border-light);
        }

        .field-control-chip {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 8px 12px;
          background: var(--bg-body);
          border: 1px solid var(--border-light);
          border-radius: 10px;
        }

        .field-name-sm {
          font-size: 12px;
          font-weight: 600;
        }

        .ctrl-btn {
          width: 24px;
          height: 24px;
          display: flex;
          align-items: center;
          justify-content: center;
          border: none;
          background: var(--bg-card);
          cursor: pointer;
          color: var(--text-muted);
          border-radius: 6px;
          transition: all 0.2s ease;
        }

        .ctrl-btn:hover {
          background: var(--primary-bg);
          color: var(--primary);
        }

        .ctrl-btn.off {
          opacity: 0.4;
        }

        .ctrl-btn.remove:hover {
          background: var(--danger-bg);
          color: var(--danger);
        }

        /* 통계 카드 */
        .stats-row {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
          gap: 16px;
        }

        .stat-card {
          background: var(--bg-card);
          border: 1px solid var(--border-light);
          border-radius: 16px;
          padding: 20px;
          position: relative;
          overflow: hidden;
        }

        .stat-card::before {
          content: '';
          position: absolute;
          top: 0;
          left: 0;
          right: 0;
          height: 4px;
          background: var(--accent);
        }

        .stat-card-header {
          display: flex;
          align-items: center;
          gap: 10px;
          margin-bottom: 16px;
        }

        .color-indicator {
          width: 12px;
          height: 12px;
          border-radius: 3px;
        }

        .stat-field-name {
          flex: 1;
          font-size: 14px;
          font-weight: 600;
        }

        .stat-field-type {
          font-size: 11px;
          padding: 4px 8px;
          background: var(--bg-secondary);
          border-radius: 4px;
          color: var(--text-tertiary);
          text-transform: uppercase;
        }

        .stat-card-body {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .stat-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
        }

        .stat-label {
          font-size: 12px;
          color: var(--text-secondary);
        }

        .stat-value {
          font-size: 14px;
          font-weight: 600;
        }

        .stat-value.highlight {
          color: var(--primary);
        }

        .stat-mini-chart {
          margin-top: 12px;
          padding-top: 12px;
          border-top: 1px solid var(--border-light);
        }

        /* 인코딩 테이블 */
        .encoding-table {
          margin-top: 12px;
          padding-top: 12px;
          border-top: 1px solid var(--border-light);
        }

        .encoding-table-header {
          display: grid;
          grid-template-columns: 50px 1fr 60px;
          gap: 8px;
          padding: 6px 8px;
          background: var(--bg-secondary);
          border-radius: 6px;
          margin-bottom: 4px;
        }

        .encoding-table-header span {
          font-size: 10px;
          font-weight: 600;
          color: var(--text-tertiary);
          text-transform: uppercase;
        }

        .encoding-table-body {
          max-height: 120px;
          overflow-y: auto;
        }

        .encoding-row {
          display: grid;
          grid-template-columns: 50px 1fr 60px;
          gap: 8px;
          padding: 6px 8px;
          border-bottom: 1px solid var(--border-light);
        }

        .encoding-row:last-child {
          border-bottom: none;
        }

        .encoding-code {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 24px;
          height: 24px;
          background: var(--primary);
          color: white;
          border-radius: 4px;
          font-size: 11px;
          font-weight: 700;
        }

        .encoding-value {
          font-size: 12px;
          font-weight: 500;
          display: flex;
          align-items: center;
        }

        .encoding-count {
          font-size: 11px;
          color: var(--text-secondary);
          text-align: right;
          display: flex;
          align-items: center;
          justify-content: flex-end;
        }

        .encoded-badge {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-width: 20px;
          height: 20px;
          padding: 0 6px;
          background: var(--primary);
          color: white;
          border-radius: 4px;
          font-size: 10px;
          font-weight: 700;
          margin-right: 6px;
        }

        /* 컨퓨전 매트릭스 */
        .confusion-matrix-container {
          padding: 20px;
          overflow-x: auto;
        }

        .matrix-grid {
          display: grid;
          gap: 2px;
          width: fit-content;
          min-width: 100%;
        }

        .matrix-corner {
          background: transparent;
          min-width: 100px;
          height: 50px;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 10px;
          color: var(--text-tertiary);
          font-weight: 500;
        }

        .matrix-header {
          background: var(--bg-secondary);
          padding: 6px 8px;
          text-align: center;
          min-width: 80px;
          border-radius: 4px;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 2px;
        }

        .matrix-row-header {
          background: var(--bg-secondary);
          padding: 6px 8px;
          min-width: 100px;
          border-radius: 4px;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 2px;
        }

        .matrix-code {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 22px;
          height: 22px;
          background: var(--primary);
          color: white;
          border-radius: 4px;
          font-size: 10px;
          font-weight: 700;
          margin-bottom: 2px;
        }

        .matrix-label {
          font-size: 10px;
          color: var(--text-secondary);
          display: block;
          text-align: center;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .matrix-cell {
          min-width: 80px;
          height: 50px;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 14px;
          font-weight: 600;
          border-radius: 4px;
          cursor: pointer;
          transition: transform 0.2s ease;
        }

        .matrix-cell:hover {
          transform: scale(1.05);
          z-index: 1;
        }

        /* 매트릭스 레전드 */
        .matrix-legend {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 8px;
          padding: 16px 20px;
          margin-top: 16px;
          background: var(--bg-secondary);
          border-radius: 8px;
        }

        .legend-title {
          font-size: 12px;
          font-weight: 600;
          color: var(--text-secondary);
          margin-right: 8px;
        }

        .legend-chip {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 4px 10px;
          background: var(--bg-card);
          border: 2px solid;
          border-radius: 16px;
        }

        .legend-code {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-width: 18px;
          height: 18px;
          background: var(--primary);
          color: white;
          border-radius: 4px;
          font-size: 10px;
          font-weight: 700;
        }

        .legend-text {
          font-size: 11px;
          font-weight: 500;
        }

        .pie-section .chart-container {
          display: flex;
          justify-content: center;
        }

        /* 반응형 */
        @media (max-width: 1024px) {
          .static-analysis-layout {
            flex-direction: column;
          }
        }

        @media (max-width: 768px) {
          .stats-row {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </div>
  );
}
