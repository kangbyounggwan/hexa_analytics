import { useState, useEffect } from 'react';
import { FileText, Plus, Trash2, Download, Printer, LogIn, Sparkles } from 'lucide-react';
import { useStore } from '../store/useStore';
import { generateInsights } from '../utils/analysis';
import { format } from 'date-fns';
import { ko } from 'date-fns/locale';
import { useAuth } from '../App';
import AssistantSidebar from '../components/AssistantSidebar';

export default function ReportsPage() {
  const { user, showLoginModal } = useAuth();
  const { analyses, reports, addReport, removeReport } = useStore();
  const [showForm, setShowForm] = useState(false);
  const [selectedAnalyses, setSelectedAnalyses] = useState<string[]>([]);
  const [reportTitle, setReportTitle] = useState('');
  const [activeReport, setActiveReport] = useState<string | null>(null);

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
          <p>분석 보고서 기능을 사용하려면 먼저 로그인해 주세요.</p>
          <button className="btn btn-primary btn-lg" onClick={showLoginModal}>
            <LogIn size={20} />
            로그인하기
          </button>
        </div>
      </div>
    );
  }

  const handleCreateReport = () => {
    if (!reportTitle || selectedAnalyses.length === 0) return;

    const selectedAnalysisData = analyses.filter(a => selectedAnalyses.includes(a.id));

    const allInsights = selectedAnalysisData.flatMap(a => generateInsights(a));

    const summary = generateSummary(selectedAnalysisData);

    addReport({
      id: crypto.randomUUID(),
      title: reportTitle,
      createdAt: new Date().toISOString(),
      analysisIds: selectedAnalyses,
      summary,
      insights: allInsights,
    });

    setShowForm(false);
    setSelectedAnalyses([]);
    setReportTitle('');
  };

  const handleExport = (reportId: string) => {
    const report = reports.find(r => r.id === reportId);
    if (!report) return;

    const reportAnalyses = analyses.filter(a => report.analysisIds.includes(a.id));

    const content = generateReportContent(report, reportAnalyses);

    const blob = new Blob([content], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${report.title.replace(/\s+/g, '_')}_${format(new Date(report.createdAt), 'yyyyMMdd')}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePrint = (reportId: string) => {
    const report = reports.find(r => r.id === reportId);
    if (!report) return;

    const reportAnalyses = analyses.filter(a => report.analysisIds.includes(a.id));
    const content = generateReportContent(report, reportAnalyses);

    const printWindow = window.open('', '_blank');
    if (printWindow) {
      printWindow.document.write(`
        <html>
          <head>
            <title>${report.title}</title>
            <style>
              body { font-family: 'Malgun Gothic', sans-serif; padding: 40px; line-height: 1.6; }
              h1 { border-bottom: 2px solid #333; padding-bottom: 10px; }
              h2 { color: #4f46e5; margin-top: 30px; }
              h3 { color: #666; }
              table { width: 100%; border-collapse: collapse; margin: 20px 0; }
              th, td { border: 1px solid #ddd; padding: 12px; text-align: left; }
              th { background: #f5f5f5; }
              ul { margin: 10px 0; }
              li { margin: 8px 0; }
              .meta { color: #666; font-size: 14px; }
            </style>
          </head>
          <body>
            <pre style="white-space: pre-wrap; font-family: inherit;">${content}</pre>
          </body>
        </html>
      `);
      printWindow.document.close();
      printWindow.print();
    }
  };

  const currentReport = reports.find(r => r.id === activeReport);
  const currentReportAnalyses = currentReport
    ? analyses.filter(a => currentReport.analysisIds.includes(a.id))
    : [];

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>분석 보고서</h1>
          <p>분석 결과를 문서화하고 팀원과 공유하세요</p>
        </div>
        <button
          className="btn btn-primary"
          onClick={() => setShowForm(true)}
          disabled={analyses.length === 0}
        >
          <Plus size={20} />
          <span>새 보고서 작성</span>
        </button>
      </header>

      {showForm && (
        <div className="modal-overlay" onClick={() => setShowForm(false)}>
          <div className="modal modal-lg" onClick={e => e.stopPropagation()}>
            <h2>새 보고서 작성</h2>
            <div className="form-group">
              <label htmlFor="report-title">보고서 제목</label>
              <input
                id="report-title"
                type="text"
                value={reportTitle}
                onChange={e => setReportTitle(e.target.value)}
                placeholder="보고서 제목을 입력하세요"
              />
            </div>

            <div className="form-group">
              <label>포함할 분석 결과</label>
              <div className="checkbox-list">
                {analyses.map(analysis => (
                  <label key={analysis.id} className="checkbox-item">
                    <input
                      type="checkbox"
                      checked={selectedAnalyses.includes(analysis.id)}
                      onChange={e => {
                        if (e.target.checked) {
                          setSelectedAnalyses([...selectedAnalyses, analysis.id]);
                        } else {
                          setSelectedAnalyses(selectedAnalyses.filter(id => id !== analysis.id));
                        }
                      }}
                    />
                    <span>{analysis.sourceName}</span>
                    <span className="checkbox-meta">
                      {format(new Date(analysis.createdAt), 'yyyy-MM-dd HH:mm', { locale: ko })}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div className="form-actions">
              <button className="btn btn-secondary" onClick={() => setShowForm(false)}>
                취소
              </button>
              <button
                className="btn btn-primary"
                onClick={handleCreateReport}
                disabled={!reportTitle || selectedAnalyses.length === 0}
              >
                보고서 생성
              </button>
            </div>
          </div>
        </div>
      )}

      {analyses.length === 0 ? (
        <div className="empty-state">
          <FileText size={48} strokeWidth={1.5} />
          <h3>분석 결과가 없습니다</h3>
          <p>먼저 [분석] 메뉴에서 데이터를 분석해주세요.</p>
        </div>
      ) : reports.length === 0 ? (
        <div className="empty-state">
          <FileText size={48} strokeWidth={1.5} />
          <h3>작성된 보고서가 없습니다</h3>
          <p>새 보고서 버튼을 눌러 분석 결과를 정리해보세요.</p>
        </div>
      ) : (
        <div className="reports-layout">
          <aside className="reports-sidebar card">
            <h3 className="sidebar-title">저장된 보고서</h3>
            <div className="report-list">
              {reports.map(report => (
                <div
                  key={report.id}
                  className={`report-item ${activeReport === report.id ? 'active' : ''}`}
                  onClick={() => setActiveReport(report.id)}
                >
                  <div className="report-item-header">
                    <FileText size={16} className="report-icon" />
                    <span className="report-title">{report.title}</span>
                  </div>
                  <span className="report-date">
                    {format(new Date(report.createdAt), 'yyyy. MM. dd', { locale: ko })}
                  </span>
                </div>
              ))}
            </div>
          </aside>

          <main className="report-content card">
            {currentReport ? (
              <>
                <div className="report-header">
                  <div>
                    <h2>{currentReport.title}</h2>
                    <p className="report-meta">
                      작성일: {format(new Date(currentReport.createdAt), 'yyyy년 MM월 dd일 HH:mm', { locale: ko })}
                    </p>
                  </div>
                  <div className="report-actions">
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleExport(currentReport.id)}
                    >
                      <Download size={16} />
                      Markdown
                    </button>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => handlePrint(currentReport.id)}
                    >
                      <Printer size={16} />
                      인쇄
                    </button>
                    <button
                      className="btn btn-danger btn-sm"
                      onClick={() => {
                        removeReport(currentReport.id);
                        setActiveReport(null);
                      }}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
                
                <div className="report-body">
                    <section className="report-section">
                      <h3>요약</h3>
                      <p className="summary-text">{currentReport.summary}</p>
                    </section>

                    <section className="report-section">
                      <h3>분석 상세</h3>
                      {currentReportAnalyses.map(analysis => (
                        <div key={analysis.id} className={`analysis-summary-card ${analysis.isAiGenerated ? 'ai-generated' : ''}`}>
                          <h4>
                            {analysis.isAiGenerated && <Sparkles size={16} className="ai-badge" />}
                            {analysis.sourceName}
                          </h4>

                          {/* AI 분석인 경우 인사이트 먼저 표시 */}
                          {analysis.isAiGenerated && analysis.aiDescription && (
                            <p className="ai-description">{analysis.aiDescription}</p>
                          )}

                          {analysis.isAiGenerated && analysis.aiInsights && analysis.aiInsights.length > 0 && (
                            <div className="ai-insights-section">
                              <h5>AI 인사이트</h5>
                              <ul>
                                {analysis.aiInsights.map((insight, i) => (
                                  <li key={i}>{insight}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {analysis.isAiGenerated && analysis.aiSuggestedActions && analysis.aiSuggestedActions.length > 0 && (
                            <div className="ai-actions-section">
                              <h5>권장 조치</h5>
                              <ul>
                                {analysis.aiSuggestedActions.map((action, i) => (
                                  <li key={i}>{action}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {/* 일반 분석인 경우 통계 표시 */}
                          {!analysis.isAiGenerated && (
                            <div className="table-container">
                              <table className="stats-table">
                                <thead>
                                  <tr>
                                    <th>지표</th>
                                    <th>값</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  <tr>
                                    <td>평균</td>
                                    <td>{analysis.stats.mean.toFixed(2)}</td>
                                  </tr>
                                  <tr>
                                    <td>최소</td>
                                    <td>{analysis.stats.min.toFixed(2)}</td>
                                  </tr>
                                  <tr>
                                    <td>최대</td>
                                    <td>{analysis.stats.max.toFixed(2)}</td>
                                  </tr>
                                  <tr>
                                    <td>표준편차</td>
                                    <td>{analysis.stats.stdDev.toFixed(2)}</td>
                                  </tr>
                                  <tr>
                                    <td>추세</td>
                                    <td>{analysis.stats.trend === 'up' ? '상승' : analysis.stats.trend === 'down' ? '하락' : '안정'}</td>
                                  </tr>
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      ))}
                    </section>

                    <section className="report-section">
                      <h3>주요 인사이트</h3>
                      <ul className="insights-list">
                        {currentReport.insights.map((insight, idx) => (
                          <li key={idx} className="insight-item">
                            <span className="bullet">•</span>
                            {insight}
                          </li>
                        ))}
                      </ul>
                    </section>
                </div>
              </>
            ) : (
              <div className="empty-state small">
                <FileText size={40} className="text-muted" />
                <h3>보고서를 선택하세요</h3>
                <p>좌측 목록에서 보고서를 선택하여 내용을 확인하세요.</p>
              </div>
            )}
          </main>
        </div>
      )}
      <AssistantSidebar context="reports" />
    </div>
  );
}

import type { AnalysisResult, Report } from '../types';

function generateSummary(analyses: AnalysisResult[]): string {
  if (analyses.length === 0) return '';

  const trends = analyses.map(a => a.stats.trend);
  const upCount = trends.filter(t => t === 'up').length;
  const downCount = trends.filter(t => t === 'down').length;

  let trendSummary = '';
  if (upCount > downCount) {
    trendSummary = '전반적으로 상승 추세를 보이고 있습니다.';
  } else if (downCount > upCount) {
    trendSummary = '전반적으로 하락 추세를 보이고 있습니다.';
  } else {
    trendSummary = '전반적으로 안정적인 추세를 유지하고 있습니다.';
  }

  const totalAnomalies = analyses.reduce((sum, a) => sum + a.anomalies.length, 0);
  const anomalySummary = totalAnomalies > 0
    ? ` 총 ${totalAnomalies}개의 이상치가 감지되어 주의가 필요합니다.`
    : ' 특별한 이상치는 감지되지 않았습니다.';

  return `이 보고서는 ${analyses.length}개의 데이터 소스에 대한 분석 결과를 담고 있습니다. ${trendSummary}${anomalySummary}`;
}

function generateReportContent(
  report: Report,
  analyses: AnalysisResult[]
): string {
  let content = `# ${report.title}\n\n`;
  content += `작성일: ${format(new Date(report.createdAt), 'yyyy년 MM월 dd일 HH:mm', { locale: ko })}\n\n`;

  content += `## 요약\n\n${report.summary}\n\n`;

  content += `## 분석 결과\n\n`;

  for (const analysis of analyses) {
    content += `### ${analysis.sourceName}\n\n`;
    content += `| 지표 | 값 |\n`;
    content += `|------|----|\n`;
    content += `| 평균 | ${analysis.stats.mean.toFixed(2)} |\n`;
    content += `| 중앙값 | ${analysis.stats.median.toFixed(2)} |\n`;
    content += `| 표준편차 | ${analysis.stats.stdDev.toFixed(2)} |\n`;
    content += `| 최소값 | ${analysis.stats.min.toFixed(2)} |\n`;
    content += `| 최대값 | ${analysis.stats.max.toFixed(2)} |\n`;
    content += `| 변화율 | ${analysis.stats.changePercent.toFixed(1)}% |\n`;
    content += `| 이상치 | ${analysis.anomalies.length}개 |\n\n`;
  }

  content += `## 주요 인사이트\n\n`;
  for (const insight of report.insights) {
    content += `- ${insight}\n`;
  }

  return content;
}
