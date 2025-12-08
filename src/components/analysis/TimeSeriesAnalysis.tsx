import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  LineChart, Line, Brush
} from 'recharts';
import {
  TrendingUp, Loader2,
  BarChart3, Layers, Clock, Activity, Target,
  Settings, GitCompare, Calculator, Sigma, Zap, ChevronRight
} from 'lucide-react';
import { useStore } from '../../store/useStore';
import { useAuth } from '../../App';
import { runAnalysis } from '../../utils/analysis';
import { format } from 'date-fns';
import { ko } from 'date-fns/locale';
import { getAllTimeSeriesTaggedData, getDataSources } from '../../services/dataSourceService';
import type { DataSourceConfig } from '../../types';
import { useNavigate } from 'react-router-dom';

// 공통 컴포넌트 임포트
import {
  AnalysisSidebar,
  FieldSelector,
  StatsCard,
  EmptyState,
  ToolConfigModal,
  CHART_COLORS,
  type AnalysisTool,
  type AnalysisCategory,
  type SelectedFieldInfo,
} from './common';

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

// 분석 카테고리 정의
const ANALYSIS_CATEGORIES: AnalysisCategory[] = [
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
  const addTool = (category: string, toolType: string, toolName: string, defaultConfig?: Record<string, unknown>) => {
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

  // 차트 렌더링
  const renderChart = () => {
    if (analyzedData.length === 0) return null;

    const visibleFields = selectedFields.filter(f => f.visible);
    const hasRightAxis = visibleFields.some(f => f.yAxisId === 'right');

    // Y축 도메인 계산 함수
    const calculateDomain = (axisId: 'left' | 'right'): [number, number] => {
      const axisFields = visibleFields.filter(f => f.yAxisId === axisId);
      const allAnalysisKeys = axisId === 'left' ? analysisKeys : [];

      let min = Infinity;
      let max = -Infinity;

      analyzedData.forEach(d => {
        axisFields.forEach(f => {
          const val = d[f.fieldName];
          if (typeof val === 'number' && !isNaN(val)) {
            min = Math.min(min, val);
            max = Math.max(max, val);
          }
        });
        allAnalysisKeys.forEach(key => {
          const val = d[key];
          if (typeof val === 'number' && !isNaN(val)) {
            min = Math.min(min, val);
            max = Math.max(max, val);
          }
        });
      });

      if (min === Infinity) min = 0;
      if (max === -Infinity) max = 100;

      // 여유 공간 추가 (10%)
      const padding = (max - min) * 0.1 || 1;
      return [Math.floor(min - padding), Math.ceil(max + padding)];
    };

    const leftDomain = calculateDomain('left');
    const rightDomain = hasRightAxis ? calculateDomain('right') : leftDomain;

    // Y축 숫자 포맷터
    const formatYAxis = (value: number) => {
      if (Math.abs(value) >= 1000) return `${(value / 1000).toFixed(1)}k`;
      if (Math.abs(value) < 1) return value.toFixed(2);
      return value.toFixed(0);
    };

    return (
      <LineChart data={analyzedData} margin={{ top: 20, right: hasRightAxis ? 60 : 20, left: 20, bottom: 20 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
        <XAxis dataKey="date" fontSize={11} tick={{ fill: 'var(--text-secondary)' }} />
        <YAxis
          yAxisId="left"
          fontSize={11}
          tick={{ fill: 'var(--text-secondary)' }}
          domain={leftDomain}
          tickFormatter={formatYAxis}
        />
        {hasRightAxis && (
          <YAxis
            yAxisId="right"
            orientation="right"
            fontSize={11}
            tick={{ fill: 'var(--text-secondary)' }}
            domain={rightDomain}
            tickFormatter={formatYAxis}
          />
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
            dot={analyzedData.length < 50 ? { r: 3 } : false}
            activeDot={{ r: 5, strokeWidth: 2 }}
            connectNulls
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
            dot={analyzedData.length < 50 ? { r: 2 } : false}
            activeDot={{ r: 4 }}
            connectNulls
          />
        ))}
        <Brush dataKey="date" height={30} stroke="var(--primary-color)" />
      </LineChart>
    );
  };

  return (
    <div className="timeseries-analysis-layout">
      {/* 왼쪽 사이드바 - 분석 도구 */}
      <AnalysisSidebar
        title="분석 도구"
        categories={ANALYSIS_CATEGORIES}
        expandedCategory={expandedCategory}
        onCategoryToggle={setExpandedCategory}
        activeTools={activeTools}
        onAddTool={addTool}
        onRemoveTool={removeTool}
        onToolConfig={(tool, index) => setToolConfigModal({ tool, index })}
        loading={loading}
        analyzing={analyzing}
        onRefresh={handleRefresh}
        onSave={handleAnalyze}
        saveDisabled={selectedFields.length === 0}
        saveLabel="분석방법 저장"
      >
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
      </AnalysisSidebar>

      {/* 메인 콘텐츠 영역 */}
      <main className="analysis-main-content">
        {/* 로딩/빈 상태 */}
        {loading && (
          <EmptyState
            icon={<Loader2 size={48} />}
            title="데이터 로딩 중..."
            loading
          />
        )}

        {!loading && timeseriesFields.length === 0 && (
          <EmptyState
            icon={<BarChart3 size={48} />}
            title="시계열 필드가 없습니다"
            description="API 연결 페이지에서 필드를 '시계열' 타입으로 설정해주세요"
          />
        )}

        {!loading && timeseriesFields.length > 0 && (
          <>
            {/* 필드 선택 영역 */}
            {selectedSource && availableFields.length > 0 && (
              <FieldSelector
                title="분석 필드"
                availableFields={availableFields}
                selectedFields={selectedFields}
                showYAxisToggle={true}
                onFieldToggle={toggleField}
                onFieldVisibilityToggle={toggleFieldVisibility}
                onFieldYAxisToggle={toggleYAxis}
                onSelectAll={selectAllFields}
              />
            )}

            {/* 통계 카드 */}
            {showStats && fieldStats.length > 0 && (
              <section className="stats-row">
                {fieldStats.map((stat, idx) => {
                  const sf = selectedFields[idx];
                  return (
                    <StatsCard
                      key={stat.fieldName}
                      fieldName={stat.fieldName}
                      color={sf?.color || CHART_COLORS[0]}
                      trend={stat.trend}
                      changePercent={stat.changePercent}
                      stats={[
                        { label: '평균', value: stat.mean.toFixed(1) },
                        { label: '최소', value: stat.min.toFixed(1) },
                        { label: '최대', value: stat.max.toFixed(1) },
                        { label: 'σ', value: stat.stdDev.toFixed(1) },
                      ]}
                    />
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
              <EmptyState
                icon={<Settings size={48} />}
                title="필드를 선택하세요"
                description="위에서 분석할 필드를 선택하면 차트가 표시됩니다"
              />
            ) : (
              <EmptyState
                icon={<Layers size={48} />}
                title="데이터 소스를 선택하세요"
                description="왼쪽 사이드바에서 분석할 데이터 소스를 선택하세요"
              />
            )}
          </>
        )}
      </main>

      {/* 도구 설정 모달 */}
      {toolConfigModal && (
        <ToolConfigModal
          tool={toolConfigModal.tool}
          onClose={() => setToolConfigModal(null)}
          onUpdateConfig={updateToolConfig}
        />
      )}

      <style>{`
        /* 메인 레이아웃 */
        .timeseries-analysis-layout {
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

        /* 반응형 스타일 */
        @media (max-width: 1024px) {
          .timeseries-analysis-layout {
            flex-direction: column;
          }
        }
      `}</style>
    </div>
  );
}
