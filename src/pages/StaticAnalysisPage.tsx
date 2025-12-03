import { useEffect } from 'react';
import { LogIn } from 'lucide-react';
import StaticDataAnalysis from '../components/analysis/StaticDataAnalysis';
import AssistantSidebar from '../components/AssistantSidebar';
import { useAuth } from '../App';

export default function StaticAnalysisPage() {
  const { user, showLoginModal } = useAuth();

  useEffect(() => {
    if (!user) {
      showLoginModal();
    }
  }, [user, showLoginModal]);

  if (!user) {
    return (
      <div className="page">
        <div className="login-required">
          <LogIn size={48} strokeWidth={1.5} />
          <h2>로그인이 필요합니다</h2>
          <p>정적 데이터 분석 기능을 사용하려면 로그인해 주세요.</p>
          <button className="btn btn-primary" onClick={showLoginModal}>
            <LogIn size={20} />
            로그인
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>정적 데이터 분석</h1>
          <p>알람, 상태, 이벤트 데이터의 패턴과 상관관계를 분석합니다</p>
        </div>
      </header>
      <StaticDataAnalysis />
      <AssistantSidebar context="analysis" />
    </div>
  );
}
