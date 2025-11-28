import type { TimeSeriesData, AnalysisResult } from '../types';

export function calculateStats(data: TimeSeriesData[]) {
  if (data.length === 0) {
    return {
      mean: 0,
      median: 0,
      stdDev: 0,
      min: 0,
      max: 0,
      trend: 'stable' as const,
      changePercent: 0,
    };
  }

  const values = data.map(d => d.value);
  const sorted = [...values].sort((a, b) => a - b);

  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const median = sorted[Math.floor(sorted.length / 2)];
  const min = sorted[0];
  const max = sorted[sorted.length - 1];

  const squaredDiffs = values.map(v => Math.pow(v - mean, 2));
  const stdDev = Math.sqrt(squaredDiffs.reduce((a, b) => a + b, 0) / values.length);

  // Calculate trend
  const firstHalf = values.slice(0, Math.floor(values.length / 2));
  const secondHalf = values.slice(Math.floor(values.length / 2));
  const firstAvg = firstHalf.reduce((a, b) => a + b, 0) / firstHalf.length;
  const secondAvg = secondHalf.reduce((a, b) => a + b, 0) / secondHalf.length;

  const changePercent = firstAvg !== 0 ? ((secondAvg - firstAvg) / firstAvg) * 100 : 0;

  let trend: 'up' | 'down' | 'stable' = 'stable';
  if (changePercent > 5) trend = 'up';
  else if (changePercent < -5) trend = 'down';

  return { mean, median, stdDev, min, max, trend, changePercent };
}

export function detectAnomalies(data: TimeSeriesData[], threshold: number = 2): TimeSeriesData[] {
  const values = data.map(d => d.value);
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const squaredDiffs = values.map(v => Math.pow(v - mean, 2));
  const stdDev = Math.sqrt(squaredDiffs.reduce((a, b) => a + b, 0) / values.length);

  return data.filter(d => Math.abs(d.value - mean) > threshold * stdDev);
}

export function simpleForecast(data: TimeSeriesData[], periods: number = 7): TimeSeriesData[] {
  if (data.length < 2) return [];

  const values = data.map(d => d.value);

  // Simple linear regression
  const n = values.length;
  const xSum = (n * (n - 1)) / 2;
  const ySum = values.reduce((a, b) => a + b, 0);
  const xySum = values.reduce((sum, y, x) => sum + x * y, 0);
  const x2Sum = (n * (n - 1) * (2 * n - 1)) / 6;

  const slope = (n * xySum - xSum * ySum) / (n * x2Sum - xSum * xSum);
  const intercept = (ySum - slope * xSum) / n;

  const lastDate = new Date(data[data.length - 1].timestamp);
  const forecast: TimeSeriesData[] = [];

  for (let i = 1; i <= periods; i++) {
    const nextDate = new Date(lastDate);
    nextDate.setDate(nextDate.getDate() + i);

    forecast.push({
      timestamp: nextDate.toISOString(),
      value: Math.max(0, intercept + slope * (n + i - 1)),
      label: '예측'
    });
  }

  return forecast;
}

export function runAnalysis(
  sourceId: string,
  sourceName: string,
  data: TimeSeriesData[]
): AnalysisResult {
  return {
    id: crypto.randomUUID(),
    sourceId,
    sourceName,
    createdAt: new Date().toISOString(),
    stats: calculateStats(data),
    anomalies: detectAnomalies(data),
    forecast: simpleForecast(data),
  };
}

export function generateInsights(analysis: AnalysisResult): string[] {
  const insights: string[] = [];
  const { stats, anomalies } = analysis;

  // Trend insight
  if (stats.trend === 'up') {
    insights.push(`📈 데이터가 상승 추세입니다 (${stats.changePercent.toFixed(1)}% 증가)`);
  } else if (stats.trend === 'down') {
    insights.push(`📉 데이터가 하락 추세입니다 (${Math.abs(stats.changePercent).toFixed(1)}% 감소)`);
  } else {
    insights.push('📊 데이터가 안정적인 추세를 보이고 있습니다');
  }

  // Volatility insight
  const cv = (stats.stdDev / stats.mean) * 100;
  if (cv > 30) {
    insights.push(`⚠️ 변동성이 높습니다 (변동계수: ${cv.toFixed(1)}%)`);
  } else if (cv < 10) {
    insights.push(`✅ 변동성이 낮고 안정적입니다 (변동계수: ${cv.toFixed(1)}%)`);
  }

  // Anomaly insight
  if (anomalies.length > 0) {
    insights.push(`🔍 ${anomalies.length}개의 이상치가 감지되었습니다`);
  }

  // Range insight
  insights.push(`📏 데이터 범위: ${stats.min.toFixed(2)} ~ ${stats.max.toFixed(2)}`);

  return insights;
}
