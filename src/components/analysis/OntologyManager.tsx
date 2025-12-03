import { useState, useCallback, useMemo, useEffect } from 'react';
import {
  FileSpreadsheet, Link2, AlertCircle, Check, X,
  ChevronRight, Database, ArrowRight, Eye,
  Loader2, RefreshCw
} from 'lucide-react';
import { useAuth } from '../../App';
import { getDataSources, getFieldConfigurations } from '../../services/dataSourceService';

// 타입 정의
interface DataSource {
  id: string;
  name: string;
  fileName: string;
  columns: DataColumn[];
  rows: Record<string, unknown>[];
  idField?: string;        // 이 데이터소스의 PK 필드
  level: number;           // 계층 레벨 (0이 최하위)
  status?: string;
}

interface DataColumn {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'date' | 'unknown';
  samples: string[];
  isId: boolean;           // PK 여부
  isForeignKey: boolean;   // FK 여부
  linkedTo?: string;       // 연결된 데이터소스 ID
  mappingType?: string;    // 데이터 용도
  foreignKeyTarget?: {
    sourceId: string;
    sourceName: string;
    field: string;
  };
}

interface EntityMapping {
  id: string;
  sourceId: string;        // 하위 데이터소스
  targetId: string;        // 상위 데이터소스
  sourceField: string;     // 하위의 FK 필드
  targetField: string;     // 상위의 PK 필드
  isAuto?: boolean;        // FK 설정에서 자동 생성됨
}

export default function OntologyManager() {
  const { user, showLoginModal } = useAuth();

  // 데이터 상태
  const [loading, setLoading] = useState(true);
  const [dataSources, setDataSources] = useState<DataSource[]>([]);
  const [mappings, setMappings] = useState<EntityMapping[]>([]);

  // 매핑 모달 상태
  const [showMappingModal, setShowMappingModal] = useState(false);
  const [mappingSource, setMappingSource] = useState<DataSource | null>(null);
  const [mappingTarget, setMappingTarget] = useState<DataSource | null>(null);
  const [selectedSourceField, setSelectedSourceField] = useState('');
  const [selectedTargetField, setSelectedTargetField] = useState('');

  // 미리보기 모달
  const [previewSource, setPreviewSource] = useState<DataSource | null>(null);

  // 실제 데이터 로드
  const loadData = useCallback(async () => {
    if (!user?.id) return;

    setLoading(true);
    try {
      // 1. 데이터 소스 목록 가져오기
      const sources = await getDataSources(user.id);
      const connectedSources = sources.filter(s => s.status === 'connected');

      // 2. 각 소스의 필드 설정 가져오기
      const loadedSources: DataSource[] = [];
      const autoMappings: EntityMapping[] = [];

      for (let i = 0; i < connectedSources.length; i++) {
        const source = connectedSources[i];
        const fields = await getFieldConfigurations(source.id);

        // 필드를 DataColumn 형식으로 변환
        const columns: DataColumn[] = fields.map(f => ({
          name: f.key,
          type: (f.type as DataColumn['type']) || 'unknown',
          samples: f.sampleValue ? [String(f.sampleValue)] : [],
          isId: f.isPrimaryKey || false,
          isForeignKey: !!f.foreignKey,
          linkedTo: f.foreignKey?.targetSourceId,
          mappingType: f.mappingType,
          foreignKeyTarget: f.foreignKey ? {
            sourceId: f.foreignKey.targetSourceId,
            sourceName: f.foreignKey.targetSourceName || '',
            field: f.foreignKey.targetField
          } : undefined
        }));

        // PK 필드 찾기
        const pkField = columns.find(c => c.isId);

        // 선택된 필드만 표시용 rows 생성 (샘플 데이터)
        const selectedFields = fields.filter(f => f.selected);
        const sampleRow: Record<string, unknown> = {};
        selectedFields.forEach(f => {
          sampleRow[f.key] = f.sampleValue;
        });

        loadedSources.push({
          id: source.id,
          name: source.name,
          fileName: `${source.method || 'API'} - ${source.url.substring(0, 30)}...`,
          columns,
          rows: sampleRow ? [sampleRow] : [],
          idField: pkField?.name,
          level: i,
          status: source.status
        });

        // FK 기반 자동 매핑 생성
        columns.forEach(col => {
          if (col.isForeignKey && col.foreignKeyTarget) {
            const existingMapping = autoMappings.find(
              m => m.sourceId === source.id &&
                   m.targetId === col.foreignKeyTarget!.sourceId &&
                   m.sourceField === col.name
            );

            if (!existingMapping) {
              autoMappings.push({
                id: `auto_${source.id}_${col.name}`,
                sourceId: source.id,
                targetId: col.foreignKeyTarget.sourceId,
                sourceField: col.name,
                targetField: col.foreignKeyTarget.field,
                isAuto: true
              });
            }
          }
        });
      }

      setDataSources(loadedSources);
      setMappings(autoMappings);
    } catch (error) {
      console.error('온톨로지 데이터 로드 오류:', error);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  // 초기 로드
  useEffect(() => {
    loadData();
  }, [loadData]);

  // 레벨순 정렬된 데이터소스
  const sortedSources = useMemo(() => {
    return [...dataSources].sort((a, b) => a.level - b.level);
  }, [dataSources]);

  // ID 필드 설정 (로컬만 - DB 반영 없음)
  const setIdField = (sourceId: string, fieldName: string) => {
    setDataSources(prev => prev.map(ds => {
      if (ds.id === sourceId) {
        return {
          ...ds,
          idField: fieldName,
          columns: ds.columns.map(col => ({
            ...col,
            isId: col.name === fieldName,
          }))
        };
      }
      return ds;
    }));
  };

  // 매핑 시작
  const startMapping = (source: DataSource, target: DataSource) => {
    setMappingSource(source);
    setMappingTarget(target);
    setSelectedSourceField('');
    setSelectedTargetField('');
    setShowMappingModal(true);
  };

  // 매핑 저장
  const saveMapping = () => {
    if (!mappingSource || !mappingTarget || !selectedSourceField || !selectedTargetField) return;

    const newMapping: EntityMapping = {
      id: `m_${Date.now()}`,
      sourceId: mappingSource.id,
      targetId: mappingTarget.id,
      sourceField: selectedSourceField,
      targetField: selectedTargetField,
    };

    setMappings(prev => [...prev, newMapping]);
    setShowMappingModal(false);
  };

  // 매핑 삭제
  const deleteMapping = (mappingId: string) => {
    setMappings(prev => prev.filter(m => m.id !== mappingId));
  };

  // 특정 소스에 연결된 매핑 찾기
  const getMappingsForSource = (sourceId: string) => {
    return mappings.filter(m => m.sourceId === sourceId || m.targetId === sourceId);
  };

  // 연결된 상위 데이터소스 찾기
  const getParentSource = (sourceId: string): DataSource | undefined => {
    const mapping = mappings.find(m => m.sourceId === sourceId);
    if (mapping) {
      return dataSources.find(ds => ds.id === mapping.targetId);
    }
    return undefined;
  };

  // 필드 타입 색상
  const getFieldTypeColor = (type: string) => {
    switch (type) {
      case 'number': return '#3b82f6';
      case 'string': return '#10b981';
      case 'boolean': return '#f59e0b';
      case 'object': return '#8b5cf6';
      case 'array': return '#ec4899';
      case 'date': return '#06b6d4';
      default: return '#6b7280';
    }
  };

  // 매핑 타입 라벨
  const getMappingTypeLabel = (type?: string) => {
    switch (type) {
      case 'timeseries': return '시계열';
      case 'status': return '상태';
      case 'event': return '이벤트';
      case 'label': return '라벨';
      case 'text_to_number': return '변환';
      default: return null;
    }
  };

  // 로그인 필요 체크
  if (!user) {
    return (
      <div className="empty-state">
        <AlertCircle size={48} />
        <h3>로그인이 필요합니다</h3>
        <p>온톨로지 관리 기능을 사용하려면 로그인해주세요</p>
        <button className="btn btn-primary" onClick={showLoginModal}>
          로그인
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="empty-state">
        <Loader2 size={48} className="spinning" />
        <h3>데이터 로딩 중...</h3>
      </div>
    );
  }

  return (
    <div className="ontology-manager-v2">
      {/* 상단: 데이터소스 헤더 */}
      <section className="card upload-section-compact">
        <div className="upload-header">
          <h3><Database size={18} /> 데이터 소스</h3>
          <div className="header-actions">
            <span className="source-count-badge">{dataSources.length}개 연결됨</span>
            <button className="btn btn-secondary btn-sm" onClick={loadData}>
              <RefreshCw size={14} /> 새로고침
            </button>
          </div>
        </div>
        <p className="section-desc">
          API 연결 페이지에서 설정한 데이터 소스와 필드 구조입니다.
          PK/FK 설정은 API 연결 페이지의 필드 설정에서 변경할 수 있습니다.
        </p>
      </section>

      {/* 데이터소스 카드 레이아웃 - 레벨별 표시 */}
      <div className="sources-flow">
        {sortedSources.map((source, idx) => {
          const parentSource = getParentSource(source.id);
          const sourceMappings = getMappingsForSource(source.id);
          const selectedColumns = source.columns.filter(c => c.samples.length > 0 || c.isId || c.isForeignKey);

          return (
            <div key={source.id} className="source-flow-item">
              {/* 연결 화살표 */}
              {idx > 0 && (
                <div className="flow-connector">
                  <ArrowRight size={20} />
                </div>
              )}

              {/* 데이터소스 카드 */}
              <div className={`source-card ${sourceMappings.length > 0 ? 'connected' : ''}`}>
                <div className="source-card-header">
                  <div className="source-info">
                    <FileSpreadsheet size={16} />
                    <span className="source-name">{source.name}</span>
                    <span className={`source-status-badge ${source.status}`}>
                      {source.status === 'connected' ? '연결됨' : source.status}
                    </span>
                  </div>
                  <div className="source-actions">
                    <button
                      className="btn-icon-sm"
                      onClick={() => setPreviewSource(source)}
                      title="필드 상세"
                    >
                      <Eye size={14} />
                    </button>
                  </div>
                </div>

                {/* ID 필드 선택 */}
                <div className="source-id-field">
                  <span className="field-label">ID 필드:</span>
                  <select
                    value={source.idField || ''}
                    onChange={e => setIdField(source.id, e.target.value)}
                  >
                    <option value="">선택...</option>
                    {source.columns.map(col => (
                      <option key={col.name} value={col.name}>{col.name}</option>
                    ))}
                  </select>
                </div>

                {/* 필드 목록 */}
                <div className="source-fields">
                  {selectedColumns.slice(0, 5).map(col => {
                    const typeLabel = getMappingTypeLabel(col.mappingType);
                    return (
                      <div
                        key={col.name}
                        className={`field-chip ${col.isId ? 'id' : ''} ${col.isForeignKey ? 'fk' : ''}`}
                      >
                        <span
                          className="field-type-dot"
                          style={{ background: getFieldTypeColor(col.type) }}
                          title={col.type}
                        />
                        <span className="field-name-text">{col.name}</span>
                        {col.isId && <span className="field-badge">PK</span>}
                        {col.isForeignKey && <span className="field-badge fk">FK</span>}
                        {typeLabel && <span className="field-badge mapping">{typeLabel}</span>}
                      </div>
                    );
                  })}
                  {selectedColumns.length > 5 && (
                    <div className="field-chip more">+{selectedColumns.length - 5}</div>
                  )}
                  {selectedColumns.length === 0 && (
                    <div className="no-fields">선택된 필드 없음</div>
                  )}
                </div>

                {/* 상위 연결 상태 */}
                {parentSource && (
                  <div className="mapping-info">
                    <Link2 size={12} />
                    <span>→ {parentSource.name}</span>
                  </div>
                )}
              </div>

              {/* 다음 소스와 연결 버튼 */}
              {idx < sortedSources.length - 1 && !mappings.find(m =>
                m.sourceId === source.id && m.targetId === sortedSources[idx + 1].id
              ) && (
                <button
                  className="btn-link-sources"
                  onClick={() => startMapping(source, sortedSources[idx + 1])}
                  title="연결하기"
                >
                  <Link2 size={16} />
                </button>
              )}
            </div>
          );
        })}

        {dataSources.length === 0 && (
          <div className="empty-sources">
            <Database size={32} />
            <p>연결된 데이터 소스가 없습니다</p>
            <p className="empty-hint">API 연결 페이지에서 데이터 소스를 먼저 연결해주세요</p>
          </div>
        )}
      </div>

      {/* 매핑 목록 */}
      {mappings.length > 0 && (
        <section className="card mappings-section">
          <h3><Link2 size={18} /> 데이터 연결 관계</h3>
          <div className="mappings-list">
            {mappings.map(mapping => {
              const source = dataSources.find(ds => ds.id === mapping.sourceId);
              const target = dataSources.find(ds => ds.id === mapping.targetId);
              if (!source || !target) return null;

              return (
                <div key={mapping.id} className="mapping-item">
                  <div className="mapping-source">
                    <span className="mapping-ds-name">{source.name}</span>
                    <span className="mapping-field">.{mapping.sourceField}</span>
                  </div>
                  <div className="mapping-arrow">
                    <ChevronRight size={16} />
                    <ChevronRight size={16} />
                  </div>
                  <div className="mapping-target">
                    <span className="mapping-ds-name">{target.name}</span>
                    <span className="mapping-field">.{mapping.targetField}</span>
                  </div>
                  {mapping.isAuto ? (
                    <span className="auto-badge">자동</span>
                  ) : (
                    <button
                      className="btn-icon-sm danger"
                      onClick={() => deleteMapping(mapping.id)}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 매핑 모달 */}
      {showMappingModal && mappingSource && mappingTarget && (
        <div className="modal-overlay" onClick={() => setShowMappingModal(false)}>
          <div className="modal mapping-modal" onClick={e => e.stopPropagation()}>
            <h2><Link2 size={20} /> 필드 연결</h2>
            <p className="modal-desc">
              <strong>{mappingSource.name}</strong>의 FK 필드를{' '}
              <strong>{mappingTarget.name}</strong>의 ID 필드와 연결합니다
            </p>

            <div className="mapping-field-select">
              <div className="field-select-group">
                <label>{mappingSource.name} (하위)</label>
                <select
                  value={selectedSourceField}
                  onChange={e => setSelectedSourceField(e.target.value)}
                >
                  <option value="">FK 필드 선택...</option>
                  {mappingSource.columns
                    .filter(c => c.isForeignKey || c.name.toLowerCase().includes('id'))
                    .map(col => (
                      <option key={col.name} value={col.name}>
                        {col.name} {col.samples[0] ? `(${col.samples[0]})` : ''}
                      </option>
                    ))}
                </select>
              </div>

              <div className="field-select-arrow">
                <ArrowRight size={24} />
              </div>

              <div className="field-select-group">
                <label>{mappingTarget.name} (상위)</label>
                <select
                  value={selectedTargetField}
                  onChange={e => setSelectedTargetField(e.target.value)}
                >
                  <option value="">PK 필드 선택...</option>
                  {mappingTarget.columns
                    .filter(c => c.isId || c.name.toLowerCase().includes('id'))
                    .map(col => (
                      <option key={col.name} value={col.name}>
                        {col.name} {col.samples[0] ? `(${col.samples[0]})` : ''}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setShowMappingModal(false)}>
                취소
              </button>
              <button
                className="btn btn-primary"
                onClick={saveMapping}
                disabled={!selectedSourceField || !selectedTargetField}
              >
                <Check size={16} /> 연결
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 데이터 미리보기 모달 */}
      {previewSource && (
        <div className="modal-overlay" onClick={() => setPreviewSource(null)}>
          <div className="modal modal-lg" onClick={e => e.stopPropagation()}>
            <h2><FileSpreadsheet size={20} /> {previewSource.name} 필드 구조</h2>
            <div className="preview-table-wrapper">
              <table className="preview-table">
                <thead>
                  <tr>
                    <th>필드명</th>
                    <th>타입</th>
                    <th>데이터 용도</th>
                    <th>키</th>
                    <th>샘플 값</th>
                  </tr>
                </thead>
                <tbody>
                  {previewSource.columns.map(col => (
                    <tr key={col.name}>
                      <td>
                        <span className="field-name-cell">{col.name}</span>
                      </td>
                      <td>
                        <span
                          className="type-pill"
                          style={{ background: `${getFieldTypeColor(col.type)}20`, color: getFieldTypeColor(col.type) }}
                        >
                          {col.type}
                        </span>
                      </td>
                      <td>
                        {getMappingTypeLabel(col.mappingType) || '-'}
                      </td>
                      <td>
                        {col.isId && <span className="key-badge pk">PK</span>}
                        {col.isForeignKey && (
                          <span className="key-badge fk" title={col.foreignKeyTarget ? `→ ${col.foreignKeyTarget.sourceName}.${col.foreignKeyTarget.field}` : ''}>
                            FK
                          </span>
                        )}
                        {!col.isId && !col.isForeignKey && '-'}
                      </td>
                      <td className="sample-cell">
                        {col.samples[0] || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setPreviewSource(null)}>
                닫기
              </button>
            </div>
          </div>
        </div>
      )}

      <style>{`
        .ontology-manager-v2 {
          display: flex;
          flex-direction: column;
          gap: 20px;
        }

        .upload-section-compact {
          padding: 16px 20px;
        }

        .upload-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 8px;
        }

        .upload-header h3 {
          display: flex;
          align-items: center;
          gap: 8px;
          margin: 0;
          font-size: 16px;
        }

        .header-actions {
          display: flex;
          align-items: center;
          gap: 12px;
        }

        .source-count-badge {
          font-size: 12px;
          color: var(--primary-color);
          background: var(--primary-color)15;
          padding: 4px 10px;
          border-radius: 12px;
          font-weight: 500;
        }

        .section-desc {
          font-size: 13px;
          color: var(--text-secondary);
          margin: 0;
        }

        .sources-flow {
          display: flex;
          gap: 16px;
          overflow-x: auto;
          padding: 20px;
          background: var(--bg-secondary);
          border: 1px solid var(--border-color);
          border-radius: 12px;
        }

        .source-flow-item {
          display: flex;
          align-items: center;
          gap: 12px;
        }

        .flow-connector {
          color: var(--text-tertiary);
        }

        .source-card {
          min-width: 280px;
          background: var(--bg-primary);
          border: 2px solid var(--border-color);
          border-radius: 12px;
          padding: 16px;
          transition: all 0.2s ease;
        }

        .source-card:hover {
          border-color: var(--primary-color)50;
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
        }

        .source-card.connected {
          border-color: var(--primary-color);
        }

        .source-card-header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          margin-bottom: 12px;
        }

        .source-info {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
        }

        .source-name {
          font-weight: 600;
          font-size: 15px;
        }

        .source-status-badge {
          font-size: 10px;
          padding: 2px 8px;
          border-radius: 10px;
          background: var(--bg-tertiary);
          font-weight: 500;
        }

        .source-status-badge.connected {
          background: #10b98120;
          color: #10b981;
        }

        .source-actions {
          display: flex;
          gap: 4px;
        }

        .btn-icon-sm {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 28px;
          height: 28px;
          border: none;
          background: var(--bg-tertiary);
          border-radius: 6px;
          cursor: pointer;
          color: var(--text-secondary);
          transition: all 0.15s ease;
        }

        .btn-icon-sm:hover {
          background: var(--bg-secondary);
          color: var(--primary-color);
        }

        .btn-icon-sm.danger:hover {
          background: #ef444420;
          color: #ef4444;
        }

        .source-id-field {
          display: flex;
          align-items: center;
          gap: 8px;
          margin-bottom: 12px;
          padding: 10px 12px;
          background: var(--bg-tertiary);
          border-radius: 8px;
        }

        .field-label {
          font-size: 12px;
          color: var(--text-tertiary);
          font-weight: 500;
        }

        .source-id-field select {
          flex: 1;
          padding: 4px 8px;
          border: 1px solid var(--border-color);
          border-radius: 4px;
          background: var(--bg-primary);
          font-size: 12px;
        }

        .source-fields {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }

        .field-chip {
          display: flex;
          align-items: center;
          gap: 5px;
          padding: 5px 10px;
          background: var(--bg-tertiary);
          border-radius: 6px;
          font-size: 12px;
          border: 1px solid transparent;
        }

        .field-chip.id {
          background: #3b82f615;
          border-color: #3b82f640;
        }

        .field-chip.fk {
          background: #f59e0b15;
          border-color: #f59e0b40;
        }

        .field-type-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          flex-shrink: 0;
        }

        .field-name-text {
          max-width: 100px;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .field-badge {
          font-size: 9px;
          padding: 2px 5px;
          border-radius: 4px;
          background: var(--primary-color);
          color: white;
          font-weight: 600;
        }

        .field-badge.fk {
          background: #f59e0b;
        }

        .field-badge.mapping {
          background: #8b5cf6;
        }

        .field-chip.more {
          background: var(--bg-secondary);
          color: var(--text-tertiary);
          font-weight: 500;
        }

        .no-fields {
          font-size: 12px;
          color: var(--text-tertiary);
          font-style: italic;
        }

        .mapping-info {
          display: flex;
          align-items: center;
          gap: 6px;
          margin-top: 12px;
          padding-top: 12px;
          border-top: 1px solid var(--border-color);
          font-size: 12px;
          color: var(--primary-color);
          font-weight: 500;
        }

        .btn-link-sources {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 36px;
          height: 36px;
          border: 2px dashed var(--border-color);
          background: transparent;
          border-radius: 8px;
          cursor: pointer;
          color: var(--text-tertiary);
          transition: all 0.15s ease;
        }

        .btn-link-sources:hover {
          border-color: var(--primary-color);
          color: var(--primary-color);
          background: var(--primary-color)10;
        }

        .empty-sources {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          padding: 40px;
          color: var(--text-tertiary);
          text-align: center;
          width: 100%;
        }

        .empty-sources p {
          margin: 8px 0 0;
        }

        .empty-hint {
          font-size: 12px;
          opacity: 0.7;
        }

        .mappings-section {
          padding: 16px 20px;
        }

        .mappings-section h3 {
          display: flex;
          align-items: center;
          gap: 8px;
          margin: 0 0 16px;
          font-size: 15px;
        }

        .mappings-list {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .mapping-item {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 12px 16px;
          background: var(--bg-tertiary);
          border-radius: 8px;
        }

        .mapping-source,
        .mapping-target {
          display: flex;
          align-items: center;
        }

        .mapping-ds-name {
          font-weight: 600;
          font-size: 13px;
        }

        .mapping-field {
          font-size: 12px;
          color: var(--text-secondary);
        }

        .mapping-arrow {
          display: flex;
          color: var(--primary-color);
        }

        .auto-badge {
          font-size: 10px;
          padding: 3px 8px;
          border-radius: 10px;
          background: #10b98120;
          color: #10b981;
          font-weight: 500;
          margin-left: auto;
        }

        .modal-overlay {
          position: fixed;
          inset: 0;
          background: rgba(0, 0, 0, 0.5);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 1000;
        }

        .modal {
          background: var(--bg-secondary);
          border-radius: 12px;
          padding: 24px;
          max-width: 500px;
          width: 90%;
          max-height: 80vh;
          overflow-y: auto;
        }

        .modal-lg {
          max-width: 800px;
        }

        .modal h2 {
          display: flex;
          align-items: center;
          gap: 8px;
          margin: 0 0 8px;
          font-size: 18px;
        }

        .modal-desc {
          color: var(--text-secondary);
          margin-bottom: 20px;
        }

        .mapping-field-select {
          display: flex;
          align-items: flex-end;
          gap: 16px;
          margin-bottom: 20px;
        }

        .field-select-group {
          flex: 1;
        }

        .field-select-group label {
          display: block;
          font-size: 12px;
          font-weight: 500;
          margin-bottom: 6px;
        }

        .field-select-group select {
          width: 100%;
          padding: 10px 12px;
          border: 1px solid var(--border-color);
          border-radius: 8px;
          background: var(--bg-primary);
          font-size: 13px;
        }

        .field-select-arrow {
          color: var(--text-tertiary);
          padding-bottom: 8px;
        }

        .modal-footer {
          display: flex;
          justify-content: flex-end;
          gap: 8px;
          margin-top: 20px;
          padding-top: 16px;
          border-top: 1px solid var(--border-color);
        }

        .preview-table-wrapper {
          overflow-x: auto;
          margin: 16px 0;
        }

        .preview-table {
          width: 100%;
          border-collapse: collapse;
          font-size: 13px;
        }

        .preview-table th,
        .preview-table td {
          padding: 10px 12px;
          text-align: left;
          border-bottom: 1px solid var(--border-color);
        }

        .preview-table th {
          background: var(--bg-tertiary);
          font-weight: 600;
          font-size: 12px;
        }

        .field-name-cell {
          font-weight: 500;
        }

        .type-pill {
          display: inline-block;
          padding: 3px 10px;
          border-radius: 10px;
          font-size: 11px;
          font-weight: 500;
        }

        .key-badge {
          display: inline-block;
          padding: 2px 6px;
          border-radius: 4px;
          font-size: 10px;
          font-weight: 600;
          margin-right: 4px;
        }

        .key-badge.pk {
          background: #3b82f620;
          color: #3b82f6;
        }

        .key-badge.fk {
          background: #f59e0b20;
          color: #f59e0b;
        }

        .sample-cell {
          color: var(--text-secondary);
          font-family: monospace;
          font-size: 12px;
          max-width: 200px;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .empty-state {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          padding: 60px 20px;
          text-align: center;
          color: var(--text-secondary);
        }

        .empty-state h3 {
          margin: 16px 0 8px;
        }

        .spinning {
          animation: spin 1s linear infinite;
        }

        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}
