import { useState, useMemo, useEffect } from 'react';
import { Database, X, Download, FileJson, Table, Filter, Loader2 } from 'lucide-react';
import type { DataSourceConfig } from '../types';
import { getRawApiResponse, getEntityTimeSeriesData } from '../services/dataSourceService';
import type { EntityTimeSeriesRow } from '../services/dataSourceService';
import './RawDataViewer.css';

interface RawDataViewerProps {
  source: DataSourceConfig | null;
  onClose: () => void;
}

export default function RawDataViewer({ source, onClose }: RawDataViewerProps) {
  const [activeTab, setActiveTab] = useState<'raw' | 'converted'>('raw');
  const [selectedRow, setSelectedRow] = useState<EntityTimeSeriesRow | null>(null);
  const [rawData, setRawData] = useState<{ timestamp: string; data: unknown } | null>(null);
  const [loadingRaw, setLoadingRaw] = useState(false);
  const [entityTimeSeriesData, setEntityTimeSeriesData] = useState<EntityTimeSeriesRow[]>([]);
  const [loadingTimeSeries, setLoadingTimeSeries] = useState(false);

  // DB에서 원본 응답 데이터 로드
  useEffect(() => {
    if (!source?.id) return;

    const loadRawData = async () => {
      setLoadingRaw(true);
      try {
        const response = await getRawApiResponse(source.id);
        if (response) {
          setRawData({
            timestamp: response.fetchedAt,
            data: response.responseBody
          });
        }
      } catch (error) {
        console.error('원본 응답 로드 오류:', error);
      } finally {
        setLoadingRaw(false);
      }
    };

    loadRawData();
  }, [source?.id]);

  // DB에서 시계열 데이터 로드 (최근 50개)
  useEffect(() => {
    if (!source?.id) return;

    const loadTimeSeriesData = async () => {
      setLoadingTimeSeries(true);
      try {
        const entityData = await getEntityTimeSeriesData(source.id, { limit: 50 });
        setEntityTimeSeriesData(entityData);
      } catch (error) {
        console.error('시계열 데이터 로드 오류:', error);
      } finally {
        setLoadingTimeSeries(false);
      }
    };

    loadTimeSeriesData();
  }, [source?.id]);

  // 모든 필드명 추출
  const allFieldNames = useMemo(() => {
    const fields = new Set<string>();
    entityTimeSeriesData.forEach(row => {
      Object.keys(row.fields).forEach(fieldName => fields.add(fieldName));
    });
    return Array.from(fields).sort();
  }, [entityTimeSeriesData]);

  // 총 필드 수 계산
  const totalFieldCount = useMemo(() => {
    return entityTimeSeriesData.reduce((sum, row) => sum + Object.keys(row.fields).length, 0);
  }, [entityTimeSeriesData]);

  if (!source) return null;

  const exportToJson = (data: unknown, filename: string) => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportToCsv = () => {
    if (entityTimeSeriesData.length === 0) return;
    
    // 모든 필드명 수집
    const fieldNames = Array.from(new Set(
      entityTimeSeriesData.flatMap(row => Object.keys(row.fields))
    )).sort();
    
    const headers = ['timestamp', 'entity_id', ...fieldNames.flatMap(f => [`${f}_value`, `${f}_text`])].join(',') + '\n';
    const rows = entityTimeSeriesData.map(row => {
      const fieldValues = fieldNames.flatMap(f => {
        const field = row.fields[f];
        return field ? [field.value, `"${field.text || ''}"`] : ['', ''];
      });
      return [row.timestamp, row.entityId, ...fieldValues].join(',');
    }).join('\n');
    
    const blob = new Blob([headers + rows], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${source.name}_converted.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal data-viewer-modal" onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="data-viewer-header">
          <h2 className="data-viewer-title">
            <Database size={20} className="text-primary" />
            {source.name} - 데이터 뷰어
          </h2>
          <button className="btn-icon" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        {/* Content Area */}
        <div className="data-viewer-content">
          {/* Controls & Tabs */}
          <div className="viewer-controls">
            <div className="viewer-tabs">
              <button
                className={`viewer-tab ${activeTab === 'raw' ? 'active' : ''}`}
                onClick={() => setActiveTab('raw')}
              >
                <FileJson size={16} />
                원본 API 응답 (표본 {rawData ? 1 : 0}개)
              </button>
              <button
                className={`viewer-tab ${activeTab === 'converted' ? 'active' : ''}`}
                onClick={() => setActiveTab('converted')}
              >
                <Table size={16} />
                변환된 시계열 ({entityTimeSeriesData.length}행, {totalFieldCount}필드)
              </button>
            </div>

            <div className="viewer-actions">
              {activeTab === 'raw' ? (
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => exportToJson(rawData?.data, `${source.name}_raw.json`)}
                  disabled={!rawData}
                >
                  <Download size={14} /> JSON 내보내기
                </button>
              ) : (
                <>
                  <button className="btn btn-secondary btn-sm" onClick={exportToCsv} disabled={entityTimeSeriesData.length === 0}>
                    <Download size={14} /> CSV
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => exportToJson(entityTimeSeriesData, `${source.name}_converted.json`)}
                    disabled={entityTimeSeriesData.length === 0}
                  >
                    <Download size={14} /> JSON
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Scrollable Data Area */}
          <div className="viewer-scroll-area">
            {activeTab === 'raw' && (
              <>
                {loadingRaw ? (
                  <div className="empty-state">
                    <Loader2 size={24} className="spinning" />
                    <p>원본 데이터 로딩 중...</p>
                  </div>
                ) : rawData ? (
                  <div className="raw-data-list">
                    <div className="raw-json-entry">
                      <div className="entry-header">
                        <span className="entry-num">표본 데이터</span>
                        <span className="entry-time">
                          수집 시간: {new Date(rawData.timestamp).toLocaleString('ko-KR', {
                            year: 'numeric',
                            month: 'numeric',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit'
                          })}
                        </span>
                      </div>
                      <pre className="json-content">{JSON.stringify(rawData.data, null, 2)}</pre>
                    </div>
                  </div>
                ) : (
                  <div className="empty-state">
                    <p>아직 수집된 원본 데이터가 없습니다.</p>
                    <p style={{ fontSize: '14px', color: '#6b7280', marginTop: '8px' }}>
                      데이터 수집을 실행하면 첫 번째 응답이 표본으로 저장됩니다.
                    </p>
                  </div>
                )}
              </>
            )}

            {activeTab === 'converted' && (
              <>
                {loadingTimeSeries ? (
                  <div className="empty-state">
                    <Loader2 size={24} className="spinning" />
                    <p>시계열 데이터 로딩 중...</p>
                  </div>
                ) : entityTimeSeriesData.length > 0 ? (
                  (() => {
                    // 내림차순 정렬 (최신 데이터 먼저)
                    const sortedData = [...entityTimeSeriesData]
                      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
                      .slice(0, 50);
                    return (
                      <>
                        <div className="data-summary-bar">
                          <div className="summary-stat field-filter">
                            <Filter size={16} />
                            <span className="field-list-label">수집 필드</span>
                            <span className="field-list-tags">
                              {allFieldNames.map(field => (
                                <span key={field} className="field-tag">{field}</span>
                              ))}
                            </span>
                          </div>
                          <div className="summary-stat">
                            <span className="stat-label">전체 행</span>
                            <span className="stat-val">{entityTimeSeriesData.length}</span>
                          </div>
                          <div className="summary-stat">
                            <span className="stat-label">표시 중</span>
                            <span className="stat-val">{sortedData.length}</span>
                          </div>
                          <div className="summary-stat">
                            <span className="stat-label">최신 수집</span>
                            <span className="stat-val">
                              {sortedData[0] ? new Date(sortedData[0].timestamp).toLocaleString('ko-KR', {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit'
                              }) : '-'}
                            </span>
                          </div>
                        </div>

                        <div className={`data-detail-layout ${selectedRow ? '' : 'no-detail'}`}>
                          <div className="data-table-wrapper">
                            <div className="table-container">
                              <table className="viewer-table">
                                <thead>
                                  <tr>
                                    <th>#</th>
                                    <th>타임스탬프</th>
                                    <th>엔티티 ID</th>
                                    <th>필드 수</th>
                                    <th>필드 목록</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {sortedData.map((item, idx) => {
                                    const fieldNames = Object.keys(item.fields);
                                    return (
                                      <tr
                                        key={`${item.entityId}-${item.timestamp}`}
                                        className={selectedRow === item ? 'selected' : ''}
                                        onClick={() => setSelectedRow(selectedRow === item ? null : item)}
                                      >
                                        <td style={{ color: '#94a3b8', fontWeight: 500 }}>{idx + 1}</td>
                                        <td style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '12px' }}>
                                          {new Date(item.timestamp).toLocaleString('ko-KR', {
                                            month: '2-digit',
                                            day: '2-digit',
                                            hour: '2-digit',
                                            minute: '2-digit',
                                            second: '2-digit'
                                          })}
                                        </td>
                                        <td className="entity-id-cell" title={item.entityId || '-'}>
                                          {item.entityId ? (item.entityId.length > 16 ? `${item.entityId.slice(0, 16)}...` : item.entityId) : '-'}
                                        </td>
                                        <td style={{ textAlign: 'center' }}>
                                          <span className="field-count-cell">{fieldNames.length}</span>
                                        </td>
                                        <td className="field-names-cell">
                                          {fieldNames.slice(0, 4).map((name, i) => (
                                            <span key={name} style={{ 
                                              display: 'inline-block',
                                              padding: '2px 6px',
                                              background: '#f1f5f9',
                                              borderRadius: '4px',
                                              marginRight: '4px',
                                              fontSize: '11px',
                                              color: '#475569'
                                            }}>
                                              {name}
                                            </span>
                                          ))}
                                          {fieldNames.length > 4 && (
                                            <span style={{ 
                                              color: '#94a3b8', 
                                              fontSize: '11px',
                                              fontWeight: 600
                                            }}>
                                              +{fieldNames.length - 4}
                                            </span>
                                          )}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          </div>

                          <div className="detail-panel">
                            {selectedRow ? (
                              <>
                                <div className="detail-panel-header">
                                  <h4>데이터 상세 ({Object.keys(selectedRow.fields).length}개 필드)</h4>
                                  <button className="detail-panel-close" onClick={() => setSelectedRow(null)}>
                                    <X size={18} />
                                  </button>
                                </div>

                                <div className="detail-section">
                                  <div className="detail-section-title">메타데이터</div>
                                  <div className="detail-item">
                                    <div className="detail-label">엔티티 ID (프라이머리 키)</div>
                                    <div className="detail-value" style={{ fontFamily: 'monospace', fontSize: '12px' }}>
                                      {selectedRow.entityId || '-'}
                                    </div>
                                  </div>
                                  <div className="detail-item">
                                    <div className="detail-label">타임스탬프</div>
                                    <div className="detail-value">
                                      {new Date(selectedRow.timestamp).toLocaleString('ko-KR', {
                                        year: 'numeric',
                                        month: '2-digit',
                                        day: '2-digit',
                                        hour: '2-digit',
                                        minute: '2-digit',
                                        second: '2-digit'
                                      })}
                                    </div>
                                  </div>
                                </div>

                                <div className="detail-section">
                                  <div className="detail-section-title">필드 값</div>
                                  <div className="fields-grid">
                                    {Object.entries(selectedRow.fields).map(([fieldName, fieldValue]) => (
                                      <div key={fieldName} className="field-card">
                                        <div className="field-card-header">
                                          <span className="field-card-name">{fieldName}</span>
                                          <span className="field-card-type">{fieldValue.type || 'unknown'}</span>
                                        </div>
                                        <div className="field-card-body">
                                          <div className="field-card-row">
                                            <span className="field-card-label">원본값</span>
                                            <span className="field-card-value">{fieldValue.text ?? '-'}</span>
                                          </div>
                                          <div className="field-card-row">
                                            <span className="field-card-label">변환값</span>
                                            <span className="field-card-value highlight">{fieldValue.value}</span>
                                          </div>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </div>

                                <div className="detail-section">
                                  <div className="detail-section-title">DB 저장 구조 (entity_time_series - JSONB)</div>
                                  <div className="detail-code">
                                    {JSON.stringify({
                                      source_id: source.id,
                                      entity_id: selectedRow.entityId,
                                      timestamp: selectedRow.timestamp,
                                      fields: selectedRow.fields
                                    }, null, 2)}
                                  </div>
                                </div>
                              </>
                            ) : (
                              <div className="empty-detail">
                                <div className="empty-detail-icon">📊</div>
                                <p>왼쪽 테이블에서 행을 선택하면<br/>모든 필드 정보가 여기에 표시됩니다.</p>
                              </div>
                            )}
                          </div>
                        </div>
                      </>
                    );
                  })()
                ) : (
                  <div className="empty-state">
                    <p>아직 변환된 데이터가 없습니다.</p>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

