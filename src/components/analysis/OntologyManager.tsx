import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import {
  FileSpreadsheet, Link2, AlertCircle, Check, X,
  ChevronRight, ChevronDown, Database, ArrowRight, Eye,
  Loader2, RefreshCw, Layers, Network, GitBranch,
  Minus, Plus, Search, Filter, ZoomIn, ZoomOut, Maximize2,
  Box, Grid3X3, Table2, Key, LinkIcon, Hash, Type, ToggleLeft, Calendar,
  Factory, GitMerge, Package, Cpu, Activity
} from 'lucide-react';
import { useAuth } from '../../App';
import { getDataSources, getFieldConfigurations } from '../../services/dataSourceService';

// 온톨로지 계층 레벨 정의 (DB ontology_classes 기반)
const ONTOLOGY_HIERARCHY = [
  {
    id: 'factory',
    name: '공장',
    icon: Factory,
    color: '#6366f1',
    bgColor: '#eef2ff',
    description: '최상위 공장/사업장 단위',
    dbClass: 'Place', // DB의 ontology_classes.local_name
    example: '공장 A, 사업장 B'
  },
  {
    id: 'line',
    name: '라인',
    icon: GitMerge,
    color: '#8b5cf6',
    bgColor: '#f5f3ff',
    description: '생산 라인/공정 단위',
    dbClass: 'Process',
    example: '조립라인 1, 도장공정'
  },
  {
    id: 'product',
    name: '생산품',
    icon: Package,
    color: '#ec4899',
    bgColor: '#fdf2f8',
    description: '생산 제품/품목 단위',
    dbClass: 'Product',
    example: '모델 X, 부품 Y'
  },
  {
    id: 'equipment',
    name: '설비',
    icon: Cpu,
    color: '#f59e0b',
    bgColor: '#fffbeb',
    description: '개별 설비/장비 단위',
    dbClass: 'Equipment',
    example: '프린터 001, 로봇암 A'
  },
  {
    id: 'sensor',
    name: '센서',
    icon: Activity,
    color: '#10b981',
    bgColor: '#ecfdf5',
    description: '설비별 센서/측정점',
    dbClass: 'Sensor',
    example: '온도센서, 진동센서'
  },
] as const;

type OntologyLevelId = typeof ONTOLOGY_HIERARCHY[number]['id'];

// 타입 정의
interface DataSource {
  id: string;
  name: string;
  fileName: string;
  columns: DataColumn[];
  rows: Record<string, unknown>[];
  idField?: string;
  level: number;
  status?: string;
  ontologyLevel?: OntologyLevelId; // 온톨로지 계층 레벨
}

interface DataColumn {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'date' | 'unknown';
  samples: string[];
  isId: boolean;
  isForeignKey: boolean;
  linkedTo?: string;
  mappingType?: string;
  foreignKeyTarget?: {
    sourceId: string;
    sourceName: string;
    field: string;
  };
}

interface EntityMapping {
  id: string;
  sourceId: string;
  targetId: string;
  sourceField: string;
  targetField: string;
  isAuto?: boolean;
}

// 트리 노드 타입
interface TreeNode {
  id: string;
  name: string;
  type: 'root' | 'source' | 'field';
  children: TreeNode[];
  expanded?: boolean;
  source?: DataSource;
  field?: DataColumn;
  level: number;
  parentId?: string;
  hasRelation?: boolean;
}

// 뷰 모드 타입
type ViewMode = 'tree' | 'diagram' | 'list';

export default function OntologyManager() {
  const { user, showLoginModal } = useAuth();

  // 데이터 상태
  const [loading, setLoading] = useState(true);
  const [dataSources, setDataSources] = useState<DataSource[]>([]);
  const [mappings, setMappings] = useState<EntityMapping[]>([]);

  // 뷰 상태
  const [viewMode, setViewMode] = useState<ViewMode>('tree');
  const [selectedNode, setSelectedNode] = useState<TreeNode | null>(null);
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set(['root']));
  const [searchTerm, setSearchTerm] = useState('');
  const [showOnlyRelated, setShowOnlyRelated] = useState(false);

  // 다이어그램 상태
  const [zoom, setZoom] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const diagramRef = useRef<HTMLDivElement>(null);

  // 매핑 모달 상태
  const [showMappingModal, setShowMappingModal] = useState(false);
  const [mappingSource] = useState<DataSource | null>(null);
  const [mappingTarget] = useState<DataSource | null>(null);
  const [selectedSourceField, setSelectedSourceField] = useState('');
  const [selectedTargetField, setSelectedTargetField] = useState('');

  // 미리보기 모달
  const [previewSource, setPreviewSource] = useState<DataSource | null>(null);

  // 실제 데이터 로드
  const loadData = useCallback(async () => {
    if (!user?.id) return;

    setLoading(true);
    try {
      const sources = await getDataSources(user.id);
      const connectedSources = sources.filter(s => s.status === 'connected');

      const loadedSources: DataSource[] = [];
      const autoMappings: EntityMapping[] = [];

      for (let i = 0; i < connectedSources.length; i++) {
        const source = connectedSources[i];
        const fields = await getFieldConfigurations(source.id);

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

        const pkField = columns.find(c => c.isId);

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

      // 모든 노드 기본 확장
      const allNodeIds = new Set(['root']);
      loadedSources.forEach(s => allNodeIds.add(s.id));
      setExpandedNodes(allNodeIds);
    } catch (error) {
      console.error('온톨로지 데이터 로드 오류:', error);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // 계층 트리 구조 생성
  const hierarchyTree = useMemo((): TreeNode => {
    // 루트 노드부터 시작 - FK가 없는 소스가 루트
    const rootSources = dataSources.filter(ds => {
      const hasFk = ds.columns.some(c => c.isForeignKey);
      return !hasFk;
    });

    // FK가 있는 소스들 (자식들)
    const childSources = dataSources.filter(ds => {
      return ds.columns.some(c => c.isForeignKey);
    });

    const buildSourceNode = (source: DataSource, level: number, parentId?: string): TreeNode => {
      // 이 소스를 참조하는 자식 소스들 찾기
      const children = childSources
        .filter(cs => cs.columns.some(c => c.foreignKeyTarget?.sourceId === source.id))
        .map(cs => buildSourceNode(cs, level + 1, source.id));

      // 필드 노드들
      const fieldNodes: TreeNode[] = source.columns
        .filter(c => {
          if (searchTerm) {
            return c.name.toLowerCase().includes(searchTerm.toLowerCase());
          }
          if (showOnlyRelated) {
            return c.isId || c.isForeignKey;
          }
          return true;
        })
        .map(col => ({
          id: `${source.id}_${col.name}`,
          name: col.name,
          type: 'field' as const,
          children: [],
          field: col,
          level: level + 1,
          parentId: source.id,
          hasRelation: col.isId || col.isForeignKey
        }));

      return {
        id: source.id,
        name: source.name,
        type: 'source',
        children: [...fieldNodes, ...children],
        source,
        level,
        parentId,
        expanded: expandedNodes.has(source.id)
      };
    };

    const rootChildren = rootSources.length > 0
      ? rootSources.map(s => buildSourceNode(s, 1))
      : dataSources.map(s => buildSourceNode(s, 1));

    return {
      id: 'root',
      name: '데이터 계층 구조',
      type: 'root',
      children: rootChildren,
      level: 0,
      expanded: expandedNodes.has('root')
    };
  }, [dataSources, expandedNodes, searchTerm, showOnlyRelated]);

  // 노드 토글
  const toggleNode = (nodeId: string) => {
    setExpandedNodes(prev => {
      const next = new Set(prev);
      if (next.has(nodeId)) {
        next.delete(nodeId);
      } else {
        next.add(nodeId);
      }
      return next;
    });
  };

  // 모든 노드 확장/축소
  const expandAll = () => {
    const allIds = new Set<string>(['root']);
    dataSources.forEach(ds => allIds.add(ds.id));
    setExpandedNodes(allIds);
  };

  const collapseAll = () => {
    setExpandedNodes(new Set(['root']));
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

  // 필드 타입 아이콘
  const getFieldTypeIcon = (type: string) => {
    switch (type) {
      case 'number': return <Hash size={12} />;
      case 'string': return <Type size={12} />;
      case 'boolean': return <ToggleLeft size={12} />;
      case 'date': return <Calendar size={12} />;
      default: return <Box size={12} />;
    }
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

  // 매핑 타입 색상
  const getMappingTypeColor = (type?: string) => {
    switch (type) {
      case 'timeseries': return '#8b5cf6';
      case 'status': return '#f59e0b';
      case 'event': return '#ef4444';
      case 'label': return '#06b6d4';
      default: return '#6b7280';
    }
  };

  // 트리 노드 렌더링
  const renderTreeNode = (node: TreeNode, depth: number = 0): React.ReactNode => {
    const isExpanded = expandedNodes.has(node.id);
    const hasChildren = node.children.length > 0;
    const isSelected = selectedNode?.id === node.id;

    if (node.type === 'root') {
      return (
        <div key={node.id} className="tree-root">
          <div className="tree-root-header" onClick={() => toggleNode(node.id)}>
            {isExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
            <Layers size={20} />
            <span>데이터 계층 구조</span>
            <span className="tree-root-count">{dataSources.length}개 소스</span>
          </div>
          {isExpanded && (
            <div className="tree-root-children">
              {node.children.map(child => renderTreeNode(child, 0))}
            </div>
          )}
        </div>
      );
    }

    if (node.type === 'source') {
      const source = node.source!;
      const pkField = source.columns.find(c => c.isId);
      const fkCount = source.columns.filter(c => c.isForeignKey).length;
      const fieldCount = source.columns.length;
      const tsCount = source.columns.filter(c => c.mappingType === 'timeseries').length;

      return (
        <div key={node.id} className="tree-source-container">
          <div
            className={`tree-source-card ${isSelected ? 'selected' : ''}`}
            onClick={() => setSelectedNode(node)}
          >
            <div className="tree-source-header">
              <button
                className="tree-expand-btn"
                onClick={(e) => { e.stopPropagation(); toggleNode(node.id); }}
              >
                {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
              </button>
              <div className="tree-source-icon">
                <Database size={18} />
              </div>
              <div className="tree-source-info">
                <span className="tree-source-name">{source.name}</span>
                <div className="tree-source-meta">
                  <span className="meta-item">
                    <Table2 size={11} />
                    {fieldCount}개 필드
                  </span>
                  {pkField && (
                    <span className="meta-item pk">
                      <Key size={11} />
                      {pkField.name}
                    </span>
                  )}
                  {fkCount > 0 && (
                    <span className="meta-item fk">
                      <LinkIcon size={11} />
                      {fkCount}개 관계
                    </span>
                  )}
                  {tsCount > 0 && (
                    <span className="meta-item ts">
                      {tsCount} 시계열
                    </span>
                  )}
                </div>
              </div>
              <div className="tree-source-status">
                <span className={`status-indicator ${source.status}`} />
              </div>
              <button
                className="tree-source-action"
                onClick={(e) => { e.stopPropagation(); setPreviewSource(source); }}
                title="상세 보기"
              >
                <Eye size={16} />
              </button>
            </div>

            {/* 하위 연결 미리보기 */}
            {fkCount > 0 && (
              <div className="tree-source-relations">
                {source.columns.filter(c => c.isForeignKey).map(fk => (
                  <div key={fk.name} className="relation-chip">
                    <ArrowRight size={10} />
                    <span>{fk.foreignKeyTarget?.sourceName}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 필드 목록 */}
          {isExpanded && hasChildren && (
            <div className="tree-source-fields">
              {node.children.filter(c => c.type === 'field').map(fieldNode => {
                const field = fieldNode.field!;
                const typeLabel = getMappingTypeLabel(field.mappingType);

                return (
                  <div
                    key={fieldNode.id}
                    className={`tree-field-row ${field.isId || field.isForeignKey ? 'key-field' : ''} ${selectedNode?.id === fieldNode.id ? 'selected' : ''}`}
                    onClick={() => setSelectedNode(fieldNode)}
                  >
                    <div className="tree-field-connector">
                      <div className="connector-line" />
                      <div className="connector-dot" style={{ borderColor: getFieldTypeColor(field.type) }} />
                    </div>
                    <div className="tree-field-content">
                      <span className="field-type-icon" style={{ color: getFieldTypeColor(field.type) }}>
                        {getFieldTypeIcon(field.type)}
                      </span>
                      <span className="tree-field-name">{field.name}</span>
                      <div className="tree-field-badges">
                        {field.isId && (
                          <span className="field-badge pk">
                            <Key size={9} /> PK
                          </span>
                        )}
                        {field.isForeignKey && (
                          <span className="field-badge fk">
                            <LinkIcon size={9} /> FK
                          </span>
                        )}
                        {typeLabel && (
                          <span
                            className="field-badge mapping"
                            style={{ background: `${getMappingTypeColor(field.mappingType)}20`, color: getMappingTypeColor(field.mappingType) }}
                          >
                            {typeLabel}
                          </span>
                        )}
                      </div>
                      {field.foreignKeyTarget && (
                        <span className="field-fk-target">
                          → {field.foreignKeyTarget.sourceName}.{field.foreignKeyTarget.field}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* 하위 소스들 */}
              {node.children.filter(c => c.type === 'source').map(childSource => (
                <div key={childSource.id} className="tree-child-source">
                  {renderTreeNode(childSource, depth + 1)}
                </div>
              ))}
            </div>
          )}
        </div>
      );
    }

    return null;
  };

  // 다이어그램 렌더링을 위한 레이아웃 계산
  const diagramLayout = useMemo(() => {
    const nodeWidth = 280;
    const nodeHeight = 160;
    const levelGap = 220;
    const nodeGap = 60;

    // 레벨별로 노드 분류
    const levels: DataSource[][] = [];
    const positioned = new Set<string>();

    // 루트 노드들 (FK가 없는 것들)
    const rootNodes = dataSources.filter(ds => !ds.columns.some(c => c.isForeignKey));
    if (rootNodes.length > 0) {
      levels.push(rootNodes);
      rootNodes.forEach(n => positioned.add(n.id));
    }

    // 나머지 노드들을 레벨별로 배치
    while (positioned.size < dataSources.length) {
      const nextLevel: DataSource[] = [];
      for (const ds of dataSources) {
        if (positioned.has(ds.id)) continue;
        const fkColumn = ds.columns.find(c => c.isForeignKey);
        if (fkColumn?.foreignKeyTarget) {
          const parentId = fkColumn.foreignKeyTarget.sourceId;
          if (positioned.has(parentId)) {
            nextLevel.push(ds);
            positioned.add(ds.id);
          }
        }
      }
      if (nextLevel.length === 0) {
        const remaining = dataSources.filter(ds => !positioned.has(ds.id));
        if (remaining.length > 0) {
          levels.push(remaining);
          remaining.forEach(n => positioned.add(n.id));
        }
        break;
      }
      levels.push(nextLevel);
    }

    // 좌표 계산
    const positions: Record<string, { x: number; y: number }> = {};
    levels.forEach((level, levelIdx) => {
      const totalWidth = level.length * nodeWidth + (level.length - 1) * nodeGap;
      const startX = -totalWidth / 2;
      level.forEach((node, nodeIdx) => {
        positions[node.id] = {
          x: startX + nodeIdx * (nodeWidth + nodeGap),
          y: levelIdx * levelGap
        };
      });
    });

    // 연결선 계산
    const connections: Array<{
      from: { x: number; y: number };
      to: { x: number; y: number };
      fromId: string;
      toId: string;
      label: string;
    }> = [];

    mappings.forEach(mapping => {
      const fromPos = positions[mapping.sourceId];
      const toPos = positions[mapping.targetId];
      if (fromPos && toPos) {
        connections.push({
          from: { x: fromPos.x + nodeWidth / 2, y: fromPos.y },
          to: { x: toPos.x + nodeWidth / 2, y: toPos.y + nodeHeight },
          fromId: mapping.sourceId,
          toId: mapping.targetId,
          label: `${mapping.sourceField} → ${mapping.targetField}`
        });
      }
    });

    return { levels, positions, connections, nodeWidth, nodeHeight };
  }, [dataSources, mappings]);

  // 로그인 필요 체크
  if (!user) {
    return (
      <div className="ontology-empty-state">
        <div className="empty-icon">
          <AlertCircle size={48} />
        </div>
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
      <div className="ontology-empty-state">
        <div className="empty-icon loading">
          <Loader2 size={48} />
        </div>
        <h3>데이터 로딩 중...</h3>
      </div>
    );
  }

  return (
    <div className="ontology-manager-v4">
      {/* 상단 툴바 */}
      <div className="ontology-toolbar">
        <div className="toolbar-left">
          <div className="view-switcher">
            <button
              className={`view-btn ${viewMode === 'tree' ? 'active' : ''}`}
              onClick={() => setViewMode('tree')}
            >
              <GitBranch size={16} />
              <span>트리</span>
            </button>
            <button
              className={`view-btn ${viewMode === 'diagram' ? 'active' : ''}`}
              onClick={() => setViewMode('diagram')}
            >
              <Network size={16} />
              <span>다이어그램</span>
            </button>
            <button
              className={`view-btn ${viewMode === 'list' ? 'active' : ''}`}
              onClick={() => setViewMode('list')}
            >
              <Grid3X3 size={16} />
              <span>카드</span>
            </button>
          </div>

          <div className="toolbar-divider" />

          <div className="search-box">
            <Search size={16} />
            <input
              type="text"
              placeholder="필드 검색..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
            />
            {searchTerm && (
              <button className="clear-btn" onClick={() => setSearchTerm('')}>
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        <div className="toolbar-right">
          <label className="filter-checkbox">
            <input
              type="checkbox"
              checked={showOnlyRelated}
              onChange={e => setShowOnlyRelated(e.target.checked)}
            />
            <Filter size={14} />
            <span>관계 필드만</span>
          </label>

          <div className="toolbar-divider" />

          {viewMode === 'tree' && (
            <div className="toolbar-actions">
              <button className="toolbar-btn" onClick={expandAll}>
                <Plus size={14} />
                <span>펼치기</span>
              </button>
              <button className="toolbar-btn" onClick={collapseAll}>
                <Minus size={14} />
                <span>접기</span>
              </button>
            </div>
          )}

          {viewMode === 'diagram' && (
            <div className="toolbar-actions zoom-controls">
              <button className="toolbar-btn icon-only" onClick={() => setZoom(z => Math.min(z + 0.1, 2))}>
                <ZoomIn size={16} />
              </button>
              <span className="zoom-value">{Math.round(zoom * 100)}%</span>
              <button className="toolbar-btn icon-only" onClick={() => setZoom(z => Math.max(z - 0.1, 0.3))}>
                <ZoomOut size={16} />
              </button>
              <button className="toolbar-btn icon-only" onClick={() => { setZoom(1); setPanOffset({ x: 0, y: 0 }); }}>
                <Maximize2 size={16} />
              </button>
            </div>
          )}

          <button className="toolbar-btn primary" onClick={loadData}>
            <RefreshCw size={14} />
            <span>새로고침</span>
          </button>
        </div>
      </div>

      {/* 메인 레이아웃 */}
      <div className="ontology-main">
        {/* 트리 뷰 */}
        {viewMode === 'tree' && (
          <div className="tree-layout">
            <div className="tree-panel">
              {dataSources.length > 0 ? (
                renderTreeNode(hierarchyTree)
              ) : (
                <div className="panel-empty">
                  <Database size={40} />
                  <p>연결된 데이터 소스가 없습니다</p>
                  <span>API 연결 페이지에서 데이터 소스를 먼저 연결해주세요</span>
                </div>
              )}
            </div>

            {/* 상세 패널 */}
            {selectedNode && selectedNode.type !== 'root' && (
              <div className="detail-panel">
                <div className="detail-panel-header">
                  <div className="detail-title">
                    {selectedNode.type === 'source' ? (
                      <>
                        <Database size={18} />
                        <span>{selectedNode.name}</span>
                      </>
                    ) : (
                      <>
                        <span className="detail-field-icon" style={{ color: getFieldTypeColor(selectedNode.field?.type || 'unknown') }}>
                          {getFieldTypeIcon(selectedNode.field?.type || 'unknown')}
                        </span>
                        <span>{selectedNode.name}</span>
                      </>
                    )}
                  </div>
                  <button className="detail-close" onClick={() => setSelectedNode(null)}>
                    <X size={18} />
                  </button>
                </div>

                <div className="detail-panel-body">
                  {selectedNode.type === 'source' && selectedNode.source && (
                    <>
                      <div className="detail-section">
                        <div className="detail-label">연결 상태</div>
                        <div className={`detail-status ${selectedNode.source.status}`}>
                          <span className="status-dot" />
                          {selectedNode.source.status === 'connected' ? '연결됨' : selectedNode.source.status}
                        </div>
                      </div>

                      <div className="detail-section">
                        <div className="detail-label">Primary Key</div>
                        <select
                          className="detail-select"
                          value={selectedNode.source.idField || ''}
                          onChange={e => setIdField(selectedNode.source!.id, e.target.value)}
                        >
                          <option value="">선택...</option>
                          {selectedNode.source.columns.map(col => (
                            <option key={col.name} value={col.name}>{col.name}</option>
                          ))}
                        </select>
                      </div>

                      <div className="detail-stats">
                        <div className="stat-item">
                          <span className="stat-value">{selectedNode.source.columns.length}</span>
                          <span className="stat-label">전체 필드</span>
                        </div>
                        <div className="stat-item">
                          <span className="stat-value">{selectedNode.source.columns.filter(c => c.isForeignKey).length}</span>
                          <span className="stat-label">Foreign Key</span>
                        </div>
                        <div className="stat-item">
                          <span className="stat-value">{selectedNode.source.columns.filter(c => c.mappingType === 'timeseries').length}</span>
                          <span className="stat-label">시계열</span>
                        </div>
                      </div>

                      <button
                        className="detail-action-btn"
                        onClick={() => setPreviewSource(selectedNode.source!)}
                      >
                        <Eye size={16} />
                        전체 필드 구조 보기
                      </button>
                    </>
                  )}

                  {selectedNode.type === 'field' && selectedNode.field && (
                    <>
                      <div className="detail-section">
                        <div className="detail-label">데이터 타입</div>
                        <div className="detail-type-badge" style={{ color: getFieldTypeColor(selectedNode.field.type) }}>
                          {getFieldTypeIcon(selectedNode.field.type)}
                          <span>{selectedNode.field.type}</span>
                        </div>
                      </div>

                      {selectedNode.field.isId && (
                        <div className="detail-section">
                          <div className="detail-label">역할</div>
                          <div className="detail-role pk">
                            <Key size={14} />
                            <span>Primary Key</span>
                          </div>
                        </div>
                      )}

                      {selectedNode.field.isForeignKey && (
                        <div className="detail-section">
                          <div className="detail-label">역할</div>
                          <div className="detail-role fk">
                            <LinkIcon size={14} />
                            <span>Foreign Key</span>
                          </div>
                        </div>
                      )}

                      {selectedNode.field.foreignKeyTarget && (
                        <div className="detail-section">
                          <div className="detail-label">참조 대상</div>
                          <div className="detail-reference">
                            <Database size={14} />
                            <span>{selectedNode.field.foreignKeyTarget.sourceName}</span>
                            <ArrowRight size={12} />
                            <code>{selectedNode.field.foreignKeyTarget.field}</code>
                          </div>
                        </div>
                      )}

                      {selectedNode.field.mappingType && getMappingTypeLabel(selectedNode.field.mappingType) && (
                        <div className="detail-section">
                          <div className="detail-label">매핑 타입</div>
                          <div
                            className="detail-mapping-type"
                            style={{ color: getMappingTypeColor(selectedNode.field.mappingType) }}
                          >
                            {getMappingTypeLabel(selectedNode.field.mappingType)}
                          </div>
                        </div>
                      )}

                      {selectedNode.field.samples.length > 0 && (
                        <div className="detail-section">
                          <div className="detail-label">샘플 값</div>
                          <code className="detail-sample">{selectedNode.field.samples[0]}</code>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 다이어그램 뷰 */}
        {viewMode === 'diagram' && (
          <div className="diagram-panel" ref={diagramRef}>
            {/* 범례 및 설명 */}
            <div className="diagram-legend">
              <div className="legend-title">
                <Network size={16} />
                <span>데이터 관계도</span>
              </div>
              <div className="legend-description">
                상위 데이터소스(부모)가 위에, 하위 데이터소스(자식)가 아래에 배치됩니다.
                <br />화살표는 FK → PK 참조 관계를 나타냅니다.
              </div>
              <div className="legend-items">
                <div className="legend-item">
                  <div className="legend-icon pk"><Key size={10} /></div>
                  <span>Primary Key (PK)</span>
                </div>
                <div className="legend-item">
                  <div className="legend-icon fk"><LinkIcon size={10} /></div>
                  <span>Foreign Key (FK)</span>
                </div>
                <div className="legend-item">
                  <div className="legend-icon ts">TS</div>
                  <span>시계열 데이터</span>
                </div>
                <div className="legend-item">
                  <div className="legend-icon connected" />
                  <span>연결됨</span>
                </div>
              </div>
            </div>

            <div
              className="diagram-canvas"
              style={{
                transform: `scale(${zoom}) translate(${panOffset.x}px, ${panOffset.y}px)`,
              }}
            >
              {/* 연결선 SVG */}
              <svg className="diagram-connections">
                <defs>
                  <marker
                    id="arrow"
                    markerWidth="10"
                    markerHeight="10"
                    refX="5"
                    refY="5"
                    orient="auto"
                    markerUnits="strokeWidth"
                  >
                    <circle cx="5" cy="5" r="4" fill="#6366f1" />
                  </marker>
                </defs>
                {diagramLayout.connections.map((conn, idx) => {
                  const offsetX = 500;
                  const offsetY = 250;
                  const startX = conn.from.x + offsetX;
                  const startY = conn.from.y + offsetY;
                  const endX = conn.to.x + offsetX;
                  const endY = conn.to.y + offsetY;
                  const midY = (startY + endY) / 2;

                  return (
                    <g key={idx} className="connection-group">
                      {/* 연결선 */}
                      <path
                        d={`M ${startX} ${startY}
                            L ${startX} ${midY}
                            L ${endX} ${midY}
                            L ${endX} ${endY}`}
                        fill="none"
                        stroke="#6366f1"
                        strokeWidth="2"
                        strokeDasharray="6 3"
                        className="connection-path"
                      />
                      {/* 시작점 */}
                      <circle cx={startX} cy={startY} r="4" fill="#6366f1" />
                      {/* 끝점 화살표 */}
                      <polygon
                        points={`${endX},${endY} ${endX - 6},${endY - 10} ${endX + 6},${endY - 10}`}
                        fill="#6366f1"
                      />
                    </g>
                  );
                })}
              </svg>

              {/* 연결 라벨 (HTML) */}
              {diagramLayout.connections.map((conn, idx) => {
                const offsetX = 500;
                const offsetY = 250;
                const midY = (conn.from.y + conn.to.y) / 2 + offsetY;
                const midX = (conn.from.x + conn.to.x) / 2 + offsetX;

                return (
                  <div
                    key={`label-${idx}`}
                    className="connection-label-box"
                    style={{
                      left: `${midX}px`,
                      top: `${midY}px`,
                    }}
                  >
                    <span className="label-field">{conn.label.split(' → ')[0]}</span>
                    <ArrowRight size={12} />
                    <span className="label-field">{conn.label.split(' → ')[1]}</span>
                  </div>
                );
              })}

              {/* 노드들 */}
              {dataSources.map(source => {
                const pos = diagramLayout.positions[source.id];
                if (!pos) return null;

                const pkField = source.columns.find(c => c.isId);
                const fkFields = source.columns.filter(c => c.isForeignKey);
                const isSelected = selectedNode?.id === source.id;

                return (
                  <div
                    key={source.id}
                    className={`diagram-node ${isSelected ? 'selected' : ''}`}
                    style={{
                      left: `${pos.x + 500}px`,
                      top: `${pos.y + 250}px`,
                      width: `${diagramLayout.nodeWidth}px`,
                    }}
                    onClick={() => setSelectedNode({
                      id: source.id,
                      name: source.name,
                      type: 'source',
                      children: [],
                      source,
                      level: 0
                    })}
                  >
                    <div className="diagram-node-header">
                      <div className="diagram-node-icon">
                        <Database size={16} />
                      </div>
                      <span className="diagram-node-title">{source.name}</span>
                      <span className={`diagram-node-status ${source.status}`} />
                    </div>
                    <div className="diagram-node-body">
                      {pkField && (
                        <div className="diagram-node-field pk">
                          <Key size={12} />
                          <span className="field-name">{pkField.name}</span>
                          <span className="field-type">{pkField.type}</span>
                        </div>
                      )}
                      {fkFields.slice(0, 2).map(fk => (
                        <div key={fk.name} className="diagram-node-field fk">
                          <LinkIcon size={12} />
                          <span className="field-name">{fk.name}</span>
                          <span className="field-type">{fk.type}</span>
                        </div>
                      ))}
                      {source.columns.length > (pkField ? 1 : 0) + Math.min(fkFields.length, 2) && (
                        <div className="diagram-node-more">
                          +{source.columns.length - (pkField ? 1 : 0) - Math.min(fkFields.length, 2)} 필드
                        </div>
                      )}
                    </div>
                    <div className="diagram-node-footer">
                      <span>{source.columns.length}개 필드</span>
                      {source.columns.filter(c => c.mappingType === 'timeseries').length > 0 && (
                        <span className="ts-badge">
                          {source.columns.filter(c => c.mappingType === 'timeseries').length} 시계열
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}

              {dataSources.length === 0 && (
                <div className="diagram-empty">
                  <Network size={48} />
                  <p>연결된 데이터 소스가 없습니다</p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 카드(리스트) 뷰 - 온톨로지 계층 구조 */}
        {viewMode === 'list' && (
          <div className="cards-panel">
            {/* 온톨로지 계층 구조 시각화 */}
            <div className="ontology-hierarchy-section">
              <div className="hierarchy-header">
                <Layers size={20} />
                <h3>공장 온톨로지 계층 구조</h3>
              </div>
              <p className="hierarchy-desc">
                데이터 소스를 아래 계층에 매핑하여 공장 데이터의 관계를 정의하세요.
                상위 계층은 하위 계층을 포함합니다.
              </p>

              {/* 계층 구조 플로우 */}
              <div className="hierarchy-flow">
                {ONTOLOGY_HIERARCHY.map((level, idx) => {
                  const LevelIcon = level.icon;
                  const assignedSources = dataSources.filter(ds => ds.ontologyLevel === level.id);

                  return (
                    <div key={level.id} className="hierarchy-level-wrapper">
                      <div
                        className="hierarchy-level-card"
                        style={{
                          borderColor: level.color,
                          background: level.bgColor,
                        }}
                      >
                        <div className="level-header">
                          <div
                            className="level-icon"
                            style={{ background: level.color }}
                          >
                            <LevelIcon size={20} color="white" />
                          </div>
                          <div className="level-info">
                            <h4 style={{ color: level.color }}>{level.name}</h4>
                            <span>{level.description}</span>
                          </div>
                          <div className="level-badge" style={{ background: level.color }}>
                            Lv.{idx + 1}
                          </div>
                        </div>

                        <div className="level-content">
                          <div className="level-example">
                            <span className="example-label">예시:</span>
                            <span className="example-text">{level.example}</span>
                          </div>

                          {/* 매핑된 데이터소스 */}
                          {assignedSources.length > 0 ? (
                            <div className="level-sources">
                              {assignedSources.map(source => (
                                <div key={source.id} className="level-source-chip">
                                  <Database size={12} />
                                  <span>{source.name}</span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="level-empty">
                              <span>매핑된 데이터 소스 없음</span>
                            </div>
                          )}
                        </div>

                        <div className="level-db-class">
                          <code>DB Class: {level.dbClass}</code>
                        </div>
                      </div>

                      {/* 연결선 */}
                      {idx < ONTOLOGY_HIERARCHY.length - 1 && (
                        <div className="hierarchy-connector">
                          <div className="connector-line" />
                          <div className="connector-arrow">
                            <ChevronDown size={16} />
                          </div>
                          <span className="connector-label">partOf</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 연결된 데이터 소스 목록 */}
            <div className="datasource-section">
              <div className="datasource-header">
                <Database size={18} />
                <h3>연결된 데이터 소스</h3>
                <span className="datasource-count">{dataSources.length}</span>
              </div>

              {dataSources.length > 0 ? (
                <div className="datasource-list">
                  {dataSources.map(source => {
                    const pkField = source.columns.find(c => c.isId);
                    const fkFields = source.columns.filter(c => c.isForeignKey);
                    const tsFields = source.columns.filter(c => c.mappingType === 'timeseries');
                    const currentLevel = ONTOLOGY_HIERARCHY.find(l => l.id === source.ontologyLevel);

                    return (
                      <div key={source.id} className="datasource-card">
                        <div className="datasource-card-left">
                          <div className="datasource-icon">
                            <Database size={18} />
                          </div>
                          <div className="datasource-info">
                            <h4>{source.name}</h4>
                            <div className="datasource-meta">
                              <span>{source.columns.length}개 필드</span>
                              {pkField && <span>PK: {pkField.name}</span>}
                              {fkFields.length > 0 && <span>{fkFields.length}개 FK</span>}
                              {tsFields.length > 0 && <span className="ts">{tsFields.length} 시계열</span>}
                            </div>
                          </div>
                        </div>

                        <div className="datasource-card-right">
                          {/* 온톨로지 레벨 선택 */}
                          <select
                            className="level-select"
                            value={source.ontologyLevel || ''}
                            onChange={(e) => {
                              const newLevel = e.target.value as OntologyLevelId | '';
                              setDataSources(prev => prev.map(ds =>
                                ds.id === source.id
                                  ? { ...ds, ontologyLevel: newLevel || undefined }
                                  : ds
                              ));
                            }}
                            style={{
                              borderColor: currentLevel?.color || '#e2e8f0',
                              background: currentLevel?.bgColor || 'white',
                            }}
                          >
                            <option value="">계층 선택...</option>
                            {ONTOLOGY_HIERARCHY.map(level => (
                              <option key={level.id} value={level.id}>
                                {level.name}
                              </option>
                            ))}
                          </select>

                          <button
                            className="datasource-action"
                            onClick={() => setPreviewSource(source)}
                          >
                            <Eye size={16} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="panel-empty">
                  <Database size={40} />
                  <p>연결된 데이터 소스가 없습니다</p>
                  <span>API 연결 페이지에서 데이터 소스를 먼저 연결해주세요</span>
                </div>
              )}
            </div>

            {/* 관계 목록 */}
            {mappings.length > 0 && (
              <div className="relations-panel">
                <div className="relations-header">
                  <Link2 size={18} />
                  <h3>데이터 연결 관계</h3>
                  <span className="relations-count">{mappings.length}</span>
                </div>
                <div className="relations-list">
                  {mappings.map(mapping => {
                    const source = dataSources.find(ds => ds.id === mapping.sourceId);
                    const target = dataSources.find(ds => ds.id === mapping.targetId);
                    if (!source || !target) return null;

                    return (
                      <div key={mapping.id} className="relation-item">
                        <div className="relation-source">
                          <Database size={14} />
                          <span className="relation-name">{source.name}</span>
                          <code>{mapping.sourceField}</code>
                        </div>
                        <div className="relation-arrow">
                          <ArrowRight size={18} />
                        </div>
                        <div className="relation-target">
                          <Database size={14} />
                          <span className="relation-name">{target.name}</span>
                          <code>{mapping.targetField}</code>
                        </div>
                        {mapping.isAuto ? (
                          <span className="relation-auto">자동</span>
                        ) : (
                          <button
                            className="relation-delete"
                            onClick={() => deleteMapping(mapping.id)}
                          >
                            <X size={14} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 매핑 모달 */}
      {showMappingModal && mappingSource && mappingTarget && (
        <div className="modal-backdrop" onClick={() => setShowMappingModal(false)}>
          <div className="modal-content" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <Link2 size={20} />
              <h2>필드 연결</h2>
              <button className="modal-close" onClick={() => setShowMappingModal(false)}>
                <X size={20} />
              </button>
            </div>
            <p className="modal-desc">
              <strong>{mappingSource.name}</strong>의 FK 필드를{' '}
              <strong>{mappingTarget.name}</strong>의 ID 필드와 연결합니다
            </p>

            <div className="modal-form">
              <div className="form-group">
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

              <div className="form-arrow">
                <ArrowRight size={24} />
              </div>

              <div className="form-group">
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

            <div className="modal-actions">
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

      {/* 필드 구조 모달 */}
      {previewSource && (
        <div className="modal-backdrop" onClick={() => setPreviewSource(null)}>
          <div className="modal-content modal-large" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <FileSpreadsheet size={20} />
              <h2>{previewSource.name} 필드 구조</h2>
              <button className="modal-close" onClick={() => setPreviewSource(null)}>
                <X size={20} />
              </button>
            </div>

            <div className="field-table-container">
              <table className="field-table">
                <thead>
                  <tr>
                    <th>필드명</th>
                    <th>타입</th>
                    <th>용도</th>
                    <th>키</th>
                    <th>참조</th>
                    <th>샘플 값</th>
                  </tr>
                </thead>
                <tbody>
                  {previewSource.columns.map(col => (
                    <tr key={col.name} className={col.isId || col.isForeignKey ? 'key-row' : ''}>
                      <td>
                        <div className="table-field-name">
                          <span className="field-icon" style={{ color: getFieldTypeColor(col.type) }}>
                            {getFieldTypeIcon(col.type)}
                          </span>
                          {col.name}
                        </div>
                      </td>
                      <td>
                        <span className="table-type" style={{ color: getFieldTypeColor(col.type) }}>
                          {col.type}
                        </span>
                      </td>
                      <td>
                        {getMappingTypeLabel(col.mappingType) ? (
                          <span
                            className="table-mapping"
                            style={{ color: getMappingTypeColor(col.mappingType) }}
                          >
                            {getMappingTypeLabel(col.mappingType)}
                          </span>
                        ) : '-'}
                      </td>
                      <td>
                        <div className="table-keys">
                          {col.isId && <span className="table-key pk">PK</span>}
                          {col.isForeignKey && <span className="table-key fk">FK</span>}
                          {!col.isId && !col.isForeignKey && '-'}
                        </div>
                      </td>
                      <td>
                        {col.foreignKeyTarget ? (
                          <span className="table-ref">
                            {col.foreignKeyTarget.sourceName}.{col.foreignKeyTarget.field}
                          </span>
                        ) : '-'}
                      </td>
                      <td>
                        <code className="table-sample">{col.samples[0] || '-'}</code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="modal-actions">
              <button className="btn btn-secondary" onClick={() => setPreviewSource(null)}>
                닫기
              </button>
            </div>
          </div>
        </div>
      )}

      <style>{`
        .ontology-manager-v4 {
          display: flex;
          flex-direction: column;
          height: calc(100vh - 180px);
          min-height: 600px;
          gap: 16px;
          background: #f1f5f9;
          padding: 20px;
          border-radius: 20px;
        }

        /* ===== 툴바 ===== */
        .ontology-toolbar {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 12px 20px;
          background: white;
          border: 1px solid #e2e8f0;
          border-radius: 16px;
          box-shadow: 0 2px 8px rgba(0,0,0,0.06);
        }

        .toolbar-left, .toolbar-right {
          display: flex;
          align-items: center;
          gap: 12px;
        }

        .toolbar-divider {
          width: 1px;
          height: 28px;
          background: var(--border-color);
        }

        .view-switcher {
          display: flex;
          background: #f1f5f9;
          border-radius: 12px;
          padding: 4px;
          border: 1px solid #e2e8f0;
        }

        .view-btn {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 10px 16px;
          border: none;
          background: transparent;
          border-radius: 8px;
          cursor: pointer;
          font-size: 13px;
          font-weight: 500;
          color: var(--text-secondary);
          transition: all 0.2s ease;
        }

        .view-btn:hover {
          color: var(--text-primary);
          background: var(--bg-tertiary);
        }

        .view-btn.active {
          background: linear-gradient(135deg, #6366f1 0%, #4f46e5 100%);
          color: white;
          box-shadow: 0 2px 8px rgba(99, 102, 241, 0.4);
          border: 1px solid #4f46e5;
        }

        .search-box {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 10px 16px;
          background: var(--bg-primary);
          border: 1px solid var(--border-color);
          border-radius: 12px;
          min-width: 240px;
          transition: all 0.2s ease;
        }

        .search-box:focus-within {
          border-color: var(--primary-color);
          box-shadow: 0 0 0 3px var(--primary-color)15;
        }

        .search-box input {
          border: none;
          background: transparent;
          outline: none;
          font-size: 14px;
          flex: 1;
          color: var(--text-primary);
        }

        .search-box input::placeholder {
          color: var(--text-tertiary);
        }

        .clear-btn {
          display: flex;
          padding: 4px;
          border: none;
          background: var(--bg-tertiary);
          border-radius: 6px;
          cursor: pointer;
          color: var(--text-tertiary);
          transition: all 0.15s;
        }

        .clear-btn:hover {
          background: var(--text-tertiary);
          color: white;
        }

        .filter-checkbox {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 8px 12px;
          background: var(--bg-primary);
          border: 1px solid var(--border-color);
          border-radius: 10px;
          font-size: 13px;
          color: var(--text-secondary);
          cursor: pointer;
          transition: all 0.2s;
        }

        .filter-checkbox:hover {
          border-color: var(--primary-color);
        }

        .filter-checkbox input {
          cursor: pointer;
          accent-color: var(--primary-color);
        }

        .toolbar-actions {
          display: flex;
          gap: 8px;
        }

        .toolbar-btn {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 8px 14px;
          border: 1px solid var(--border-color);
          background: var(--bg-primary);
          border-radius: 10px;
          font-size: 13px;
          font-weight: 500;
          color: var(--text-secondary);
          cursor: pointer;
          transition: all 0.2s;
        }

        .toolbar-btn:hover {
          border-color: var(--primary-color);
          color: var(--primary-color);
          background: var(--primary-color)08;
        }

        .toolbar-btn.icon-only {
          padding: 8px;
        }

        .toolbar-btn.primary {
          background: var(--primary-color);
          border-color: var(--primary-color);
          color: white;
        }

        .toolbar-btn.primary:hover {
          background: var(--primary-hover);
          transform: translateY(-1px);
          box-shadow: 0 4px 12px rgba(99, 102, 241, 0.3);
        }

        .zoom-controls {
          display: flex;
          align-items: center;
          gap: 8px;
        }

        .zoom-value {
          font-size: 12px;
          font-weight: 600;
          color: var(--text-secondary);
          min-width: 44px;
          text-align: center;
        }

        /* ===== 메인 레이아웃 ===== */
        .ontology-main {
          flex: 1;
          overflow: hidden;
          background: white;
          border: 1px solid #e2e8f0;
          border-radius: 16px;
          box-shadow: 0 4px 20px rgba(0,0,0,0.06);
        }

        /* ===== 트리 뷰 ===== */
        .tree-layout {
          display: flex;
          height: 100%;
        }

        .tree-panel {
          flex: 1;
          overflow: auto;
          padding: 24px;
          background: #f8fafc;
        }

        .tree-root {
          background: white;
          border: 1px solid #e2e8f0;
          border-radius: 16px;
          overflow: hidden;
          box-shadow: 0 2px 12px rgba(0,0,0,0.06);
        }

        .tree-root-header {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 16px 20px;
          background: linear-gradient(135deg, var(--primary-color)08 0%, var(--primary-color)03 100%);
          border-bottom: 1px solid var(--border-color);
          cursor: pointer;
          font-weight: 600;
          font-size: 15px;
          color: var(--text-primary);
          transition: background 0.2s;
        }

        .tree-root-header:hover {
          background: linear-gradient(135deg, var(--primary-color)12 0%, var(--primary-color)06 100%);
        }

        .tree-root-header svg:first-child {
          color: var(--text-tertiary);
        }

        .tree-root-header svg:nth-child(2) {
          color: var(--primary-color);
        }

        .tree-root-count {
          margin-left: auto;
          font-size: 12px;
          font-weight: 500;
          color: var(--text-tertiary);
          background: var(--bg-tertiary);
          padding: 4px 12px;
          border-radius: 20px;
        }

        .tree-root-children {
          padding: 16px;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }

        .tree-source-container {
          background: var(--bg-secondary);
          border: 1px solid var(--border-color);
          border-radius: 12px;
          overflow: hidden;
          transition: all 0.2s ease;
        }

        .tree-source-container:hover {
          border-color: var(--primary-color)40;
          box-shadow: 0 4px 16px rgba(0,0,0,0.06);
        }

        .tree-source-card {
          padding: 16px;
          cursor: pointer;
          transition: background 0.15s;
        }

        .tree-source-card:hover {
          background: var(--bg-tertiary);
        }

        .tree-source-card.selected {
          background: var(--primary-color)08;
          border-left: 3px solid var(--primary-color);
        }

        .tree-source-header {
          display: flex;
          align-items: center;
          gap: 12px;
        }

        .tree-expand-btn {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 28px;
          height: 28px;
          border: none;
          background: var(--bg-tertiary);
          border-radius: 8px;
          cursor: pointer;
          color: var(--text-secondary);
          transition: all 0.15s;
        }

        .tree-expand-btn:hover {
          background: var(--primary-color);
          color: white;
        }

        .tree-source-icon {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 40px;
          height: 40px;
          background: linear-gradient(135deg, #10b98120 0%, #10b98110 100%);
          border-radius: 10px;
          color: #10b981;
        }

        .tree-source-info {
          flex: 1;
        }

        .tree-source-name {
          font-weight: 600;
          font-size: 15px;
          color: var(--text-primary);
        }

        .tree-source-meta {
          display: flex;
          gap: 12px;
          margin-top: 4px;
        }

        .meta-item {
          display: flex;
          align-items: center;
          gap: 4px;
          font-size: 12px;
          color: var(--text-tertiary);
        }

        .meta-item.pk {
          color: #3b82f6;
        }

        .meta-item.fk {
          color: #f59e0b;
        }

        .meta-item.ts {
          color: #8b5cf6;
        }

        .tree-source-status {
          display: flex;
        }

        .status-indicator {
          width: 10px;
          height: 10px;
          border-radius: 50%;
          background: var(--text-tertiary);
        }

        .status-indicator.connected {
          background: #10b981;
          box-shadow: 0 0 8px #10b98160;
        }

        .tree-source-action {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 36px;
          height: 36px;
          border: 1px solid var(--border-color);
          background: var(--bg-primary);
          border-radius: 10px;
          cursor: pointer;
          color: var(--text-secondary);
          opacity: 0;
          transition: all 0.2s;
        }

        .tree-source-card:hover .tree-source-action {
          opacity: 1;
        }

        .tree-source-action:hover {
          border-color: var(--primary-color);
          color: var(--primary-color);
          background: var(--primary-color)08;
        }

        .tree-source-relations {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: 12px;
          padding-top: 12px;
          border-top: 1px dashed var(--border-color);
        }

        .relation-chip {
          display: flex;
          align-items: center;
          gap: 4px;
          padding: 4px 10px;
          background: var(--primary-color)10;
          border-radius: 20px;
          font-size: 11px;
          font-weight: 500;
          color: var(--primary-color);
        }

        .tree-source-fields {
          padding: 0 16px 16px;
        }

        .tree-field-row {
          display: flex;
          align-items: center;
          padding: 10px 12px;
          margin-left: 20px;
          border-radius: 8px;
          cursor: pointer;
          transition: all 0.15s;
        }

        .tree-field-row:hover {
          background: var(--bg-tertiary);
        }

        .tree-field-row.selected {
          background: var(--primary-color)10;
        }

        .tree-field-row.key-field {
          background: var(--bg-primary);
          border: 1px solid var(--border-color);
          margin-bottom: 4px;
        }

        .tree-field-connector {
          display: flex;
          align-items: center;
          width: 24px;
          height: 24px;
          position: relative;
        }

        .connector-line {
          position: absolute;
          left: 0;
          width: 12px;
          height: 1px;
          background: var(--border-color);
        }

        .connector-dot {
          position: absolute;
          left: 10px;
          width: 8px;
          height: 8px;
          border: 2px solid;
          border-radius: 50%;
          background: var(--bg-primary);
        }

        .tree-field-content {
          display: flex;
          align-items: center;
          gap: 8px;
          flex: 1;
        }

        .field-type-icon {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 24px;
          height: 24px;
          background: currentColor;
          background: color-mix(in srgb, currentColor 10%, transparent);
          border-radius: 6px;
        }

        .tree-field-name {
          font-size: 13px;
          font-weight: 500;
          color: var(--text-primary);
        }

        .tree-field-badges {
          display: flex;
          gap: 6px;
        }

        .field-badge {
          display: flex;
          align-items: center;
          gap: 3px;
          padding: 3px 8px;
          border-radius: 6px;
          font-size: 10px;
          font-weight: 600;
        }

        .field-badge.pk {
          background: #3b82f620;
          color: #3b82f6;
        }

        .field-badge.fk {
          background: #f59e0b20;
          color: #f59e0b;
        }

        .field-badge.mapping {
          font-weight: 500;
        }

        .field-fk-target {
          margin-left: auto;
          font-size: 11px;
          color: var(--text-tertiary);
          font-style: italic;
        }

        .tree-child-source {
          margin-top: 12px;
          margin-left: 32px;
          padding-left: 16px;
          border-left: 2px solid var(--primary-color)30;
        }

        /* ===== 상세 패널 ===== */
        .detail-panel {
          width: 320px;
          background: var(--bg-secondary);
          border-left: 1px solid var(--border-color);
          display: flex;
          flex-direction: column;
        }

        .detail-panel-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 20px;
          border-bottom: 1px solid var(--border-color);
          background: linear-gradient(135deg, var(--bg-tertiary) 0%, var(--bg-secondary) 100%);
        }

        .detail-title {
          display: flex;
          align-items: center;
          gap: 10px;
          font-weight: 600;
          font-size: 15px;
        }

        .detail-field-icon {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 28px;
          height: 28px;
          background: currentColor;
          background: color-mix(in srgb, currentColor 15%, transparent);
          border-radius: 8px;
        }

        .detail-close {
          display: flex;
          padding: 8px;
          border: none;
          background: transparent;
          cursor: pointer;
          color: var(--text-tertiary);
          border-radius: 8px;
          transition: all 0.15s;
        }

        .detail-close:hover {
          background: var(--bg-tertiary);
          color: var(--text-primary);
        }

        .detail-panel-body {
          flex: 1;
          overflow-y: auto;
          padding: 20px;
        }

        .detail-section {
          margin-bottom: 20px;
        }

        .detail-label {
          font-size: 11px;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.5px;
          color: var(--text-tertiary);
          margin-bottom: 8px;
        }

        .detail-status {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 10px 14px;
          background: var(--bg-tertiary);
          border-radius: 10px;
          font-size: 13px;
          font-weight: 500;
        }

        .detail-status.connected {
          background: #10b98115;
          color: #10b981;
        }

        .status-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: currentColor;
        }

        .detail-select {
          width: 100%;
          padding: 12px 14px;
          border: 1px solid var(--border-color);
          border-radius: 10px;
          background: var(--bg-primary);
          font-size: 13px;
          cursor: pointer;
          transition: all 0.2s;
        }

        .detail-select:focus {
          outline: none;
          border-color: var(--primary-color);
          box-shadow: 0 0 0 3px var(--primary-color)15;
        }

        .detail-stats {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 12px;
          margin-bottom: 20px;
        }

        .stat-item {
          text-align: center;
          padding: 16px 12px;
          background: var(--bg-tertiary);
          border-radius: 12px;
        }

        .stat-value {
          display: block;
          font-size: 20px;
          font-weight: 700;
          color: var(--primary-color);
        }

        .stat-label {
          font-size: 10px;
          color: var(--text-tertiary);
          margin-top: 4px;
        }

        .detail-action-btn {
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          padding: 14px;
          border: none;
          background: var(--primary-color);
          color: white;
          border-radius: 12px;
          font-size: 14px;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.2s;
        }

        .detail-action-btn:hover {
          background: var(--primary-hover);
          transform: translateY(-1px);
          box-shadow: 0 4px 12px rgba(99, 102, 241, 0.3);
        }

        .detail-type-badge {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 10px 14px;
          background: color-mix(in srgb, currentColor 10%, transparent);
          border-radius: 10px;
          font-weight: 500;
        }

        .detail-role {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 10px 14px;
          border-radius: 10px;
          font-weight: 500;
        }

        .detail-role.pk {
          background: #3b82f615;
          color: #3b82f6;
        }

        .detail-role.fk {
          background: #f59e0b15;
          color: #f59e0b;
        }

        .detail-reference {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 12px 14px;
          background: var(--bg-tertiary);
          border-radius: 10px;
          font-size: 13px;
        }

        .detail-reference code {
          background: var(--bg-primary);
          padding: 2px 8px;
          border-radius: 4px;
          font-size: 12px;
        }

        .detail-mapping-type {
          font-weight: 600;
          font-size: 14px;
        }

        .detail-sample {
          display: block;
          padding: 12px 14px;
          background: var(--bg-tertiary);
          border-radius: 10px;
          font-size: 12px;
          word-break: break-all;
        }

        /* ===== 다이어그램 뷰 ===== */
        .diagram-panel {
          height: 100%;
          overflow: hidden;
          position: relative;
          background: #f0f4f8;
          background-image:
            linear-gradient(#d1d5db 1px, transparent 1px),
            linear-gradient(90deg, #d1d5db 1px, transparent 1px);
          background-size: 30px 30px;
          background-position: center center;
        }

        /* 범례 */
        .diagram-legend {
          position: absolute;
          top: 20px;
          left: 20px;
          z-index: 10;
          background: white;
          border: 1px solid #e2e8f0;
          border-radius: 12px;
          padding: 16px;
          box-shadow: 0 4px 20px rgba(0,0,0,0.12);
          max-width: 280px;
        }

        .legend-title {
          display: flex;
          align-items: center;
          gap: 8px;
          font-weight: 600;
          font-size: 14px;
          color: var(--text-primary);
          margin-bottom: 8px;
        }

        .legend-title svg {
          color: var(--primary-color);
        }

        .legend-description {
          font-size: 12px;
          color: var(--text-secondary);
          line-height: 1.5;
          margin-bottom: 12px;
          padding-bottom: 12px;
          border-bottom: 1px solid var(--border-color);
        }

        .legend-items {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
        }

        .legend-item {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 11px;
          color: var(--text-secondary);
        }

        .legend-icon {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 20px;
          height: 20px;
          border-radius: 4px;
          font-size: 9px;
          font-weight: 700;
        }

        .legend-icon.pk {
          background: #3b82f620;
          color: #3b82f6;
        }

        .legend-icon.fk {
          background: #f59e0b20;
          color: #f59e0b;
        }

        .legend-icon.ts {
          background: #8b5cf620;
          color: #8b5cf6;
        }

        .legend-icon.connected {
          width: 10px;
          height: 10px;
          border-radius: 50%;
          background: #10b981;
          box-shadow: 0 0 6px #10b98160;
        }

        .diagram-canvas {
          position: absolute;
          width: 100%;
          height: 100%;
          transform-origin: center center;
        }

        .diagram-connections {
          position: absolute;
          width: 100%;
          height: 100%;
          pointer-events: none;
        }

        .connection-path {
          transition: stroke-width 0.2s;
        }

        .connection-group:hover .connection-path {
          stroke-width: 3;
          stroke-dasharray: none;
        }

        /* 연결 라벨 박스 */
        .connection-label-box {
          position: absolute;
          transform: translate(-50%, -50%);
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 6px 12px;
          background: white;
          border: 1px solid #e2e8f0;
          border-radius: 20px;
          box-shadow: 0 2px 8px rgba(0,0,0,0.1);
          font-size: 11px;
          white-space: nowrap;
          z-index: 5;
        }

        .connection-label-box svg {
          color: #6366f1;
          flex-shrink: 0;
        }

        .label-field {
          color: #64748b;
          font-weight: 500;
        }

        .diagram-node {
          position: absolute;
          background: white;
          border: 2px solid #e2e8f0;
          border-radius: 16px;
          cursor: pointer;
          transform: translateX(-50%);
          transition: all 0.2s ease;
          box-shadow: 0 4px 20px rgba(0,0,0,0.1);
          overflow: hidden;
        }

        .diagram-node:hover {
          border-color: #6366f1;
          box-shadow: 0 8px 32px rgba(0,0,0,0.15);
          transform: translateX(-50%) translateY(-2px);
        }

        .diagram-node.selected {
          border-color: #6366f1;
          box-shadow: 0 0 0 4px rgba(99,102,241,0.2), 0 8px 32px rgba(0,0,0,0.15);
        }

        .diagram-node-header {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 14px 16px;
          background: linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%);
          border-bottom: 1px solid #e2e8f0;
        }

        .diagram-node-icon {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 32px;
          height: 32px;
          background: #10b98120;
          border-radius: 8px;
          color: #10b981;
        }

        .diagram-node-title {
          flex: 1;
          font-weight: 600;
          font-size: 14px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .diagram-node-status {
          width: 10px;
          height: 10px;
          border-radius: 50%;
          background: var(--text-tertiary);
        }

        .diagram-node-status.connected {
          background: #10b981;
          box-shadow: 0 0 8px #10b98160;
        }

        .diagram-node-body {
          padding: 12px 16px;
        }

        .diagram-node-field {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 8px 10px;
          border-radius: 8px;
          margin-bottom: 6px;
          font-size: 12px;
        }

        .diagram-node-field.pk {
          background: #3b82f610;
          color: #3b82f6;
        }

        .diagram-node-field.fk {
          background: #f59e0b10;
          color: #f59e0b;
        }

        .diagram-node-field .field-name {
          flex: 1;
          font-weight: 500;
        }

        .diagram-node-field .field-type {
          font-size: 10px;
          color: var(--text-tertiary);
        }

        .diagram-node-more {
          text-align: center;
          font-size: 11px;
          color: var(--text-tertiary);
          padding: 6px;
        }

        .diagram-node-footer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 10px 16px;
          background: var(--bg-tertiary);
          border-top: 1px solid var(--border-color);
          font-size: 11px;
          color: var(--text-secondary);
        }

        .ts-badge {
          background: #8b5cf620;
          color: #8b5cf6;
          padding: 3px 8px;
          border-radius: 10px;
          font-weight: 500;
        }

        .diagram-empty {
          position: absolute;
          top: 50%;
          left: 50%;
          transform: translate(-50%, -50%);
          text-align: center;
          color: var(--text-tertiary);
        }

        /* ===== 카드 뷰 - 온톨로지 계층 ===== */
        .cards-panel {
          height: 100%;
          overflow-y: auto;
          padding: 24px;
          background: #f8fafc;
          display: flex;
          flex-direction: column;
          gap: 24px;
        }

        /* 온톨로지 계층 섹션 */
        .ontology-hierarchy-section {
          background: white;
          border: 1px solid #e2e8f0;
          border-radius: 16px;
          padding: 24px;
          box-shadow: 0 2px 12px rgba(0,0,0,0.06);
        }

        .hierarchy-header {
          display: flex;
          align-items: center;
          gap: 10px;
          margin-bottom: 8px;
        }

        .hierarchy-header svg {
          color: #6366f1;
        }

        .hierarchy-header h3 {
          margin: 0;
          font-size: 18px;
          font-weight: 600;
        }

        .hierarchy-desc {
          color: #64748b;
          font-size: 14px;
          margin: 0 0 24px;
          line-height: 1.5;
        }

        .hierarchy-flow {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 0;
        }

        .hierarchy-level-wrapper {
          display: flex;
          flex-direction: column;
          align-items: center;
          width: 100%;
          max-width: 500px;
        }

        .hierarchy-level-card {
          width: 100%;
          border: 2px solid;
          border-radius: 16px;
          overflow: hidden;
          transition: all 0.2s ease;
        }

        .hierarchy-level-card:hover {
          transform: translateY(-2px);
          box-shadow: 0 8px 24px rgba(0,0,0,0.1);
        }

        .level-header {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 16px;
        }

        .level-icon {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 44px;
          height: 44px;
          border-radius: 12px;
          flex-shrink: 0;
        }

        .level-info {
          flex: 1;
        }

        .level-info h4 {
          margin: 0;
          font-size: 16px;
          font-weight: 600;
        }

        .level-info span {
          font-size: 12px;
          color: #64748b;
        }

        .level-badge {
          padding: 4px 10px;
          border-radius: 20px;
          font-size: 11px;
          font-weight: 700;
          color: white;
        }

        .level-content {
          padding: 0 16px 12px;
        }

        .level-example {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 12px;
          margin-bottom: 10px;
          padding: 8px 12px;
          background: rgba(255,255,255,0.6);
          border-radius: 8px;
        }

        .example-label {
          color: #94a3b8;
          font-weight: 500;
        }

        .example-text {
          color: #64748b;
        }

        .level-sources {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .level-source-chip {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 6px 12px;
          background: white;
          border: 1px solid #e2e8f0;
          border-radius: 20px;
          font-size: 12px;
          font-weight: 500;
          color: #334155;
        }

        .level-source-chip svg {
          color: #10b981;
        }

        .level-empty {
          font-size: 12px;
          color: #94a3b8;
          font-style: italic;
          padding: 8px 12px;
          background: rgba(255,255,255,0.4);
          border-radius: 8px;
          text-align: center;
        }

        .level-db-class {
          padding: 8px 16px;
          background: rgba(0,0,0,0.03);
          border-top: 1px dashed rgba(0,0,0,0.1);
        }

        .level-db-class code {
          font-size: 10px;
          color: #64748b;
        }

        /* 연결선 */
        .hierarchy-connector {
          display: flex;
          flex-direction: column;
          align-items: center;
          height: 50px;
          position: relative;
        }

        .hierarchy-connector .connector-line {
          width: 2px;
          height: 100%;
          background: linear-gradient(180deg, #c7d2fe 0%, #a5b4fc 100%);
        }

        .hierarchy-connector .connector-arrow {
          position: absolute;
          bottom: 0;
          color: #6366f1;
        }

        .hierarchy-connector .connector-label {
          position: absolute;
          left: calc(50% + 16px);
          top: 50%;
          transform: translateY(-50%);
          font-size: 10px;
          color: #94a3b8;
          font-style: italic;
          background: #f8fafc;
          padding: 2px 6px;
          border-radius: 4px;
        }

        /* 데이터 소스 섹션 */
        .datasource-section {
          background: white;
          border: 1px solid #e2e8f0;
          border-radius: 16px;
          padding: 20px;
          box-shadow: 0 2px 12px rgba(0,0,0,0.06);
        }

        .datasource-header {
          display: flex;
          align-items: center;
          gap: 10px;
          margin-bottom: 16px;
        }

        .datasource-header svg {
          color: #10b981;
        }

        .datasource-header h3 {
          flex: 1;
          margin: 0;
          font-size: 16px;
          font-weight: 600;
        }

        .datasource-count {
          background: #10b981;
          color: white;
          padding: 4px 12px;
          border-radius: 20px;
          font-size: 12px;
          font-weight: 600;
        }

        .datasource-list {
          display: flex;
          flex-direction: column;
          gap: 12px;
        }

        .datasource-card {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 16px;
          background: #f8fafc;
          border: 1px solid #e2e8f0;
          border-radius: 12px;
          transition: all 0.2s ease;
        }

        .datasource-card:hover {
          border-color: #6366f1;
          background: #fafbff;
        }

        .datasource-card-left {
          display: flex;
          align-items: center;
          gap: 14px;
        }

        .datasource-icon {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 40px;
          height: 40px;
          background: #10b98120;
          border-radius: 10px;
          color: #10b981;
        }

        .datasource-info h4 {
          margin: 0 0 4px;
          font-size: 14px;
          font-weight: 600;
        }

        .datasource-meta {
          display: flex;
          gap: 12px;
          font-size: 12px;
          color: #64748b;
        }

        .datasource-meta .ts {
          color: #8b5cf6;
          font-weight: 500;
        }

        .datasource-card-right {
          display: flex;
          align-items: center;
          gap: 12px;
        }

        .level-select {
          padding: 8px 12px;
          border: 2px solid #e2e8f0;
          border-radius: 10px;
          font-size: 13px;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.2s ease;
          min-width: 120px;
        }

        .level-select:focus {
          outline: none;
          border-color: #6366f1;
        }

        .datasource-action {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 36px;
          height: 36px;
          border: 1px solid #e2e8f0;
          background: white;
          border-radius: 8px;
          cursor: pointer;
          color: #64748b;
          transition: all 0.2s ease;
        }

        .datasource-action:hover {
          border-color: #6366f1;
          color: #6366f1;
          background: #eef2ff;
        }

        /* Legacy source-card styles for compatibility */
        .source-card-icon {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 44px;
          height: 44px;
          background: linear-gradient(135deg, #10b98125 0%, #10b98110 100%);
          border-radius: 12px;
          color: #10b981;
        }

        .source-card-title {
          flex: 1;
        }

        .source-card-title h4 {
          margin: 0;
          font-size: 16px;
          font-weight: 600;
        }

        .source-card-status {
          display: inline-flex;
          align-items: center;
          font-size: 11px;
          font-weight: 500;
          margin-top: 4px;
          color: var(--text-tertiary);
        }

        .source-card-status.connected {
          color: #10b981;
        }

        .source-card-status.connected::before {
          content: '';
          width: 6px;
          height: 6px;
          background: #10b981;
          border-radius: 50%;
          margin-right: 6px;
        }

        .source-card-action {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 40px;
          height: 40px;
          border: 1px solid var(--border-color);
          background: var(--bg-primary);
          border-radius: 10px;
          cursor: pointer;
          color: var(--text-secondary);
          transition: all 0.2s;
        }

        .source-card-action:hover {
          border-color: var(--primary-color);
          color: var(--primary-color);
          background: var(--primary-color)08;
        }

        .source-card-body {
          padding: 18px 20px;
        }

        .card-field-row {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 12px 14px;
          background: var(--bg-secondary);
          border-radius: 10px;
          margin-bottom: 10px;
        }

        .card-field-row.pk {
          background: linear-gradient(135deg, #3b82f612 0%, #3b82f608 100%);
          border-left: 3px solid #3b82f6;
        }

        .card-field-row.fk {
          background: linear-gradient(135deg, #f59e0b12 0%, #f59e0b08 100%);
          border-left: 3px solid #f59e0b;
        }

        .card-field-badge {
          padding: 4px 8px;
          border-radius: 6px;
          font-size: 10px;
          font-weight: 700;
        }

        .card-field-row.pk .card-field-badge {
          background: #3b82f6;
          color: white;
        }

        .card-field-row.fk .card-field-badge {
          background: #f59e0b;
          color: white;
        }

        .card-field-info {
          flex: 1;
          display: flex;
          align-items: center;
          gap: 8px;
        }

        .card-field-name {
          font-weight: 600;
          font-size: 13px;
        }

        .card-field-type, .card-field-target {
          font-size: 11px;
          color: var(--text-tertiary);
        }

        .card-ts-section {
          margin-top: 14px;
          padding-top: 14px;
          border-top: 1px dashed var(--border-color);
        }

        .card-ts-label {
          font-size: 11px;
          font-weight: 600;
          color: var(--text-tertiary);
          margin-bottom: 10px;
        }

        .card-ts-list {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .card-ts-chip {
          padding: 5px 10px;
          background: #8b5cf615;
          color: #8b5cf6;
          border-radius: 20px;
          font-size: 11px;
          font-weight: 500;
        }

        .card-ts-more {
          padding: 5px 10px;
          background: var(--bg-tertiary);
          color: var(--text-tertiary);
          border-radius: 20px;
          font-size: 11px;
        }

        .source-card-footer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 14px 20px;
          background: var(--bg-tertiary);
          border-top: 1px solid var(--border-color);
        }

        .card-stats {
          display: flex;
          gap: 12px;
          font-size: 12px;
          color: var(--text-secondary);
        }

        .card-relation {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 12px;
          color: var(--primary-color);
          font-weight: 500;
        }

        /* ===== 관계 패널 ===== */
        .relations-panel {
          background: var(--bg-primary);
          border: 1px solid var(--border-color);
          border-radius: 16px;
          overflow: hidden;
        }

        .relations-header {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 18px 20px;
          background: linear-gradient(135deg, var(--bg-tertiary) 0%, var(--bg-secondary) 100%);
          border-bottom: 1px solid var(--border-color);
        }

        .relations-header h3 {
          flex: 1;
          margin: 0;
          font-size: 15px;
        }

        .relations-count {
          background: var(--primary-color);
          color: white;
          padding: 4px 12px;
          border-radius: 20px;
          font-size: 12px;
          font-weight: 600;
        }

        .relations-list {
          padding: 16px;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }

        .relation-item {
          display: flex;
          align-items: center;
          gap: 16px;
          padding: 14px 18px;
          background: var(--bg-secondary);
          border-radius: 12px;
          transition: all 0.15s;
        }

        .relation-item:hover {
          background: var(--bg-tertiary);
        }

        .relation-source, .relation-target {
          display: flex;
          align-items: center;
          gap: 8px;
          flex: 1;
        }

        .relation-name {
          font-weight: 600;
          font-size: 13px;
        }

        .relation-source code, .relation-target code {
          background: var(--bg-tertiary);
          padding: 3px 8px;
          border-radius: 6px;
          font-size: 11px;
          color: var(--text-secondary);
        }

        .relation-arrow {
          color: var(--primary-color);
        }

        .relation-auto {
          padding: 5px 12px;
          background: #10b98120;
          color: #10b981;
          border-radius: 20px;
          font-size: 11px;
          font-weight: 600;
        }

        .relation-delete {
          display: flex;
          padding: 8px;
          border: none;
          background: transparent;
          cursor: pointer;
          color: var(--text-tertiary);
          border-radius: 8px;
          transition: all 0.15s;
        }

        .relation-delete:hover {
          background: #ef444420;
          color: #ef4444;
        }

        /* ===== 빈 상태 ===== */
        .panel-empty, .ontology-empty-state {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          padding: 60px 20px;
          text-align: center;
          color: var(--text-tertiary);
        }

        .panel-empty p, .ontology-empty-state h3 {
          margin: 16px 0 8px;
          font-size: 16px;
          color: var(--text-secondary);
        }

        .panel-empty span, .ontology-empty-state p {
          font-size: 13px;
        }

        .empty-icon {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 80px;
          height: 80px;
          background: var(--bg-tertiary);
          border-radius: 50%;
          margin-bottom: 16px;
        }

        .empty-icon.loading svg {
          animation: spin 1s linear infinite;
        }

        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }

        /* ===== 모달 ===== */
        .modal-backdrop {
          position: fixed;
          inset: 0;
          background: rgba(0, 0, 0, 0.6);
          backdrop-filter: blur(4px);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 1000;
        }

        .modal-content {
          background: var(--bg-primary);
          border-radius: 20px;
          box-shadow: 0 20px 60px rgba(0,0,0,0.3);
          max-width: 520px;
          width: 90%;
          max-height: 85vh;
          overflow: hidden;
          display: flex;
          flex-direction: column;
        }

        .modal-content.modal-large {
          max-width: 960px;
        }

        .modal-header {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 20px 24px;
          background: linear-gradient(135deg, var(--bg-secondary) 0%, var(--bg-tertiary) 100%);
          border-bottom: 1px solid var(--border-color);
        }

        .modal-header h2 {
          flex: 1;
          margin: 0;
          font-size: 18px;
        }

        .modal-close {
          display: flex;
          padding: 8px;
          border: none;
          background: transparent;
          cursor: pointer;
          color: var(--text-tertiary);
          border-radius: 10px;
          transition: all 0.15s;
        }

        .modal-close:hover {
          background: var(--bg-tertiary);
          color: var(--text-primary);
        }

        .modal-desc {
          padding: 16px 24px;
          color: var(--text-secondary);
          border-bottom: 1px solid var(--border-color);
        }

        .modal-form {
          display: flex;
          align-items: flex-end;
          gap: 20px;
          padding: 24px;
        }

        .form-group {
          flex: 1;
        }

        .form-group label {
          display: block;
          font-size: 12px;
          font-weight: 600;
          margin-bottom: 8px;
          color: var(--text-secondary);
        }

        .form-group select {
          width: 100%;
          padding: 12px 14px;
          border: 1px solid var(--border-color);
          border-radius: 10px;
          background: var(--bg-secondary);
          font-size: 13px;
        }

        .form-arrow {
          color: var(--text-tertiary);
          padding-bottom: 12px;
        }

        .modal-actions {
          display: flex;
          justify-content: flex-end;
          gap: 12px;
          padding: 20px 24px;
          background: var(--bg-secondary);
          border-top: 1px solid var(--border-color);
        }

        /* ===== 필드 테이블 ===== */
        .field-table-container {
          flex: 1;
          overflow: auto;
          padding: 0 24px;
        }

        .field-table {
          width: 100%;
          border-collapse: collapse;
          font-size: 13px;
        }

        .field-table th,
        .field-table td {
          padding: 14px 16px;
          text-align: left;
          border-bottom: 1px solid var(--border-color);
        }

        .field-table th {
          background: var(--bg-secondary);
          font-weight: 600;
          font-size: 12px;
          color: var(--text-secondary);
          position: sticky;
          top: 0;
        }

        .field-table tr.key-row {
          background: var(--primary-color)05;
        }

        .table-field-name {
          display: flex;
          align-items: center;
          gap: 10px;
          font-weight: 500;
        }

        .table-field-name .field-icon {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 24px;
          height: 24px;
          background: currentColor;
          background: color-mix(in srgb, currentColor 12%, transparent);
          border-radius: 6px;
        }

        .table-type {
          font-weight: 500;
        }

        .table-mapping {
          font-weight: 500;
        }

        .table-keys {
          display: flex;
          gap: 6px;
        }

        .table-key {
          padding: 3px 8px;
          border-radius: 6px;
          font-size: 10px;
          font-weight: 700;
        }

        .table-key.pk {
          background: #3b82f620;
          color: #3b82f6;
        }

        .table-key.fk {
          background: #f59e0b20;
          color: #f59e0b;
        }

        .table-ref {
          font-family: monospace;
          font-size: 11px;
          color: var(--primary-color);
        }

        .table-sample {
          font-size: 11px;
          color: var(--text-secondary);
          max-width: 150px;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
      `}</style>
    </div>
  );
}
