import { useState } from 'react';
import {
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  AreaChart, Area, BarChart, Bar
} from 'recharts';
import { Play, TrendingUp, TrendingDown, Minus, AlertTriangle } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { runAnalysis, generateInsights } from '../../utils/analysis';
import { format } from 'date-fns';
import { ko } from 'date-fns/locale';

export default function TimeSeriesAnalysis() {
  const { dataSources, analyses, addAnalysis } = useStore();
  const [selectedSource, setSelectedSource] = useState<string>('');
  const [analyzing, setAnalyzing] = useState(false);
  const [activeAnalysis, setActiveAnalysis] = useState<string | null>(null);

  const connectedSources = dataSources.filter(s => s.status === 'connected' && s.data);

  const handleAnalyze = async () => {
    if (!selectedSource) return;

    const source = dataSources.find(s => s.id === selectedSource);
    if (!source?.data) return;

    setAnalyzing(true);

    await new Promise(resolve => setTimeout(resolve, 1000));

    const recentData = source.data.slice(-10);
    const result = runAnalysis(source.id, source.name, recentData);
    addAnalysis(result);
    setActiveAnalysis(result.id);
    setAnalyzing(false);
  };

  const currentAnalysis = analyses.find(a => a.id === activeAnalysis);
  const currentSource = currentAnalysis
    ? dataSources.find(s => s.id === currentAnalysis.sourceId)
    : null;

  const recentSourceData = currentSource?.data?.slice(-10) || [];

  const chartData = recentSourceData.map(d => ({
    date: format(new Date(d.timestamp), 'MM/dd', { locale: ko }),
    value: d.value,
    fullDate: format(new Date(d.timestamp), 'yyyy-MM-dd HH:mm', { locale: ko })
  }));

  const forecastData = currentAnalysis?.forecast.map(d => ({
    date: format(new Date(d.timestamp), 'MM/dd', { locale: ko }),
    forecast: d.value,
    fullDate: format(new Date(d.timestamp), 'yyyy-MM-dd', { locale: ko })
  })) || [];

  const combinedData = [
    ...chartData.map(d => ({ ...d, forecast: null })),
    ...forecastData.map(d => ({ ...d, value: null }))
  ];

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
          <label htmlFor="source-select">분석 대상 데이터 소스</label>
          <div className="select-wrapper">
            <select
              id="source-select"
              value={selectedSource}
              onChange={e => setSelectedSource(e.target.value)}
              className="form-select"
            >
              <option value="">데이터 소스 선택...</option>
              {connectedSources.map(source => (
                <option key={source.id} value={source.id}>
                  {source.name} (데이터 {source.data?.length}건)
                </option>
              ))}
            </select>
          </div>
          <p className="form-hint">최근 10개의 데이터 포인트를 사용하여 트렌드를 분석합니다.</p>
        </div>
        <button
          className="btn btn-primary btn-lg"
          onClick={handleAnalyze}
          disabled={!selectedSource || analyzing}
        >
          {analyzing ? (
            <>
              <div className="spinner-sm" /> 분석 중...
            </>
          ) : (
            <>
              <Play size={20} /> 분석 시작
            </>
          )}
        </button>
      </section>

      {connectedSources.length === 0 && (
        <div className="empty-state">
          <AlertTriangle size={48} />
          <h3>연결된 데이터 소스가 없습니다</h3>
          <p>API 연결 페이지에서 데이터 소스를 먼저 연결해주세요</p>
        </div>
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
            <h3>시계열 차트</h3>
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
                <BarChart data={chartData.slice(-14)}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="date" />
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
