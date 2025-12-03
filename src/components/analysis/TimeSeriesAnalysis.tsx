import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  LineChart, Line, Brush
} from 'recharts';
import {
  TrendingUp, TrendingDown, Minus, Loader2,
  BarChart3, RefreshCw, Check, X,
  Layers, Eye, EyeOff, Filter, Clock, Activity, Target,
  Plus, Settings, GitCompare, Calculator, Sigma, ChevronRight, Zap
} from 'lucide-react';
import { useStore } from '../../store/useStore';
import { useAuth } from '../../App';
import { runAnalysis } from '../../utils/analysis';
import { format } from 'date-fns';
import { ko } from 'date-fns/locale';
import { getAllTimeSeriesTaggedData, getDataSources } from '../../services/dataSourceService';
import type { DataSourceConfig } from '../../types';
import { useNavigate } from 'react-router-dom';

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
  const { addAnalysis, analysisTemplates, incrementTemplateUsage, addTemplateExecution } = useStore();
  const { user } = useAuth();
  const navigate = useNavigate();

  // 기본 상태
  const [loading, setLoading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [timeseriesFields, setTimeseriesFields] = useState<TimeSeriesFieldInfo[]>([]);
  const [dataSources, setDataSources] = useState<DataSourceConfig[]>([]);

  // 선택 상태
  const [selectedSource, setSelectedSource] = useState<string>('');
  const [selectedFields, setSelectedFields] = useState<SelectedFieldInfo[]>([]);

  // UI 상태
  const [showStats, setShowStats] = useState(true);
  const [timeRange, setTimeRange] = useState<'all' | '1h' | '6h' | '24h' | '7d'>('all');
  const [normalizeData, setNormalizeData] = useState(false);

  // 분석 도구 상태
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
    <div className="timeseries-analysis-layout">
      {/* 왼쪽 사이드바 - 분석 도구 */}
      <aside className="analysis-sidebar">
        <div className="sidebar-header">
          <h3><Settings size={16} /> 분석 도구</h3>
        </div>

        {/* 데이터 소스 선택 */}
        <div className="sidebar-section">
          <label className="sidebar-label">
            <Layers size={14} />
            데이터 소스
          </label>
          <select
            value={selectedSource}
            onChange={e => {
              setSelectedSource(e.target.value);
              setSelectedFields([]);
            }}
            className="sidebar-select"
          >
            <option value="">선택...</option>
            {connectedSources.map(source => {
              const fieldCount = timeseriesFields.filter(f => f.sourceId === source.id).length;
              return (
                <option key={source.id} value={source.id} disabled={fieldCount === 0}>
                  {source.name} ({fieldCount})
                </option>
              );
            })}
          </select>
        </div>

        {/* 시간 범위 */}
        <div className="sidebar-section">
          <label className="sidebar-label">
            <Clock size={14} />
            시간 범위
          </label>
          <div className="time-range-vertical">
            {(['all', '1h', '6h', '24h', '7d'] as const).map(range => (
              <button
                key={range}
                className={`time-btn-v ${timeRange === range ? 'active' : ''}`}
                onClick={() => setTimeRange(range)}
              >
                {range === 'all' ? '전체' : range}
              </button>
            ))}
          </div>
        </div>

        {/* 분석 카테고리 */}
        <div className="sidebar-section">
          <label className="sidebar-label">
            <Activity size={14} />
            분석 기법
          </label>
          <div className="tool-categories-sidebar">
            {ANALYSIS_CATEGORIES.map(category => {
              const Icon = category.icon;
              const isExpanded = expandedCategory === category.id;
              return (
                <div key={category.id} className="tool-category-s">
                  <button
                    className="category-btn"
                    onClick={() => setExpandedCategory(isExpanded ? null : category.id)}
                  >
                    <Icon size={14} style={{ color: category.color }} />
                    <span>{category.name}</span>
                    <ChevronRight size={12} className={isExpanded ? 'rotated' : ''} />
                  </button>
                  {isExpanded && (
                    <div className="category-tools-s">
                      {category.tools.map(tool => (
                        <button
                          key={tool.type}
                          className="tool-btn-s"
                          onClick={() => addTool(category.id, tool.type, tool.name, tool.config)}
                          title={tool.description}
                        >
                          <Plus size={12} />
                          <span>{tool.name}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* 활성 도구 목록 */}
        {activeTools.length > 0 && (
          <div className="sidebar-section">
            <label className="sidebar-label">
              <Check size={14} />
              적용된 분석 ({activeTools.length})
            </label>
            <div className="active-tools-list">
              {activeTools.map(tool => {
                const category = ANALYSIS_CATEGORIES.find(c => c.id === tool.category);
                return (
                  <div
                    key={tool.id}
                    className="active-tool-item"
                    style={{ borderLeftColor: category?.color || '#666' }}
                  >
                    <span className="tool-name-s">{tool.name}</span>
                    <div className="tool-actions-s">
                      {tool.config && Object.keys(tool.config).length > 0 && (
                        <button
                          className="tool-btn-mini"
                          onClick={() => setToolConfigModal({ tool, index: activeTools.indexOf(tool) })}
                          title="설정"
                        >
                          <Settings size={12} />
                        </button>
                      )}
                      <button
                        className="tool-btn-mini danger"
                        onClick={() => removeTool(tool.id)}
                        title="제거"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 옵션 */}
        <div className="sidebar-section">
          <label className="sidebar-label">옵션</label>
          <label className="checkbox-option">
            <input type="checkbox" checked={normalizeData} onChange={e => setNormalizeData(e.target.checked)} />
            <span>데이터 정규화</span>
          </label>
          <label className="checkbox-option">
            <input type="checkbox" checked={showStats} onChange={e => setShowStats(e.target.checked)} />
            <span>통계 표시</span>
          </label>
        </div>

        {/* 저장된 분석 (최근 5개) */}
        {analysisTemplates.length > 0 && (
          <div className="sidebar-section saved-analysis-section">
            <label className="sidebar-label">
              <Target size={14} />
              저장된 분석
            </label>
            <div className="saved-analysis-list">
              {analysisTemplates
                .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
                .slice(0, 5)
                .map(template => (
                  <button
                    key={template.id}
                    className="saved-analysis-item"
                    onClick={async () => {
                      // 빠른 실행
                      if (user && template.analysisType === 'field_diff' && template.config.fieldA && template.config.fieldB) {
                        const timeseriesData = await getAllTimeSeriesTaggedData(user.id);
                        const fieldAData = timeseriesData.find(
                          d => d.sourceId === template.config.fieldA!.sourceId && d.fieldName === template.config.fieldA!.fieldName
                        );
                        const fieldBData = timeseriesData.find(
                          d => d.sourceId === template.config.fieldB!.sourceId && d.fieldName === template.config.fieldB!.fieldName
                        );

                        if (fieldAData && fieldBData) {
                          const resultData: Array<{ timestamp: string; value: number }> = [];
                          fieldAData.data.forEach(aPoint => {
                            const bPoint = fieldBData.data.find(b => b.timestamp === aPoint.timestamp);
                            if (bPoint) {
                              resultData.push({ timestamp: aPoint.timestamp, value: aPoint.value - bPoint.value });
                            }
                          });

                          const values = resultData.map(d => d.value);
                          const mean = values.reduce((a, b) => a + b, 0) / values.length;
                          const min = Math.min(...values);
                          const max = Math.max(...values);
                          const variance = values.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / values.length;
                          const stdDev = Math.sqrt(variance);

                          addTemplateExecution({
                            id: crypto.randomUUID(),
                            templateId: template.id,
                            templateName: template.name,
                            executedAt: new Date().toISOString(),
                            resultData,
                            stats: { mean, min, max, stdDev }
                          });
                          incrementTemplateUsage(template.id);
                        }
                      }
                    }}
                    title={template.description || template.name}
                  >
                    <Zap size={12} />
                    <span className="saved-analysis-name">{template.name}</span>
                  </button>
                ))}
            </div>
            <button
              className="btn btn-ghost btn-xs view-all-btn"
              onClick={() => navigate('/analysis/archive')}
            >
              전체보기
              <ChevronRight size={12} />
            </button>
          </div>
        )}

        {/* 액션 버튼 */}
        <div className="sidebar-actions">
          <button className="btn btn-secondary btn-full" onClick={handleRefresh} disabled={loading}>
            {loading ? <Loader2 size={16} className="spinning" /> : <RefreshCw size={16} />}
            새로고침
          </button>
          <button
            className="btn btn-primary btn-full"
            onClick={handleAnalyze}
            disabled={selectedFields.length === 0 || analyzing}
          >
            {analyzing ? <Loader2 size={16} className="spinning" /> : <Plus size={16} />}
            분석방법 저장
          </button>
        </div>
      </aside>

      {/* 메인 콘텐츠 영역 */}
      <main className="analysis-main-content">
        {/* 로딩/빈 상태 */}
        {loading && (
          <div className="empty-state-centered">
            <Loader2 size={48} className="spinning" />
            <h3>데이터 로딩 중...</h3>
          </div>
        )}

        {!loading && timeseriesFields.length === 0 && (
          <div className="empty-state-centered">
            <BarChart3 size={48} />
            <h3>시계열 필드가 없습니다</h3>
            <p>API 연결 페이지에서 필드를 '시계열' 타입으로 설정해주세요</p>
          </div>
        )}

        {!loading && timeseriesFields.length > 0 && (
          <>
            {/* 필드 선택 영역 */}
            {selectedSource && availableFields.length > 0 && (
              <section className="card field-selector-compact">
                <div className="field-selector-header">
                  <h3>
                    <Filter size={16} />
                    분석 필드
                    <span className="badge-sm">{selectedFields.length}/{availableFields.length}</span>
                  </h3>
                  <button className="btn btn-ghost btn-xs" onClick={selectAllFields}>
                    {selectedFields.length === availableFields.length ? '해제' : '모두'}
                  </button>
                </div>
                <div className="field-chips-wrapper">
                  <div className="field-chips-compact">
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
                          className={`field-chip-sm ${isSelected ? 'selected' : ''}`}
                          onClick={() => toggleField(field)}
                          style={isSelected ? { borderColor: sf?.color, background: `${sf?.color}15` } : {}}
                        >
                          {isSelected && <span className="color-dot-sm" style={{ background: sf?.color }} />}
                          <span>{field.fieldName}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* 선택된 필드 컨트롤 */}
                  {selectedFields.length > 0 && (
                    <div className="selected-fields-bar">
                      {selectedFields.map((sf, idx) => (
                        <div key={`${sf.sourceId}-${sf.fieldName}`} className="field-control-chip">
                          <span className="color-dot-sm" style={{ background: sf.color }} />
                          <span className="field-name-sm">{sf.fieldName}</span>
                          <button
                            className={`ctrl-btn ${sf.visible ? '' : 'off'}`}
                            onClick={() => toggleFieldVisibility(idx)}
                            title={sf.visible ? '숨기기' : '표시'}
                          >
                            {sf.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                          </button>
                          <button
                            className={`ctrl-btn ${sf.yAxisId === 'right' ? 'on' : ''}`}
                            onClick={() => toggleYAxis(idx)}
                            title="Y축 전환"
                          >
                            <Target size={12} />
                          </button>
                          <button
                            className="ctrl-btn remove"
                            onClick={() => toggleField({ sourceId: sf.sourceId, sourceName: sf.sourceName, fieldName: sf.fieldName, data: [] })}
                          >
                            <X size={12} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* 통계 카드 */}
            {showStats && fieldStats.length > 0 && (
              <section className="stats-row">
                {fieldStats.map((stat, idx) => {
                  const sf = selectedFields[idx];
                  return (
                    <div key={stat.fieldName} className="stat-card-compact" style={{ borderTopColor: sf?.color }}>
                      <div className="stat-header-row">
                        <span className="stat-name">{stat.fieldName}</span>
                        <span className="stat-trend-badge" style={{ color: getTrendColor(stat.trend) }}>
                          {getTrendIcon(stat.trend)}
                          {stat.changePercent > 0 ? '+' : ''}{stat.changePercent.toFixed(1)}%
                        </span>
                      </div>
                      <div className="stat-values-row">
                        <div className="stat-val">
                          <span className="val-label">평균</span>
                          <span className="val-num">{stat.mean.toFixed(1)}</span>
                        </div>
                        <div className="stat-val">
                          <span className="val-label">최소</span>
                          <span className="val-num">{stat.min.toFixed(1)}</span>
                        </div>
                        <div className="stat-val">
                          <span className="val-label">최대</span>
                          <span className="val-num">{stat.max.toFixed(1)}</span>
                        </div>
                        <div className="stat-val">
                          <span className="val-label">σ</span>
                          <span className="val-num">{stat.stdDev.toFixed(1)}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </section>
            )}

            {/* 메인 차트 */}
            {selectedFields.length > 0 && analyzedData.length > 0 ? (
              <section className="card chart-section">
                <div className="chart-title-bar">
                  <h3>
                    <BarChart3 size={16} />
                    시계열 차트
                    <span className="point-count">{analyzedData.length} points</span>
                  </h3>
                </div>
                <div className="chart-area">
                  <ResponsiveContainer width="100%" height={450}>
                    {renderChart()}
                  </ResponsiveContainer>
                </div>
              </section>
            ) : selectedSource ? (
              <div className="empty-state-centered">
                <Filter size={48} />
                <h3>필드를 선택하세요</h3>
                <p>위에서 분석할 필드를 선택하면 차트가 표시됩니다</p>
              </div>
            ) : (
              <div className="empty-state-centered">
                <Layers size={48} />
                <h3>데이터 소스를 선택하세요</h3>
                <p>왼쪽 사이드바에서 분석할 데이터 소스를 선택하세요</p>
              </div>
            )}
          </>
        )}
      </main>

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
        /* 메인 레이아웃 */
        .timeseries-analysis-layout {
          display: flex;
          gap: 24px;
          min-height: calc(100vh - 220px);
        }

        /* 왼쪽 사이드바 */
        .analysis-sidebar {
          width: 280px;
          flex-shrink: 0;
          background: linear-gradient(180deg, var(--bg-card) 0%, var(--bg-body) 100%);
          border: 1px solid var(--border-medium);
          border-radius: 16px;
          display: flex;
          flex-direction: column;
          box-shadow: 0 4px 20px rgba(0, 0, 0, 0.08);
          position: sticky;
          top: 24px;
          height: calc(100vh - 180px);
          overflow-y: auto;
          align-self: flex-start;
        }

        .sidebar-header {
          padding: 20px;
          border-bottom: 1px solid var(--border-light);
          background: linear-gradient(135deg, var(--primary) 0%, #8b5cf6 100%);
          color: white;
        }

        .sidebar-header h3 {
          display: flex;
          align-items: center;
          gap: 10px;
          margin: 0;
          font-size: 15px;
          font-weight: 600;
        }

        .sidebar-section {
          padding: 16px 20px;
          border-bottom: 1px solid var(--border-light);
        }

        .sidebar-label {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 12px;
          font-weight: 700;
          color: var(--text-main);
          text-transform: uppercase;
          letter-spacing: 0.5px;
          margin-bottom: 12px;
        }

        .sidebar-select {
          width: 100%;
          padding: 12px 14px;
          border: 2px solid var(--border-light);
          border-radius: 10px;
          background: var(--bg-card);
          font-size: 14px;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .sidebar-select:hover {
          border-color: var(--primary-light);
        }

        .sidebar-select:focus {
          outline: none;
          border-color: var(--primary);
          box-shadow: 0 0 0 3px var(--primary-light);
        }

        /* 시간 범위 버튼 */
        .time-range-vertical {
          display: grid;
          grid-template-columns: repeat(5, 1fr);
          gap: 6px;
        }

        .time-btn-v {
          padding: 10px 6px;
          border: 2px solid var(--border-light);
          background: var(--bg-card);
          border-radius: 8px;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.2s ease;
          text-align: center;
        }

        .time-btn-v:hover {
          border-color: var(--primary);
          background: var(--primary-bg);
        }

        .time-btn-v.active {
          background: linear-gradient(135deg, var(--primary) 0%, #8b5cf6 100%);
          color: white;
          border-color: transparent;
          box-shadow: 0 4px 12px rgba(99, 102, 241, 0.3);
        }

        /* 분석 카테고리 (사이드바) */
        .tool-categories-sidebar {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }

        .tool-category-s {
          border-radius: 10px;
          overflow: hidden;
          background: var(--bg-card);
          border: 1px solid var(--border-light);
        }

        .category-btn {
          display: flex;
          align-items: center;
          gap: 10px;
          width: 100%;
          padding: 12px 14px;
          border: none;
          background: transparent;
          cursor: pointer;
          font-size: 13px;
          font-weight: 600;
          transition: all 0.2s ease;
        }

        .category-btn:hover {
          background: var(--primary-bg);
        }

        .category-btn > span {
          flex: 1;
          text-align: left;
        }

        .category-btn .rotated {
          transform: rotate(90deg);
          transition: transform 0.2s ease;
        }

        .category-tools-s {
          padding: 8px 12px 12px 40px;
          display: flex;
          flex-direction: column;
          gap: 4px;
          background: rgba(0, 0, 0, 0.02);
          border-top: 1px solid var(--border-light);
        }

        .tool-btn-s {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 10px 12px;
          border: none;
          background: var(--bg-card);
          cursor: pointer;
          font-size: 11px;
          border-radius: 4px;
          color: var(--text-secondary);
          transition: all 0.15s ease;
        }

        .tool-btn-s:hover {
          background: var(--primary-bg);
          color: var(--primary);
          border-radius: 8px;
        }

        /* 활성 도구 리스트 */
        .active-tools-list {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }

        .active-tool-item {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 10px 12px;
          background: var(--bg-card);
          border-radius: 8px;
          border-left: 4px solid;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
        }

        .tool-name-s {
          font-size: 13px;
          font-weight: 600;
        }

        .tool-actions-s {
          display: flex;
          gap: 6px;
        }

        .tool-btn-mini {
          width: 26px;
          height: 26px;
          display: flex;
          align-items: center;
          justify-content: center;
          border: none;
          background: var(--bg-body);
          border-radius: 6px;
          cursor: pointer;
          color: var(--text-secondary);
          transition: all 0.2s ease;
        }

        .tool-btn-mini:hover {
          background: var(--primary);
          color: white;
          transform: scale(1.05);
        }

        .tool-btn-mini.danger:hover {
          background: var(--danger);
        }

        /* 옵션 체크박스 */
        .checkbox-option {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 10px 12px;
          font-size: 13px;
          cursor: pointer;
          background: var(--bg-card);
          border-radius: 8px;
          margin-bottom: 6px;
          transition: all 0.2s ease;
        }

        .checkbox-option:hover {
          background: var(--primary-bg);
        }

        .checkbox-option input {
          width: 18px;
          height: 18px;
          accent-color: var(--primary);
        }

        /* 저장된 분석 섹션 */
        .saved-analysis-section {
          background: linear-gradient(135deg, rgba(99, 102, 241, 0.05) 0%, rgba(139, 92, 246, 0.05) 100%);
        }

        .saved-analysis-list {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }

        .saved-analysis-item {
          display: flex;
          align-items: center;
          gap: 8px;
          width: 100%;
          padding: 10px 12px;
          border: 1px solid var(--border-light);
          background: var(--bg-card);
          border-radius: 8px;
          cursor: pointer;
          transition: all 0.2s ease;
          text-align: left;
        }

        .saved-analysis-item:hover {
          border-color: var(--primary);
          background: var(--primary-bg);
          transform: translateX(2px);
        }

        .saved-analysis-item svg {
          color: #f59e0b;
          flex-shrink: 0;
        }

        .saved-analysis-name {
          font-size: 12px;
          font-weight: 500;
          color: var(--text-main);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .view-all-btn {
          margin-top: 8px;
          width: 100%;
          justify-content: center;
          gap: 4px;
          color: var(--primary);
        }

        .view-all-btn:hover {
          background: var(--primary-bg);
        }

        /* 사이드바 액션 버튼 */
        .sidebar-actions {
          padding: 20px;
          margin-top: auto;
          display: flex;
          flex-direction: column;
          gap: 10px;
          background: var(--bg-body);
          border-top: 1px solid var(--border-light);
        }

        .btn-full {
          width: 100%;
          justify-content: center;
          padding: 14px 20px;
          font-size: 14px;
          font-weight: 600;
          border-radius: 10px;
        }

        /* 메인 콘텐츠 영역 */
        .analysis-main-content {
          flex: 1;
          display: flex;
          flex-direction: column;
          gap: 20px;
          min-width: 0;
        }

        /* 빈 상태 */
        .empty-state-centered {
          flex: 1;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          padding: 80px 40px;
          text-align: center;
          color: var(--text-muted);
          background: linear-gradient(180deg, var(--bg-card) 0%, var(--bg-body) 100%);
          border: 2px dashed var(--border-medium);
          border-radius: 16px;
        }

        .empty-state-centered svg {
          color: var(--primary-light);
          margin-bottom: 8px;
        }

        .empty-state-centered h3 {
          margin: 16px 0 12px;
          font-size: 20px;
          font-weight: 700;
          color: var(--text-main);
        }

        .empty-state-centered p {
          font-size: 14px;
          line-height: 1.6;
          max-width: 300px;
        }

        /* 필드 선택 영역 (컴팩트) */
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
        }

        .field-selector-header .btn-ghost:hover {
          background: rgba(255, 255, 255, 0.1);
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

        .btn-xs {
          padding: 6px 12px;
          font-size: 12px;
          font-weight: 600;
          border-radius: 8px;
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
          padding: 10px 14px;
          background: var(--bg-body);
          border: 2px solid var(--border-light);
          border-radius: 10px;
          cursor: pointer;
          font-size: 13px;
          font-weight: 500;
          transition: all 0.2s ease;
        }

        .field-chip-sm:hover {
          border-color: var(--primary);
          background: var(--primary-bg);
        }

        .field-chip-sm.selected {
          font-weight: 600;
          border-color: transparent;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
        }

        .color-dot-sm {
          width: 10px;
          height: 10px;
          border-radius: 50%;
          box-shadow: 0 0 0 2px white;
        }

        /* 선택된 필드 컨트롤 바 */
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
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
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

        .ctrl-btn.off { opacity: 0.4; }
        .ctrl-btn.on { color: var(--primary); background: var(--primary-bg); }
        .ctrl-btn.remove:hover { background: var(--danger-bg); color: var(--danger); }

        /* 통계 행 */
        .stats-row {
          display: flex;
          gap: 16px;
          overflow-x: auto;
          padding-bottom: 8px;
        }

        .stat-card-compact {
          flex: 0 0 180px;
          background: var(--bg-card);
          border: 1px solid var(--border-light);
          border-top: 4px solid;
          border-radius: 12px;
          padding: 16px;
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05);
        }

        .stat-header-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 12px;
        }

        .stat-name {
          font-size: 13px;
          font-weight: 700;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .stat-trend-badge {
          display: flex;
          align-items: center;
          gap: 4px;
          font-size: 12px;
          font-weight: 700;
          padding: 4px 8px;
          background: rgba(0, 0, 0, 0.04);
          border-radius: 6px;
        }

        .stat-values-row {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
        }

        .stat-val {
          background: var(--bg-body);
          padding: 8px 10px;
          border-radius: 8px;
        }

        .val-label {
          font-size: 10px;
          font-weight: 600;
          color: var(--text-muted);
          text-transform: uppercase;
          letter-spacing: 0.3px;
          display: block;
          margin-bottom: 4px;
        }

        .val-num {
          font-size: 14px;
          font-weight: 700;
          color: var(--text-main);
        }

        /* 차트 영역 */
        .chart-section {
          flex: 1;
          padding: 24px;
          background: var(--bg-card);
          border: 1px solid var(--border-light);
          border-radius: 16px;
          box-shadow: 0 4px 20px rgba(0, 0, 0, 0.05);
        }

        .chart-title-bar {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 20px;
          padding-bottom: 16px;
          border-bottom: 1px solid var(--border-light);
        }

        .chart-title-bar h3 {
          display: flex;
          align-items: center;
          gap: 10px;
          margin: 0;
          font-size: 16px;
          font-weight: 700;
        }

        .point-count {
          font-weight: 500;
          color: var(--text-muted);
          font-size: 13px;
          padding: 4px 10px;
          background: var(--bg-body);
          border-radius: 6px;
        }

        .chart-area {
          background: var(--bg-body);
          border-radius: 12px;
          padding: 20px 16px;
          border: 1px solid var(--border-light);
        }

        /* 기존 스타일 유지 */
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

        /* 반응형 스타일 */
        @media (max-width: 1024px) {
          .timeseries-analysis-layout {
            flex-direction: column;
          }

          .analysis-sidebar {
            width: 100%;
            flex-shrink: 1;
          }

          .time-range-vertical {
            flex-direction: row;
          }

          .sidebar-actions {
            flex-direction: row;
          }

          .sidebar-actions .btn-full {
            flex: 1;
          }
        }

        @media (max-width: 768px) {
          .stats-row {
            flex-wrap: nowrap;
          }

          .stat-card-compact {
            flex: 0 0 140px;
          }

          .field-chips-compact {
            max-height: 120px;
            overflow-y: auto;
          }
        }
      `}</style>
    </div>
  );
}
