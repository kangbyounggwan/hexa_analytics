import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  PieChart, Pie, Cell
} from 'recharts';
import {
  Bell, Activity, Repeat, List, Radio,
  Loader2, RefreshCw, Plus, Filter,
  AlertTriangle, ChevronRight,
  Settings, X, Eye, EyeOff, Database,
  BarChart3, PieChart as PieChartIcon, GitBranch
} from 'lucide-react';
import { useStore } from '../../store/useStore';
import { useAuth } from '../../App';
import { getDataSources } from '../../services/dataSourceService';
import type { DataSourceConfig, AnalysisTemplateType } from '../../types';

// 분석 카테고리 정의
const ANALYSIS_CATEGORIES = [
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

// 필드 타입별 색상
const FIELD_TYPE_COLORS: Record<string, string> = {
  status: '#10b981',
  event: '#f59e0b',
  text_to_number: '#8b5cf6',
  alarm: '#ef4444',
  label: '#ec4899',
  number: '#3b82f6',
  timestamp: '#06b6d4',
  ignore: '#94a3b8',
  unknown: '#64748b',
};

// 필드 타입 약어
const FIELD_TYPE_ABBR: Record<string, string> = {
  status: 'S',
  event: 'E',
  text_to_number: 'T',
  alarm: 'A',
  label: 'L',
  number: 'N',
  timestamp: 'TS',
  ignore: '-',
  unknown: '?',
};

// 차트 색상
const CHART_COLORS = [
  '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6',
  '#ec4899', '#06b6d4', '#84cc16', '#f97316', '#6366f1'
];

// 사용 가능한 플롯 타입
const AVAILABLE_PLOTS = [
  { id: 'hourly_bar', name: '시간대별 차트', icon: BarChart3, description: '시간대별 이벤트 분포' },
  { id: 'stacked_bar', name: '누적 막대그래프', icon: BarChart3, description: '상태별 누적 분포' },
  { id: 'pie_chart', name: '파이 차트', icon: PieChartIcon, description: '상태 비율 분포' },
  { id: 'confusion_matrix', name: '컨퓨전 매트릭스', icon: GitBranch, description: '상태 전이 행렬' },
  { id: 'heatmap', name: '히트맵', icon: Activity, description: '시간-상태 히트맵' },
  { id: 'treemap', name: '트리맵', icon: BarChart3, description: '계층적 분포' },
] as const;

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

// 인코딩 맵 인터페이스 (텍스트 → 번호)
interface EncodingMap {
  fieldName: string;
  valueToCode: Record<string, number>;  // 텍스트 값 → 숫자 코드
  codeToValue: Record<number, string>;  // 숫자 코드 → 텍스트 값 (역방향)
  uniqueCount: number;
}

// 분석 도구 타입
interface AnalysisTool {
  id: string;
  category: string;
  type: string;
  name: string;
  config: Record<string, unknown>;
}

export default function StaticDataAnalysis() {
  const { addAnalysisTemplate } = useStore();
  const { user } = useAuth();

  // 기본 상태
  const [loading, setLoading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [dataSources, setDataSources] = useState<DataSourceConfig[]>([]);
  const [availableFields, setAvailableFields] = useState<FieldInfo[]>([]);

  // 선택 상태 - 다중 소스 지원
  const [selectedFields, setSelectedFields] = useState<SelectedFieldInfo[]>([]);

  // UI 상태
  const [showStats, setShowStats] = useState(true);
  const [groupBy, setGroupBy] = useState<'hour' | 'day' | 'week'>('hour');

  // 플롯 상태 (추가/삭제 가능한 시각화)
  type PlotType = 'hourly_bar' | 'stacked_bar' | 'pie_chart' | 'confusion_matrix' | 'heatmap' | 'treemap';
  const [activePlots, setActivePlots] = useState<PlotType[]>(['hourly_bar', 'pie_chart']);

  // 분석 도구 상태
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);
  const [activeTools, setActiveTools] = useState<AnalysisTool[]>([]);

  // connectedSources를 나중에 사용할 수 있으므로 주석 처리하지 않음
  const _connectedSources = dataSources.filter(s => s.status === 'connected');
  void _connectedSources; // 미사용 경고 방지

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

  // 필드 데이터 로드 - 정적 데이터만 (시계열 제외)
  const loadFieldData = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const sources = await getDataSources(user.id);
      setDataSources(sources);

      // 정적 데이터 필드만 추출 (number, timestamp 제외)
      const staticFieldTypes = ['status', 'event', 'alarm', 'label', 'text_to_number'];
      const fields: FieldInfo[] = [];
      sources.forEach(source => {
        if (source.analysisFields) {
          source.analysisFields.forEach(field => {
            // 시계열 데이터(number, timestamp)는 제외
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
        grouped[field.sourceId] = {
          sourceName: field.sourceName,
          fields: []
        };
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
      setSelectedFields(prev => [...prev, {
        ...field,
        color,
        visible: true
      }]);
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
      // 해당 소스의 모든 필드 해제
      setSelectedFields(prev => prev.filter(f => f.sourceId !== sourceId));
    } else {
      // 해당 소스의 모든 필드 선택
      const existingOther = selectedFields.filter(f => f.sourceId !== sourceId);
      const newFields = sourceFields.map((field, idx) => ({
        ...field,
        color: CHART_COLORS[(existingOther.length + idx) % CHART_COLORS.length],
        visible: true
      }));
      setSelectedFields([...existingOther, ...newFields]);
    }
  };

  // 전체 필드 선택/해제 - 현재 UI에서 사용하지 않지만 나중을 위해 유지
  void function selectAllFields() {
    if (selectedFields.length === availableFields.length) {
      setSelectedFields([]);
    } else {
      const newFields = availableFields.map((field, idx) => ({
        ...field,
        color: CHART_COLORS[idx % CHART_COLORS.length],
        visible: true
      }));
      setSelectedFields(newFields);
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

    // 상관관계 분석 활성화 시 컨퓨전 매트릭스 자동 추가
    if (category === 'correlation' && !activePlots.includes('confusion_matrix')) {
      setActivePlots(prev => [...prev, 'confusion_matrix']);
    }
    // 패턴 분석 활성화 시 시간대별 차트 자동 추가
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
      // 첫 번째 활성 도구 기반으로 템플릿 생성
      const tool = activeTools[0];
      const analysisType = tool.type as AnalysisTemplateType;

      // 선택된 필드의 소스명 목록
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

  // 필드별 인코딩 맵 생성 (텍스트 → 번호 매핑)
  const encodingMaps = useMemo((): EncodingMap[] => {
    return selectedFields.map(field => {
      const source = dataSources.find(s => s.id === field.sourceId);
      const rawData = source?.rawData || [];

      // 고유값 추출
      const uniqueValues = new Set<string>();
      rawData.forEach(entry => {
        const rowData = entry.data as Record<string, unknown> | null;
        if (rowData && typeof rowData === 'object') {
          const value = rowData[field.fieldName];
          const strValue = value === null || value === undefined ? 'null' : String(value);
          uniqueValues.add(strValue);
        }
      });

      // 정렬 후 번호 부여 (알파벳/숫자 순)
      const sortedValues = Array.from(uniqueValues).sort();
      const valueToCode: Record<string, number> = {};
      const codeToValue: Record<number, string> = {};

      sortedValues.forEach((val, idx) => {
        valueToCode[val] = idx;
        codeToValue[idx] = val;
      });

      return {
        fieldName: field.fieldName,
        valueToCode,
        codeToValue,
        uniqueCount: sortedValues.length,
      };
    });
  }, [selectedFields, dataSources]);

  // 필드별 통계 (실제 rawData 기반 + 인코딩 정보)
  const fieldStats = useMemo(() => {
    return selectedFields.map((field, fieldIdx) => {
      const source = dataSources.find(s => s.id === field.sourceId);
      const rawData = source?.rawData || [];
      const rawDataCount = rawData.length;
      const encoding = encodingMaps[fieldIdx];

      // 실제 데이터에서 필드 값 추출 및 카운트
      const valueCounts: Record<string, number> = {};
      rawData.forEach(entry => {
        // RawDataEntry는 { timestamp, data } 구조
        const rowData = entry.data as Record<string, unknown> | null;
        if (rowData && typeof rowData === 'object') {
          const value = rowData[field.fieldName];
          const strValue = value === null || value === undefined ? 'null' : String(value);
          valueCounts[strValue] = (valueCounts[strValue] || 0) + 1;
        }
      });

      // 상태별 카운트 (실제 데이터) + 인코딩 번호 추가
      const statusColors = ['#10b981', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4', '#84cc16'];
      const statusCounts = Object.entries(valueCounts)
        .sort((a, b) => b[1] - a[1]) // 빈도 내림차순
        .map(([name, value], idx) => ({
          name,
          value,
          color: statusColors[idx % statusColors.length],
          code: encoding?.valueToCode[name] ?? idx  // 인코딩된 숫자 코드
        }));

      // 고유값 수
      const uniqueValues = Object.keys(valueCounts).length;

      // 최빈값
      const mostFrequent = statusCounts[0]?.name || '-';
      const mostFrequentCode = statusCounts[0]?.code ?? -1;

      // 변화 횟수 (값이 바뀌는 횟수)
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
        encoding,  // 인코딩 맵 포함
      };
    });
  }, [selectedFields, dataSources, encodingMaps]);

  // 시간대별 이벤트 데이터 (실제 rawData 기반)
  const hourlyEventData = useMemo(() => {
    if (selectedFields.length === 0) {
      return Array.from({ length: 24 }, (_, i) => ({
        hour: `${i}시`,
        events: 0,
        alarms: 0,
      }));
    }

    // 시간대별 카운트 초기화
    const hourCounts: Record<number, { events: number; alarms: number }> = {};
    for (let i = 0; i < 24; i++) {
      hourCounts[i] = { events: 0, alarms: 0 };
    }

    // 선택된 필드의 데이터 소스에서 시간 기반 분석
    selectedFields.forEach(field => {
      const source = dataSources.find(s => s.id === field.sourceId);
      const rawData = source?.rawData || [];
      const fieldConfig = source?.analysisFields?.find(f => f.key === field.fieldName);
      const isAlarm = field.mappingType === 'event' || fieldConfig?.mappingType === 'event';

      rawData.forEach(entry => {
        // RawDataEntry의 timestamp 사용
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
    <div className="static-analysis-container">
      {/* 사이드바 - 분석 도구 */}
      <aside className="analysis-sidebar">
        {/* 사이드바 헤더 */}
        <div className="sidebar-header">
          <Settings size={18} />
          <span>분석 도구</span>
        </div>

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

        {/* 분석 기법 */}
        <div className="sidebar-section">
          <label className="sidebar-label">
            <GitBranch size={14} />
            분석 기법
          </label>
          <div className="analysis-method-list">
            {ANALYSIS_CATEGORIES.map(category => {
              const CategoryIcon = category.icon;
              const isExpanded = expandedCategory === category.id;
              const activeCount = activeTools.filter(t => t.category === category.id).length;

              return (
                <div key={category.id} className="method-category">
                  <button
                    className={`method-header ${isExpanded ? 'expanded' : ''} ${activeCount > 0 ? 'has-active' : ''}`}
                    onClick={() => setExpandedCategory(isExpanded ? null : category.id)}
                  >
                    <CategoryIcon size={16} style={{ color: category.color }} />
                    <span className="method-name">{category.name}</span>
                    {activeCount > 0 && <span className="active-count">{activeCount}</span>}
                    <ChevronRight size={14} className={`method-chevron ${isExpanded ? 'rotated' : ''}`} />
                  </button>

                  {isExpanded && (
                    <div className="method-tools">
                      {category.tools.map(tool => {
                        const ToolIcon = tool.icon;
                        const isActive = activeTools.some(t => t.type === tool.type);
                        return (
                          <button
                            key={tool.type}
                            className={`method-tool ${isActive ? 'active' : ''}`}
                            onClick={() => {
                              if (isActive) {
                                const toolToRemove = activeTools.find(t => t.type === tool.type);
                                if (toolToRemove) removeTool(toolToRemove.id);
                              } else {
                                addTool(category.id, tool.type, tool.name);
                              }
                            }}
                          >
                            <ToolIcon size={14} />
                            <span>{tool.name}</span>
                            {isActive && <X size={12} className="tool-x" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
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
          <div className="checkbox-options">
            <label className="checkbox-option">
              <input type="checkbox" checked={showStats} onChange={e => setShowStats(e.target.checked)} />
              <span>통계 표시</span>
            </label>
          </div>
        </div>

        {/* 액션 버튼 */}
        <div className="sidebar-actions">
          <button className="btn btn-secondary btn-full" onClick={handleRefresh} disabled={loading}>
            {loading ? <Loader2 size={16} className="spinning" /> : <RefreshCw size={16} />}
            새로고침
          </button>
          <button
            className="btn btn-primary btn-full"
            onClick={handleSaveAnalysis}
            disabled={selectedFields.length === 0 || activeTools.length === 0 || analyzing}
          >
            {analyzing ? <Loader2 size={16} className="spinning" /> : <Plus size={16} />}
            분석방법 저장
          </button>
        </div>
      </aside>

      {/* 메인 콘텐츠 영역 */}
      <main className="analysis-main-content">
        {/* 로딩 상태 */}
        {loading && (
          <div className="loading-overlay">
            <Loader2 size={32} className="spinning" />
            <p>데이터를 불러오는 중...</p>
          </div>
        )}

        {/* 필드 선택 영역 - 시계열 분석과 동일한 방식 */}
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
                  // 전체 선택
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
              {/* 소스별로 그룹화하여 표시 */}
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
          <div className="empty-state-centered">
            <AlertTriangle size={48} />
            <h3>정적 데이터 필드가 없습니다</h3>
            <p>API 연결 페이지에서 필드를 '상태', '이벤트', '알람', '라벨' 타입으로 설정해주세요</p>
          </div>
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
            {selectedFields.length > 0 && activePlots.includes('hourly_bar') && (
              <section className="chart-section">
                <div className="chart-header">
                  <h3>
                    <BarChart3 size={18} />
                    시간대별 이벤트 분포
                  </h3>
                  <div className="chart-actions">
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
                    <button
                      className="chart-remove-btn"
                      onClick={() => setActivePlots(prev => prev.filter(p => p !== 'hourly_bar'))}
                      title="차트 제거"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>
                <div className="chart-container">
                  <ResponsiveContainer width="100%" height={300}>
                    <BarChart data={hourlyEventData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border-light)" />
                      <XAxis
                        dataKey="hour"
                        tick={{ fontSize: 11 }}
                        stroke="var(--text-tertiary)"
                      />
                      <YAxis
                        tick={{ fontSize: 11 }}
                        stroke="var(--text-tertiary)"
                      />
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
                </div>
              </section>
            )}

            {/* 누적 막대그래프 */}
            {selectedFields.length > 0 && activePlots.includes('stacked_bar') && fieldStats.length > 0 && (
              <section className="chart-section">
                <div className="chart-header">
                  <h3>
                    <BarChart3 size={18} />
                    상태별 누적 분포
                  </h3>
                  <button
                    className="chart-remove-btn"
                    onClick={() => setActivePlots(prev => prev.filter(p => p !== 'stacked_bar'))}
                    title="차트 제거"
                  >
                    <X size={14} />
                  </button>
                </div>
                <div className="chart-container">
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
                </div>
              </section>
            )}

            {/* 상태 분포 파이 차트 */}
            {selectedFields.length > 0 && activePlots.includes('pie_chart') && fieldStats[0] && (
              <section className="chart-section">
                <div className="chart-header">
                  <h3>
                    <PieChartIcon size={18} />
                    상태 분포
                  </h3>
                  <button
                    className="chart-remove-btn"
                    onClick={() => setActivePlots(prev => prev.filter(p => p !== 'pie_chart'))}
                    title="차트 제거"
                  >
                    <X size={14} />
                  </button>
                </div>
                <div className="chart-container pie-chart-container">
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
                </div>
              </section>
            )}

            {/* 컨퓨전 매트릭스 (상태 전이 행렬) */}
            {selectedFields.length > 0 && activePlots.includes('confusion_matrix') && fieldStats[0] && (
              <section className="chart-section">
                <div className="chart-header">
                  <h3>
                    <GitBranch size={18} />
                    상태 전이 행렬 (컨퓨전 매트릭스)
                  </h3>
                  <button
                    className="chart-remove-btn"
                    onClick={() => setActivePlots(prev => prev.filter(p => p !== 'confusion_matrix'))}
                    title="차트 제거"
                  >
                    <X size={14} />
                  </button>
                </div>
                <div className="confusion-matrix-container">
                  {(() => {
                    // 상태 전이 행렬 계산 (인코딩 코드 사용)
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

                    // 실제 데이터에서 전이 계산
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
              </section>
            )}
          </>
        )}
      </main>


      <style>{`
        .static-analysis-container {
          display: flex;
          gap: 0;
          min-height: calc(100vh - 160px);
          background: var(--bg-body);
        }

        /* 사이드바 - 시계열 분석 스타일 */
        .analysis-sidebar {
          width: 320px;
          flex-shrink: 0;
          background: var(--bg-card);
          border-radius: 16px;
          margin: 0 0 0 0;
          display: flex;
          flex-direction: column;
          box-shadow: 0 4px 20px rgba(0, 0, 0, 0.05);
          border: 1px solid var(--border-light);
          position: sticky;
          top: 24px;
          height: calc(100vh - 180px);
          overflow-y: auto;
          align-self: flex-start;
        }

        /* 사이드바 헤더 - 보라색 그라데이션 */
        .sidebar-header {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 20px;
          background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%);
          color: white;
          font-size: 16px;
          font-weight: 700;
        }

        .sidebar-section {
          padding: 16px 20px;
          border-bottom: 1px solid var(--border-light);
        }

        .sidebar-section.source-field-section {
          flex: 1;
          overflow-y: auto;
          min-height: 0;
        }

        .sidebar-label {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 13px;
          font-weight: 600;
          color: var(--text-primary);
          margin-bottom: 12px;
        }

        .sidebar-label svg {
          color: var(--text-tertiary);
        }

        .sidebar-label .selected-count {
          background: var(--primary);
          color: white;
          font-size: 11px;
          padding: 2px 8px;
          border-radius: 10px;
          margin-left: auto;
        }

        /* 소스 리스트 스타일 */
        .source-list {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }

        .source-item {
          border: 1px solid var(--border-light);
          border-radius: 10px;
          overflow: hidden;
          background: var(--bg-body);
        }

        .source-header {
          width: 100%;
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 12px 14px;
          border: none;
          background: transparent;
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .source-header:hover {
          background: var(--bg-secondary);
        }

        .source-header.has-selected {
          background: rgba(99, 102, 241, 0.05);
        }

        .source-chevron {
          color: var(--text-tertiary);
          transition: transform 0.2s ease;
        }

        .source-chevron.rotated {
          transform: rotate(90deg);
        }

        .source-name {
          flex: 1;
          font-size: 13px;
          font-weight: 600;
          color: var(--text-primary);
          text-align: left;
        }

        .source-field-count {
          font-size: 11px;
          color: var(--text-tertiary);
          background: var(--bg-secondary);
          padding: 2px 8px;
          border-radius: 8px;
        }

        .source-selected-badge {
          background: var(--primary);
          color: white;
          font-size: 10px;
          font-weight: 700;
          padding: 2px 6px;
          border-radius: 8px;
        }

        .source-fields {
          padding: 10px;
          background: var(--bg-card);
          border-top: 1px solid var(--border-light);
        }

        .source-fields-header {
          display: flex;
          justify-content: flex-end;
          margin-bottom: 8px;
        }

        .btn-select-all {
          font-size: 11px;
          color: var(--primary);
          background: transparent;
          border: none;
          cursor: pointer;
          padding: 4px 8px;
          border-radius: 4px;
          transition: background 0.2s ease;
        }

        .btn-select-all:hover {
          background: var(--primary-bg);
        }

        .source-fields-list {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }

        .source-field-btn {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 8px 10px;
          border: 1px solid var(--border-light);
          background: var(--bg-body);
          border-radius: 8px;
          font-size: 12px;
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .source-field-btn:hover {
          border-color: var(--primary);
        }

        .source-field-btn.selected {
          border-width: 2px;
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
          flex-shrink: 0;
        }

        .field-name-text {
          font-weight: 500;
          color: var(--text-primary);
        }

        .no-sources {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 20px;
          color: var(--text-tertiary);
          font-size: 13px;
          justify-content: center;
        }

        /* 선택된 필드 그룹 스타일 */
        .selected-source-group {
          margin-bottom: 16px;
        }

        .selected-source-group:last-child {
          margin-bottom: 0;
        }

        .selected-source-header {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 12px;
          font-weight: 600;
          color: var(--text-secondary);
          margin-bottom: 8px;
          padding-bottom: 6px;
          border-bottom: 1px solid var(--border-light);
        }

        .selected-source-header svg {
          color: var(--text-tertiary);
        }

        .selected-fields-row {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .source-select {
          width: 100%;
          padding: 12px 14px;
          border: 1px solid var(--border-light);
          border-radius: 10px;
          font-size: 14px;
          background: var(--bg-body);
          color: var(--text-primary);
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .source-select:focus {
          outline: none;
          border-color: var(--primary);
          box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.1);
        }

        /* 시간 범위 / 그룹화 단위 버튼 */
        .time-range-buttons {
          display: flex;
          gap: 6px;
        }

        .time-btn {
          flex: 1;
          padding: 10px 8px;
          border: 1px solid var(--border-light);
          background: var(--bg-body);
          border-radius: 10px;
          font-size: 13px;
          font-weight: 600;
          color: var(--text-secondary);
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .time-btn:hover {
          border-color: var(--primary);
          color: var(--primary);
        }

        .time-btn.active {
          background: var(--primary);
          border-color: var(--primary);
          color: white;
        }

        /* 분석 기법 리스트 - 시계열 분석 스타일 */
        .analysis-method-list {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }

        .method-category {
          border-radius: 10px;
          overflow: hidden;
        }

        .method-header {
          width: 100%;
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 14px 16px;
          background: var(--bg-body);
          border: 1px solid var(--border-light);
          border-radius: 10px;
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .method-header:hover {
          background: var(--bg-secondary);
          border-color: var(--border-color);
        }

        .method-header.expanded {
          border-radius: 10px 10px 0 0;
          border-bottom: none;
        }

        .method-header.has-active {
          border-color: var(--primary);
          background: rgba(99, 102, 241, 0.05);
        }

        .method-name {
          flex: 1;
          font-size: 14px;
          font-weight: 500;
          color: var(--text-primary);
          text-align: left;
        }

        .active-count {
          background: var(--primary);
          color: white;
          font-size: 11px;
          font-weight: 600;
          padding: 2px 8px;
          border-radius: 10px;
        }

        .method-chevron {
          color: var(--text-tertiary);
          transition: transform 0.2s ease;
        }

        .method-chevron.rotated {
          transform: rotate(90deg);
        }

        .method-tools {
          padding: 8px;
          background: var(--bg-body);
          border: 1px solid var(--border-light);
          border-top: none;
          border-radius: 0 0 10px 10px;
          display: flex;
          flex-direction: column;
          gap: 4px;
        }

        .method-tool {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 12px 14px;
          border: 1px solid transparent;
          background: transparent;
          border-radius: 8px;
          cursor: pointer;
          font-size: 13px;
          font-weight: 500;
          color: var(--text-secondary);
          text-align: left;
          transition: all 0.2s ease;
        }

        .method-tool:hover {
          background: var(--bg-card);
          color: var(--text-primary);
        }

        .method-tool.active {
          background: var(--primary-bg);
          border-color: var(--primary);
          color: var(--primary);
        }

        .method-tool .tool-x {
          margin-left: auto;
          opacity: 0.6;
        }

        .method-tool.active .tool-x {
          opacity: 1;
        }

        /* 시각화 플롯 그리드 */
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

        .plot-btn.active .plot-x {
          opacity: 1;
        }

        /* 체크박스 옵션 */
        .checkbox-options {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }

        .checkbox-option {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 13px;
          color: var(--text-secondary);
          cursor: pointer;
        }

        .checkbox-option input {
          width: 18px;
          height: 18px;
          accent-color: var(--primary);
        }

        /* 사이드바 액션 버튼 */
        .sidebar-actions {
          padding: 16px 20px;
          margin-top: auto;
          display: flex;
          flex-direction: column;
          gap: 10px;
          background: var(--bg-body);
          border-top: 1px solid var(--border-light);
          flex-shrink: 0;
        }

        .btn-full {
          width: 100%;
          justify-content: center;
          padding: 12px 16px;
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 14px;
          font-weight: 600;
          border-radius: 10px;
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .btn-secondary {
          background: var(--bg-card);
          border: 1px solid var(--border-light);
          color: var(--text-primary);
        }

        .btn-secondary:hover {
          background: var(--bg-secondary);
          border-color: var(--border-color);
        }

        .btn-primary {
          background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%);
          border: none;
          color: white;
        }

        .btn-primary:hover {
          opacity: 0.9;
        }

        .btn-primary:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        /* 메인 콘텐츠 */
        .analysis-main-content {
          flex: 1;
          padding: 24px;
          display: flex;
          flex-direction: column;
          gap: 24px;
        }

        .loading-overlay {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          height: 100%;
          gap: 16px;
          color: var(--text-secondary);
        }

        .empty-state-centered {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          height: 100%;
          gap: 12px;
          text-align: center;
          color: var(--text-secondary);
        }

        .empty-state-centered svg {
          color: var(--text-tertiary);
        }

        .empty-state-centered h3 {
          margin: 0;
          font-size: 18px;
          color: var(--text-primary);
        }

        .empty-state-centered p {
          margin: 0;
          font-size: 14px;
          line-height: 1.6;
        }

        /* 필드 선택 영역 */
        .field-selector-compact {
          background: var(--bg-card);
          border: 1px solid var(--border-light);
          border-radius: 16px;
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
        }

        .badge-sm {
          background: rgba(255, 255, 255, 0.2);
          padding: 4px 10px;
          border-radius: 12px;
          font-size: 10px;
          font-weight: 600;
        }

        .field-selector-header .btn-ghost {
          color: white;
          border-color: rgba(255, 255, 255, 0.3);
        }

        .field-chips-wrapper {
          padding: 20px;
        }

        .field-chips-compact {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .field-chip-sm {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 8px 12px;
          border: 1px solid var(--border-light);
          background: var(--bg-body);
          border-radius: 8px;
          font-size: 12px;
          font-weight: 500;
          color: var(--text-primary);
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .field-chip-sm:hover {
          border-color: var(--primary);
        }

        .field-chip-sm.selected {
          border-width: 2px;
        }

        .color-dot-sm {
          width: 8px;
          height: 8px;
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

        .selected-fields-bar {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: 16px;
          padding-top: 16px;
          border-top: 1px solid var(--border-light);
        }

        .field-control-chip {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 6px 10px;
          background: var(--bg-secondary);
          border-radius: 8px;
        }

        .field-name-sm {
          font-size: 11px;
          font-weight: 500;
          color: var(--text-primary);
        }

        .ctrl-btn {
          background: none;
          border: none;
          padding: 4px;
          cursor: pointer;
          color: var(--text-tertiary);
          display: flex;
          border-radius: 4px;
          transition: all 0.2s ease;
        }

        .ctrl-btn:hover {
          background: var(--bg-body);
          color: var(--text-primary);
        }

        .ctrl-btn.off {
          opacity: 0.5;
        }

        .ctrl-btn.remove:hover {
          background: #fee2e2;
          color: #dc2626;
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
          color: var(--text-primary);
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
          color: var(--text-primary);
        }

        .stat-value.highlight {
          color: var(--accent);
        }

        .stat-mini-chart {
          margin-top: 12px;
          padding-top: 12px;
          border-top: 1px solid var(--border-light);
        }

        /* 차트 섹션 */
        .chart-section {
          background: var(--bg-card);
          border: 1px solid var(--border-light);
          border-radius: 16px;
          padding: 24px;
        }

        .chart-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 20px;
        }

        .chart-header h3 {
          display: flex;
          align-items: center;
          gap: 10px;
          margin: 0;
          font-size: 16px;
          font-weight: 600;
          color: var(--text-primary);
        }

        .chart-header h3 svg {
          color: var(--primary);
        }

        .chart-legend {
          display: flex;
          gap: 16px;
        }

        .legend-item {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 12px;
          color: var(--text-secondary);
        }

        .legend-dot {
          width: 10px;
          height: 10px;
          border-radius: 2px;
        }

        .chart-container {
          width: 100%;
        }

        .pie-chart-container {
          display: flex;
          justify-content: center;
        }

        .spinning {
          animation: spin 1s linear infinite;
        }

        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }

        /* 반응형 */
        @media (max-width: 1200px) {
          .static-analysis-container {
            flex-direction: column;
            height: auto;
          }

          .analysis-sidebar {
            width: 100%;
            border-right: none;
            border-bottom: 1px solid var(--border-light);
            max-height: 400px;
          }

          .sidebar-actions {
            flex-direction: row;
          }
        }

        @media (max-width: 768px) {
          .stats-row {
            grid-template-columns: 1fr;
          }
        }

        /* 플롯 선택기 */
        .plot-selector {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }

        .plot-toggle {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 8px 12px;
          border: 1px solid var(--border-light);
          background: var(--bg-card);
          border-radius: 8px;
          font-size: 12px;
          cursor: pointer;
          transition: all 0.2s ease;
          color: var(--text-secondary);
        }

        .plot-toggle:hover {
          border-color: var(--primary);
          color: var(--primary);
        }

        .plot-toggle.active {
          background: var(--primary-bg);
          border-color: var(--primary);
          color: var(--primary);
        }

        .plot-toggle .remove-icon {
          margin-left: 4px;
          opacity: 0.6;
        }

        .plot-toggle:hover .remove-icon {
          opacity: 1;
        }

        /* 차트 액션 */
        .chart-actions {
          display: flex;
          align-items: center;
          gap: 16px;
        }

        .chart-remove-btn {
          width: 28px;
          height: 28px;
          display: flex;
          align-items: center;
          justify-content: center;
          background: var(--bg-secondary);
          border: none;
          border-radius: 6px;
          cursor: pointer;
          color: var(--text-tertiary);
          transition: all 0.2s ease;
        }

        .chart-remove-btn:hover {
          background: #fee2e2;
          color: #ef4444;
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
          min-width: 80px;
          height: 40px;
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

        /* 인코딩 배지 */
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
          transition: background 0.2s ease;
        }

        .encoding-row:last-child {
          border-bottom: none;
        }

        .encoding-row:hover {
          background: var(--bg-body);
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
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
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

        /* 매트릭스 코드/라벨 */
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
          color: var(--text-primary);
        }

        /* 메인 영역 필드 선택기 */
        .field-selector-main {
          background: var(--bg-card);
          border: 1px solid var(--border-light);
          border-radius: 16px;
          overflow: hidden;
        }

        .field-selector-main .field-selector-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 16px 24px;
          background: linear-gradient(135deg, #1e40af 0%, #3b82f6 100%);
          color: white;
        }

        .field-selector-main .field-selector-header h3 {
          display: flex;
          align-items: center;
          gap: 10px;
          margin: 0;
          font-size: 16px;
          font-weight: 700;
        }

        .badge-primary {
          background: rgba(255, 255, 255, 0.2);
          padding: 4px 12px;
          border-radius: 12px;
          font-size: 12px;
          font-weight: 600;
          margin-left: 8px;
        }

        .btn-ghost {
          background: transparent;
          border: 1px solid rgba(255, 255, 255, 0.3);
          color: white;
          padding: 6px 12px;
          border-radius: 8px;
          font-size: 12px;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .btn-ghost:hover {
          background: rgba(255, 255, 255, 0.1);
          border-color: rgba(255, 255, 255, 0.5);
        }

        .btn-xs {
          padding: 4px 10px;
          font-size: 11px;
        }

        .no-fields-message {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 10px;
          padding: 32px;
          color: var(--text-tertiary);
          font-size: 14px;
        }

        .no-fields-message svg {
          color: #f59e0b;
        }

        /* 소스-필드 그리드 */
        .source-field-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
          gap: 16px;
          padding: 20px;
        }

        .source-card {
          background: var(--bg-body);
          border: 1px solid var(--border-light);
          border-radius: 12px;
          overflow: hidden;
          transition: all 0.2s ease;
        }

        .source-card:hover {
          border-color: var(--primary);
          box-shadow: 0 4px 12px rgba(99, 102, 241, 0.1);
        }

        .source-card-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 14px 16px;
          background: var(--bg-secondary);
          border-bottom: 1px solid var(--border-light);
        }

        .source-info {
          display: flex;
          align-items: center;
          gap: 10px;
        }

        .source-info svg {
          color: var(--primary);
        }

        .source-title {
          font-size: 14px;
          font-weight: 600;
          color: var(--text-primary);
        }

        .source-count {
          font-size: 11px;
          color: var(--text-tertiary);
          background: var(--bg-card);
          padding: 3px 8px;
          border-radius: 10px;
        }

        .btn-select-source {
          background: transparent;
          border: 1px solid var(--border-light);
          color: var(--text-secondary);
          padding: 6px 12px;
          border-radius: 8px;
          font-size: 11px;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .btn-select-source:hover {
          border-color: var(--primary);
          color: var(--primary);
        }

        .btn-select-source.all-selected {
          background: var(--primary-bg);
          border-color: var(--primary);
          color: var(--primary);
        }

        .source-card-fields {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          padding: 16px;
        }

        /* 필드 선택 버튼 */
        .field-select-btn {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 10px 14px;
          border: 2px solid var(--border-light);
          background: var(--bg-card);
          border-radius: 10px;
          font-size: 13px;
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .field-select-btn:hover {
          border-color: var(--primary);
          transform: translateY(-1px);
        }

        .field-select-btn.selected {
          box-shadow: 0 2px 8px rgba(99, 102, 241, 0.15);
        }

        .field-color-dot {
          width: 10px;
          height: 10px;
          border-radius: 50%;
          flex-shrink: 0;
        }

        .field-type-indicator {
          width: 20px;
          height: 20px;
          border-radius: 5px;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 10px;
          font-weight: 700;
          color: white;
          flex-shrink: 0;
        }

        .field-select-name {
          font-weight: 500;
          color: var(--text-primary);
        }

        .field-actions {
          display: flex;
          align-items: center;
          gap: 4px;
          margin-left: 4px;
        }

        .field-action-btn {
          width: 24px;
          height: 24px;
          display: flex;
          align-items: center;
          justify-content: center;
          background: var(--bg-secondary);
          border: none;
          border-radius: 6px;
          cursor: pointer;
          color: var(--text-secondary);
          transition: all 0.2s ease;
        }

        .field-action-btn:hover {
          background: var(--bg-body);
          color: var(--text-primary);
        }

        .field-action-btn.off {
          opacity: 0.5;
        }

        /* 선택된 필드 요약 바 */
        .selected-fields-summary {
          background: var(--bg-card);
          border: 1px solid var(--border-light);
          border-radius: 12px;
          padding: 16px 20px;
          display: flex;
          align-items: center;
          gap: 16px;
        }

        .summary-label {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 13px;
          font-weight: 600;
          color: var(--text-secondary);
          flex-shrink: 0;
        }

        .summary-chips {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          flex: 1;
        }

        .summary-chip {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 6px 10px;
          background: var(--bg-body);
          border: 2px solid;
          border-radius: 20px;
        }

        .chip-color {
          width: 8px;
          height: 8px;
          border-radius: 50%;
        }

        .chip-type {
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

        .chip-name {
          font-size: 12px;
          font-weight: 500;
          color: var(--text-primary);
        }

        .chip-btn {
          width: 20px;
          height: 20px;
          display: flex;
          align-items: center;
          justify-content: center;
          background: transparent;
          border: none;
          border-radius: 4px;
          cursor: pointer;
          color: var(--text-tertiary);
          transition: all 0.2s ease;
          padding: 0;
        }

        .chip-btn:hover {
          background: var(--bg-secondary);
          color: var(--text-primary);
        }

        .chip-btn.off {
          opacity: 0.5;
        }

        .chip-btn.remove:hover {
          background: #fee2e2;
          color: #ef4444;
        }

        /* 필드 선택 바 (상단 고정) */
        .field-selector-bar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          padding: 14px 20px;
          background: var(--bg-card);
          border: 1px solid var(--border-light);
          border-radius: 12px;
          position: sticky;
          top: 0;
          z-index: 10;
        }

        .selector-bar-left {
          display: flex;
          align-items: center;
          gap: 12px;
          flex: 1;
          min-width: 0;
        }

        .selector-bar-left > svg {
          color: var(--primary);
          flex-shrink: 0;
        }

        .selector-bar-title {
          font-size: 14px;
          font-weight: 600;
          color: var(--text-primary);
          flex-shrink: 0;
        }

        .no-field-hint {
          font-size: 13px;
          color: var(--text-tertiary);
        }

        .selected-chips-inline {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          flex: 1;
          min-width: 0;
        }

        .chip-inline {
          display: flex;
          align-items: center;
          gap: 4px;
          padding: 4px 8px;
          background: var(--bg-body);
          border: 2px solid;
          border-radius: 16px;
          font-size: 11px;
        }

        .chip-color-sm {
          width: 6px;
          height: 6px;
          border-radius: 50%;
        }

        .chip-type-sm {
          width: 14px;
          height: 14px;
          border-radius: 3px;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 8px;
          font-weight: 700;
          color: white;
        }

        .chip-name-sm {
          font-weight: 500;
          color: var(--text-primary);
          max-width: 100px;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .chip-btn-sm {
          width: 16px;
          height: 16px;
          display: flex;
          align-items: center;
          justify-content: center;
          background: transparent;
          border: none;
          border-radius: 3px;
          cursor: pointer;
          color: var(--text-tertiary);
          padding: 0;
          transition: all 0.15s ease;
        }

        .chip-btn-sm:hover {
          background: var(--bg-secondary);
          color: var(--text-primary);
        }

        .chip-btn-sm.off {
          opacity: 0.5;
        }

        .chip-btn-sm.remove:hover {
          background: #fee2e2;
          color: #ef4444;
        }

        .selector-bar-right {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-shrink: 0;
        }

        .btn-clear-all {
          padding: 6px 12px;
          background: transparent;
          border: 1px solid var(--border-light);
          border-radius: 8px;
          font-size: 12px;
          font-weight: 500;
          color: var(--text-secondary);
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .btn-clear-all:hover {
          border-color: #ef4444;
          color: #ef4444;
        }

        .btn-add-field {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 8px 16px;
          background: linear-gradient(135deg, #3b82f6 0%, #2563eb 100%);
          border: none;
          border-radius: 8px;
          font-size: 13px;
          font-weight: 600;
          color: white;
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .btn-add-field:hover {
          transform: translateY(-1px);
          box-shadow: 0 4px 12px rgba(59, 130, 246, 0.3);
        }

        /* 필드 선택 모달 */
        .field-modal-overlay {
          position: fixed;
          inset: 0;
          background: rgba(0, 0, 0, 0.5);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 1000;
          padding: 20px;
        }

        .field-modal {
          background: var(--bg-card);
          border-radius: 20px;
          width: 100%;
          max-width: 900px;
          max-height: 80vh;
          display: flex;
          flex-direction: column;
          overflow: hidden;
          box-shadow: 0 20px 60px rgba(0, 0, 0, 0.2);
        }

        .field-modal-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 20px 24px;
          background: linear-gradient(135deg, #1e40af 0%, #3b82f6 100%);
          color: white;
        }

        .field-modal-header h3 {
          display: flex;
          align-items: center;
          gap: 12px;
          margin: 0;
          font-size: 18px;
          font-weight: 700;
        }

        .modal-badge {
          background: rgba(255, 255, 255, 0.2);
          padding: 4px 12px;
          border-radius: 12px;
          font-size: 13px;
          font-weight: 600;
        }

        .modal-close-btn {
          width: 36px;
          height: 36px;
          display: flex;
          align-items: center;
          justify-content: center;
          background: rgba(255, 255, 255, 0.1);
          border: none;
          border-radius: 10px;
          color: white;
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .modal-close-btn:hover {
          background: rgba(255, 255, 255, 0.2);
        }

        .field-modal-body {
          flex: 1;
          overflow-y: auto;
          padding: 24px;
        }

        .modal-source-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(400px, 1fr));
          gap: 20px;
        }

        .modal-source-card {
          background: var(--bg-body);
          border: 1px solid var(--border-light);
          border-radius: 14px;
          overflow: hidden;
        }

        .modal-source-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 14px 16px;
          background: var(--bg-secondary);
          border-bottom: 1px solid var(--border-light);
        }

        .modal-source-info {
          display: flex;
          align-items: center;
          gap: 10px;
        }

        .modal-source-info svg {
          color: var(--primary);
        }

        .modal-source-title {
          font-size: 14px;
          font-weight: 600;
          color: var(--text-primary);
        }

        .modal-source-count {
          font-size: 12px;
          color: var(--text-tertiary);
          background: var(--bg-card);
          padding: 2px 8px;
          border-radius: 8px;
        }

        .modal-source-fields {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          padding: 16px;
        }

        .modal-field-btn {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 10px 14px;
          border: 2px solid var(--border-light);
          background: var(--bg-card);
          border-radius: 10px;
          font-size: 13px;
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .modal-field-btn:hover {
          border-color: var(--primary);
          transform: translateY(-1px);
        }

        .modal-field-btn.selected {
          box-shadow: 0 2px 8px rgba(99, 102, 241, 0.15);
        }

        .modal-field-dot {
          width: 10px;
          height: 10px;
          border-radius: 50%;
          flex-shrink: 0;
        }

        .modal-field-type {
          width: 20px;
          height: 20px;
          border-radius: 5px;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 10px;
          font-weight: 700;
          color: white;
          flex-shrink: 0;
        }

        .modal-field-name {
          font-weight: 500;
          color: var(--text-primary);
        }

        .field-modal-footer {
          display: flex;
          justify-content: flex-end;
          gap: 12px;
          padding: 16px 24px;
          background: var(--bg-body);
          border-top: 1px solid var(--border-light);
        }

        .field-modal-footer .btn {
          padding: 10px 20px;
          border-radius: 10px;
          font-size: 14px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .field-modal-footer .btn-secondary {
          background: transparent;
          border: 1px solid var(--border-light);
          color: var(--text-secondary);
        }

        .field-modal-footer .btn-secondary:hover {
          border-color: var(--border-color);
          color: var(--text-primary);
        }

        .field-modal-footer .btn-primary {
          background: linear-gradient(135deg, #3b82f6 0%, #2563eb 100%);
          border: none;
          color: white;
        }

        .field-modal-footer .btn-primary:hover {
          box-shadow: 0 4px 12px rgba(59, 130, 246, 0.3);
        }

        @media (max-width: 768px) {
          .modal-source-grid {
            grid-template-columns: 1fr;
          }

          .field-selector-bar {
            flex-direction: column;
            align-items: stretch;
            gap: 12px;
          }

          .selector-bar-left {
            flex-wrap: wrap;
          }

          .selector-bar-right {
            justify-content: flex-end;
          }
        }
      `}</style>
    </div>
  );
}
