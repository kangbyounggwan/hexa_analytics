import { useState, useEffect, useRef, useMemo } from 'react';
import { Layers, Database, Plus, LogIn, RefreshCw, Trash2, GripVertical, Save, Eye, Package, ArrowDown, Settings2, Clock, Boxes, Calendar, Zap, PenTool, MousePointerClick, Download, X, ChevronRight, FolderTree, Code, Edit3, ChevronDown, Table, BarChart3, List } from 'lucide-react';
import { useAuth } from '../App';
import {
  getDataSources,
  getFieldConfigurations,
  getAssembledStructures,
  saveAssembledStructure,
  deleteAssembledStructure,
  updateCollectionSettings,
  getAssembledData,
  type DataNode,
  type AssembledStructure,
  type CollectionSettings,
  type AccumulationRule,
  type AssembledData,
} from '../services/dataSourceService';
import type { DataSourceConfig, AnalysisField } from '../types';
import './DataAssemblePage.css';

export default function DataAssemblePage() {
  const { user, showLoginModal } = useAuth();
  const [dataSources, setDataSources] = useState<DataSourceConfig[]>([]);
  const [fieldConfigsMap, setFieldConfigsMap] = useState<Record<string, AnalysisField[]>>({});
  const [loading, setLoading] = useState(true);

  // 조립 상태
  const [assembledStructures, setAssembledStructures] = useState<AssembledStructure[]>([]);
  const [editingStructure, setEditingStructure] = useState<AssembledStructure | null>(null);
  const [showEditor, setShowEditor] = useState(false);

  // 사이드바 미리보기
  const [selectedStructure, setSelectedStructure] = useState<AssembledStructure | null>(null);

  // 편집 중인 구조
  const [structureName, setStructureName] = useState('');
  const [structureDesc, setStructureDesc] = useState('');
  const [rootNode, setRootNode] = useState<DataNode>({
    id: crypto.randomUUID(),
    type: 'object',
    name: 'root',
    children: [],
  });

  // 노드 드래그 상태
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  // 순서 변경용 드롭 위치 (parentId:index 형식)
  const [dropPosition, setDropPosition] = useState<string | null>(null);

  // 패널 리사이즈 상태
  const [sourcePanelWidth, setSourcePanelWidth] = useState(280);
  const [previewPanelWidth, setPreviewPanelWidth] = useState(340);
  const [resizingPanel, setResizingPanel] = useState<'source' | 'preview' | null>(null);

  // 수집 설정 모달 상태
  const [showCollectionModal, setShowCollectionModal] = useState(false);
  const [collectionTarget, setCollectionTarget] = useState<AssembledStructure | null>(null);
  const [collectionEnabled, setCollectionEnabled] = useState(false);
  const [collectionSettings, setCollectionSettings] = useState<CollectionSettings>({
    triggerType: 'interval',
    triggerInterval: 300,
    accumulationRules: [],
  });
  const [savingCollection, setSavingCollection] = useState(false);
  const [selectedRuleNodeId, setSelectedRuleNodeId] = useState<string | null>(null);

  // 수집된 데이터 뷰어 상태
  const [showDataViewer, setShowDataViewer] = useState(false);
  const [viewerTarget, setViewerTarget] = useState<AssembledStructure | null>(null);
  const [collectedData, setCollectedData] = useState<AssembledData[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [viewerMode, setViewerMode] = useState<'table' | 'json' | 'latest'>('table');
  const [expandedRecords, setExpandedRecords] = useState<Set<string>>(new Set());
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 30;

  // 자동 스크롤용 ref
  const leftPanelRef = useRef<HTMLDivElement>(null);
  const rightPanelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!user) {
      showLoginModal();
      return;
    }
    loadData();
  }, [user, showLoginModal]);

  // 선택된 노드로 자동 스크롤
  useEffect(() => {
    if (!selectedRuleNodeId || !showCollectionModal) return;

    // 양쪽 패널에서 해당 요소 찾아 스크롤
    setTimeout(() => {
      // 왼쪽 패널 (축적 규칙)
      const leftElement = leftPanelRef.current?.querySelector(`[data-node-id="${selectedRuleNodeId}"]`);
      if (leftElement) {
        leftElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }

      // 오른쪽 패널 (구조 트리)
      const rightElement = rightPanelRef.current?.querySelector(`[data-node-id="${selectedRuleNodeId}"]`);
      if (rightElement) {
        rightElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 50);
  }, [selectedRuleNodeId, showCollectionModal]);

  const loadData = async () => {
    if (!user) return;

    try {
      setLoading(true);
      const sources = await getDataSources(user.id);
      setDataSources(sources);

      // 각 소스의 필드 설정 로드
      const configsMap: Record<string, AnalysisField[]> = {};
      await Promise.all(
        sources.map(async (source) => {
          try {
            const fields = await getFieldConfigurations(source.id);
            configsMap[source.id] = fields;
          } catch {
            configsMap[source.id] = [];
          }
        })
      );
      setFieldConfigsMap(configsMap);

      // 저장된 구조 로드
      const structures = await getAssembledStructures(user.id);
      setAssembledStructures(structures);
    } catch (error) {
      console.error('데이터 로드 실패:', error);
    } finally {
      setLoading(false);
    }
  };

  // 새 구조 생성 시작
  const handleNewStructure = () => {
    setEditingStructure(null);
    setStructureName('새 데이터 구조');
    setStructureDesc('');
    setRootNode({
      id: crypto.randomUUID(),
      type: 'object',
      name: 'data',
      children: [],
    });
    setShowEditor(true);
  };

  // 노드에 자식 추가
  const addChildNode = (parentId: string, nodeType: 'object' | 'array' | 'field') => {
    const newNode: DataNode = {
      id: crypto.randomUUID(),
      type: nodeType,
      name: nodeType === 'object' ? 'newObject' : nodeType === 'array' ? 'items' : 'field',
      children: nodeType !== 'field' ? [] : undefined,
    };

    setRootNode(prev => addNodeToTree(prev, parentId, newNode));
  };

  // 트리에 노드 추가 (재귀)
  const addNodeToTree = (node: DataNode, parentId: string, newNode: DataNode): DataNode => {
    if (node.id === parentId) {
      return {
        ...node,
        children: [...(node.children || []), newNode],
      };
    }
    if (node.children) {
      return {
        ...node,
        children: node.children.map(child => addNodeToTree(child, parentId, newNode)),
      };
    }
    return node;
  };

  // 노드 삭제
  const removeNode = (nodeId: string) => {
    setRootNode(prev => removeNodeFromTree(prev, nodeId));
  };

  const removeNodeFromTree = (node: DataNode, nodeId: string): DataNode => {
    if (node.children) {
      return {
        ...node,
        children: node.children
          .filter(child => child.id !== nodeId)
          .map(child => removeNodeFromTree(child, nodeId)),
      };
    }
    return node;
  };

  // 노드 업데이트
  const updateNode = (nodeId: string, updates: Partial<DataNode>) => {
    setRootNode(prev => updateNodeInTree(prev, nodeId, updates));
  };

  const updateNodeInTree = (node: DataNode, nodeId: string, updates: Partial<DataNode>): DataNode => {
    if (node.id === nodeId) {
      return { ...node, ...updates };
    }
    if (node.children) {
      return {
        ...node,
        children: node.children.map(child => updateNodeInTree(child, nodeId, updates)),
      };
    }
    return node;
  };

  // 소스에서 필드 드래그 시작
  const handleDragStart = (e: React.DragEvent, sourceId: string, sourceName: string, field: AnalysisField) => {
    e.dataTransfer.setData('application/json', JSON.stringify({
      sourceId,
      sourceName,
      fieldKey: field.key,
      fieldType: field.type,
    }));
  };

  // 노드에 드롭
  const handleDrop = (e: React.DragEvent, parentId: string) => {
    e.preventDefault();
    const data = JSON.parse(e.dataTransfer.getData('application/json'));

    const newNode: DataNode = {
      id: crypto.randomUUID(),
      type: 'field',
      name: data.fieldKey.split('.').pop() || data.fieldKey,
      sourceId: data.sourceId,
      sourceName: data.sourceName,
      fieldKey: data.fieldKey,
    };

    setRootNode(prev => addNodeToTree(prev, parentId, newNode));
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  // 노드 드래그 시작 (트리 내 이동용)
  const handleNodeDragStart = (e: React.DragEvent, nodeId: string) => {
    e.stopPropagation();
    setDraggingNodeId(nodeId);
    e.dataTransfer.setData('text/plain', nodeId);
    e.dataTransfer.effectAllowed = 'move';
  };

  // 노드 드래그 종료
  const handleNodeDragEnd = () => {
    setDraggingNodeId(null);
    setDropTargetId(null);
    setDropPosition(null);
  };

  // 노드 위에 드래그 오버
  const handleNodeDragOver = (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    e.stopPropagation();

    // 자기 자신 위에는 드롭 불가
    if (draggingNodeId === targetId) return;

    // 자식 노드 위에는 드롭 불가 (순환 참조 방지)
    if (draggingNodeId && isDescendant(rootNode, draggingNodeId, targetId)) return;

    setDropTargetId(targetId);
    e.dataTransfer.dropEffect = 'move';
  };

  // 노드 드래그 리브
  const handleNodeDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDropTargetId(null);
    setDropPosition(null);
  };

  // 순서 변경 드롭 존 이벤트
  const handlePositionDragOver = (e: React.DragEvent, parentId: string, index: number) => {
    e.preventDefault();
    e.stopPropagation();
    if (!draggingNodeId) return;
    setDropPosition(`${parentId}:${index}`);
    setDropTargetId(null);
    e.dataTransfer.dropEffect = 'move';
  };

  const handlePositionDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDropPosition(null);
  };

  const handlePositionDrop = (e: React.DragEvent, parentId: string, index: number) => {
    e.preventDefault();
    e.stopPropagation();

    if (!draggingNodeId) {
      setDropPosition(null);
      return;
    }

    // 자식 노드로 이동 방지
    if (isDescendant(rootNode, draggingNodeId, parentId)) {
      setDropPosition(null);
      return;
    }

    // 노드를 특정 위치로 이동
    setRootNode(prev => moveNodeToPosition(prev, draggingNodeId, parentId, index));
    setDraggingNodeId(null);
    setDropTargetId(null);
    setDropPosition(null);
  };

  // 노드 드롭 (이동)
  const handleNodeDrop = (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    e.stopPropagation();

    if (!draggingNodeId || draggingNodeId === targetId) {
      setDropTargetId(null);
      return;
    }

    // 자식 노드로 이동 방지
    if (isDescendant(rootNode, draggingNodeId, targetId)) {
      setDropTargetId(null);
      return;
    }

    // 노드 이동 실행
    setRootNode(prev => moveNode(prev, draggingNodeId, targetId));
    setDraggingNodeId(null);
    setDropTargetId(null);
  };

  // 특정 노드가 다른 노드의 자손인지 확인
  const isDescendant = (root: DataNode, parentId: string, childId: string): boolean => {
    const findNode = (node: DataNode, id: string): DataNode | null => {
      if (node.id === id) return node;
      if (node.children) {
        for (const child of node.children) {
          const found = findNode(child, id);
          if (found) return found;
        }
      }
      return null;
    };

    const parentNode = findNode(root, parentId);
    if (!parentNode || !parentNode.children) return false;

    const checkDescendant = (node: DataNode): boolean => {
      if (node.id === childId) return true;
      if (node.children) {
        return node.children.some(child => checkDescendant(child));
      }
      return false;
    };

    return checkDescendant(parentNode);
  };

  // 노드 이동 (트리에서 제거 후 새 위치에 추가)
  const moveNode = (root: DataNode, nodeId: string, newParentId: string): DataNode => {
    // 이동할 노드 찾기
    let movingNode: DataNode | null = null;

    const findAndRemove = (node: DataNode): DataNode => {
      if (node.children) {
        const foundIndex = node.children.findIndex(child => child.id === nodeId);
        if (foundIndex !== -1) {
          movingNode = node.children[foundIndex];
          return {
            ...node,
            children: node.children.filter((_, i) => i !== foundIndex),
          };
        }
        return {
          ...node,
          children: node.children.map(child => findAndRemove(child)),
        };
      }
      return node;
    };

    // 새 위치에 추가
    const addToParent = (node: DataNode): DataNode => {
      if (node.id === newParentId && movingNode) {
        return {
          ...node,
          children: [...(node.children || []), movingNode],
        };
      }
      if (node.children) {
        return {
          ...node,
          children: node.children.map(child => addToParent(child)),
        };
      }
      return node;
    };

    // 먼저 노드 제거
    const afterRemove = findAndRemove(root);

    // 새 위치에 추가
    if (movingNode) {
      return addToParent(afterRemove);
    }

    return afterRemove;
  };

  // 노드를 특정 위치로 이동 (순서 변경용)
  const moveNodeToPosition = (root: DataNode, nodeId: string, newParentId: string, insertIndex: number): DataNode => {
    let movingNode: DataNode | null = null;
    let sourceParentId: string | null = null;
    let sourceIndex: number = -1;

    // 이동할 노드와 원래 위치 찾기
    const findSourceInfo = (node: DataNode): void => {
      if (node.children) {
        const idx = node.children.findIndex(child => child.id === nodeId);
        if (idx !== -1) {
          sourceParentId = node.id;
          sourceIndex = idx;
          movingNode = node.children[idx];
        } else {
          node.children.forEach(child => findSourceInfo(child));
        }
      }
    };
    findSourceInfo(root);

    if (!movingNode) return root;

    // 같은 부모 내에서 순서만 변경하는 경우
    if (sourceParentId === newParentId) {
      const reorderChildren = (node: DataNode): DataNode => {
        if (node.id === newParentId && node.children) {
          const newChildren = [...node.children];
          // 원래 위치에서 제거
          newChildren.splice(sourceIndex, 1);
          // 새 위치에 삽입 (원래 위치가 앞이면 인덱스 조정)
          const adjustedIndex = sourceIndex < insertIndex ? insertIndex - 1 : insertIndex;
          newChildren.splice(adjustedIndex, 0, movingNode!);
          return { ...node, children: newChildren };
        }
        if (node.children) {
          return { ...node, children: node.children.map(child => reorderChildren(child)) };
        }
        return node;
      };
      return reorderChildren(root);
    }

    // 다른 부모로 이동하는 경우
    const removeFromSource = (node: DataNode): DataNode => {
      if (node.children) {
        return {
          ...node,
          children: node.children
            .filter(child => child.id !== nodeId)
            .map(child => removeFromSource(child)),
        };
      }
      return node;
    };

    const insertAtPosition = (node: DataNode): DataNode => {
      if (node.id === newParentId && movingNode) {
        const newChildren = [...(node.children || [])];
        newChildren.splice(insertIndex, 0, movingNode);
        return { ...node, children: newChildren };
      }
      if (node.children) {
        return { ...node, children: node.children.map(child => insertAtPosition(child)) };
      }
      return node;
    };

    const afterRemove = removeFromSource(root);
    return insertAtPosition(afterRemove);
  };

  // 구조 저장
  const [saving, setSaving] = useState(false);

  const handleSaveStructure = async () => {
    if (!user || !structureName.trim() || saving) return;

    try {
      setSaving(true);

      // DB에 저장
      const savedId = await saveAssembledStructure(user.id, {
        id: editingStructure?.id,
        name: structureName,
        description: structureDesc || undefined,
        rootNode,
      });

      // 저장 후 목록 새로고침
      const structures = await getAssembledStructures(user.id);
      setAssembledStructures(structures);

      setShowEditor(false);
      console.log('구조 저장 완료:', savedId);
    } catch (error) {
      console.error('구조 저장 실패:', error);
      alert('구조 저장에 실패했습니다. 다시 시도해주세요.');
    } finally {
      setSaving(false);
    }
  };

  // 구조 삭제
  const handleDeleteStructure = async (structureId: string) => {
    if (!user) return;

    if (!confirm('이 데이터 구조를 삭제하시겠습니까?')) return;

    try {
      await deleteAssembledStructure(user.id, structureId);

      // 삭제 후 목록 새로고침
      const structures = await getAssembledStructures(user.id);
      setAssembledStructures(structures);

      console.log('구조 삭제 완료:', structureId);
    } catch (error) {
      console.error('구조 삭제 실패:', error);
      alert('구조 삭제에 실패했습니다.');
    }
  };

  // 필드 개수 세기
  const countFields = (node: DataNode): number => {
    if (node.type === 'field') return 1;
    if (!node.children) return 0;
    return node.children.reduce((sum, child) => sum + countFields(child), 0);
  };

  // 구조 트리 렌더링 (사이드바용 - 읽기 전용)
  const renderStructureTree = (node: DataNode, depth: number = 0): React.ReactNode => {
    const hasChildren = node.children && node.children.length > 0;

    return (
      <div key={node.id} className={`sidebar-tree-node depth-${depth}`}>
        <div className={`sidebar-node-row ${node.type}`}>
          <span className={`sidebar-type-badge ${node.type}`}>
            {node.type === 'object' ? '{ }' : node.type === 'array' ? '[ ]' : '→'}
          </span>
          <span className="sidebar-node-name">{node.name}</span>
          {node.type === 'field' && node.sourceName && (
            <span className="sidebar-field-source">{node.sourceName}</span>
          )}
        </div>
        {hasChildren && (
          <div className="sidebar-node-children">
            {node.children!.map(child => renderStructureTree(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  // 카드 클릭 핸들러
  const handleCardClick = (structure: AssembledStructure) => {
    setSelectedStructure(structure);
  };

  // 사이드바에서 편집 버튼 클릭
  const handleEditFromSidebar = () => {
    if (!selectedStructure) return;
    setEditingStructure(selectedStructure);
    setStructureName(selectedStructure.name);
    setStructureDesc(selectedStructure.description || '');
    setRootNode(selectedStructure.rootNode);
    setSelectedStructure(null);
    setShowEditor(true);
  };

  // 패널 리사이즈 핸들러
  const handleResizeStart = (panel: 'source' | 'preview') => {
    setResizingPanel(panel);
  };

  useEffect(() => {
    if (!resizingPanel) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (resizingPanel === 'source') {
        // 소스 패널 너비 조절 (왼쪽에서부터)
        const newWidth = Math.max(200, Math.min(450, e.clientX - 8));
        setSourcePanelWidth(newWidth);
      } else if (resizingPanel === 'preview') {
        // 미리보기 패널 너비 조절 (오른쪽에서부터)
        const newWidth = Math.max(250, Math.min(500, window.innerWidth - e.clientX - 8));
        setPreviewPanelWidth(newWidth);
      }
    };

    const handleMouseUp = () => {
      setResizingPanel(null);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);

    // 리사이즈 중 선택 방지
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };
  }, [resizingPanel]);

  // 수집 설정 모달 열기
  const openCollectionModal = (structure: AssembledStructure) => {
    setCollectionTarget(structure);
    setCollectionEnabled(structure.collectionEnabled || false);

    // 기존 설정이 있으면 로드, 없으면 기본값으로 초기화
    if (structure.collectionSettings) {
      setCollectionSettings(structure.collectionSettings);
    } else {
      // 구조에서 필드 노드들을 추출하여 기본 축적 규칙 생성
      const rules = extractFieldNodes(structure.rootNode);
      setCollectionSettings({
        triggerType: 'interval',
        triggerInterval: 300,
        accumulationRules: rules,
      });
    }

    setSelectedRuleNodeId(null);
    setShowCollectionModal(true);
  };

  // 노드에서 필드 노드들 추출 (축적 규칙용)
  const extractFieldNodes = (node: DataNode, parentIsArray = false): AccumulationRule[] => {
    const rules: AccumulationRule[] = [];

    if (node.type === 'field' && node.sourceId) {
      // 소스의 수집 주기 확인
      const source = dataSources.find(s => s.id === node.sourceId);
      const fetchInterval = source?.interval || 60;

      rules.push({
        sourceId: node.sourceId,
        sourceName: node.sourceName,
        nodeId: node.id,
        mode: parentIsArray ? 'accumulate' : 'latest',
        maxItems: parentIsArray ? Math.ceil(300 / fetchInterval) : undefined,
      });
    }

    if (node.children) {
      const isArray = node.type === 'array';
      node.children.forEach(child => {
        rules.push(...extractFieldNodes(child, isArray));
      });
    }

    return rules;
  };

  // 수집 설정 저장
  const handleSaveCollectionSettings = async () => {
    if (!user || !collectionTarget || savingCollection) return;

    try {
      setSavingCollection(true);
      await updateCollectionSettings(
        user.id,
        collectionTarget.id,
        collectionEnabled,
        collectionSettings
      );

      // 목록 새로고침
      const structures = await getAssembledStructures(user.id);
      setAssembledStructures(structures);

      setShowCollectionModal(false);
      setCollectionTarget(null);
    } catch (error) {
      console.error('수집 설정 저장 실패:', error);
      alert('수집 설정 저장에 실패했습니다.');
    } finally {
      setSavingCollection(false);
    }
  };

  // 축적 규칙 업데이트
  const updateAccumulationRule = (nodeId: string, updates: Partial<AccumulationRule>) => {
    setCollectionSettings(prev => ({
      ...prev,
      accumulationRules: prev.accumulationRules.map(rule =>
        rule.nodeId === nodeId ? { ...rule, ...updates } : rule
      ),
    }));
  };

  // 수집된 데이터 뷰어 열기
  const openDataViewer = async (structure: AssembledStructure) => {
    if (!user) return;

    setViewerTarget(structure);
    setShowDataViewer(true);
    setLoadingData(true);
    setCurrentPage(1);
    setExpandedRecords(new Set());

    try {
      const data = await getAssembledData(user.id, structure.id, { limit: 500 });
      setCollectedData(data);
    } catch (error) {
      console.error('수집 데이터 로드 실패:', error);
      setCollectedData([]);
    } finally {
      setLoadingData(false);
    }
  };

  // JSON 다운로드
  const downloadJSON = (data: unknown, filename: string) => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // 전체 수집 데이터 다운로드
  const handleDownloadAllData = () => {
    if (!viewerTarget || collectedData.length === 0) return;

    const exportData = {
      structure: {
        id: viewerTarget.id,
        name: viewerTarget.name,
        description: viewerTarget.description,
      },
      totalRecords: collectedData.length,
      exportedAt: new Date().toISOString(),
      data: collectedData.map(item => ({
        collectedAt: item.collectedAt,
        data: item.data,
      })),
    };

    const filename = `${viewerTarget.name.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.json`;
    downloadJSON(exportData, filename);
  };

  // 단일 레코드 다운로드
  const handleDownloadSingleRecord = (item: AssembledData) => {
    if (!viewerTarget) return;

    const filename = `${viewerTarget.name.replace(/\s+/g, '_')}_${item.collectedAt.replace(/[:.]/g, '-')}.json`;
    downloadJSON(item.data, filename);
  };

  // 레코드 접기/펼치기 토글
  const toggleRecordExpand = (recordId: string) => {
    setExpandedRecords(prev => {
      const newSet = new Set(prev);
      if (newSet.has(recordId)) {
        newSet.delete(recordId);
      } else {
        newSet.add(recordId);
      }
      return newSet;
    });
  };

  // 데이터에서 플랫한 필드 목록 추출
  const extractFieldPaths = (data: unknown, prefix = ''): string[] => {
    if (!data || typeof data !== 'object') return [];
    const paths: string[] = [];

    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        paths.push(...extractFieldPaths(value, path));
      } else {
        paths.push(path);
      }
    }
    return paths;
  };

  // 경로로 값 추출
  const getValueByPath = (data: unknown, path: string): unknown => {
    const keys = path.split('.');
    let current = data;
    for (const key of keys) {
      if (current === null || current === undefined) return null;
      current = (current as Record<string, unknown>)[key];
    }
    return current;
  };

  // 값 포맷팅 (배열인 경우 길이 표시)
  const formatValue = (value: unknown): string => {
    if (value === null || value === undefined) return '-';
    if (Array.isArray(value)) {
      if (value.length === 0) return '[]';
      if (value.length === 1) {
        const v = value[0];
        if (Array.isArray(v)) {
          return `[${v.length}개]`;
        }
        return typeof v === 'number' ? v.toFixed(2) : String(v);
      }
      // 중첩 배열 처리
      if (Array.isArray(value[0])) {
        return `[${value[0].length}개]`;
      }
      return `[${value.length}개]`;
    }
    if (typeof value === 'number') return value.toFixed(2);
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
  };

  // 최신 데이터의 필드 목록 (테이블 헤더용)
  const dataFields = useMemo(() => {
    if (collectedData.length === 0) return [];
    return extractFieldPaths(collectedData[0]?.data);
  }, [collectedData]);

  // 페이징 관련 계산
  const totalPages = useMemo(() => Math.ceil(collectedData.length / PAGE_SIZE), [collectedData.length]);
  const paginatedData = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return collectedData.slice(start, start + PAGE_SIZE);
  }, [collectedData, currentPage]);

  // 페이지 변경 시 펼친 레코드 초기화
  const handlePageChange = (page: number) => {
    setCurrentPage(page);
    setExpandedRecords(new Set());
  };

  // 소스별 수집 주기 가져오기
  const getSourceFetchInterval = (sourceId: string): number => {
    const source = dataSources.find(s => s.id === sourceId);
    return source?.interval || 60;
  };

  // 노드의 축적 모드 가져오기
  const getNodeAccumulationMode = (nodeId: string): 'latest' | 'accumulate' | null => {
    const rule = collectionSettings.accumulationRules.find(r => r.nodeId === nodeId);
    return rule ? rule.mode : null;
  };

  // 수집 설정용 구조 트리 렌더링
  const renderCollectionStructureTree = (node: DataNode, depth: number = 0): React.ReactNode => {
    const hasChildren = node.children && node.children.length > 0;
    const mode = getNodeAccumulationMode(node.id);
    const isSelected = selectedRuleNodeId === node.id;
    const isField = node.type === 'field';

    return (
      <div key={node.id} className={`collection-tree-node depth-${depth}`}>
        <div
          className={`collection-node-row ${node.type} ${isSelected ? 'selected' : ''}`}
          data-node-id={node.id}
          onClick={() => {
            if (isField && node.sourceId) {
              setSelectedRuleNodeId(node.id);
            }
          }}
        >
          <span className={`node-type-icon ${node.type}`}>
            {node.type === 'object' ? '{ }' : node.type === 'array' ? '[ ]' : '→'}
          </span>
          <span className="node-name">{node.name}</span>
          {isField && mode && (
            <span className={`node-mode-badge ${mode}`}>
              {mode === 'latest' ? '최신' : '축적'}
            </span>
          )}
        </div>
        {hasChildren && (
          <div className="collection-node-children">
            {node.children!.map(child => renderCollectionStructureTree(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  // 미리보기 생성
  const generatePreview = (node: DataNode): unknown => {
    if (node.type === 'field') {
      return `<${node.sourceName}/${node.fieldKey}>`;
    }
    if (node.type === 'array') {
      return node.children?.map(child => generatePreview(child)) || [];
    }
    // object
    const obj: Record<string, unknown> = {};
    node.children?.forEach(child => {
      obj[child.name] = generatePreview(child);
    });
    return obj;
  };

  // 노드 렌더링 (재귀)
  const renderNode = (node: DataNode, depth: number = 0) => {
    const isRoot = depth === 0;
    const isDragging = draggingNodeId === node.id;
    const isDropTarget = dropTargetId === node.id && node.type !== 'field';

    return (
      <div key={node.id} className={`tree-node depth-${depth} ${isDragging ? 'dragging' : ''}`}>
        <div
          className={`node-header ${node.type} ${isDropTarget ? 'drop-target' : ''}`}
          onDrop={(e) => {
            // 노드 이동인지 필드 드롭인지 구분
            if (draggingNodeId) {
              handleNodeDrop(e, node.id);
            } else if (node.type !== 'field') {
              handleDrop(e, node.id);
            }
          }}
          onDragOver={(e) => {
            if (draggingNodeId) {
              handleNodeDragOver(e, node.id);
            } else if (node.type !== 'field') {
              handleDragOver(e);
            }
          }}
          onDragLeave={handleNodeDragLeave}
        >
          {!isRoot && (
            <span
              className="node-grip"
              draggable
              onDragStart={(e) => handleNodeDragStart(e, node.id)}
              onDragEnd={handleNodeDragEnd}
            >
              <GripVertical size={14} />
            </span>
          )}

          <span className={`node-type-badge ${node.type}`}>
            {node.type === 'object' ? '{ }' : node.type === 'array' ? '[ ]' : '→'}
          </span>

          <input
            type="text"
            className="node-name-input"
            value={node.name}
            onChange={(e) => updateNode(node.id, { name: e.target.value })}
            placeholder="키 이름"
          />

          {node.type === 'field' && node.sourceId && (
            <span className="field-source">
              {node.sourceName} / {node.fieldKey}
            </span>
          )}

          <div className="node-actions">
            {node.type !== 'field' && (
              <>
                <button
                  className="node-action-btn add-object"
                  onClick={() => addChildNode(node.id, 'object')}
                  title="객체 추가"
                >
                  {'{ }'}
                </button>
                <button
                  className="node-action-btn add-array"
                  onClick={() => addChildNode(node.id, 'array')}
                  title="배열 추가"
                >
                  {'[ ]'}
                </button>
              </>
            )}
            {!isRoot && (
              <button
                className="node-action-btn danger"
                onClick={() => removeNode(node.id)}
                title="삭제"
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>
        </div>

        {node.children && node.children.length > 0 && (
          <div className="node-children">
            {/* 첫 번째 위치 드롭 존 */}
            {draggingNodeId && (
              <div
                className={`position-drop-zone ${dropPosition === `${node.id}:0` ? 'active' : ''}`}
                onDragOver={(e) => handlePositionDragOver(e, node.id, 0)}
                onDragLeave={handlePositionDragLeave}
                onDrop={(e) => handlePositionDrop(e, node.id, 0)}
              />
            )}
            {node.children.map((child, index) => (
              <div key={child.id}>
                {renderNode(child, depth + 1)}
                {/* 각 노드 뒤 드롭 존 */}
                {draggingNodeId && (
                  <div
                    className={`position-drop-zone ${dropPosition === `${node.id}:${index + 1}` ? 'active' : ''}`}
                    onDragOver={(e) => handlePositionDragOver(e, node.id, index + 1)}
                    onDragLeave={handlePositionDragLeave}
                    onDrop={(e) => handlePositionDrop(e, node.id, index + 1)}
                  />
                )}
              </div>
            ))}
          </div>
        )}

        {node.type !== 'field' && (!node.children || node.children.length === 0) && (
          <div className="drop-zone">
            필드를 여기에 드롭하거나 하위 구조 추가
          </div>
        )}
      </div>
    );
  };

  if (!user) {
    return (
      <div className="page">
        <div className="login-required-state">
          <LogIn size={64} strokeWidth={1.5} />
          <h2>로그인이 필요합니다</h2>
          <p>데이터 조립 기능을 사용하려면 먼저 로그인해 주세요.</p>
          <button className="btn btn-primary btn-lg" onClick={showLoginModal}>
            <LogIn size={20} />
            로그인하기
          </button>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="page">
        <div className="loading-state">
          <RefreshCw size={48} className="spinning" />
          <p>데이터를 불러오는 중...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page data-assemble-page">
      <header className="page-header">
        <div>
          <h1>데이터 조립</h1>
          <p>여러 API 소스의 데이터를 원하는 구조로 조합하여 저장합니다</p>
        </div>
        <button className="btn btn-primary" onClick={handleNewStructure}>
          <Plus size={20} />
          <span>새 구조 만들기</span>
        </button>
      </header>

      {/* 에디터 모달 */}
      {showEditor && (
        <div className="modal-overlay" onClick={() => setShowEditor(false)}>
          <div className="modal modal-xl assemble-editor-modal" onClick={(e) => e.stopPropagation()}>
            <div className="editor-header">
              <div className="editor-title-area">
                <div className="editor-title-icon">
                  <Layers size={20} />
                </div>
                <div className="editor-title-inputs">
                  <input
                    type="text"
                    className="structure-name-input"
                    value={structureName}
                    onChange={(e) => setStructureName(e.target.value)}
                    placeholder="구조 이름을 입력하세요"
                  />
                  <input
                    type="text"
                    className="structure-desc-input"
                    value={structureDesc}
                    onChange={(e) => setStructureDesc(e.target.value)}
                    placeholder="설명을 입력하세요 (선택)"
                  />
                </div>
              </div>
              <div className="editor-actions">
                <button className="btn btn-secondary" onClick={() => setShowEditor(false)}>
                  취소
                </button>
                <button className="btn btn-primary" onClick={handleSaveStructure} disabled={saving}>
                  <Save size={16} />
                  {saving ? '저장 중...' : '저장'}
                </button>
              </div>
            </div>

            <div className="editor-body">
              {/* 좌측: 데이터 소스 필드 목록 */}
              <div className="source-panel" style={{ width: sourcePanelWidth }}>
                <div className="panel-header">
                  <div className="panel-header-icon">
                    <Database size={16} />
                  </div>
                  <h3>데이터 소스</h3>
                </div>
                <p className="panel-hint">필드를 드래그하여 구조에 추가</p>

                <div className="source-list">
                  {dataSources.map(source => {
                    const fields = fieldConfigsMap[source.id] || [];
                    if (fields.length === 0) return null;

                    return (
                      <div key={source.id} className="source-item">
                        <div className="source-header">
                          <Database size={14} />
                          <span>{source.name}</span>
                        </div>
                        <div className="field-list">
                          {fields.map(field => (
                            <div
                              key={field.key}
                              className="field-item"
                              draggable
                              onDragStart={(e) => handleDragStart(e, source.id, source.name, field)}
                            >
                              <GripVertical size={12} className="drag-handle" />
                              <span className="field-name">{field.key}</span>
                              <span className={`field-type ${field.mappingType || 'none'}`}>
                                {field.mappingType || field.type}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 소스 패널 리사이저 */}
              <div
                className={`panel-resizer ${resizingPanel === 'source' ? 'resizing' : ''}`}
                onMouseDown={() => handleResizeStart('source')}
              />

              {/* 중앙: 구조 편집기 */}
              <div className="structure-panel">
                <div className="panel-header">
                  <div className="panel-header-icon">
                    <FolderTree size={16} />
                  </div>
                  <h3>데이터 구조</h3>
                </div>
                <p className="panel-hint">출력될 JSON 구조를 설계하세요</p>

                <div className="tree-container">
                  {renderNode(rootNode)}
                </div>
              </div>

              {/* 미리보기 패널 리사이저 */}
              <div
                className={`panel-resizer ${resizingPanel === 'preview' ? 'resizing' : ''}`}
                onMouseDown={() => handleResizeStart('preview')}
              />

              {/* 우측: 미리보기 */}
              <div className="preview-panel" style={{ width: previewPanelWidth }}>
                <div className="panel-header">
                  <div className="panel-header-icon">
                    <Eye size={16} />
                  </div>
                  <h3>미리보기</h3>
                </div>
                <p className="panel-hint">실시간으로 JSON 출력 확인</p>
                <pre className="json-preview">
                  {JSON.stringify(generatePreview(rootNode), null, 2)}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 수집 설정 모달 */}
      {showCollectionModal && collectionTarget && (
        <div className="modal-overlay" onClick={() => setShowCollectionModal(false)}>
          <div className="modal modal-lg collection-modal" onClick={(e) => e.stopPropagation()}>
            <div className="collection-modal-header">
              <div className="collection-modal-title">
                <Clock size={20} />
                <div>
                  <h3>수집 설정</h3>
                  <span className="collection-target-name">{collectionTarget.name}</span>
                </div>
              </div>
              <button className="btn btn-icon btn-ghost" onClick={() => setShowCollectionModal(false)}>
                <X size={20} />
              </button>
            </div>

            <div className="collection-modal-body">
              {/* 왼쪽: 설정 패널 */}
              <div className="collection-settings-panel">
                {/* 수집 활성화 토글 */}
                <div className="collection-section">
                  <div className="collection-toggle">
                    <label className="toggle-switch">
                      <input
                        type="checkbox"
                        checked={collectionEnabled}
                        onChange={(e) => setCollectionEnabled(e.target.checked)}
                      />
                      <span className="toggle-slider"></span>
                    </label>
                    <div className="toggle-label">
                      <span className="toggle-title">자동 수집 활성화</span>
                      <span className="toggle-desc">설정된 주기에 따라 자동으로 데이터를 수집합니다</span>
                    </div>
                  </div>
                </div>

                {/* 저장 트리거 설정 */}
                <div className="collection-section">
                  <h4>
                    <Zap size={16} />
                    저장 트리거
                  </h4>
                  <p className="section-desc">언제 데이터를 저장할지 설정합니다</p>

                  <div className="trigger-options">
                    <label className={`trigger-option ${collectionSettings.triggerType === 'interval' ? 'selected' : ''}`}>
                      <input
                        type="radio"
                        name="triggerType"
                        value="interval"
                        checked={collectionSettings.triggerType === 'interval'}
                        onChange={() => setCollectionSettings(prev => ({ ...prev, triggerType: 'interval' }))}
                      />
                      <div className="trigger-option-content">
                        <span className="trigger-option-title">시간 간격</span>
                        <span className="trigger-option-desc">고정된 시간 간격마다 저장</span>
                      </div>
                    </label>

                    <label className={`trigger-option ${collectionSettings.triggerType === 'source_based' ? 'selected' : ''}`}>
                    <input
                      type="radio"
                      name="triggerType"
                      value="source_based"
                      checked={collectionSettings.triggerType === 'source_based'}
                      onChange={() => setCollectionSettings(prev => ({ ...prev, triggerType: 'source_based' }))}
                    />
                    <div className="trigger-option-content">
                      <span className="trigger-option-title">소스 기준</span>
                      <span className="trigger-option-desc">특정 소스가 업데이트될 때 저장</span>
                    </div>
                  </label>
                </div>

                {collectionSettings.triggerType === 'interval' && (
                  <div className="trigger-interval-setting">
                    <label>저장 간격</label>
                    <div className="interval-input-group">
                      <input
                        type="number"
                        value={collectionSettings.triggerInterval}
                        onChange={(e) => setCollectionSettings(prev => ({
                          ...prev,
                          triggerInterval: parseInt(e.target.value) || 60
                        }))}
                        min={10}
                        step={10}
                      />
                      <span>초</span>
                    </div>
                    <span className="interval-preview">
                      {collectionSettings.triggerInterval >= 3600
                        ? `${(collectionSettings.triggerInterval / 3600).toFixed(1)}시간`
                        : collectionSettings.triggerInterval >= 60
                          ? `${(collectionSettings.triggerInterval / 60).toFixed(1)}분`
                          : `${collectionSettings.triggerInterval}초`
                      } 마다 저장
                    </span>
                  </div>
                )}

                {collectionSettings.triggerType === 'source_based' && (
                  <div className="trigger-source-setting">
                    <label>기준 소스</label>
                    <select
                      value={collectionSettings.triggerSourceId || ''}
                      onChange={(e) => setCollectionSettings(prev => ({
                        ...prev,
                        triggerSourceId: e.target.value || undefined
                      }))}
                    >
                      <option value="">소스 선택...</option>
                      {collectionTarget.sourceIds?.map(sourceId => {
                        const source = dataSources.find(s => s.id === sourceId);
                        return source ? (
                          <option key={sourceId} value={sourceId}>
                            {source.name} ({source.interval}초 주기)
                          </option>
                        ) : null;
                      })}
                    </select>
                  </div>
                )}
              </div>

              {/* 데이터 축적 설정 */}
              <div className="collection-section">
                <h4>
                  <Layers size={16} />
                  데이터 축적 방식
                </h4>
                <p className="section-desc">
                  저장 간격({collectionSettings.triggerInterval}초) 동안 수집되는 데이터를 어떻게 처리할지 설정합니다
                </p>

                <div className="accumulation-rules" ref={leftPanelRef}>
                  {collectionSettings.accumulationRules.map(rule => {
                    const sourceInterval = getSourceFetchInterval(rule.sourceId);
                    const expectedItems = Math.ceil(collectionSettings.triggerInterval / sourceInterval);

                    return (
                      <div
                        key={rule.nodeId}
                        data-node-id={rule.nodeId}
                        className={`accumulation-rule ${selectedRuleNodeId === rule.nodeId ? 'selected' : ''}`}
                        onClick={() => setSelectedRuleNodeId(rule.nodeId)}
                      >
                        <div className="rule-source-info">
                          <Database size={14} />
                          <span className="rule-source-name">{rule.sourceName}</span>
                          <span className="rule-source-interval">{sourceInterval}초 주기</span>
                        </div>

                        <div className="rule-mode-select">
                          <label className={`mode-option ${rule.mode === 'latest' ? 'selected' : ''}`}>
                            <input
                              type="radio"
                              name={`mode-${rule.nodeId}`}
                              value="latest"
                              checked={rule.mode === 'latest'}
                              onChange={() => updateAccumulationRule(rule.nodeId, { mode: 'latest' })}
                            />
                            <span>최신값만</span>
                          </label>
                          <label className={`mode-option ${rule.mode === 'accumulate' ? 'selected' : ''}`}>
                            <input
                              type="radio"
                              name={`mode-${rule.nodeId}`}
                              value="accumulate"
                              checked={rule.mode === 'accumulate'}
                              onChange={() => updateAccumulationRule(rule.nodeId, {
                                mode: 'accumulate',
                                maxItems: expectedItems
                              })}
                            />
                            <span>배열로 축적</span>
                          </label>
                        </div>

                        {rule.mode === 'accumulate' && (
                          <div className="rule-max-items">
                            <label>최대 항목 수</label>
                            <input
                              type="number"
                              value={rule.maxItems || expectedItems}
                              onChange={(e) => updateAccumulationRule(rule.nodeId, {
                                maxItems: parseInt(e.target.value) || expectedItems
                              })}
                              min={1}
                            />
                            <span className="expected-hint">
                              (예상: {expectedItems}개)
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {collectionSettings.accumulationRules.length === 0 && (
                  <div className="no-rules-message">
                    구조에 필드가 없습니다. 먼저 데이터 구조를 설계해주세요.
                  </div>
                )}
              </div>
              </div>

              {/* 오른쪽: 구조 미리보기 패널 */}
              <div className="collection-structure-panel">
                <div className="panel-header">
                  <FolderTree size={16} />
                  <h4>데이터 구조</h4>
                </div>
                <div className="structure-tree-wrapper" ref={rightPanelRef}>
                  {collectionTarget?.rootNode && renderCollectionStructureTree(collectionTarget.rootNode)}
                </div>
                {selectedRuleNodeId && (
                  <div className="selected-node-info">
                    <span className="info-label">선택된 필드:</span>
                    <span className="info-value">{
                      collectionSettings.accumulationRules.find(r => r.nodeId === selectedRuleNodeId)?.sourceName || selectedRuleNodeId
                    }</span>
                  </div>
                )}
              </div>
            </div>

            <div className="collection-modal-footer">
              <button className="btn btn-secondary" onClick={() => setShowCollectionModal(false)}>
                취소
              </button>
              <button
                className="btn btn-primary"
                onClick={handleSaveCollectionSettings}
                disabled={savingCollection}
              >
                <Save size={16} />
                {savingCollection ? '저장 중...' : '설정 저장'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 수집된 데이터 뷰어 모달 */}
      {showDataViewer && viewerTarget && (
        <div className="modal-overlay" onClick={() => setShowDataViewer(false)}>
          <div className="modal modal-xl data-viewer-modal" onClick={(e) => e.stopPropagation()}>
            <div className="data-viewer-header">
              <div className="data-viewer-title">
                <Database size={20} />
                <div>
                  <h3>수집된 데이터</h3>
                  <span className="data-viewer-target-name">{viewerTarget.name}</span>
                </div>
              </div>
              <div className="data-viewer-controls">
                <div className="view-mode-tabs">
                  <button
                    className={`view-mode-tab ${viewerMode === 'latest' ? 'active' : ''}`}
                    onClick={() => setViewerMode('latest')}
                    title="최신 데이터"
                  >
                    <BarChart3 size={14} />
                    최신
                  </button>
                  <button
                    className={`view-mode-tab ${viewerMode === 'table' ? 'active' : ''}`}
                    onClick={() => setViewerMode('table')}
                    title="테이블 보기"
                  >
                    <Table size={14} />
                    테이블
                  </button>
                  <button
                    className={`view-mode-tab ${viewerMode === 'json' ? 'active' : ''}`}
                    onClick={() => setViewerMode('json')}
                    title="JSON 보기"
                  >
                    <Code size={14} />
                    JSON
                  </button>
                </div>
              </div>
              <div className="data-viewer-actions">
                <button
                  className="btn btn-primary btn-sm"
                  onClick={handleDownloadAllData}
                  disabled={collectedData.length === 0}
                >
                  <Download size={16} />
                  다운로드 ({collectedData.length}건)
                </button>
                <button className="btn btn-icon btn-ghost" onClick={() => setShowDataViewer(false)}>
                  <X size={20} />
                </button>
              </div>
            </div>

            <div className="data-viewer-body">
              {loadingData ? (
                <div className="data-viewer-loading">
                  <RefreshCw size={32} className="spinning" />
                  <p>데이터를 불러오는 중...</p>
                </div>
              ) : collectedData.length === 0 ? (
                <div className="data-viewer-empty">
                  <Boxes size={48} strokeWidth={1.5} />
                  <h4>수집된 데이터가 없습니다</h4>
                  <p>수집을 활성화하면 데이터가 여기에 누적됩니다.</p>
                </div>
              ) : viewerMode === 'latest' ? (
                /* 최신 데이터 뷰 - 가장 최근 레코드만 보여줌 */
                <div className="data-viewer-latest">
                  <div className="latest-data-header">
                    <div className="latest-time">
                      <Clock size={14} />
                      <span>{new Date(collectedData[0]?.collectedAt).toLocaleString('ko-KR')}</span>
                    </div>
                    <span className="latest-badge">최신</span>
                  </div>
                  <div className="latest-data-grid">
                    {dataFields.map(field => {
                      const value = getValueByPath(collectedData[0]?.data, field);
                      const isArray = Array.isArray(value) && (Array.isArray(value[0]) ? value[0].length > 1 : value.length > 1);
                      return (
                        <div key={field} className={`latest-data-item ${isArray ? 'has-array' : ''}`}>
                          <div className="latest-data-label">{field.split('.').pop()}</div>
                          <div className="latest-data-path">{field}</div>
                          <div className="latest-data-value">
                            {isArray ? (
                              <div className="array-preview">
                                <span className="array-count">
                                  {Array.isArray(value[0]) ? value[0].length : (value as unknown[]).length}개 축적
                                </span>
                                <div className="array-values">
                                  {(Array.isArray(value[0]) ? value[0] : value as unknown[]).slice(-5).map((v, i) => (
                                    <span key={i} className="array-value">
                                      {typeof v === 'number' ? v.toFixed(2) : String(v)}
                                    </span>
                                  ))}
                                  {(Array.isArray(value[0]) ? value[0].length : (value as unknown[]).length) > 5 && (
                                    <span className="array-more">...</span>
                                  )}
                                </div>
                              </div>
                            ) : (
                              formatValue(value)
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : viewerMode === 'table' ? (
                /* 테이블 뷰 */
                <div className="data-viewer-table-wrapper">
                  <div className="data-viewer-summary">
                    <span>총 {collectedData.length}건 (페이지 {currentPage}/{totalPages})</span>
                    <span className="data-viewer-date-range">
                      {new Date(collectedData[collectedData.length - 1]?.collectedAt).toLocaleString('ko-KR')}
                      {' ~ '}
                      {new Date(collectedData[0]?.collectedAt).toLocaleString('ko-KR')}
                    </span>
                  </div>
                  <table className="data-viewer-table">
                    <thead>
                      <tr>
                        <th className="col-index">#</th>
                        <th className="col-time">수집 시간</th>
                        {dataFields.slice(0, 8).map(field => (
                          <th key={field} className="col-field" title={field}>
                            {field.split('.').pop()}
                          </th>
                        ))}
                        <th className="col-actions"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedData.map((item, index) => {
                        const globalIndex = (currentPage - 1) * PAGE_SIZE + index;
                        return (
                          <tr key={item.id} className={expandedRecords.has(item.id) ? 'expanded' : ''}>
                            <td className="col-index">{collectedData.length - globalIndex}</td>
                            <td className="col-time">
                              {new Date(item.collectedAt).toLocaleTimeString('ko-KR')}
                            </td>
                            {dataFields.slice(0, 8).map(field => (
                              <td key={field} className="col-field" title={JSON.stringify(getValueByPath(item.data, field))}>
                                {formatValue(getValueByPath(item.data, field))}
                              </td>
                            ))}
                            <td className="col-actions">
                              <button
                                className="btn btn-ghost btn-xs"
                                onClick={() => toggleRecordExpand(item.id)}
                                title="상세 보기"
                              >
                                <ChevronDown size={14} className={expandedRecords.has(item.id) ? 'rotated' : ''} />
                              </button>
                              <button
                                className="btn btn-ghost btn-xs"
                                onClick={() => handleDownloadSingleRecord(item)}
                                title="다운로드"
                              >
                                <Download size={14} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {/* 확장된 레코드의 상세 JSON */}
                  {paginatedData.filter(item => expandedRecords.has(item.id)).map(item => (
                    <div key={`detail-${item.id}`} className="expanded-record-detail">
                      <div className="expanded-record-header">
                        <span>#{collectedData.length - collectedData.findIndex(i => i.id === item.id)} - {new Date(item.collectedAt).toLocaleString('ko-KR')}</span>
                        <button className="btn btn-ghost btn-xs" onClick={() => toggleRecordExpand(item.id)}>
                          <X size={14} />
                        </button>
                      </div>
                      <pre className="expanded-record-json">
                        {JSON.stringify(item.data, null, 2)}
                      </pre>
                    </div>
                  ))}
                  {/* 페이지네이션 */}
                  {totalPages > 1 && (
                    <div className="pagination">
                      <button
                        className="pagination-btn"
                        onClick={() => handlePageChange(1)}
                        disabled={currentPage === 1}
                      >
                        처음
                      </button>
                      <button
                        className="pagination-btn"
                        onClick={() => handlePageChange(currentPage - 1)}
                        disabled={currentPage === 1}
                      >
                        이전
                      </button>
                      <div className="pagination-pages">
                        {Array.from({ length: totalPages }, (_, i) => i + 1)
                          .filter(page => Math.abs(page - currentPage) <= 2 || page === 1 || page === totalPages)
                          .map((page, idx, arr) => (
                            <>
                              {idx > 0 && arr[idx - 1] !== page - 1 && (
                                <span key={`ellipsis-${page}`} className="pagination-ellipsis">...</span>
                              )}
                              <button
                                key={page}
                                className={`pagination-page ${page === currentPage ? 'active' : ''}`}
                                onClick={() => handlePageChange(page)}
                              >
                                {page}
                              </button>
                            </>
                          ))}
                      </div>
                      <button
                        className="pagination-btn"
                        onClick={() => handlePageChange(currentPage + 1)}
                        disabled={currentPage === totalPages}
                      >
                        다음
                      </button>
                      <button
                        className="pagination-btn"
                        onClick={() => handlePageChange(totalPages)}
                        disabled={currentPage === totalPages}
                      >
                        마지막
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                /* JSON 뷰 */
                <div className="data-viewer-json-list">
                  <div className="data-viewer-summary">
                    <span>총 {collectedData.length}건 (페이지 {currentPage}/{totalPages})</span>
                    <span className="data-viewer-date-range">
                      {new Date(collectedData[collectedData.length - 1]?.collectedAt).toLocaleString('ko-KR')}
                      {' ~ '}
                      {new Date(collectedData[0]?.collectedAt).toLocaleString('ko-KR')}
                    </span>
                  </div>
                  {paginatedData.map((item, index) => {
                    const globalIndex = (currentPage - 1) * PAGE_SIZE + index;
                    return (
                      <div key={item.id} className="data-viewer-item">
                        <div
                          className="data-viewer-item-header clickable"
                          onClick={() => toggleRecordExpand(item.id)}
                        >
                          <div className="data-viewer-item-meta">
                            <ChevronRight size={14} className={`expand-icon ${expandedRecords.has(item.id) ? 'expanded' : ''}`} />
                            <span className="data-viewer-item-index">#{collectedData.length - globalIndex}</span>
                            <span className="data-viewer-item-time">
                              <Clock size={12} />
                              {new Date(item.collectedAt).toLocaleString('ko-KR')}
                            </span>
                          </div>
                          <button
                            className="btn btn-ghost btn-sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDownloadSingleRecord(item);
                            }}
                            title="이 데이터 다운로드"
                          >
                            <Download size={14} />
                          </button>
                        </div>
                        {expandedRecords.has(item.id) && (
                          <pre className="data-viewer-item-content">
                            {JSON.stringify(item.data, null, 2)}
                          </pre>
                        )}
                      </div>
                    );
                  })}
                  {/* 페이지네이션 */}
                  {totalPages > 1 && (
                    <div className="pagination">
                      <button
                        className="pagination-btn"
                        onClick={() => handlePageChange(1)}
                        disabled={currentPage === 1}
                      >
                        처음
                      </button>
                      <button
                        className="pagination-btn"
                        onClick={() => handlePageChange(currentPage - 1)}
                        disabled={currentPage === 1}
                      >
                        이전
                      </button>
                      <div className="pagination-pages">
                        {Array.from({ length: totalPages }, (_, i) => i + 1)
                          .filter(page => Math.abs(page - currentPage) <= 2 || page === 1 || page === totalPages)
                          .map((page, idx, arr) => (
                            <>
                              {idx > 0 && arr[idx - 1] !== page - 1 && (
                                <span key={`ellipsis-${page}`} className="pagination-ellipsis">...</span>
                              )}
                              <button
                                key={page}
                                className={`pagination-page ${page === currentPage ? 'active' : ''}`}
                                onClick={() => handlePageChange(page)}
                              >
                                {page}
                              </button>
                            </>
                          ))}
                      </div>
                      <button
                        className="pagination-btn"
                        onClick={() => handlePageChange(currentPage + 1)}
                        disabled={currentPage === totalPages}
                      >
                        다음
                      </button>
                      <button
                        className="pagination-btn"
                        onClick={() => handlePageChange(totalPages)}
                        disabled={currentPage === totalPages}
                      >
                        마지막
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 저장된 구조 목록 */}
      <section className="structures-section">
        <h2>
          <Package size={20} />
          저장된 데이터 구조
        </h2>

        {assembledStructures.length === 0 ? (
          <div className="empty-state-card">
            <div className="empty-state-icon">
              <Boxes size={48} strokeWidth={1.5} />
            </div>
            <h3>저장된 구조가 없습니다</h3>
            <p>
              여러 API 소스의 데이터를 조합하여<br/>
              원하는 형태의 데이터 구조를 만들어 보세요.
            </p>
            <button className="btn btn-primary btn-lg" onClick={handleNewStructure}>
              <Plus size={18} />
              새 구조 만들기
            </button>
          </div>
        ) : (
          <div className="structure-cards">
            {assembledStructures.map(structure => {
              const sourceCount = structure.sourceIds?.length || 0;
              const fieldCount = countFields(structure.rootNode);
              const isSelected = selectedStructure?.id === structure.id;

              return (
                <div
                  key={structure.id}
                  className={`structure-card ${isSelected ? 'selected' : ''}`}
                  onClick={() => handleCardClick(structure)}
                >
                  <div className="structure-card-header">
                    <div className="structure-card-icon">
                      <Layers size={20} />
                    </div>
                    <div className="structure-card-title">
                      <h4>{structure.name}</h4>
                      {structure.description && (
                        <p className="structure-card-desc">{structure.description}</p>
                      )}
                    </div>
                  </div>

                  <div className="structure-card-stats">
                    <div className="stat-item">
                      <Database size={14} />
                      <span>{sourceCount}개 소스</span>
                    </div>
                    <div className="stat-item">
                      <Boxes size={14} />
                      <span>{fieldCount}개 필드</span>
                    </div>
                  </div>

                  <div className="structure-card-preview">
                    <div className="preview-label">
                      <Eye size={12} />
                      <span>미리보기</span>
                    </div>
                    <pre>{JSON.stringify(generatePreview(structure.rootNode), null, 2).slice(0, 180)}...</pre>
                  </div>

                  <div className="structure-card-footer">
                    <div className="footer-meta">
                      <Calendar size={12} />
                      <span>{new Date(structure.updatedAt).toLocaleDateString('ko-KR')}</span>
                    </div>
                    <div className="card-actions">
                      <button
                        className="btn btn-icon btn-ghost"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingStructure(structure);
                          setStructureName(structure.name);
                          setStructureDesc(structure.description || '');
                          setRootNode(structure.rootNode);
                          setShowEditor(true);
                        }}
                        title="편집"
                      >
                        <Settings2 size={16} />
                      </button>
                      <button
                        className="btn btn-icon btn-ghost btn-danger-ghost"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteStructure(structure.id);
                        }}
                        title="삭제"
                      >
                        <Trash2 size={16} />
                      </button>
                      <button
                        className={`btn btn-sm ${structure.collectionEnabled ? 'btn-success' : 'btn-primary'}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          openCollectionModal(structure);
                        }}
                        title="수집 설정"
                      >
                        <Clock size={14} />
                        {structure.collectionEnabled ? '수집중' : '수집 설정'}
                      </button>
                      {structure.collectionEnabled && (
                        <button
                          className="btn btn-sm btn-secondary"
                          onClick={(e) => {
                            e.stopPropagation();
                            openDataViewer(structure);
                          }}
                          title="수집된 데이터 보기"
                        >
                          <Download size={14} />
                          데이터
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 오른쪽 사이드바 - 구조 상세보기 */}
      {selectedStructure && (
        <div className="structure-sidebar-overlay" onClick={() => setSelectedStructure(null)}>
          <aside className="structure-sidebar" onClick={(e) => e.stopPropagation()}>
            <div className="sidebar-header">
              <div className="sidebar-title">
                <Layers size={20} />
                <h3>{selectedStructure.name}</h3>
              </div>
              <button
                className="btn btn-icon btn-ghost"
                onClick={() => setSelectedStructure(null)}
              >
                <X size={20} />
              </button>
            </div>

            {selectedStructure.description && (
              <p className="sidebar-description">{selectedStructure.description}</p>
            )}

            <div className="sidebar-stats">
              <div className="sidebar-stat">
                <Database size={14} />
                <span>{selectedStructure.sourceIds?.length || 0}개 소스</span>
              </div>
              <div className="sidebar-stat">
                <Boxes size={14} />
                <span>{countFields(selectedStructure.rootNode)}개 필드</span>
              </div>
              <div className="sidebar-stat">
                <Calendar size={14} />
                <span>{new Date(selectedStructure.updatedAt).toLocaleDateString('ko-KR')}</span>
              </div>
            </div>

            <div className="sidebar-content">
              <div className="sidebar-section">
                <div className="sidebar-section-header">
                  <FolderTree size={16} />
                  <h4>구조 상세보기</h4>
                </div>
                <div className="sidebar-tree-container">
                  {renderStructureTree(selectedStructure.rootNode)}
                </div>
              </div>

              <div className="sidebar-section">
                <div className="sidebar-section-header">
                  <Code size={16} />
                  <h4>데이터 미리보기</h4>
                </div>
                <pre className="sidebar-json-preview">
                  {JSON.stringify(generatePreview(selectedStructure.rootNode), null, 2)}
                </pre>
              </div>
            </div>

            <div className="sidebar-footer">
              <button className="btn btn-secondary" onClick={() => setSelectedStructure(null)}>
                닫기
              </button>
              <button className="btn btn-primary" onClick={handleEditFromSidebar}>
                <Edit3 size={16} />
                편집하기
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* 사용 설명 */}
      <section className="info-section">
        <h2>
          <Zap size={20} />
          사용 방법
        </h2>
        <div className="info-grid">
          <div className="info-card">
            <div className="info-card-icon">
              <PenTool size={24} />
            </div>
            <div className="info-card-content">
              <h4>1. 구조 설계</h4>
              <p>객체<code>{'{}'}</code>와 배열<code>{'[]'}</code>을 사용하여 원하는 JSON 구조를 만듭니다.</p>
            </div>
          </div>
          <div className="info-card">
            <div className="info-card-icon">
              <MousePointerClick size={24} />
            </div>
            <div className="info-card-content">
              <h4>2. 필드 매핑</h4>
              <p>왼쪽의 데이터 소스에서 필드를 드래그하여 구조에 배치합니다.</p>
            </div>
          </div>
          <div className="info-card">
            <div className="info-card-icon">
              <Download size={24} />
            </div>
            <div className="info-card-content">
              <h4>3. 데이터 수집</h4>
              <p>설계한 구조대로 여러 소스의 데이터가 조합되어 저장됩니다.</p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
