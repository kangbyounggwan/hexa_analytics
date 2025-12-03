import { useEffect } from 'react';
import { LogIn } from 'lucide-react';
import TimeSeriesAnalysis from '../components/analysis/TimeSeriesAnalysis';
import AssistantSidebar from '../components/AssistantSidebar';
import { useAuth } from '../App';

export default function AnalysisPage() {
  const { user, showLoginModal } = useAuth();

  useEffect(() => {
    if (!user) {
      showLoginModal();
    }
  }, [user, showLoginModal]);

  if (!user) {
    return (
      <div className="page">
        <div className="login-required-state">
          <LogIn size={64} strokeWidth={1.5} />
          <h2>로그인이 필요합니다</h2>
          <p>시계열 분석 기능을 사용하려면 먼저 로그인해 주세요.</p>
          <button className="btn btn-primary btn-lg" onClick={showLoginModal}>
            <LogIn size={20} />
            로그인하기
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>시계열 분석</h1>
          <p>수집된 시계열 데이터를 분석하고 미래 추세를 예측합니다</p>
        </div>
      </header>
      <TimeSeriesAnalysis />
      <AssistantSidebar context="analysis" />
    </div>
  );
}
