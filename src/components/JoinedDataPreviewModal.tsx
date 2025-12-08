import { useState, useEffect } from 'react';
import { X, Link2, Database, Loader2, ArrowRight, Table, AlertCircle } from 'lucide-react';
import type { DataSourceConfig, AnalysisField } from '../types';
import { getJoinedData } from '../services/dataSourceService';
import type { JoinedDataResult, FieldValue } from '../services/dataSourceService';
import './JoinedDataPreviewModal.css';

interface JoinedDataPreviewModalProps {
  source: DataSourceConfig;
  fkField: AnalysisField;
  onClose: () => void;
}

export default function JoinedDataPreviewModal({ source, fkField, onClose }: JoinedDataPreviewModalProps) {
  const [loading, setLoading] = useState(true);
  const [joinedData, setJoinedData] = useState<JoinedDataResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const loadJoinedData = async () => {
      setLoading(true);
      setError(null);
      try {
        const result = await getJoinedData(source.id, fkField.key, { limit: 50 });
        setJoinedData(result);
        if (!result) {
          setError('조인 데이터를 찾을 수 없습니다. 데이터 수집이 필요할 수 있습니다.');
        }
      } catch (err) {
        console.error('조인 데이터 로드 오류:', err);
        setError('데이터 로드 중 오류가 발생했습니다.');
      } finally {
        setLoading(false);
      }
    };

    loadJoinedData();
  }, [source.id, fkField.key]);

  // 필드 목록 추출
  const getFieldNames = (fields: Record<string, FieldValue>): string[] => {
    return Object.keys(fields);
  };

  // 첫 번째 행에서 필드 목록 추출
  const sourceFieldNames = joinedData?.rows[0] ? getFieldNames(joinedData.rows[0].sourceFields) : [];
  const targetFieldNames = joinedData?.rows[0] ? getFieldNames(joinedData.rows[0].targetFields) : [];

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal joined-data-modal" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="joined-data-header">
          <div className="header-title">
            <Link2 size={20} />
            <h2>외래키 통합 데이터 미리보기</h2>
          </div>
          <button className="btn-icon" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        {/* Relationship Info */}
        <div className="relationship-info">
          <div className="relation-source">
            <Database size={16} />
            <span className="source-name">{source.name}</span>
            <span className="field-badge">{fkField.key}</span>
          </div>
          <ArrowRight size={20} className="relation-arrow" />
          <div className="relation-target">
            <Database size={16} />
            <span className="source-name">{fkField.foreignKey?.targetSourceName || '타겟 소스'}</span>
            <span className="field-badge pk">{fkField.foreignKey?.targetField}</span>
          </div>
        </div>

        {/* Content */}
        <div className="joined-data-content">
          {loading ? (
            <div className="loading-state">
              <Loader2 size={32} className="spinning" />
              <p>조인 데이터를 로드하는 중...</p>
            </div>
          ) : error ? (
            <div className="error-state">
              <AlertCircle size={48} strokeWidth={1} />
              <p>{error}</p>
            </div>
          ) : joinedData && joinedData.rows.length > 0 ? (
            <>
              {/* Stats */}
              <div className="join-stats">
                <div className="stat-item">
                  <span className="stat-label">조인된 레코드</span>
                  <span className="stat-value">{joinedData.totalCount}건</span>
                </div>
                <div className="stat-item">
                  <span className="stat-label">소스 필드</span>
                  <span className="stat-value">{sourceFieldNames.length}개</span>
                </div>
                <div className="stat-item">
                  <span className="stat-label">타겟 필드</span>
                  <span className="stat-value">{targetFieldNames.length}개</span>
                </div>
              </div>

              {/* Table */}
              <div className="joined-table-container">
                <table className="joined-data-table">
                  <thead>
                    <tr>
                      <th className="timestamp-col">시간</th>
                      <th className="source-header" colSpan={sourceFieldNames.length + 1}>
                        <div className="header-with-badge">
                          <span>{joinedData.sourceInfo.name}</span>
                          <span className="table-badge source">소스</span>
                        </div>
                      </th>
                      <th className="target-header" colSpan={targetFieldNames.length}>
                        <div className="header-with-badge">
                          <span>{joinedData.targetInfo.name}</span>
                          <span className="table-badge target">FK 참조</span>
                        </div>
                      </th>
                    </tr>
                    <tr className="field-names-row">
                      <th></th>
                      <th className="pk-field">
                        <span className="pk-badge">PK</span>
                        {joinedData.sourceInfo.pkField}
                      </th>
                      {sourceFieldNames.map(field => (
                        <th key={`src-${field}`} className="source-field">
                          {field === fkField.key && <span className="fk-badge">FK</span>}
                          {field}
                        </th>
                      ))}
                      {targetFieldNames.map(field => (
                        <th key={`tgt-${field}`} className="target-field">
                          {field === joinedData.targetInfo.pkField && <span className="pk-badge">PK</span>}
                          {field}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {joinedData.rows.map((row, idx) => (
                      <tr key={idx}>
                        <td className="timestamp-col">
                          {new Date(row.timestamp).toLocaleString('ko-KR', {
                            month: '2-digit',
                            day: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td className="pk-field">{row.sourceEntityId}</td>
                        {sourceFieldNames.map(field => (
                          <td key={`src-${field}`} className="source-cell">
                            <span className="cell-value" title={row.sourceFields[field]?.text || '-'}>
                              {row.sourceFields[field]?.text || '-'}
                            </span>
                          </td>
                        ))}
                        {targetFieldNames.map(field => (
                          <td key={`tgt-${field}`} className="target-cell">
                            <span className="cell-value" title={row.targetFields[field]?.text || '-'}>
                              {row.targetFields[field]?.text || '-'}
                            </span>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Description */}
              <div className="join-description">
                <Table size={16} />
                <p>
                  <strong>{joinedData.sourceInfo.name}</strong>의 <code>{fkField.key}</code> 필드 값과
                  <strong> {joinedData.targetInfo.name}</strong>의 <code>{joinedData.targetInfo.pkField}</code> 값을
                  매칭하여 통합된 데이터를 표시합니다.
                </p>
              </div>
            </>
          ) : (
            <div className="empty-state">
              <Database size={48} strokeWidth={1} />
              <p>조인 가능한 데이터가 없습니다.</p>
              <span className="hint">먼저 두 데이터 소스에서 데이터 수집을 실행해주세요.</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="joined-data-footer">
          <button className="btn btn-secondary" onClick={onClose}>
            닫기
          </button>
        </div>
      </div>
    </div>
  );
}
