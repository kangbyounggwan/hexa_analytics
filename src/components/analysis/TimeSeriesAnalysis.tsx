import { useState, useEffect } from 'react';
import {
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  AreaChart, Area, BarChart, Bar, LineChart, Line
} from 'recharts';
import { Play, TrendingUp, TrendingDown, Minus, AlertTriangle, Loader2, Database, BarChart3, RefreshCw } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { runAnalysis, generateInsights } from '../../utils/analysis';
import { format } from 'date-fns';
import { ko } from 'date-fns/locale';
import { getAllTimeSeriesTaggedData, getFieldConfigurations } from '../../services/dataSourceService';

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

export default function TimeSeriesAnalysis() {
  const { dataSources, analyses, addAnalysis, user } = useStore();
  const [selectedSource, setSelectedSource] = useState<string>('');
  const [selectedField, setSelectedField] = useState<string>('');
  const [analyzing, setAnalyzing] = useState(false);
  const [activeAnalysis, setActiveAnalysis] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [timeseriesFields, setTimeseriesFields] = useState<TimeSeriesFieldInfo[]>([]);

  const connectedSources = dataSources.filter(s => s.status === 'connected');

  // 시계열 태그된 필드 데이터 로드
  useEffect(() => {
    const loadTimeseriesData = async () => {
      if (!user?.id) return;

      setLoading(true);
      try {
        const data = await getAllTimeSeriesTaggedData(user.id, { limit: 1000 });
        setTimeseriesFields(data);
        console.log('[TimeSeriesAnalysis] Loaded timeseries fields:', data);
      } catch (error) {
        console.error('시계열 데이터 로드 오류:', error);
      } finally {
        setLoading(false);
      }
    };

    loadTimeseriesData();
  }, [user?.id, dataSources]);

  // 선택된 소스의 시계열 필드 목록
  const availableFields = timeseriesFields.filter(f => f.sourceId === selectedSource);

  // 선택된 필드의 데이터
  const selectedFieldData = timeseriesFields.find(
    f => f.sourceId === selectedSource && f.fieldName === selectedField
  );

  const handleAnalyze = async () => {
    if (!selectedSource || !selectedFieldData) return;

    const source = dataSources.find(s => s.id === selectedSource);
    if (!source) return;

    setAnalyzing(true);

    await new Promise(resolve => setTimeout(resolve, 500));

    // 시계열 데이터를 분석용 형태로 변환
    const analysisData = selectedFieldData.data.map(d => ({
      timestamp: d.timestamp,
      value: d.value,
    }));

    const result = runAnalysis(source.id, `${source.name} - ${selectedField}`, analysisData);
    addAnalysis(result);
    setActiveAnalysis(result.id);
    setAnalyzing(false);
  };

  const handleRefresh = async () => {
    if (!user?.id) return;

    setLoading(true);
    try {
      const data = await getAllTimeSeriesTaggedData(user.id, { limit: 1000 });
      setTimeseriesFields(data);
    } catch (error) {
      console.error('시계열 데이터 새로고침 오류:', error);
    } finally {
      setLoading(false);
    }
  };

  const currentAnalysis = analyses.find(a => a.id === activeAnalysis);

  // 차트 데이터 생성
  const chartData = selectedFieldData?.data.map(d => ({
    date: format(new Date(d.timestamp), 'MM/dd HH:mm', { locale: ko }),
    value: d.value,
    fullDate: format(new Date(d.timestamp), 'yyyy-MM-dd HH:mm:ss', { locale: ko }),
    entityId: d.entityId,
  })) || [];

  const forecastData = currentAnalysis?.forecast.map(d => ({
    date: format(new Date(d.timestamp), 'MM/dd', { locale: ko }),
    forecast: d.value,
    fullDate: format(new Date(d.timestamp), 'yyyy-MM-dd', { locale: ko })
  })) || [];

  const combinedData = currentAnalysis ? [
    ...chartData.map(d => ({ ...d, forecast: null })),
    ...forecastData.map(d => ({ ...d, value: null, entityId: '' }))
  ] : chartData;

  const getTrendIcon = (trend: string) => {
    switch (trend) {
      case 'up':
        return <TrendingUp className="trend-icon up" />;
      case 'down':
        return <TrendingDown className="trend-icon down" />;
      default:
        return <Minus className="trend-icon stable" />;
    }
  };

  return (
    <>
      <section className="card analysis-controls">
        <div className="control-group">
          <label htmlFor="source-select">데이터 소스 선택</label>
          <div className="select-wrapper">
            <select
              id="source-select"
              value={selectedSource}
              onChange={e => {
                setSelectedSource(e.target.value);
                setSelectedField('');
              }}
              className="form-select"
            >
              <option value="">데이터 소스 선택...</option>
              {connectedSources.map(source => {
                const fieldCount = timeseriesFields.filter(f => f.sourceId === source.id).length;
                return (
                  <option key={source.id} value={source.id} disabled={fieldCount === 0}>
                    {source.name} {fieldCount > 0 ? `(시계열 필드 ${fieldCount}개)` : '(시계열 필드 없음)'}
                  </option>
                );
              })}
            </select>
          </div>
        </div>

        {selectedSource && availableFields.length > 0 && (
          <div className="control-group">
            <label htmlFor="field-select">시계열 필드 선택</label>
            <div className="select-wrapper">
              <select
                id="field-select"
                value={selectedField}
                onChange={e => setSelectedField(e.target.value)}
                className="form-select"
              >
                <option value="">필드 선택...</option>
                {availableFields.map(field => (
                  <option key={field.fieldName} value={field.fieldName}>
                    {field.fieldName} (데이터 {field.data.length}건)
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        <div className="button-group" style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
          <button
            className="btn btn-secondary"
            onClick={handleRefresh}
            disabled={loading}
          >
            {loading ? <Loader2 size={18} className="spinning" /> : <RefreshCw size={18} />}
            새로고침
          </button>
          <button
            className="btn btn-primary btn-lg"
            onClick={handleAnalyze}
            disabled={!selectedSource || !selectedField || analyzing}
          >
            {analyzing ? (
              <>
                <Loader2 size={20} className="spinning" /> 분석 중...
              </>
            ) : (
              <>
                <Play size={20} /> 분석 시작
              </>
            )}
          </button>
        </div>
      </section>

      {loading && (
        <div className="empty-state">
          <Loader2 size={48} className="spinning" />
          <h3>시계열 데이터 로딩 중...</h3>
        </div>
      )}

      {!loading && timeseriesFields.length === 0 && (
        <div className="empty-state">
          <BarChart3 size={48} />
          <h3>시계열 필드가 없습니다</h3>
          <p>API 연결 페이지에서 필드를 '시계열' 타입으로 설정해주세요</p>
        </div>
      )}

      {!loading && connectedSources.length === 0 && (
        <div className="empty-state">
          <AlertTriangle size={48} />
          <h3>연결된 데이터 소스가 없습니다</h3>
          <p>API 연결 페이지에서 데이터 소스를 먼저 연결해주세요</p>
        </div>
      )}

      {/* 선택된 필드의 실시간 차트 미리보기 */}
      {selectedFieldData && chartData.length > 0 && (
        <section className="card">
          <h3 style={{ marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <BarChart3 size={20} />
            {selectedField} 시계열 데이터 ({chartData.length}건)
          </h3>
          <div className="chart-container">
            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="date" fontSize={12} />
                <YAxis fontSize={12} />
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const data = payload[0].payload;
                      return (
                        <div className="custom-tooltip">
                          <p><strong>{data.fullDate}</strong></p>
                          <p>Entity: {data.entityId}</p>
                          <p>값: <strong>{data.value}</strong></p>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="value"
                  stroke="#3b82f6"
                  strokeWidth={2}
                  dot={{ fill: '#3b82f6', r: 3 }}
                  name={selectedField}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {analyses.length > 0 && (
        <section className="analysis-history">
          <h2>분석 기록</h2>
          <div className="history-list">
            {analyses.map(analysis => (
              <button
                key={analysis.id}
                className={`history-item ${activeAnalysis === analysis.id ? 'active' : ''}`}
                onClick={() => setActiveAnalysis(analysis.id)}
              >
                <span className="history-name">{analysis.sourceName}</span>
                <span className="history-date">
                  {format(new Date(analysis.createdAt), 'MM/dd HH:mm', { locale: ko })}
                </span>
                {getTrendIcon(analysis.stats.trend)}
              </button>
            ))}
          </div>
        </section>
      )}

      {currentAnalysis && (
        <section className="analysis-result">
          <h2>{currentAnalysis.sourceName} 분석 결과</h2>

          <div className="stats-grid">
            <div className="stat-card">
              <span className="stat-label">평균</span>
              <span className="stat-value">{currentAnalysis.stats.mean.toFixed(2)}</span>
            </div>
            <div className="stat-card">
              <span className="stat-label">중앙값</span>
              <span className="stat-value">{currentAnalysis.stats.median.toFixed(2)}</span>
            </div>
            <div className="stat-card">
              <span className="stat-label">표준편차</span>
              <span className="stat-value">{currentAnalysis.stats.stdDev.toFixed(2)}</span>
            </div>
            <div className="stat-card">
              <span className="stat-label">최소값</span>
              <span className="stat-value">{currentAnalysis.stats.min.toFixed(2)}</span>
            </div>
            <div className="stat-card">
              <span className="stat-label">최대값</span>
              <span className="stat-value">{currentAnalysis.stats.max.toFixed(2)}</span>
            </div>
            <div className="stat-card">
              <span className="stat-label">변화율</span>
              <span className={`stat-value trend-${currentAnalysis.stats.trend}`}>
                {currentAnalysis.stats.changePercent > 0 ? '+' : ''}
                {currentAnalysis.stats.changePercent.toFixed(1)}%
              </span>
            </div>
          </div>

          <div className="chart-section">
            <h3>시계열 차트 (예측 포함)</h3>
            <div className="chart-container">
              <ResponsiveContainer width="100%" height={300}>
                <AreaChart data={combinedData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="date" />
                  <YAxis />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        const data = payload[0].payload;
                        return (
                          <div className="custom-tooltip">
                            <p>{data.fullDate}</p>
                            {data.value !== null && <p>실제값: {data.value.toFixed(2)}</p>}
                            {data.forecast !== null && <p>예측값: {data.forecast.toFixed(2)}</p>}
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Legend />
                  <Area
                    type="monotone"
                    dataKey="value"
                    stroke="#4f46e5"
                    fill="#4f46e580"
                    name="실제 데이터"
                  />
                  <Area
                    type="monotone"
                    dataKey="forecast"
                    stroke="#10b981"
                    fill="#10b98180"
                    strokeDasharray="5 5"
                    name="예측"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="chart-section">
            <h3>데이터 분포</h3>
            <div className="chart-container">
              <ResponsiveContainer width="100%" height={250}>
                <BarChart data={chartData.slice(-20)}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="date" fontSize={11} />
                  <YAxis />
                  <Tooltip />
                  <Bar dataKey="value" fill="#4f46e5" name="값" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {currentAnalysis.anomalies.length > 0 && (
            <div className="anomaly-section">
              <h3>
                <AlertTriangle size={20} />
                감지된 이상치 ({currentAnalysis.anomalies.length}개)
              </h3>
              <div className="anomaly-list">
                {currentAnalysis.anomalies.map((anomaly, idx) => (
                  <div key={idx} className="anomaly-item">
                    <span>{format(new Date(anomaly.timestamp), 'yyyy-MM-dd HH:mm', { locale: ko })}</span>
                    <span className="anomaly-value">{anomaly.value.toFixed(2)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="insights-section">
            <h3>인사이트</h3>
            <ul className="insights-list">
              {generateInsights(currentAnalysis).map((insight, idx) => (
                <li key={idx}>{insight}</li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </>
  );
}
