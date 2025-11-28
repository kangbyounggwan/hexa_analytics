import OntologyManager from '../components/analysis/OntologyManager';

export default function OntologyPage() {
  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>온톨로지 관리</h1>
          <p>데이터 구조를 온톨로지로 정의하고 매핑합니다</p>
        </div>
      </header>
      <OntologyManager />
    </div>
  );
}
