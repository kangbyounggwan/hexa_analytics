import { useState, useCallback, useMemo } from 'react';
import {
  FileSpreadsheet, Link2, AlertCircle, Check, X,
  ChevronRight, Database, ArrowRight, Plus, Trash2, Eye
} from 'lucide-react';
import { useAuth } from '../../App';

// 타입 정의
interface DataSource {
  id: string;
  name: string;
  fileName: string;
  columns: DataColumn[];
  rows: Record<string, unknown>[];
  idField?: string;        // 이 데이터소스의 PK 필드
  level: number;           // 계층 레벨 (0이 최하위)
}

interface DataColumn {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'date' | 'unknown';
  samples: string[];
  isId: boolean;           // PK 여부
  isForeignKey: boolean;   // FK 여부
  linkedTo?: string;       // 연결된 데이터소스 ID
}

interface EntityMapping {
  id: string;
  sourceId: string;        // 하위 데이터소스
  targetId: string;        // 상위 데이터소스
  sourceField: string;     // 하위의 FK 필드
  targetField: string;     // 상위의 PK 필드
}

// 샘플 데이터 (실제로는 API 연결 페이지에서 가져옴)
const SAMPLE_DATA_SOURCES: DataSource[] = [
  {
    id: 'sensors',
    name: '센서 데이터',
    fileName: 'sensors.csv',
    level: 0,
    idField: 'sensor_id',
    columns: [
      { name: 'sensor_id', type: 'string', samples: ['S001', 'S002', 'S003'], isId: true, isForeignKey: false },
      { name: 'sensor_name', type: 'string', samples: ['온도센서-A01', '압력센서-B02', '습도센서-C03'], isId: false, isForeignKey: false },
      { name: 'equipment_id', type: 'string', samples: ['EQ001', 'EQ001', 'EQ002'], isId: false, isForeignKey: true },
      { name: 'value', type: 'number', samples: ['25.5', '1.2', '65'], isId: false, isForeignKey: false },
      { name: 'timestamp', type: 'date', samples: ['2024-01-15', '2024-01-15', '2024-01-15'], isId: false, isForeignKey: false },
    ],
    rows: [
      { sensor_id: 'S001', sensor_name: '온도센서-A01', equipment_id: 'EQ001', value: 25.5, timestamp: '2024-01-15' },
      { sensor_id: 'S002', sensor_name: '압력센서-B02', equipment_id: 'EQ001', value: 1.2, timestamp: '2024-01-15' },
      { sensor_id: 'S003', sensor_name: '습도센서-C03', equipment_id: 'EQ002', value: 65, timestamp: '2024-01-15' },
    ]
  },
  {
    id: 'equipment',
    name: '설비 데이터',
    fileName: 'equipment.csv',
    level: 1,
    idField: 'equipment_id',
    columns: [
      { name: 'equipment_id', type: 'string', samples: ['EQ001', 'EQ002'], isId: true, isForeignKey: false },
      { name: 'equipment_name', type: 'string', samples: ['CNC 가공기 #1', '컨베이어 #2'], isId: false, isForeignKey: false },
      { name: 'factory_id', type: 'string', samples: ['F001', 'F001'], isId: false, isForeignKey: true },
      { name: 'status', type: 'string', samples: ['running', 'idle'], isId: false, isForeignKey: false },
    ],
    rows: [
      { equipment_id: 'EQ001', equipment_name: 'CNC 가공기 #1', factory_id: 'F001', status: 'running' },
      { equipment_id: 'EQ002', equipment_name: '컨베이어 #2', factory_id: 'F001', status: 'idle' },
    ]
  },
  {
    id: 'factory',
    name: '공장 데이터',
    fileName: 'factory.csv',
    level: 2,
    idField: 'factory_id',
    columns: [
      { name: 'factory_id', type: 'string', samples: ['F001', 'F002'], isId: true, isForeignKey: false },
      { name: 'factory_name', type: 'string', samples: ['1공장', '2공장'], isId: false, isForeignKey: false },
      { name: 'location', type: 'string', samples: ['서울', '부산'], isId: false, isForeignKey: false },
    ],
    rows: [
      { factory_id: 'F001', factory_name: '1공장', location: '서울' },
      { factory_id: 'F002', factory_name: '2공장', location: '부산' },
    ]
  }
];

export default function OntologyManager() {
  const { user, showLoginModal } = useAuth();
  const [dataSources, setDataSources] = useState<DataSource[]>(SAMPLE_DATA_SOURCES);
  const [mappings, setMappings] = useState<EntityMapping[]>([
    { id: 'm1', sourceId: 'sensors', targetId: 'equipment', sourceField: 'equipment_id', targetField: 'equipment_id' },
    { id: 'm2', sourceId: 'equipment', targetId: 'factory', sourceField: 'factory_id', targetField: 'factory_id' },
  ]);

  // 매핑 모달 상태
  const [showMappingModal, setShowMappingModal] = useState(false);
  const [mappingSource, setMappingSource] = useState<DataSource | null>(null);
  const [mappingTarget, setMappingTarget] = useState<DataSource | null>(null);
  const [selectedSourceField, setSelectedSourceField] = useState('');
  const [selectedTargetField, setSelectedTargetField] = useState('');

  // 미리보기 모달
  const [previewSource, setPreviewSource] = useState<DataSource | null>(null);

  // 레벨순 정렬된 데이터소스
  const sortedSources = useMemo(() => {
    return [...dataSources].sort((a, b) => a.level - b.level);
  }, [dataSources]);

  // 파일 업로드 핸들러
  const handleFileUpload = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      parseAndAddCSV(text, file.name);
    };
    reader.readAsText(file);
    e.target.value = ''; // 리셋
  }, []);

  // CSV 파싱 및 데이터소스 추가
  const parseAndAddCSV = (text: string, fileName: string) => {
    const lines = text.trim().split('\n');
    if (lines.length < 2) return;

    const headers = lines[0].split(',').map(h => h.trim().replace(/"/g, ''));
    const rows = lines.slice(1).map(line => {
      const values = line.split(',').map(v => v.trim().replace(/"/g, ''));
      const row: Record<string, string> = {};
      headers.forEach((h, i) => {
        row[h] = values[i] || '';
      });
      return row;
    });

    // 컬럼 분석
    const columns: DataColumn[] = headers.map(header => {
      const samples = rows.slice(0, 3).map(r => r[header]);
      const headerLower = header.toLowerCase();

      return {
        name: header,
        type: inferColumnType(samples),
        samples,
        isId: headerLower.endsWith('_id') || headerLower === 'id',
        isForeignKey: headerLower.endsWith('_id') && !headerLower.startsWith(fileName.replace('.csv', '').toLowerCase()),
      };
    });

    // ID 필드 찾기
    const idField = columns.find(c => c.isId && !c.isForeignKey)?.name;

    const newSource: DataSource = {
      id: `ds_${Date.now()}`,
      name: fileName.replace('.csv', ''),
      fileName,
      columns,
      rows,
      idField,
      level: dataSources.length, // 새로 추가되면 최상위 레벨
    };

    setDataSources(prev => [...prev, newSource]);
  };

  // 컬럼 타입 추론
  const inferColumnType = (samples: string[]): DataColumn['type'] => {
    const nonEmpty = samples.filter(s => s && s.length > 0);
    if (nonEmpty.length === 0) return 'unknown';
    if (nonEmpty.every(s => !isNaN(Number(s)))) return 'number';
    if (nonEmpty.every(s => !isNaN(Date.parse(s)))) return 'date';
    if (nonEmpty.every(s => ['true', 'false', '1', '0'].includes(s.toLowerCase()))) return 'boolean';
    return 'string';
  };

  // ID 필드 설정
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

  // 데이터소스 삭제
  const deleteDataSource = (sourceId: string) => {
    setDataSources(prev => prev.filter(ds => ds.id !== sourceId));
    setMappings(prev => prev.filter(m => m.sourceId !== sourceId && m.targetId !== sourceId));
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

  return (
    <div className="ontology-manager-v2">
      {/* 상단: 데이터소스 추가 */}
      <section className="card upload-section-compact">
        <div className="upload-header">
          <h3><Database size={18} /> 데이터 소스</h3>
          <label className="btn btn-primary btn-sm">
            <Plus size={16} /> CSV 추가
            <input type="file" accept=".csv" onChange={handleFileUpload} hidden />
          </label>
        </div>
      </section>

      {/* 데이터소스 카드 레이아웃 - 레벨별 표시 */}
      <div className="sources-flow">
        {sortedSources.map((source, idx) => {
          const parentSource = getParentSource(source.id);
          const sourceMappings = getMappingsForSource(source.id);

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
                    <span className="source-count">{source.rows.length}건</span>
                  </div>
                  <div className="source-actions">
                    <button
                      className="btn-icon-sm"
                      onClick={() => setPreviewSource(source)}
                      title="미리보기"
                    >
                      <Eye size={14} />
                    </button>
                    <button
                      className="btn-icon-sm danger"
                      onClick={() => deleteDataSource(source.id)}
                      title="삭제"
                    >
                      <Trash2 size={14} />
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
                  {source.columns.slice(0, 4).map(col => (
                    <div
                      key={col.name}
                      className={`field-chip ${col.isId ? 'id' : ''} ${col.isForeignKey ? 'fk' : ''}`}
                    >
                      {col.name}
                      {col.isId && <span className="field-badge">PK</span>}
                      {col.isForeignKey && <span className="field-badge fk">FK</span>}
                    </div>
                  ))}
                  {source.columns.length > 4 && (
                    <div className="field-chip more">+{source.columns.length - 4}</div>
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
            <p>CSV 파일을 추가하여 데이터 소스를 등록하세요</p>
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
                  <button
                    className="btn-icon-sm danger"
                    onClick={() => deleteMapping(mapping.id)}
                  >
                    <X size={14} />
                  </button>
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
                        {col.name} ({col.samples[0]})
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
                        {col.name} ({col.samples[0]})
                      </option>
                    ))}
                </select>
              </div>
            </div>

            {/* 매칭 미리보기 */}
            {selectedSourceField && selectedTargetField && (
              <div className="mapping-preview">
                <h4>매칭 미리보기</h4>
                <div className="preview-matches">
                  {mappingSource.rows.slice(0, 3).map((row, idx) => {
                    const fkValue = row[selectedSourceField];
                    const matchedRow = mappingTarget.rows.find(
                      tr => tr[selectedTargetField] === fkValue
                    );
                    return (
                      <div key={idx} className={`match-row ${matchedRow ? 'matched' : 'unmatched'}`}>
                        <span className="match-value">{String(fkValue)}</span>
                        <span className="match-arrow">→</span>
                        <span className="match-result">
                          {matchedRow ? (
                            <>
                              <Check size={12} />
                              {String(Object.values(matchedRow)[1] || matchedRow[selectedTargetField])}
                            </>
                          ) : (
                            <>
                              <X size={12} />
                              매칭 없음
                            </>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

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
            <h2><FileSpreadsheet size={20} /> {previewSource.name}</h2>
            <div className="preview-table-wrapper">
              <table className="preview-table">
                <thead>
                  <tr>
                    {previewSource.columns.map(col => (
                      <th key={col.name}>
                        {col.name}
                        {col.isId && <span className="th-badge">PK</span>}
                        {col.isForeignKey && <span className="th-badge fk">FK</span>}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {previewSource.rows.slice(0, 10).map((row, idx) => (
                    <tr key={idx}>
                      {previewSource.columns.map(col => (
                        <td key={col.name}>{String(row[col.name] || '')}</td>
                      ))}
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
    </div>
  );
}
