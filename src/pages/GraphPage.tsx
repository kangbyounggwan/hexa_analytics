import GraphAnalysis from '../components/analysis/GraphAnalysis';

export default function GraphPage() {
  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>그래프 분석</h1>
          <p>온톨로지 기반 데이터 관계를 그래프로 시각화하고 분석합니다</p>
        </div>
      </header>
      <GraphAnalysis />
    </div>
  );
}
