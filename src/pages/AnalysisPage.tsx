import TimeSeriesAnalysis from '../components/analysis/TimeSeriesAnalysis';

export default function AnalysisPage() {
  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>시계열 분석</h1>
          <p>수집된 시계열 데이터를 분석하고 미래 추세를 예측합니다</p>
        </div>
      </header>
      <TimeSeriesAnalysis />
    </div>
  );
}
