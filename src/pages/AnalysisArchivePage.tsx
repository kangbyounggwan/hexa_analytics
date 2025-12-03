import { useState, useEffect, useMemo } from 'react';
import {
  Archive, Plus, Play, Edit3, Trash2, Clock, TrendingUp,
  GitCompare, AlertTriangle, Calculator, Zap, LogIn, ChevronRight, X,
  Bell, Activity, Repeat, List, Radio, Database, Layers, FileText, PieChart
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { useAuth } from '../App';
import { format } from 'date-fns';
import { ko } from 'date-fns/locale';
import { getDataSources, getAllTimeSeriesTaggedData } from '../services/dataSourceService';
import type { AnalysisTemplate, AnalysisTemplateType, DataSourceConfig } from '../types';
import AssistantSidebar from '../components/AssistantSidebar';

// 분석 타입별 아이콘 및 라벨
const ANALYSIS_TYPE_INFO: Record<AnalysisTemplateType, { icon: typeof TrendingUp; label: string; color: string; category: 'timeseries' | 'static' }> = {
  // 시계열 분석
  field_diff: { icon: GitCompare, label: '필드 차이 (A - B)', color: '#3b82f6', category: 'timeseries' },
  field_ratio: { icon: Calculator, label: '필드 비율 (A / B)', color: '#10b981', category: 'timeseries' },
  threshold_check: { icon: AlertTriangle, label: '임계값 체크', color: '#f59e0b', category: 'timeseries' },
  moving_average: { icon: TrendingUp, label: '이동평균', color: '#8b5cf6', category: 'timeseries' },
  anomaly_detection: { icon: Zap, label: '이상치 탐지', color: '#ef4444', category: 'timeseries' },
  correlation: { icon: GitCompare, label: '상관관계 분석', color: '#06b6d4', category: 'timeseries' },
  custom_formula: { icon: Calculator, label: '사용자 정의 공식', color: '#ec4899', category: 'timeseries' },
  // 정적 데이터 분석 (알람, 상태, 이벤트)
  event_state_correlation: { icon: Activity, label: '이벤트-상태 상관관계', color: '#8b5cf6', category: 'static' },
  alarm_pattern: { icon: Bell, label: '알람 패턴 분석', color: '#ef4444', category: 'static' },
  state_transition: { icon: Repeat, label: '상태 전이 분석', color: '#10b981', category: 'static' },
  event_sequence: { icon: List, label: '이벤트 시퀀스 분석', color: '#06b6d4', category: 'static' },
  alarm_state_impact: { icon: Radio, label: '알람-상태 영향 분석', color: '#f59e0b', category: 'static' },
};

export default function AnalysisArchivePage() {
  const { user, showLoginModal } = useAuth();
  const {
    analysisTemplates,
    templateExecutions,
    reports,
    addAnalysisTemplate,
    removeAnalysisTemplate,
    incrementTemplateUsage,
    addTemplateExecution
  } = useStore();

  const [selectedTemplate, setSelectedTemplate] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [dataSources, setDataSources] = useState<DataSourceConfig[]>([]);
  const [availableFields, setAvailableFields] = useState<{ sourceId: string; sourceName: string; fieldName: string }[]>([]);
  const [executing, setExecuting] = useState(false);
  const [activeTab, setActiveTab] = useState<'timeseries' | 'static'>('timeseries');

  // 새 템플릿 폼 상태
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    analysisType: 'field_diff' as AnalysisTemplateType,
    fieldA: { sourceId: '', sourceName: '', fieldName: '' },
    fieldB: { sourceId: '', sourceName: '', fieldName: '' },
    tags: [] as string[],
  });

  useEffect(() => {
    if (!user) {
      showLoginModal();
    }
  }, [user, showLoginModal]);

  // 데이터 소스 및 필드 로드
  useEffect(() => {
    if (user) {
      loadDataSourcesAndFields();
    }
  }, [user]);

  const loadDataSourcesAndFields = async () => {
    const sources = await getDataSources(user!.id);
    setDataSources(sources);

    const timeseriesData = await getAllTimeSeriesTaggedData(user!.id);
    const fields = timeseriesData.map(d => ({
      sourceId: d.sourceId,
      sourceName: d.sourceName,
      fieldName: d.fieldName
    }));
    setAvailableFields(fields);
  };

  if (!user) {
    return (
      <div className="page">
        <div className="login-required-state">
          <LogIn size={64} strokeWidth={1.5} />
          <h2>로그인이 필요합니다</h2>
          <p>분석 아카이브 기능을 사용하려면 먼저 로그인해 주세요.</p>
          <button className="btn btn-primary btn-lg" onClick={showLoginModal}>
            <LogIn size={20} />
            로그인하기
          </button>
        </div>
      </div>
    );
  }

  const currentTemplate = analysisTemplates.find(t => t.id === selectedTemplate);

  // 탭에 따라 필터링된 템플릿 목록
  const filteredTemplates = useMemo(() => {
    return analysisTemplates.filter(template => {
      const category = ANALYSIS_TYPE_INFO[template.analysisType]?.category;
      return category === activeTab;
    });
  }, [analysisTemplates, activeTab]);

  // 탭별 템플릿 수
  const timeseriesCount = analysisTemplates.filter(t => ANALYSIS_TYPE_INFO[t.analysisType]?.category === 'timeseries').length;
  const staticCount = analysisTemplates.filter(t => ANALYSIS_TYPE_INFO[t.analysisType]?.category === 'static').length;

  // 템플릿 실행
  const handleExecuteTemplate = async (template: AnalysisTemplate) => {
    setExecuting(true);
    try {
      // 필드 데이터 가져오기
      const timeseriesData = await getAllTimeSeriesTaggedData(user.id);

      if (template.analysisType === 'field_diff' && template.config.fieldA && template.config.fieldB) {
        const fieldAData = timeseriesData.find(
          d => d.sourceId === template.config.fieldA!.sourceId && d.fieldName === template.config.fieldA!.fieldName
        );
        const fieldBData = timeseriesData.find(
          d => d.sourceId === template.config.fieldB!.sourceId && d.fieldName === template.config.fieldB!.fieldName
        );

        if (fieldAData && fieldBData) {
          // 타임스탬프 매칭하여 차이 계산
          const resultData: Array<{ timestamp: string; value: number }> = [];

          fieldAData.data.forEach(aPoint => {
            const bPoint = fieldBData.data.find(b => b.timestamp === aPoint.timestamp);
            if (bPoint) {
              resultData.push({
                timestamp: aPoint.timestamp,
                value: aPoint.value - bPoint.value
              });
            }
          });

          // 통계 계산
          const values = resultData.map(d => d.value);
          const mean = values.reduce((a, b) => a + b, 0) / values.length;
          const min = Math.min(...values);
          const max = Math.max(...values);
          const variance = values.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / values.length;
          const stdDev = Math.sqrt(variance);

          // 실행 결과 저장
          addTemplateExecution({
            id: crypto.randomUUID(),
            templateId: template.id,
            templateName: template.name,
            executedAt: new Date().toISOString(),
            resultData,
            stats: { mean, min, max, stdDev }
          });

          // 사용 횟수 증가
          incrementTemplateUsage(template.id);
        }
      }
    } catch (error) {
      console.error('템플릿 실행 오류:', error);
    } finally {
      setExecuting(false);
    }
  };

  // 템플릿 생성
  const handleCreateTemplate = () => {
    if (!formData.name || !formData.fieldA.fieldName || !formData.fieldB.fieldName) return;

    addAnalysisTemplate({
      name: formData.name,
      description: formData.description,
      analysisType: formData.analysisType,
      config: {
        fieldA: formData.fieldA,
        fieldB: formData.fieldB,
      },
      tags: formData.tags,
    });

    setShowCreateModal(false);
    resetForm();
  };

  const resetForm = () => {
    setFormData({
      name: '',
      description: '',
      analysisType: activeTab === 'timeseries' ? 'field_diff' : 'event_state_correlation',
      fieldA: { sourceId: '', sourceName: '', fieldName: '' },
      fieldB: { sourceId: '', sourceName: '', fieldName: '' },
      tags: [],
    });
  };

  // 새 분석 만들기 모달 열기 (현재 탭에 맞는 타입 기본 선택)
  const handleOpenCreateModal = () => {
    setFormData(prev => ({
      ...prev,
      analysisType: activeTab === 'timeseries' ? 'field_diff' : 'event_state_correlation'
    }));
    setShowCreateModal(true);
  };

  // 최근 실행 결과 (해당 템플릿의)
  const recentExecutions = currentTemplate
    ? templateExecutions
        .filter(e => e.templateId === currentTemplate.id)
        .sort((a, b) => new Date(b.executedAt).getTime() - new Date(a.executedAt).getTime())
        .slice(0, 5)
    : [];

  // 전체 최근 실행 결과
  const allRecentExecutions = templateExecutions
    .sort((a, b) => new Date(b.executedAt).getTime() - new Date(a.executedAt).getTime())
    .slice(0, 10);

  // 데이터 활용 현황 통계 계산
  const dataUsageStats = useMemo(() => {
    // 1. 전체 분석 필드 수
    const totalFields = availableFields.length;

    // 2. 분석에 사용되는 필드 수 (템플릿에서 참조하는 고유 필드)
    const usedFieldsSet = new Set<string>();
    analysisTemplates.forEach(template => {
      if (template.config.fieldA?.fieldName) {
        usedFieldsSet.add(`${template.config.fieldA.sourceId}|${template.config.fieldA.fieldName}`);
      }
      if (template.config.fieldB?.fieldName) {
        usedFieldsSet.add(`${template.config.fieldB.sourceId}|${template.config.fieldB.fieldName}`);
      }
      if (template.config.targetField?.fieldName) {
        usedFieldsSet.add(`${template.config.targetField.sourceId}|${template.config.targetField.fieldName}`);
      }
      if (template.config.thresholdField?.fieldName) {
        usedFieldsSet.add(`${template.config.thresholdField.sourceId}|${template.config.thresholdField.fieldName}`);
      }
      if (template.config.eventField?.fieldName) {
        usedFieldsSet.add(`${template.config.eventField.sourceId}|${template.config.eventField.fieldName}`);
      }
      if (template.config.stateField?.fieldName) {
        usedFieldsSet.add(`${template.config.stateField.sourceId}|${template.config.stateField.fieldName}`);
      }
      if (template.config.alarmField?.fieldName) {
        usedFieldsSet.add(`${template.config.alarmField.sourceId}|${template.config.alarmField.fieldName}`);
      }
      template.config.correlationFields?.forEach(f => {
        if (f.fieldName) usedFieldsSet.add(`${f.sourceId}|${f.fieldName}`);
      });
      template.config.eventFields?.forEach(f => {
        if (f.fieldName) usedFieldsSet.add(`${f.sourceId}|${f.fieldName}`);
      });
    });
    const usedFieldsCount = usedFieldsSet.size;
    const fieldUsagePercent = totalFields > 0 ? Math.round((usedFieldsCount / totalFields) * 100) : 0;

    // 3. 파생 변수 (피처 추출) 수 = 분석 템플릿 수 (각 템플릿이 새로운 피처를 생성)
    const derivedFeatures = analysisTemplates.length;

    // 4. 실행 결과 수 (각 실행이 실제 데이터 생성)
    const totalExecutions = templateExecutions.length;

    // 5. 보고서에 사용된 분석 수 (reports의 analysisIds 기반)
    const analysisInReportsSet = new Set<string>();
    reports.forEach(report => {
      report.analysisIds?.forEach(id => analysisInReportsSet.add(id));
    });
    const analysisInReportsCount = analysisInReportsSet.size;

    // 6. 보고서에 연결된 템플릿 실행 수
    const executionsInReports = templateExecutions.filter(exec =>
      analysisInReportsSet.has(exec.id) || analysisInReportsSet.has(exec.templateId)
    ).length;

    return {
      totalFields,
      usedFieldsCount,
      fieldUsagePercent,
      derivedFeatures,
      totalExecutions,
      reportsCount: reports.length,
      analysisInReportsCount,
      executionsInReports
    };
  }, [availableFields, analysisTemplates, templateExecutions, reports]);

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>분석 아카이브</h1>
          <p>저장된 분석 기법을 관리하고 새 데이터에 적용합니다</p>
        </div>
        <button className="btn btn-primary" onClick={handleOpenCreateModal}>
          <Plus size={20} />
          <span>새 분석 만들기</span>
        </button>
      </header>

      {/* 데이터 활용 현황 대시보드 */}
      <div className="usage-dashboard">
        <div className="usage-dashboard-header">
          <h3>
            <PieChart size={18} />
            데이터 활용 현황
          </h3>
        </div>
        <div className="usage-stats-grid">
          {/* 필드 활용률 */}
          <div className="usage-stat-card field-usage">
            <div className="stat-icon">
              <Database size={24} />
            </div>
            <div className="stat-content">
              <div className="stat-value">
                <span className="stat-number">{dataUsageStats.fieldUsagePercent}</span>
                <span className="stat-unit">%</span>
              </div>
              <div className="stat-label">분석 필드 활용률</div>
              <div className="stat-detail">
                {dataUsageStats.usedFieldsCount} / {dataUsageStats.totalFields} 필드 사용 중
              </div>
            </div>
            <div className="stat-progress">
              <div
                className="progress-bar"
                style={{ width: `${dataUsageStats.fieldUsagePercent}%` }}
              />
            </div>
          </div>

          {/* 파생 변수 (피처 추출) */}
          <div className="usage-stat-card derived-features">
            <div className="stat-icon">
              <Layers size={24} />
            </div>
            <div className="stat-content">
              <div className="stat-value">
                <span className="stat-number">{dataUsageStats.derivedFeatures}</span>
                <span className="stat-unit">개</span>
              </div>
              <div className="stat-label">파생 변수 (피처 추출)</div>
              <div className="stat-detail">
                분석 템플릿에서 생성된 새로운 변수
              </div>
            </div>
            <div className="stat-badge">
              {dataUsageStats.totalExecutions > 0 && (
                <span className="badge-execution">{dataUsageStats.totalExecutions}회 실행됨</span>
              )}
            </div>
          </div>

          {/* 보고서 활용 */}
          <div className="usage-stat-card report-usage">
            <div className="stat-icon">
              <FileText size={24} />
            </div>
            <div className="stat-content">
              <div className="stat-value">
                <span className="stat-number">{dataUsageStats.analysisInReportsCount}</span>
                <span className="stat-unit">개</span>
              </div>
              <div className="stat-label">보고서 활용 데이터</div>
              <div className="stat-detail">
                {dataUsageStats.reportsCount}개 보고서에서 사용 중
              </div>
            </div>
            <div className="stat-link">
              {dataUsageStats.reportsCount > 0 ? (
                <span className="link-text">보고서 {dataUsageStats.reportsCount}개 →</span>
              ) : (
                <span className="link-muted">보고서 없음</span>
              )}
            </div>
          </div>

          {/* 데이터 흐름 요약 */}
          <div className="usage-stat-card flow-summary">
            <div className="stat-icon">
              <Activity size={24} />
            </div>
            <div className="stat-content">
              <div className="stat-label">데이터 흐름</div>
              <div className="data-flow">
                <div className="flow-item">
                  <span className="flow-value">{dataUsageStats.totalFields}</span>
                  <span className="flow-label">원본 필드</span>
                </div>
                <ChevronRight size={16} className="flow-arrow" />
                <div className="flow-item">
                  <span className="flow-value">{dataUsageStats.derivedFeatures}</span>
                  <span className="flow-label">파생 변수</span>
                </div>
                <ChevronRight size={16} className="flow-arrow" />
                <div className="flow-item">
                  <span className="flow-value">{dataUsageStats.analysisInReportsCount}</span>
                  <span className="flow-label">보고서</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 분석 유형 탭 */}
      <div className="analysis-tabs">
        <button
          className={`tab-btn ${activeTab === 'timeseries' ? 'active' : ''}`}
          onClick={() => {
            setActiveTab('timeseries');
            setSelectedTemplate(null);
          }}
        >
          <TrendingUp size={18} />
          <span>시계열 분석</span>
          <span className="tab-count">{timeseriesCount}</span>
        </button>
        <button
          className={`tab-btn ${activeTab === 'static' ? 'active' : ''}`}
          onClick={() => {
            setActiveTab('static');
            setSelectedTemplate(null);
          }}
        >
          <Activity size={18} />
          <span>정적 데이터 분석</span>
          <span className="tab-count">{staticCount}</span>
        </button>
      </div>

      {filteredTemplates.length === 0 ? (
        <div className="empty-state">
          <Archive size={48} strokeWidth={1.5} />
          <h3>{activeTab === 'timeseries' ? '시계열 분석' : '정적 데이터 분석'}이 없습니다</h3>
          <p>새 분석 만들기 버튼을 눌러 분석 기법을 저장해보세요.</p>
          <button className="btn btn-primary" onClick={handleOpenCreateModal}>
            <Plus size={20} />
            새 분석 만들기
          </button>
        </div>
      ) : (
        <div className="archive-layout">
          {/* 왼쪽: 템플릿 목록 */}
          <aside className="archive-sidebar card">
            <h3 className="sidebar-title">
              {activeTab === 'timeseries' ? <TrendingUp size={18} /> : <Activity size={18} />}
              {activeTab === 'timeseries' ? '시계열 분석' : '정적 데이터 분석'} ({filteredTemplates.length})
            </h3>
            <div className="template-list">
              {filteredTemplates
                .sort((a, b) => b.usageCount - a.usageCount)
                .map(template => {
                  const typeInfo = ANALYSIS_TYPE_INFO[template.analysisType];
                  const TypeIcon = typeInfo.icon;
                  return (
                    <div
                      key={template.id}
                      className={`template-item ${selectedTemplate === template.id ? 'active' : ''}`}
                      onClick={() => setSelectedTemplate(template.id)}
                    >
                      <div className="template-item-icon" style={{ background: typeInfo.color }}>
                        <TypeIcon size={16} />
                      </div>
                      <div className="template-item-content">
                        <span className="template-name">{template.name}</span>
                        <span className="template-meta">
                          <Clock size={12} />
                          사용 {template.usageCount}회
                        </span>
                      </div>
                      <ChevronRight size={16} className="template-chevron" />
                    </div>
                  );
                })}
            </div>
          </aside>

          {/* 오른쪽: 상세 정보 */}
          <main className="archive-content card">
            {currentTemplate ? (
              <>
                <div className="template-detail-header">
                  <div className="template-detail-title">
                    <div
                      className="template-type-badge"
                      style={{ background: ANALYSIS_TYPE_INFO[currentTemplate.analysisType].color }}
                    >
                      {(() => {
                        const TypeIcon = ANALYSIS_TYPE_INFO[currentTemplate.analysisType].icon;
                        return <TypeIcon size={18} />;
                      })()}
                      {ANALYSIS_TYPE_INFO[currentTemplate.analysisType].label}
                    </div>
                    <h2>{currentTemplate.name}</h2>
                    {currentTemplate.description && (
                      <p className="template-description">{currentTemplate.description}</p>
                    )}
                  </div>
                  <div className="template-actions">
                    <button
                      className="btn btn-primary"
                      onClick={() => handleExecuteTemplate(currentTemplate)}
                      disabled={executing}
                    >
                      <Play size={16} />
                      {executing ? '실행 중...' : '분석 실행'}
                    </button>
                    <button className="btn btn-secondary" title="수정 (준비중)">
                      <Edit3 size={16} />
                    </button>
                    <button
                      className="btn btn-danger"
                      onClick={() => {
                        removeAnalysisTemplate(currentTemplate.id);
                        setSelectedTemplate(null);
                      }}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>

                <div className="template-detail-body">
                  <section className="detail-section">
                    <h4>분석 설정</h4>
                    <div className="config-grid">
                      {currentTemplate.config.fieldA && (
                        <div className="config-item">
                          <label>필드 A</label>
                          <span className="config-value">
                            {currentTemplate.config.fieldA.sourceName} / {currentTemplate.config.fieldA.fieldName}
                          </span>
                        </div>
                      )}
                      {currentTemplate.config.fieldB && (
                        <div className="config-item">
                          <label>필드 B</label>
                          <span className="config-value">
                            {currentTemplate.config.fieldB.sourceName} / {currentTemplate.config.fieldB.fieldName}
                          </span>
                        </div>
                      )}
                    </div>
                  </section>

                  <section className="detail-section">
                    <h4>메타데이터</h4>
                    <div className="meta-grid">
                      <div className="meta-item">
                        <label>생성일</label>
                        <span>{format(new Date(currentTemplate.createdAt), 'yyyy. MM. dd HH:mm', { locale: ko })}</span>
                      </div>
                      <div className="meta-item">
                        <label>마지막 사용</label>
                        <span>
                          {currentTemplate.lastUsed
                            ? format(new Date(currentTemplate.lastUsed), 'yyyy. MM. dd HH:mm', { locale: ko })
                            : '-'}
                        </span>
                      </div>
                      <div className="meta-item">
                        <label>총 사용 횟수</label>
                        <span>{currentTemplate.usageCount}회</span>
                      </div>
                    </div>
                  </section>

                  {recentExecutions.length > 0 && (
                    <section className="detail-section">
                      <h4>최근 실행 결과</h4>
                      <div className="execution-list">
                        {recentExecutions.map(execution => (
                          <div key={execution.id} className="execution-item">
                            <span className="execution-time">
                              {format(new Date(execution.executedAt), 'MM/dd HH:mm', { locale: ko })}
                            </span>
                            <span className="execution-stats">
                              평균: {execution.stats.mean.toFixed(2)} |
                              최소: {execution.stats.min.toFixed(2)} |
                              최대: {execution.stats.max.toFixed(2)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              </>
            ) : (
              <div className="empty-state small">
                <Archive size={40} className="text-muted" />
                <h3>분석을 선택하세요</h3>
                <p>좌측 목록에서 분석을 선택하여 상세 내용을 확인하세요.</p>
              </div>
            )}
          </main>
        </div>
      )}

      {/* 전체 최근 실행 결과 */}
      {allRecentExecutions.length > 0 && (
        <div className="recent-executions-section card">
          <h3>
            <Clock size={18} />
            최근 실행 기록
          </h3>
          <div className="recent-executions-grid">
            {allRecentExecutions.map(execution => (
              <div key={execution.id} className="recent-execution-card">
                <div className="execution-header">
                  <span className="execution-name">{execution.templateName}</span>
                  <span className="execution-time">
                    {format(new Date(execution.executedAt), 'MM/dd HH:mm', { locale: ko })}
                  </span>
                </div>
                <div className="execution-body">
                  <span>평균: {execution.stats.mean.toFixed(2)}</span>
                  <span>범위: {execution.stats.min.toFixed(2)} ~ {execution.stats.max.toFixed(2)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 생성 모달 */}
      {showCreateModal && (
        <div className="modal-overlay" onClick={() => setShowCreateModal(false)}>
          <div className="modal modal-lg" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>새 분석 만들기</h2>
              <button className="btn-icon" onClick={() => setShowCreateModal(false)}>
                <X size={20} />
              </button>
            </div>

            <div className="modal-body">
              <div className="form-group">
                <label>분석 이름 *</label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={e => setFormData({ ...formData, name: e.target.value })}
                  placeholder="예: 타겟온도 vs 실제온도 차이 분석"
                />
              </div>

              <div className="form-group">
                <label>설명</label>
                <textarea
                  value={formData.description}
                  onChange={e => setFormData({ ...formData, description: e.target.value })}
                  placeholder="분석에 대한 설명을 입력하세요"
                  rows={2}
                />
              </div>

              <div className="form-group">
                <label>분석 타입</label>
                <select
                  value={formData.analysisType}
                  onChange={e => setFormData({ ...formData, analysisType: e.target.value as AnalysisTemplateType })}
                >
                  <optgroup label="시계열 분석">
                    {Object.entries(ANALYSIS_TYPE_INFO)
                      .filter(([, info]) => info.category === 'timeseries')
                      .map(([type, info]) => (
                        <option key={type} value={type}>{info.label}</option>
                      ))}
                  </optgroup>
                  <optgroup label="정적 데이터 분석 (알람/상태/이벤트)">
                    {Object.entries(ANALYSIS_TYPE_INFO)
                      .filter(([, info]) => info.category === 'static')
                      .map(([type, info]) => (
                        <option key={type} value={type}>{info.label}</option>
                      ))}
                  </optgroup>
                </select>
              </div>

              {(formData.analysisType === 'field_diff' || formData.analysisType === 'field_ratio') && (
                <>
                  <div className="form-group">
                    <label>필드 A *</label>
                    <select
                      value={`${formData.fieldA.sourceId}|${formData.fieldA.fieldName}`}
                      onChange={e => {
                        const [sourceId, fieldName] = e.target.value.split('|');
                        const source = dataSources.find(s => s.id === sourceId);
                        setFormData({
                          ...formData,
                          fieldA: { sourceId, sourceName: source?.name || '', fieldName }
                        });
                      }}
                    >
                      <option value="|">필드를 선택하세요</option>
                      {availableFields.map((field, idx) => (
                        <option key={idx} value={`${field.sourceId}|${field.fieldName}`}>
                          {field.sourceName} / {field.fieldName}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-group">
                    <label>필드 B *</label>
                    <select
                      value={`${formData.fieldB.sourceId}|${formData.fieldB.fieldName}`}
                      onChange={e => {
                        const [sourceId, fieldName] = e.target.value.split('|');
                        const source = dataSources.find(s => s.id === sourceId);
                        setFormData({
                          ...formData,
                          fieldB: { sourceId, sourceName: source?.name || '', fieldName }
                        });
                      }}
                    >
                      <option value="|">필드를 선택하세요</option>
                      {availableFields.map((field, idx) => (
                        <option key={idx} value={`${field.sourceId}|${field.fieldName}`}>
                          {field.sourceName} / {field.fieldName}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              {/* 이벤트-상태 상관관계 분석 */}
              {formData.analysisType === 'event_state_correlation' && (
                <>
                  <div className="form-group">
                    <label>이벤트/알람 필드 *</label>
                    <select
                      value={`${formData.fieldA.sourceId}|${formData.fieldA.fieldName}`}
                      onChange={e => {
                        const [sourceId, fieldName] = e.target.value.split('|');
                        const source = dataSources.find(s => s.id === sourceId);
                        setFormData({
                          ...formData,
                          fieldA: { sourceId, sourceName: source?.name || '', fieldName }
                        });
                      }}
                    >
                      <option value="|">이벤트/알람 필드를 선택하세요</option>
                      {availableFields.map((field, idx) => (
                        <option key={idx} value={`${field.sourceId}|${field.fieldName}`}>
                          {field.sourceName} / {field.fieldName}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-group">
                    <label>상태 필드 *</label>
                    <select
                      value={`${formData.fieldB.sourceId}|${formData.fieldB.fieldName}`}
                      onChange={e => {
                        const [sourceId, fieldName] = e.target.value.split('|');
                        const source = dataSources.find(s => s.id === sourceId);
                        setFormData({
                          ...formData,
                          fieldB: { sourceId, sourceName: source?.name || '', fieldName }
                        });
                      }}
                    >
                      <option value="|">상태 필드를 선택하세요</option>
                      {availableFields.map((field, idx) => (
                        <option key={idx} value={`${field.sourceId}|${field.fieldName}`}>
                          {field.sourceName} / {field.fieldName}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label>이벤트 전 분석 (분)</label>
                      <input type="number" defaultValue={5} min={1} max={60} />
                    </div>
                    <div className="form-group">
                      <label>이벤트 후 분석 (분)</label>
                      <input type="number" defaultValue={10} min={1} max={60} />
                    </div>
                  </div>
                </>
              )}

              {/* 알람 패턴 분석 */}
              {formData.analysisType === 'alarm_pattern' && (
                <>
                  <div className="form-group">
                    <label>알람 필드 *</label>
                    <select
                      value={`${formData.fieldA.sourceId}|${formData.fieldA.fieldName}`}
                      onChange={e => {
                        const [sourceId, fieldName] = e.target.value.split('|');
                        const source = dataSources.find(s => s.id === sourceId);
                        setFormData({
                          ...formData,
                          fieldA: { sourceId, sourceName: source?.name || '', fieldName }
                        });
                      }}
                    >
                      <option value="|">알람 필드를 선택하세요</option>
                      {availableFields.map((field, idx) => (
                        <option key={idx} value={`${field.sourceId}|${field.fieldName}`}>
                          {field.sourceName} / {field.fieldName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label>그룹화 단위</label>
                    <select defaultValue="hour">
                      <option value="hour">시간별</option>
                      <option value="day">일별</option>
                      <option value="week">주별</option>
                    </select>
                  </div>
                </>
              )}

              {/* 상태 전이 분석 */}
              {formData.analysisType === 'state_transition' && (
                <div className="form-group">
                  <label>상태 필드 *</label>
                  <select
                    value={`${formData.fieldA.sourceId}|${formData.fieldA.fieldName}`}
                    onChange={e => {
                      const [sourceId, fieldName] = e.target.value.split('|');
                      const source = dataSources.find(s => s.id === sourceId);
                      setFormData({
                        ...formData,
                        fieldA: { sourceId, sourceName: source?.name || '', fieldName }
                      });
                    }}
                  >
                    <option value="|">상태 필드를 선택하세요</option>
                    {availableFields.map((field, idx) => (
                      <option key={idx} value={`${field.sourceId}|${field.fieldName}`}>
                        {field.sourceName} / {field.fieldName}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* 알람-상태 영향 분석 */}
              {formData.analysisType === 'alarm_state_impact' && (
                <>
                  <div className="form-group">
                    <label>알람 필드 *</label>
                    <select
                      value={`${formData.fieldA.sourceId}|${formData.fieldA.fieldName}`}
                      onChange={e => {
                        const [sourceId, fieldName] = e.target.value.split('|');
                        const source = dataSources.find(s => s.id === sourceId);
                        setFormData({
                          ...formData,
                          fieldA: { sourceId, sourceName: source?.name || '', fieldName }
                        });
                      }}
                    >
                      <option value="|">알람 필드를 선택하세요</option>
                      {availableFields.map((field, idx) => (
                        <option key={idx} value={`${field.sourceId}|${field.fieldName}`}>
                          {field.sourceName} / {field.fieldName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label>상태 필드 *</label>
                    <select
                      value={`${formData.fieldB.sourceId}|${formData.fieldB.fieldName}`}
                      onChange={e => {
                        const [sourceId, fieldName] = e.target.value.split('|');
                        const source = dataSources.find(s => s.id === sourceId);
                        setFormData({
                          ...formData,
                          fieldB: { sourceId, sourceName: source?.name || '', fieldName }
                        });
                      }}
                    >
                      <option value="|">상태 필드를 선택하세요</option>
                      {availableFields.map((field, idx) => (
                        <option key={idx} value={`${field.sourceId}|${field.fieldName}`}>
                          {field.sourceName} / {field.fieldName}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}
            </div>

            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setShowCreateModal(false)}>
                취소
              </button>
              <button
                className="btn btn-primary"
                onClick={handleCreateTemplate}
                disabled={!formData.name || !formData.fieldA.fieldName}
              >
                <Plus size={16} />
                분석 생성
              </button>
            </div>
          </div>
        </div>
      )}

      <AssistantSidebar context="analysis" />

      <style>{`
        .archive-layout {
          display: grid;
          grid-template-columns: 320px 1fr;
          gap: 24px;
          margin-top: 24px;
        }

        .archive-sidebar {
          height: fit-content;
          position: sticky;
          top: 24px;
        }

        .sidebar-title {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 16px 20px;
          margin: 0;
          font-size: 14px;
          font-weight: 600;
          color: var(--text-secondary);
          border-bottom: 1px solid var(--border-color);
        }

        .template-list {
          padding: 8px;
        }

        .template-item {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 12px;
          border-radius: 8px;
          cursor: pointer;
          transition: all 0.2s;
        }

        .template-item:hover {
          background: var(--bg-secondary);
        }

        .template-item.active {
          background: var(--primary-bg);
        }

        .template-item-icon {
          width: 32px;
          height: 32px;
          border-radius: 8px;
          display: flex;
          align-items: center;
          justify-content: center;
          color: white;
          flex-shrink: 0;
        }

        .template-item-content {
          flex: 1;
          min-width: 0;
        }

        .template-name {
          display: block;
          font-weight: 500;
          color: var(--text-primary);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .template-meta {
          display: flex;
          align-items: center;
          gap: 4px;
          font-size: 12px;
          color: var(--text-tertiary);
          margin-top: 2px;
        }

        .template-chevron {
          color: var(--text-tertiary);
          flex-shrink: 0;
        }

        .archive-content {
          min-height: 400px;
        }

        .template-detail-header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          padding: 20px;
          border-bottom: 1px solid var(--border-color);
        }

        .template-type-badge {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 4px 10px;
          border-radius: 4px;
          font-size: 12px;
          font-weight: 500;
          color: white;
          margin-bottom: 8px;
        }

        .template-detail-title h2 {
          margin: 0 0 4px 0;
          font-size: 20px;
        }

        .template-description {
          color: var(--text-secondary);
          margin: 0;
        }

        .template-actions {
          display: flex;
          gap: 8px;
        }

        .template-detail-body {
          padding: 20px;
        }

        .detail-section {
          margin-bottom: 24px;
        }

        .detail-section:last-child {
          margin-bottom: 0;
        }

        .detail-section h4 {
          font-size: 14px;
          font-weight: 600;
          color: var(--text-secondary);
          margin: 0 0 12px 0;
          padding-bottom: 8px;
          border-bottom: 1px solid var(--border-color);
        }

        .config-grid, .meta-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
          gap: 16px;
        }

        .config-item, .meta-item {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }

        .config-item label, .meta-item label {
          font-size: 12px;
          color: var(--text-tertiary);
        }

        .config-value {
          font-weight: 500;
          color: var(--text-primary);
        }

        .execution-list {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .execution-item {
          display: flex;
          justify-content: space-between;
          padding: 10px 12px;
          background: var(--bg-secondary);
          border-radius: 6px;
          font-size: 13px;
        }

        .execution-time {
          color: var(--text-secondary);
        }

        .execution-stats {
          color: var(--text-primary);
        }

        .recent-executions-section {
          margin-top: 24px;
          padding: 20px;
        }

        .recent-executions-section h3 {
          display: flex;
          align-items: center;
          gap: 8px;
          margin: 0 0 16px 0;
          font-size: 16px;
        }

        .recent-executions-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
          gap: 12px;
        }

        .recent-execution-card {
          padding: 12px 16px;
          background: var(--bg-secondary);
          border-radius: 8px;
        }

        .execution-header {
          display: flex;
          justify-content: space-between;
          margin-bottom: 8px;
        }

        .execution-name {
          font-weight: 500;
        }

        .execution-body {
          display: flex;
          gap: 16px;
          font-size: 13px;
          color: var(--text-secondary);
        }

        .modal-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 16px 20px;
          border-bottom: 1px solid var(--border-color);
        }

        .modal-header h2 {
          margin: 0;
          font-size: 18px;
        }

        .modal-body {
          padding: 20px;
          max-height: 60vh;
          overflow-y: auto;
        }

        .modal-footer {
          display: flex;
          justify-content: flex-end;
          gap: 12px;
          padding: 16px 20px;
          border-top: 1px solid var(--border-color);
        }

        .btn-icon {
          background: none;
          border: none;
          padding: 4px;
          cursor: pointer;
          color: var(--text-secondary);
          border-radius: 4px;
        }

        .btn-icon:hover {
          background: var(--bg-secondary);
        }

        .form-group textarea {
          width: 100%;
          padding: 10px 12px;
          border: 1px solid var(--border-color);
          border-radius: 8px;
          font-family: inherit;
          font-size: 14px;
          resize: vertical;
        }

        /* 분석 유형 탭 */
        .analysis-tabs {
          display: flex;
          gap: 8px;
          margin-top: 24px;
          padding: 6px;
          background: var(--bg-secondary);
          border-radius: 12px;
          width: fit-content;
        }

        .tab-btn {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 12px 20px;
          background: transparent;
          border: none;
          border-radius: 8px;
          cursor: pointer;
          font-size: 14px;
          font-weight: 500;
          color: var(--text-secondary);
          transition: all 0.2s ease;
        }

        .tab-btn:hover {
          background: var(--bg-card);
          color: var(--text-primary);
        }

        .tab-btn.active {
          background: var(--bg-card);
          color: var(--text-primary);
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
        }

        .tab-btn.active svg {
          color: var(--primary);
        }

        .tab-count {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-width: 24px;
          height: 24px;
          padding: 0 8px;
          background: var(--bg-secondary);
          border-radius: 12px;
          font-size: 12px;
          font-weight: 600;
        }

        .tab-btn.active .tab-count {
          background: var(--primary-bg);
          color: var(--primary);
        }

        /* 데이터 활용 현황 대시보드 */
        .usage-dashboard {
          background: var(--bg-card);
          border: 1px solid var(--border-color);
          border-radius: 16px;
          margin-top: 24px;
          overflow: hidden;
        }

        .usage-dashboard-header {
          padding: 16px 20px;
          background: linear-gradient(135deg, rgba(99, 102, 241, 0.08) 0%, rgba(139, 92, 246, 0.08) 100%);
          border-bottom: 1px solid var(--border-color);
        }

        .usage-dashboard-header h3 {
          display: flex;
          align-items: center;
          gap: 8px;
          margin: 0;
          font-size: 15px;
          font-weight: 600;
          color: var(--text-primary);
        }

        .usage-dashboard-header h3 svg {
          color: #8b5cf6;
        }

        .usage-stats-grid {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 1px;
          background: var(--border-color);
        }

        .usage-stat-card {
          background: var(--bg-card);
          padding: 20px;
          display: flex;
          flex-direction: column;
          gap: 12px;
          position: relative;
        }

        .usage-stat-card .stat-icon {
          width: 48px;
          height: 48px;
          border-radius: 12px;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .usage-stat-card.field-usage .stat-icon {
          background: linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%);
          color: white;
        }

        .usage-stat-card.derived-features .stat-icon {
          background: linear-gradient(135deg, #8b5cf6 0%, #6d28d9 100%);
          color: white;
        }

        .usage-stat-card.report-usage .stat-icon {
          background: linear-gradient(135deg, #10b981 0%, #059669 100%);
          color: white;
        }

        .usage-stat-card.flow-summary .stat-icon {
          background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%);
          color: white;
        }

        .stat-content {
          flex: 1;
        }

        .stat-value {
          display: flex;
          align-items: baseline;
          gap: 4px;
        }

        .stat-number {
          font-size: 32px;
          font-weight: 700;
          color: var(--text-primary);
          line-height: 1;
        }

        .stat-unit {
          font-size: 16px;
          font-weight: 500;
          color: var(--text-secondary);
        }

        .stat-label {
          font-size: 14px;
          font-weight: 600;
          color: var(--text-secondary);
          margin-top: 4px;
        }

        .stat-detail {
          font-size: 12px;
          color: var(--text-tertiary);
          margin-top: 4px;
        }

        .stat-progress {
          height: 6px;
          background: var(--bg-secondary);
          border-radius: 3px;
          overflow: hidden;
          margin-top: 8px;
        }

        .stat-progress .progress-bar {
          height: 100%;
          background: linear-gradient(90deg, #3b82f6 0%, #8b5cf6 100%);
          border-radius: 3px;
          transition: width 0.5s ease;
        }

        .stat-badge {
          margin-top: auto;
        }

        .badge-execution {
          display: inline-flex;
          align-items: center;
          padding: 4px 10px;
          background: rgba(139, 92, 246, 0.1);
          color: #8b5cf6;
          border-radius: 12px;
          font-size: 12px;
          font-weight: 500;
        }

        .stat-link {
          margin-top: auto;
        }

        .link-text {
          font-size: 13px;
          color: #10b981;
          font-weight: 500;
          cursor: pointer;
        }

        .link-text:hover {
          text-decoration: underline;
        }

        .link-muted {
          font-size: 12px;
          color: var(--text-tertiary);
        }

        .data-flow {
          display: flex;
          align-items: center;
          gap: 8px;
          margin-top: 12px;
        }

        .flow-item {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 4px;
          padding: 10px 16px;
          background: var(--bg-secondary);
          border-radius: 10px;
          min-width: 70px;
        }

        .flow-value {
          font-size: 20px;
          font-weight: 700;
          color: var(--text-primary);
        }

        .flow-label {
          font-size: 11px;
          color: var(--text-tertiary);
        }

        .flow-arrow {
          color: var(--text-tertiary);
          flex-shrink: 0;
        }

        .form-row {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 16px;
        }

        @media (max-width: 1200px) {
          .usage-stats-grid {
            grid-template-columns: repeat(2, 1fr);
          }
        }

        @media (max-width: 768px) {
          .usage-stats-grid {
            grid-template-columns: 1fr;
          }

          .data-flow {
            flex-wrap: wrap;
            justify-content: center;
          }

          .form-row {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </div>
  );
}
