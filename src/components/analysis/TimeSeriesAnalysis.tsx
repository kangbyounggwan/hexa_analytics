import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  LineChart, Line, Brush
} from 'recharts';
import {
  Play, TrendingUp, TrendingDown, Minus, Loader2,
  BarChart3, RefreshCw, Check, X, ChevronDown, ChevronUp,
  Layers, Eye, EyeOff, Filter, Clock, Activity, Target,
  Plus, Settings, GitCompare, Calculator, Sigma, ChevronRight
} from 'lucide-react';
import { useStore } from '../../store/useStore';
import { useAuth } from '../../App';
import { runAnalysis } from '../../utils/analysis';
import { format } from 'date-fns';
import { ko } from 'date-fns/locale';
import { getAllTimeSeriesTaggedData, getDataSources } from '../../services/dataSourceService';
import type { DataSourceConfig } from '../../types';

// 시계열 필드 데이터 타입
interface TimeSeriesFieldInfo {
  sourceId: string;
  sourceName: string;
  fieldName: string;
  data: Array<{
    entityId: string;
    timestamp: string;
    value: number;
    text: string;
  }>;
}

// 선택된 필드 정보
interface SelectedFieldInfo {
  sourceId: string;
  sourceName: string;
  fieldName: string;
  color: string;
  visible: boolean;
  yAxisId: 'left' | 'right';
}

// 필드별 통계
interface FieldStats {
  fieldName: string;
  mean: number;
  min: number;
  max: number;
  stdDev: number;
  trend: 'up' | 'down' | 'stable';
  changePercent: number;
  dataCount: number;
}

// 분석 도구 타입
interface AnalysisTool {
  id: string;
  category: string;
  type: string;
  name: string;
  config: Record<string, unknown>;
}

// 분석 카테고리 정의
const ANALYSIS_CATEGORIES = [
  {
    id: 'trend',
    name: '트렌드 분석',
    icon: TrendingUp,
    color: '#3b82f6',
    tools: [
      { type: 'moving_average', name: '이동평균선', description: 'MA, EMA 등 이동평균 분석', config: { period: 7 } },
      { type: 'trend_line', name: '추세선', description: '선형/다항 회귀 추세선', config: { type: 'linear' } },
      { type: 'seasonality', name: '계절성 분석', description: '주기적 패턴 탐지', config: { period: 'auto' } },
    ]
  },
  {
    id: 'statistics',
    name: '통계 분석',
    icon: Calculator,
    color: '#10b981',
    tools: [
      { type: 'descriptive', name: '기술 통계', description: '평균, 분산, 분포 등', config: {} },
      { type: 'outlier', name: '이상치 탐지', description: 'Z-score, IQR 기반 이상치', config: { method: 'zscore', threshold: 2 } },
      { type: 'distribution', name: '분포 분석', description: '히스토그램, 확률 분포', config: { bins: 20 } },
    ]
  },
  {
    id: 'correlation',
    name: '상관관계 분석',
    icon: GitCompare,
    color: '#8b5cf6',
    tools: [
      { type: 'correlation_matrix', name: '상관계수', description: '필드 간 상관관계 분석', config: {} },
      { type: 'scatter_plot', name: '산점도', description: '두 변수 관계 시각화', config: {} },
      { type: 'lag_correlation', name: '지연 상관', description: '시차를 둔 상관관계', config: { maxLag: 10 } },
    ]
  },
  {
    id: 'comparison',
    name: '비교 분석',
    icon: Sigma,
    color: '#f59e0b',
    tools: [
      { type: 'diff', name: 'Diff (차이)', description: '두 컬럼의 차이 계산', config: {} },
      { type: 'ratio', name: '비율', description: '두 컬럼의 비율 계산', config: {} },
      { type: 'change_rate', name: '변화율', description: '시간에 따른 변화율', config: { period: 1 } },
      { type: 'cumulative', name: '누적합', description: '누적 합계/평균', config: { type: 'sum' } },
    ]
  },
  {
    id: 'forecast',
    name: '예측 분석',
    icon: Activity,
    color: '#ec4899',
    tools: [
      { type: 'simple_forecast', name: '단순 예측', description: '이동평균 기반 예측', config: { horizon: 7 } },
      { type: 'exponential', name: '지수 평활', description: '지수 평활법 예측', config: { alpha: 0.3 } },
    ]
  }
];

// 차트 색상 팔레트
const CHART_COLORS = [
  '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6',
  '#ec4899', '#06b6d4', '#84cc16', '#f97316', '#6366f1'
];

export default function TimeSeriesAnalysis() {
  const { addAnalysis } = useStore();
  const { user } = useAuth();

  // 기본 상태
  const [loading, setLoading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [timeseriesFields, setTimeseriesFields] = useState<TimeSeriesFieldInfo[]>([]);
  const [dataSources, setDataSources] = useState<DataSourceConfig[]>([]);

  // 선택 상태
  const [selectedSource, setSelectedSource] = useState<string>('');
  const [selectedFields, setSelectedFields] = useState<SelectedFieldInfo[]>([]);

  // UI 상태
  const [showFieldSelector, setShowFieldSelector] = useState(false);
  const [showStats, setShowStats] = useState(true);
  const [timeRange, setTimeRange] = useState<'all' | '1h' | '6h' | '24h' | '7d'>('all');
  const [normalizeData, setNormalizeData] = useState(false);

  // 분석 도구 상태
  const [showToolSelector, setShowToolSelector] = useState(false);
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);
  const [activeTools, setActiveTools] = useState<AnalysisTool[]>([]);
  const [toolConfigModal, setToolConfigModal] = useState<{ tool: AnalysisTool; index: number } | null>(null);

  const connectedSources = dataSources.filter(s => s.status === 'connected');

  // DB에서 데이터 소스 로드
  const loadDataSources = useCallback(async () => {
    if (!user?.id) return;
    try {
      const sources = await getDataSources(user.id);
      setDataSources(sources);
    } catch (error) {
      console.error('데이터 소스 로드 오류:', error);
    }
  }, [user?.id]);

  // 시계열 태그된 필드 데이터 로드
  const loadTimeseriesData = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const data = await getAllTimeSeriesTaggedData(user.id, { limit: 1000 });
      setTimeseriesFields(data);
    } catch (error) {
      console.error('시계열 데이터 로드 오류:', error);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  // 초기 로드
  useEffect(() => {
    loadDataSources();
    loadTimeseriesData();
  }, [loadDataSources, loadTimeseriesData]);

  // 선택된 소스의 시계열 필드 목록
  const availableFields = useMemo(() =>
    timeseriesFields.filter(f => f.sourceId === selectedSource),
    [timeseriesFields, selectedSource]
  );

  // 필드 토글
  const toggleField = (field: TimeSeriesFieldInfo) => {
    const existingIndex = selectedFields.findIndex(
      f => f.sourceId === field.sourceId && f.fieldName === field.fieldName
    );

    if (existingIndex >= 0) {
      setSelectedFields(prev => prev.filter((_, i) => i !== existingIndex));
    } else {
      const colorIndex = selectedFields.length % CHART_COLORS.length;
      setSelectedFields(prev => [...prev, {
        sourceId: field.sourceId,
        sourceName: field.sourceName,
        fieldName: field.fieldName,
        color: CHART_COLORS[colorIndex],
        visible: true,
        yAxisId: selectedFields.length === 0 ? 'left' : 'right'
      }]);
    }
  };

  // 필드 가시성 토글
  const toggleFieldVisibility = (index: number) => {
    setSelectedFields(prev => prev.map((f, i) =>
      i === index ? { ...f, visible: !f.visible } : f
    ));
  };

  // Y축 변경
  const toggleYAxis = (index: number) => {
    setSelectedFields(prev => prev.map((f, i) =>
      i === index ? { ...f, yAxisId: f.yAxisId === 'left' ? 'right' : 'left' } : f
    ));
  };

  // 분석 도구 추가
  const addTool = (category: string, toolType: string, toolName: string, defaultConfig: Record<string, unknown>) => {
    const newTool: AnalysisTool = {
      id: `${toolType}_${Date.now()}`,
      category,
      type: toolType,
      name: toolName,
      config: { ...defaultConfig }
    };
    setActiveTools(prev => [...prev, newTool]);
    setShowToolSelector(false);
  };

  // 분석 도구 제거
  const removeTool = (toolId: string) => {
    setActiveTools(prev => prev.filter(t => t.id !== toolId));
  };

  // 도구 설정 업데이트
  const updateToolConfig = (toolId: string, config: Record<string, unknown>) => {
    setActiveTools(prev => prev.map(t =>
      t.id === toolId ? { ...t, config: { ...t.config, ...config } } : t
    ));
  };

  // 시간 범위 필터링
  const filterDataByTimeRange = useCallback((data: Array<{ timestamp: string; [key: string]: unknown }>) => {
    if (timeRange === 'all') return data;
    const now = new Date();
    const ranges: Record<string, number> = {
      '1h': 60 * 60 * 1000,
      '6h': 6 * 60 * 60 * 1000,
      '24h': 24 * 60 * 60 * 1000,
      '7d': 7 * 24 * 60 * 60 * 1000
    };
    const cutoff = new Date(now.getTime() - ranges[timeRange]);
    return data.filter(d => new Date(d.timestamp) >= cutoff);
  }, [timeRange]);

  // 통합된 차트 데이터 생성
  const chartData = useMemo(() => {
    if (selectedFields.length === 0) return [];

    const timestampMap = new Map<string, Record<string, number | null>>();

    selectedFields.forEach(sf => {
      const fieldData = timeseriesFields.find(
        f => f.sourceId === sf.sourceId && f.fieldName === sf.fieldName
      );

      if (fieldData) {
        fieldData.data.forEach(d => {
          const existing = timestampMap.get(d.timestamp) || {};
          let value = d.value;

          if (normalizeData && fieldData.data.length > 0) {
            const values = fieldData.data.map(x => x.value);
            const min = Math.min(...values);
            const max = Math.max(...values);
            const range = max - min;
            value = range > 0 ? ((value - min) / range) * 100 : 50;
          }

          existing[sf.fieldName] = value;
          timestampMap.set(d.timestamp, existing);
        });
      }
    });

    const sortedData = Array.from(timestampMap.entries())
      .sort((a, b) => new Date(a[0]).getTime() - new Date(b[0]).getTime())
      .map(([timestamp, values]) => ({
        timestamp,
        date: format(new Date(timestamp), 'MM/dd HH:mm', { locale: ko }),
        fullDate: format(new Date(timestamp), 'yyyy-MM-dd HH:mm:ss', { locale: ko }),
        ...values
      }));

    return filterDataByTimeRange(sortedData);
  }, [selectedFields, timeseriesFields, normalizeData, filterDataByTimeRange]);

  // 분석 도구 적용 데이터 계산
  const analyzedData = useMemo(() => {
    if (chartData.length === 0 || activeTools.length === 0) return chartData;

    let result = [...chartData];

    activeTools.forEach(tool => {
      switch (tool.type) {
        case 'moving_average': {
          const period = (tool.config.period as number) || 7;
          selectedFields.forEach(sf => {
            const key = `${sf.fieldName}_MA${period}`;
            result = result.map((row, idx) => {
              if (idx < period - 1) return { ...row, [key]: null };
              const slice = result.slice(idx - period + 1, idx + 1);
              const values = slice.map(r => r[sf.fieldName] as number).filter(v => v != null);
              const avg = values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : null;
              return { ...row, [key]: avg };
            });
          });
          break;
        }
        case 'diff': {
          if (selectedFields.length >= 2) {
            const f1 = selectedFields[0].fieldName;
            const f2 = selectedFields[1].fieldName;
            const key = `${f1}_minus_${f2}`;
            result = result.map(row => ({
              ...row,
              [key]: (row[f1] as number) - (row[f2] as number)
            }));
          }
          break;
        }
        case 'ratio': {
          if (selectedFields.length >= 2) {
            const f1 = selectedFields[0].fieldName;
            const f2 = selectedFields[1].fieldName;
            const key = `${f1}_div_${f2}`;
            result = result.map(row => {
              const v2 = row[f2] as number;
              return {
                ...row,
                [key]: v2 !== 0 ? (row[f1] as number) / v2 : null
              };
            });
          }
          break;
        }
        case 'change_rate': {
          const period = (tool.config.period as number) || 1;
          selectedFields.forEach(sf => {
            const key = `${sf.fieldName}_변화율`;
            result = result.map((row, idx) => {
              if (idx < period) return { ...row, [key]: null };
              const prev = result[idx - period][sf.fieldName] as number;
              const curr = row[sf.fieldName] as number;
              const rate = prev !== 0 ? ((curr - prev) / prev) * 100 : null;
              return { ...row, [key]: rate };
            });
          });
          break;
        }
        case 'cumulative': {
          selectedFields.forEach(sf => {
            const key = `${sf.fieldName}_누적`;
            let cumSum = 0;
            result = result.map(row => {
              cumSum += (row[sf.fieldName] as number) || 0;
              return { ...row, [key]: cumSum };
            });
          });
          break;
        }
      }
    });

    return result;
  }, [chartData, activeTools, selectedFields]);

  // 분석 결과 키 목록
  const analysisKeys = useMemo(() => {
    if (analyzedData.length === 0) return [];
    const baseKeys = selectedFields.map(f => f.fieldName);
    const allKeys = Object.keys(analyzedData[0]).filter(k =>
      !['timestamp', 'date', 'fullDate'].includes(k) && !baseKeys.includes(k)
    );
    return allKeys;
  }, [analyzedData, selectedFields]);

  // 필드별 통계 계산
  const fieldStats = useMemo((): FieldStats[] => {
    return selectedFields.map(sf => {
      const fieldData = timeseriesFields.find(
        f => f.sourceId === sf.sourceId && f.fieldName === sf.fieldName
      );

      if (!fieldData || fieldData.data.length === 0) {
        return {
          fieldName: sf.fieldName,
          mean: 0, min: 0, max: 0, stdDev: 0,
          trend: 'stable' as const,
          changePercent: 0, dataCount: 0
        };
      }

      const values = fieldData.data.map(d => d.value);
      const validValues = values.filter(v => typeof v === 'number' && !isNaN(v));

      if (validValues.length === 0) {
        return {
          fieldName: sf.fieldName,
          mean: 0, min: 0, max: 0, stdDev: 0,
          trend: 'stable' as const,
          changePercent: 0, dataCount: fieldData.data.length
        };
      }

      const mean = validValues.reduce((a, b) => a + b, 0) / validValues.length;
      const min = Math.min(...validValues);
      const max = Math.max(...validValues);
      const variance = validValues.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / validValues.length;
      const stdDev = Math.sqrt(variance);

      const tenPercent = Math.max(1, Math.floor(validValues.length * 0.1));
      const firstAvg = validValues.slice(0, tenPercent).reduce((a, b) => a + b, 0) / tenPercent;
      const lastAvg = validValues.slice(-tenPercent).reduce((a, b) => a + b, 0) / tenPercent;
      const changePercent = firstAvg !== 0 ? ((lastAvg - firstAvg) / firstAvg) * 100 : 0;

      let trend: 'up' | 'down' | 'stable' = 'stable';
      if (changePercent > 5) trend = 'up';
      else if (changePercent < -5) trend = 'down';

      return {
        fieldName: sf.fieldName,
        mean, min, max, stdDev, trend, changePercent,
        dataCount: fieldData.data.length
      };
    });
  }, [selectedFields, timeseriesFields]);

  const handleAnalyze = async () => {
    if (selectedFields.length === 0) return;
    setAnalyzing(true);
    await new Promise(resolve => setTimeout(resolve, 500));

    for (const sf of selectedFields) {
      const fieldData = timeseriesFields.find(
        f => f.sourceId === sf.sourceId && f.fieldName === sf.fieldName
      );

      if (fieldData) {
        const analysisData = fieldData.data.map(d => ({
          timestamp: d.timestamp,
          value: d.value,
        }));

        const result = runAnalysis(
          sf.sourceId,
          `${sf.sourceName} - ${sf.fieldName}`,
          analysisData
        );
        addAnalysis(result);
      }
    }
    setAnalyzing(false);
  };

  const handleRefresh = async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      await loadDataSources();
      await loadTimeseriesData();
    } catch (error) {
      console.error('데이터 새로고침 오류:', error);
    } finally {
      setLoading(false);
    }
  };

  const selectAllFields = () => {
    if (selectedFields.length === availableFields.length) {
      setSelectedFields([]);
    } else {
      setSelectedFields(availableFields.map((field, index) => ({
        sourceId: field.sourceId,
        sourceName: field.sourceName,
        fieldName: field.fieldName,
        color: CHART_COLORS[index % CHART_COLORS.length],
        visible: true,
        yAxisId: index === 0 ? 'left' : 'right'
      })));
    }
  };

  const getTrendIcon = (trend: string) => {
    switch (trend) {
      case 'up': return <TrendingUp className="trend-icon up" size={16} />;
      case 'down': return <TrendingDown className="trend-icon down" size={16} />;
      default: return <Minus className="trend-icon stable" size={16} />;
    }
  };

  const getTrendColor = (trend: string) => {
    switch (trend) {
      case 'up': return '#10b981';
      case 'down': return '#ef4444';
      default: return '#6b7280';
    }
  };

  // 차트 렌더링
  const renderChart = () => {
    if (analyzedData.length === 0) return null;

    const visibleFields = selectedFields.filter(f => f.visible);
    const hasRightAxis = visibleFields.some(f => f.yAxisId === 'right');

    return (
      <LineChart data={analyzedData} margin={{ top: 20, right: hasRightAxis ? 60 : 20, left: 20, bottom: 20 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
        <XAxis dataKey="date" fontSize={11} tick={{ fill: 'var(--text-secondary)' }} />
        <YAxis yAxisId="left" fontSize={11} tick={{ fill: 'var(--text-secondary)' }} />
        {hasRightAxis && (
          <YAxis yAxisId="right" orientation="right" fontSize={11} tick={{ fill: 'var(--text-secondary)' }} />
        )}
        <Tooltip
          content={({ active, payload }) => {
            if (active && payload && payload.length) {
              return (
                <div className="custom-tooltip" style={{
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-color)',
                  borderRadius: '8px',
                  padding: '12px',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
                }}>
                  <p style={{ fontWeight: 600, marginBottom: '8px' }}>
                    {payload[0]?.payload?.fullDate}
                  </p>
                  {payload.map((entry: { name?: string; value?: number; color?: string }, idx: number) => (
                    <p key={idx} style={{ color: entry.color, margin: '4px 0', fontSize: '12px' }}>
                      <span>{entry.name}: </span>
                      <strong>{typeof entry.value === 'number' ? entry.value.toFixed(2) : '-'}</strong>
                    </p>
                  ))}
                </div>
              );
            }
            return null;
          }}
        />
        <Legend />
        {visibleFields.map((sf) => (
          <Line
            key={sf.fieldName}
            type="monotone"
            dataKey={sf.fieldName}
            stroke={sf.color}
            yAxisId={sf.yAxisId}
            name={sf.fieldName}
            strokeWidth={2}
            dot={false}
          />
        ))}
        {analysisKeys.map((key, idx) => (
          <Line
            key={key}
            type="monotone"
            dataKey={key}
            stroke={CHART_COLORS[(selectedFields.length + idx) % CHART_COLORS.length]}
            yAxisId="left"
            name={key}
            strokeWidth={2}
            strokeDasharray="5 5"
            dot={false}
          />
        ))}
        <Brush dataKey="date" height={30} stroke="var(--primary-color)" />
      </LineChart>
    );
  };

  return (
    <div className="timeseries-analysis">
      {/* 메인 컨트롤 영역 */}
      <section className="card analysis-main-controls">
        <div className="controls-layout">
          {/* 왼쪽: 데이터 선택 */}
          <div className="controls-left">
            <div className="control-row">
              <div className="control-item">
                <label>
                  <Layers size={14} />
                  데이터 소스
                </label>
                <select
                  value={selectedSource}
                  onChange={e => {
                    setSelectedSource(e.target.value);
                    setSelectedFields([]);
                  }}
                  className="form-select"
                >
                  <option value="">데이터 소스 선택...</option>
                  {connectedSources.map(source => {
                    const fieldCount = timeseriesFields.filter(f => f.sourceId === source.id).length;
                    return (
                      <option key={source.id} value={source.id} disabled={fieldCount === 0}>
                        {source.name} ({fieldCount}개 필드)
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="control-item">
                <label>
                  <Clock size={14} />
                  시간 범위
                </label>
                <div className="time-range-btns">
                  {(['all', '1h', '6h', '24h', '7d'] as const).map(range => (
                    <button
                      key={range}
                      className={`time-btn ${timeRange === range ? 'active' : ''}`}
                      onClick={() => setTimeRange(range)}
                    >
                      {range === 'all' ? '전체' : range}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* 오른쪽: 분석 도구 */}
          <div className="controls-right">
            <div className="tool-selector-wrapper">
              <button
                className="btn btn-tool-add"
                onClick={() => setShowToolSelector(!showToolSelector)}
              >
                <Plus size={16} />
                분석 도구 추가
                <ChevronDown size={14} className={showToolSelector ? 'rotated' : ''} />
              </button>

              {showToolSelector && (
                <div className="tool-dropdown">
                  <div className="tool-dropdown-header">
                    <span>분석 기법 선택</span>
                  </div>
                  <div className="tool-categories">
                    {ANALYSIS_CATEGORIES.map(category => {
                      const Icon = category.icon;
                      const isExpanded = expandedCategory === category.id;
                      return (
                        <div key={category.id} className="tool-category">
                          <button
                            className="category-header"
                            onClick={() => setExpandedCategory(isExpanded ? null : category.id)}
                            style={{ '--category-color': category.color } as React.CSSProperties}
                          >
                            <Icon size={16} style={{ color: category.color }} />
                            <span>{category.name}</span>
                            <ChevronRight size={14} className={isExpanded ? 'rotated' : ''} />
                          </button>
                          {isExpanded && (
                            <div className="category-tools">
                              {category.tools.map(tool => (
                                <button
                                  key={tool.type}
                                  className="tool-item"
                                  onClick={() => addTool(category.id, tool.type, tool.name, tool.config)}
                                >
                                  <div className="tool-info">
                                    <span className="tool-name">{tool.name}</span>
                                    <span className="tool-desc">{tool.description}</span>
                                  </div>
                                  <Plus size={14} />
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="action-buttons">
              <button className="btn btn-secondary" onClick={handleRefresh} disabled={loading}>
                {loading ? <Loader2 size={16} className="spinning" /> : <RefreshCw size={16} />}
              </button>
              <button
                className="btn btn-primary"
                onClick={handleAnalyze}
                disabled={selectedFields.length === 0 || analyzing}
              >
                {analyzing ? <Loader2 size={16} className="spinning" /> : <Play size={16} />}
                분석
              </button>
            </div>
          </div>
        </div>

        {/* 활성 분석 도구 표시 */}
        {activeTools.length > 0 && (
          <div className="active-tools-bar">
            <span className="active-tools-label">적용된 분석:</span>
            {activeTools.map(tool => {
              const category = ANALYSIS_CATEGORIES.find(c => c.id === tool.category);
              return (
                <div
                  key={tool.id}
                  className="active-tool-chip"
                  style={{ '--tool-color': category?.color || '#666' } as React.CSSProperties}
                >
                  <span>{tool.name}</span>
                  {tool.config && Object.keys(tool.config).length > 0 && (
                    <button
                      className="tool-config-btn"
                      onClick={() => setToolConfigModal({ tool, index: activeTools.indexOf(tool) })}
                    >
                      <Settings size={12} />
                    </button>
                  )}
                  <button className="tool-remove-btn" onClick={() => removeTool(tool.id)}>
                    <X size={12} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 로딩/빈 상태 */}
      {loading && (
        <div className="empty-state">
          <Loader2 size={48} className="spinning" />
          <h3>데이터 로딩 중...</h3>
        </div>
      )}

      {!loading && timeseriesFields.length === 0 && (
        <div className="empty-state">
          <BarChart3 size={48} />
          <h3>시계열 필드가 없습니다</h3>
          <p>API 연결 페이지에서 필드를 '시계열' 타입으로 설정해주세요</p>
        </div>
      )}

      {/* 필드 선택 영역 */}
      {selectedSource && availableFields.length > 0 && (
        <section className="card field-selector-section">
          <div className="section-header" onClick={() => setShowFieldSelector(!showFieldSelector)}>
            <h3>
              <Filter size={18} />
              분석 필드 선택
              <span className="badge">{selectedFields.length}/{availableFields.length}</span>
            </h3>
            <button className="btn btn-ghost btn-sm">
              {showFieldSelector ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>
          </div>

          {showFieldSelector && (
            <div className="field-grid">
              <div className="field-grid-header">
                <button className="btn btn-ghost btn-sm" onClick={selectAllFields}>
                  {selectedFields.length === availableFields.length ? (
                    <><X size={14} /> 모두 해제</>
                  ) : (
                    <><Check size={14} /> 모두 선택</>
                  )}
                </button>
              </div>
              <div className="field-chips">
                {availableFields.map((field) => {
                  const isSelected = selectedFields.some(
                    f => f.sourceId === field.sourceId && f.fieldName === field.fieldName
                  );
                  const sf = selectedFields.find(
                    f => f.sourceId === field.sourceId && f.fieldName === field.fieldName
                  );
                  return (
                    <button
                      key={field.fieldName}
                      className={`field-chip ${isSelected ? 'selected' : ''}`}
                      onClick={() => toggleField(field)}
                      style={isSelected ? { borderColor: sf?.color, background: `${sf?.color}15` } : {}}
                    >
                      {isSelected && <span className="color-dot" style={{ background: sf?.color }} />}
                      <span className="field-name">{field.fieldName}</span>
                      <span className="field-count">{field.data.length}건</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {selectedFields.length > 0 && (
            <div className="selected-fields-control">
              {selectedFields.map((sf, idx) => (
                <div key={`${sf.sourceId}-${sf.fieldName}`} className="selected-field-item">
                  <span className="color-indicator" style={{ background: sf.color }} />
                  <span className="field-label">{sf.fieldName}</span>
                  <div className="field-actions">
                    <button
                      className={`btn-icon ${sf.visible ? '' : 'inactive'}`}
                      onClick={() => toggleFieldVisibility(idx)}
                      title={sf.visible ? '숨기기' : '표시'}
                    >
                      {sf.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                    </button>
                    <button
                      className={`btn-icon ${sf.yAxisId === 'right' ? 'active' : ''}`}
                      onClick={() => toggleYAxis(idx)}
                      title={`Y축: ${sf.yAxisId === 'left' ? '왼쪽' : '오른쪽'}`}
                    >
                      <Target size={14} />
                    </button>
                    <button
                      className="btn-icon danger"
                      onClick={() => toggleField({ sourceId: sf.sourceId, sourceName: sf.sourceName, fieldName: sf.fieldName, data: [] })}
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 통계 카드 */}
      {showStats && fieldStats.length > 0 && (
        <section className="stats-cards-section">
          <div className="section-header">
            <h3><Activity size={18} /> 필드별 통계</h3>
            <button className="btn btn-ghost btn-sm" onClick={() => setShowStats(!showStats)}>
              접기
            </button>
          </div>
          <div className="stats-cards-grid">
            {fieldStats.map((stat, idx) => {
              const sf = selectedFields[idx];
              return (
                <div key={stat.fieldName} className="stat-card-new" style={{ borderTopColor: sf?.color }}>
                  <div className="stat-card-header">
                    <span className="stat-field-name">{stat.fieldName}</span>
                    <span className="stat-trend" style={{ color: getTrendColor(stat.trend) }}>
                      {getTrendIcon(stat.trend)}
                      {stat.changePercent > 0 ? '+' : ''}{stat.changePercent.toFixed(1)}%
                    </span>
                  </div>
                  <div className="stat-card-body">
                    <div className="stat-item">
                      <span className="stat-label">평균</span>
                      <span className="stat-value">{stat.mean.toFixed(2)}</span>
                    </div>
                    <div className="stat-item">
                      <span className="stat-label">최소</span>
                      <span className="stat-value">{stat.min.toFixed(2)}</span>
                    </div>
                    <div className="stat-item">
                      <span className="stat-label">최대</span>
                      <span className="stat-value">{stat.max.toFixed(2)}</span>
                    </div>
                    <div className="stat-item">
                      <span className="stat-label">표준편차</span>
                      <span className="stat-value">{stat.stdDev.toFixed(2)}</span>
                    </div>
                  </div>
                  <div className="stat-card-footer">
                    <span className="data-count">{stat.dataCount}개 데이터</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 메인 차트 */}
      {selectedFields.length > 0 && analyzedData.length > 0 && (
        <section className="card chart-section-main">
          <div className="chart-header">
            <h3>
              <BarChart3 size={18} />
              시계열 분석 차트
              <span className="data-info">({analyzedData.length}개 포인트)</span>
            </h3>
            <div className="chart-controls">
              <label className="checkbox-label">
                <input type="checkbox" checked={normalizeData} onChange={e => setNormalizeData(e.target.checked)} />
                정규화
              </label>
            </div>
          </div>
          <div className="chart-container-large">
            <ResponsiveContainer width="100%" height={400}>
              {renderChart()}
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* 도구 설정 모달 */}
      {toolConfigModal && (
        <div className="modal-overlay" onClick={() => setToolConfigModal(null)}>
          <div className="modal-content tool-config-modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{toolConfigModal.tool.name} 설정</h3>
              <button className="btn-close" onClick={() => setToolConfigModal(null)}>
                <X size={20} />
              </button>
            </div>
            <div className="modal-body">
              {toolConfigModal.tool.type === 'moving_average' && (
                <div className="config-field">
                  <label>이동평균 기간</label>
                  <input
                    type="number"
                    value={toolConfigModal.tool.config.period as number || 7}
                    onChange={e => updateToolConfig(toolConfigModal.tool.id, { period: parseInt(e.target.value) || 7 })}
                    min={2}
                    max={100}
                  />
                </div>
              )}
              {toolConfigModal.tool.type === 'change_rate' && (
                <div className="config-field">
                  <label>비교 기간 (n기 전)</label>
                  <input
                    type="number"
                    value={toolConfigModal.tool.config.period as number || 1}
                    onChange={e => updateToolConfig(toolConfigModal.tool.id, { period: parseInt(e.target.value) || 1 })}
                    min={1}
                    max={50}
                  />
                </div>
              )}
              {toolConfigModal.tool.type === 'outlier' && (
                <>
                  <div className="config-field">
                    <label>탐지 방법</label>
                    <select
                      value={toolConfigModal.tool.config.method as string || 'zscore'}
                      onChange={e => updateToolConfig(toolConfigModal.tool.id, { method: e.target.value })}
                    >
                      <option value="zscore">Z-Score</option>
                      <option value="iqr">IQR</option>
                    </select>
                  </div>
                  <div className="config-field">
                    <label>임계값</label>
                    <input
                      type="number"
                      value={toolConfigModal.tool.config.threshold as number || 2}
                      onChange={e => updateToolConfig(toolConfigModal.tool.id, { threshold: parseFloat(e.target.value) || 2 })}
                      step={0.1}
                      min={1}
                      max={5}
                    />
                  </div>
                </>
              )}
            </div>
            <div className="modal-footer">
              <button className="btn btn-primary" onClick={() => setToolConfigModal(null)}>확인</button>
            </div>
          </div>
        </div>
      )}

      <style>{`
        .timeseries-analysis {
          display: flex;
          flex-direction: column;
          gap: 20px;
        }

        .analysis-main-controls {
          padding: 16px 20px;
        }

        .controls-layout {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 24px;
          flex-wrap: wrap;
        }

        .controls-left {
          flex: 1;
          min-width: 300px;
        }

        .control-row {
          display: flex;
          gap: 20px;
          flex-wrap: wrap;
        }

        .control-item {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }

        .control-item label {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 12px;
          font-weight: 500;
          color: var(--text-secondary);
        }

        .control-item .form-select {
          min-width: 200px;
        }

        .time-range-btns {
          display: flex;
          gap: 2px;
          background: var(--bg-tertiary);
          padding: 3px;
          border-radius: 8px;
        }

        .time-btn {
          padding: 6px 12px;
          border: none;
          background: transparent;
          border-radius: 6px;
          font-size: 12px;
          font-weight: 500;
          cursor: pointer;
          color: var(--text-secondary);
          transition: all 0.15s ease;
        }

        .time-btn:hover {
          background: var(--bg-secondary);
        }

        .time-btn.active {
          background: var(--primary-color);
          color: white;
        }

        .controls-right {
          display: flex;
          align-items: flex-start;
          gap: 12px;
        }

        .tool-selector-wrapper {
          position: relative;
        }

        .btn-tool-add {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 10px 16px;
          background: linear-gradient(135deg, var(--primary-color), #8b5cf6);
          color: white;
          border: none;
          border-radius: 8px;
          font-size: 13px;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .btn-tool-add:hover {
          transform: translateY(-1px);
          box-shadow: 0 4px 12px rgba(99, 102, 241, 0.3);
        }

        .btn-tool-add .rotated {
          transform: rotate(180deg);
        }

        .tool-dropdown {
          position: absolute;
          top: calc(100% + 8px);
          right: 0;
          width: 320px;
          background: var(--bg-secondary);
          border: 1px solid var(--border-color);
          border-radius: 12px;
          box-shadow: 0 8px 32px rgba(0, 0, 0, 0.2);
          z-index: 100;
          overflow: hidden;
        }

        .tool-dropdown-header {
          padding: 12px 16px;
          background: var(--bg-tertiary);
          border-bottom: 1px solid var(--border-color);
          font-weight: 600;
          font-size: 13px;
        }

        .tool-categories {
          max-height: 400px;
          overflow-y: auto;
        }

        .tool-category {
          border-bottom: 1px solid var(--border-color);
        }

        .tool-category:last-child {
          border-bottom: none;
        }

        .category-header {
          display: flex;
          align-items: center;
          gap: 10px;
          width: 100%;
          padding: 12px 16px;
          border: none;
          background: transparent;
          cursor: pointer;
          font-size: 13px;
          font-weight: 500;
          color: var(--text-primary);
          transition: background 0.15s ease;
        }

        .category-header:hover {
          background: var(--bg-tertiary);
        }

        .category-header .rotated {
          transform: rotate(90deg);
        }

        .category-header > span {
          flex: 1;
          text-align: left;
        }

        .category-tools {
          background: var(--bg-primary);
          border-top: 1px solid var(--border-color);
        }

        .tool-item {
          display: flex;
          align-items: center;
          justify-content: space-between;
          width: 100%;
          padding: 10px 16px 10px 42px;
          border: none;
          background: transparent;
          cursor: pointer;
          transition: background 0.15s ease;
        }

        .tool-item:hover {
          background: var(--bg-tertiary);
        }

        .tool-info {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 2px;
        }

        .tool-name {
          font-size: 13px;
          font-weight: 500;
          color: var(--text-primary);
        }

        .tool-desc {
          font-size: 11px;
          color: var(--text-tertiary);
        }

        .action-buttons {
          display: flex;
          gap: 8px;
        }

        .active-tools-bar {
          display: flex;
          align-items: center;
          gap: 8px;
          margin-top: 16px;
          padding-top: 16px;
          border-top: 1px solid var(--border-color);
          flex-wrap: wrap;
        }

        .active-tools-label {
          font-size: 12px;
          color: var(--text-secondary);
          font-weight: 500;
        }

        .active-tool-chip {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 6px 10px;
          background: var(--bg-tertiary);
          border: 1px solid var(--tool-color);
          border-radius: 6px;
          font-size: 12px;
          font-weight: 500;
        }

        .tool-config-btn,
        .tool-remove-btn {
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 2px;
          border: none;
          background: transparent;
          cursor: pointer;
          color: var(--text-tertiary);
          border-radius: 4px;
          transition: all 0.15s ease;
        }

        .tool-config-btn:hover {
          background: var(--bg-secondary);
          color: var(--primary-color);
        }

        .tool-remove-btn:hover {
          background: var(--error-color);
          color: white;
        }

        .field-selector-section {
          padding: 16px 20px;
        }

        .section-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          cursor: pointer;
          margin-bottom: 12px;
        }

        .section-header h3 {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 14px;
          font-weight: 600;
          margin: 0;
        }

        .section-header .badge {
          background: var(--primary-color);
          color: white;
          padding: 2px 8px;
          border-radius: 12px;
          font-size: 11px;
        }

        .field-grid-header {
          margin-bottom: 12px;
        }

        .field-chips {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .field-chip {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 8px 12px;
          background: var(--bg-tertiary);
          border: 1px solid var(--border-color);
          border-radius: 8px;
          cursor: pointer;
          transition: all 0.15s ease;
        }

        .field-chip:hover {
          border-color: var(--primary-color);
        }

        .field-chip.selected {
          background: var(--bg-secondary);
        }

        .field-chip .color-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
        }

        .field-chip .field-name {
          font-size: 13px;
          font-weight: 500;
        }

        .field-chip .field-count {
          font-size: 11px;
          color: var(--text-tertiary);
        }

        .selected-fields-control {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: 16px;
          padding-top: 16px;
          border-top: 1px solid var(--border-color);
        }

        .selected-field-item {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 8px 12px;
          background: var(--bg-tertiary);
          border: 1px solid var(--border-color);
          border-radius: 8px;
        }

        .color-indicator {
          width: 14px;
          height: 14px;
          border-radius: 4px;
        }

        .field-label {
          font-size: 13px;
          font-weight: 500;
        }

        .field-actions {
          display: flex;
          gap: 4px;
          margin-left: 8px;
        }

        .btn-icon {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 28px;
          height: 28px;
          border-radius: 6px;
          background: var(--bg-secondary);
          border: 1px solid var(--border-color);
          cursor: pointer;
          color: var(--text-secondary);
          transition: all 0.15s ease;
        }

        .btn-icon:hover {
          border-color: var(--primary-color);
          color: var(--primary-color);
        }

        .btn-icon.inactive { opacity: 0.4; }
        .btn-icon.active { background: var(--primary-color); color: white; border-color: var(--primary-color); }
        .btn-icon.danger:hover { background: var(--error-color); color: white; border-color: var(--error-color); }

        .stats-cards-section {
          background: var(--bg-secondary);
          border: 1px solid var(--border-color);
          border-radius: 12px;
          padding: 16px 20px;
        }

        .stats-cards-grid {
          display: flex;
          gap: 12px;
          overflow-x: auto;
          padding-bottom: 8px;
        }

        .stat-card-new {
          flex: 0 0 180px;
          background: var(--bg-primary);
          border: 1px solid var(--border-color);
          border-top: 3px solid var(--primary-color);
          border-radius: 8px;
          padding: 12px;
        }

        .stat-card-header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          margin-bottom: 12px;
        }

        .stat-field-name {
          font-weight: 600;
          font-size: 12px;
          word-break: break-word;
        }

        .stat-trend {
          display: flex;
          align-items: center;
          gap: 2px;
          font-size: 11px;
          font-weight: 600;
        }

        .stat-card-body {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 6px;
        }

        .stat-item {
          background: var(--bg-tertiary);
          padding: 6px 8px;
          border-radius: 4px;
        }

        .stat-item .stat-label {
          font-size: 9px;
          color: var(--text-tertiary);
          text-transform: uppercase;
          display: block;
        }

        .stat-item .stat-value {
          font-size: 13px;
          font-weight: 600;
          display: block;
        }

        .stat-card-footer {
          margin-top: 8px;
          padding-top: 8px;
          border-top: 1px solid var(--border-color);
          text-align: center;
        }

        .data-count {
          font-size: 10px;
          color: var(--text-tertiary);
        }

        .chart-section-main {
          padding: 16px 20px;
        }

        .chart-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 16px;
        }

        .chart-header h3 {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 14px;
          font-weight: 600;
          margin: 0;
        }

        .data-info {
          font-weight: 400;
          color: var(--text-tertiary);
          font-size: 12px;
        }

        .chart-controls {
          display: flex;
          align-items: center;
          gap: 16px;
        }

        .checkbox-label {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 12px;
          cursor: pointer;
        }

        .chart-container-large {
          background: var(--bg-primary);
          border-radius: 8px;
          padding: 16px 8px;
        }

        .modal-overlay {
          position: fixed;
          inset: 0;
          background: rgba(0, 0, 0, 0.5);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 1000;
        }

        .modal-content {
          background: var(--bg-secondary);
          border-radius: 12px;
          width: 400px;
          max-width: 90vw;
          box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
        }

        .modal-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 16px 20px;
          border-bottom: 1px solid var(--border-color);
        }

        .modal-header h3 {
          margin: 0;
          font-size: 16px;
        }

        .btn-close {
          background: none;
          border: none;
          cursor: pointer;
          color: var(--text-secondary);
          padding: 4px;
          border-radius: 6px;
        }

        .btn-close:hover {
          background: var(--bg-tertiary);
        }

        .modal-body {
          padding: 20px;
        }

        .config-field {
          margin-bottom: 16px;
        }

        .config-field label {
          display: block;
          font-size: 13px;
          font-weight: 500;
          margin-bottom: 6px;
        }

        .config-field input,
        .config-field select {
          width: 100%;
          padding: 10px 12px;
          border: 1px solid var(--border-color);
          border-radius: 8px;
          background: var(--bg-primary);
          font-size: 14px;
        }

        .modal-footer {
          display: flex;
          justify-content: flex-end;
          padding: 16px 20px;
          border-top: 1px solid var(--border-color);
        }

        .trend-icon.up { color: #10b981; }
        .trend-icon.down { color: #ef4444; }
        .trend-icon.stable { color: #6b7280; }

        .empty-state {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          padding: 60px 20px;
          text-align: center;
          color: var(--text-secondary);
        }

        .empty-state h3 {
          margin: 16px 0 8px;
        }

        .spinning {
          animation: spin 1s linear infinite;
        }

        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }

        @media (max-width: 768px) {
          .controls-layout {
            flex-direction: column;
          }

          .controls-right {
            width: 100%;
            justify-content: space-between;
          }
        }
      `}</style>
    </div>
  );
}
