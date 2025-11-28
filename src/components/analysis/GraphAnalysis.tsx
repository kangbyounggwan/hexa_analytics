import { useState, useEffect, useRef, useCallback } from 'react';
import ForceGraph2D from 'react-force-graph-2d';
import {
  ZoomIn, ZoomOut, Maximize2, RefreshCw, Filter,
  Download, AlertCircle, Info, Search
} from 'lucide-react';
import { useAuth } from '../../App';

// 타입 정의
interface GraphNode {
  id: string;
  label: string;
  type: string;        // 클래스 타입
  color?: string;
  size?: number;
  properties?: Record<string, unknown>;
}

interface GraphLink {
  source: string;
  target: string;
  label: string;       // 관계 타입
  color?: string;
}

interface GraphData {
  nodes: GraphNode[];
  links: GraphLink[];
}

// 클래스별 색상 정의
const CLASS_COLORS: Record<string, string> = {
  'Thing': '#94a3b8',
  'Sensor': '#3b82f6',
  'Measurement': '#10b981',
  'Equipment': '#f59e0b',
  'Place': '#8b5cf6',
  'Process': '#ec4899',
  'Product': '#06b6d4',
  'Agent': '#ef4444',
  'Event': '#f97316',
  'Document': '#6366f1',
};

// 샘플 데이터 (실제로는 DB에서 로드)
const SAMPLE_GRAPH_DATA: GraphData = {
  nodes: [
    // 센서들
    { id: 'sensor-1', label: '온도센서-A01', type: 'Sensor' },
    { id: 'sensor-2', label: '압력센서-B02', type: 'Sensor' },
    { id: 'sensor-3', label: '습도센서-C03', type: 'Sensor' },

    // 측정값들
    { id: 'measure-1', label: '25.5°C', type: 'Measurement' },
    { id: 'measure-2', label: '1.2bar', type: 'Measurement' },
    { id: 'measure-3', label: '65%', type: 'Measurement' },

    // 장비
    { id: 'equip-1', label: 'CNC 가공기 #1', type: 'Equipment' },
    { id: 'equip-2', label: '컨베이어 #2', type: 'Equipment' },

    // 장소
    { id: 'place-1', label: '1공장 A동', type: 'Place' },
    { id: 'place-2', label: '1공장 B동', type: 'Place' },

    // 공정
    { id: 'process-1', label: '가공 공정', type: 'Process' },
    { id: 'process-2', label: '조립 공정', type: 'Process' },

    // 제품
    { id: 'product-1', label: '부품 A-100', type: 'Product' },
  ],
  links: [
    // 센서 -> 측정값
    { source: 'sensor-1', target: 'measure-1', label: 'measures' },
    { source: 'sensor-2', target: 'measure-2', label: 'measures' },
    { source: 'sensor-3', target: 'measure-3', label: 'measures' },

    // 센서 -> 장비 (설치 위치)
    { source: 'sensor-1', target: 'equip-1', label: 'attachedTo' },
    { source: 'sensor-2', target: 'equip-1', label: 'attachedTo' },
    { source: 'sensor-3', target: 'equip-2', label: 'attachedTo' },

    // 장비 -> 장소
    { source: 'equip-1', target: 'place-1', label: 'locatedIn' },
    { source: 'equip-2', target: 'place-2', label: 'locatedIn' },

    // 공정 -> 장비
    { source: 'process-1', target: 'equip-1', label: 'uses' },
    { source: 'process-2', target: 'equip-2', label: 'uses' },

    // 공정 -> 제품
    { source: 'process-1', target: 'product-1', label: 'produces' },
  ]
};

export default function GraphAnalysis() {
  const { user, showLoginModal } = useAuth();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const graphRef = useRef<any>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [graphData] = useState<GraphData>(SAMPLE_GRAPH_DATA);
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [selectedLink, setSelectedLink] = useState<GraphLink | null>(null);
  const [filterType, setFilterType] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [graphDimensions, setGraphDimensions] = useState({ width: 800, height: 500 });

  // 컨테이너 크기 감지
  useEffect(() => {
    const updateDimensions = () => {
      if (containerRef.current) {
        const { width, height } = containerRef.current.getBoundingClientRect();
        setGraphDimensions({ width: width - 32, height: Math.max(400, height - 100) });
      }
    };

    updateDimensions();
    window.addEventListener('resize', updateDimensions);
    return () => window.removeEventListener('resize', updateDimensions);
  }, []);

  // 노드에 색상 적용
  const processedData = {
    nodes: graphData.nodes
      .filter(node => filterType === 'all' || node.type === filterType)
      .filter(node => !searchQuery || node.label.toLowerCase().includes(searchQuery.toLowerCase()))
      .map(node => ({
        ...node,
        color: CLASS_COLORS[node.type] || CLASS_COLORS['Thing'],
        size: selectedNode?.id === node.id ? 12 : 8
      })),
    links: graphData.links.filter(link => {
      if (filterType === 'all') return true;
      const sourceNode = graphData.nodes.find(n => n.id === link.source);
      const targetNode = graphData.nodes.find(n => n.id === link.target);
      return sourceNode?.type === filterType || targetNode?.type === filterType;
    })
  };

  // 줌 컨트롤
  const handleZoomIn = useCallback(() => {
    graphRef.current?.zoom(1.5, 400);
  }, []);

  const handleZoomOut = useCallback(() => {
    graphRef.current?.zoom(0.67, 400);
  }, []);

  const handleFitView = useCallback(() => {
    graphRef.current?.zoomToFit(400);
  }, []);

  const handleRefresh = useCallback(() => {
    graphRef.current?.d3ReheatSimulation?.();
  }, []);

  // 노드 클릭 핸들러
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handleNodeClick = useCallback((node: any) => {
    setSelectedNode(node as GraphNode);
    setSelectedLink(null);

    // 노드로 이동
    if (node.x !== undefined && node.y !== undefined) {
      graphRef.current?.centerAt(node.x, node.y, 400);
    }
  }, []);

  // 링크 클릭 핸들러
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handleLinkClick = useCallback((link: any) => {
    setSelectedLink(link as GraphLink);
    setSelectedNode(null);
  }, []);

  // 노드 레이블 렌더링
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const nodeCanvasObject = useCallback((node: any, ctx: CanvasRenderingContext2D, globalScale: number) => {
    const label = node.label || '';
    const fontSize = 12 / globalScale;
    ctx.font = `${fontSize}px Pretendard, sans-serif`;

    // 노드 원
    ctx.beginPath();
    ctx.arc(node.x, node.y, node.size || 8, 0, 2 * Math.PI, false);
    ctx.fillStyle = node.color || '#94a3b8';
    ctx.fill();

    // 선택된 노드 강조
    if (selectedNode?.id === node.id) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2 / globalScale;
      ctx.stroke();
    }

    // 레이블
    if (globalScale > 0.5) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#0f172a';
      ctx.fillText(label, node.x, node.y + (node.size || 8) + fontSize);
    }
  }, [selectedNode]);

  // 링크 레이블 렌더링
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const linkCanvasObject = useCallback((link: any, ctx: CanvasRenderingContext2D, globalScale: number) => {
    if (globalScale < 1) return;

    const start = link.source;
    const end = link.target;
    if (!start || !end) return;
    const midX = (start.x + end.x) / 2;
    const midY = (start.y + end.y) / 2;

    const fontSize = 10 / globalScale;
    ctx.font = `${fontSize}px Pretendard, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 배경
    const textWidth = ctx.measureText(link.label).width;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.fillRect(midX - textWidth / 2 - 2, midY - fontSize / 2 - 1, textWidth + 4, fontSize + 2);

    // 텍스트
    ctx.fillStyle = '#64748b';
    ctx.fillText(link.label, midX, midY);
  }, []);

  // 그래프 내보내기
  const exportGraph = () => {
    const data = JSON.stringify(graphData, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'graph-data.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  // 고유 타입 목록
  const uniqueTypes = Array.from(new Set(graphData.nodes.map(n => n.type)));

  // 로그인 필요 체크
  if (!user) {
    return (
      <div className="empty-state">
        <AlertCircle size={48} />
        <h3>로그인이 필요합니다</h3>
        <p>그래프 분석 기능을 사용하려면 로그인해주세요</p>
        <button className="btn btn-primary" onClick={showLoginModal}>
          로그인
        </button>
      </div>
    );
  }

  return (
    <div className="graph-analysis">
      {/* 툴바 */}
      <div className="graph-toolbar">
        <div className="toolbar-left">
          {/* 검색 */}
          <div className="search-box">
            <Search size={16} />
            <input
              type="text"
              placeholder="노드 검색..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
            />
          </div>

          {/* 필터 */}
          <div className="filter-dropdown">
            <Filter size={16} />
            <select value={filterType} onChange={e => setFilterType(e.target.value)}>
              <option value="all">모든 타입</option>
              {uniqueTypes.map(type => (
                <option key={type} value={type}>{type}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="toolbar-right">
          <button className="btn-icon" onClick={handleZoomIn} title="확대">
            <ZoomIn size={18} />
          </button>
          <button className="btn-icon" onClick={handleZoomOut} title="축소">
            <ZoomOut size={18} />
          </button>
          <button className="btn-icon" onClick={handleFitView} title="전체 보기">
            <Maximize2 size={18} />
          </button>
          <button className="btn-icon" onClick={handleRefresh} title="재배치">
            <RefreshCw size={18} />
          </button>
          <button className="btn-icon" onClick={exportGraph} title="내보내기">
            <Download size={18} />
          </button>
        </div>
      </div>

      <div className="graph-layout">
        {/* 그래프 캔버스 */}
        <div className="graph-container card" ref={containerRef}>
          <ForceGraph2D
            ref={graphRef}
            graphData={processedData}
            width={graphDimensions.width}
            height={graphDimensions.height}
            nodeLabel="label"
            nodeCanvasObject={nodeCanvasObject}
            linkCanvasObjectMode={() => 'after'}
            linkCanvasObject={linkCanvasObject}
            linkColor={() => '#cbd5e1'}
            linkWidth={1.5}
            linkDirectionalArrowLength={4}
            linkDirectionalArrowRelPos={1}
            onNodeClick={handleNodeClick}
            onLinkClick={handleLinkClick}
            cooldownTicks={100}
            d3AlphaDecay={0.02}
            d3VelocityDecay={0.3}
          />
        </div>

        {/* 사이드 패널: 선택된 노드/링크 정보 */}
        <div className="graph-sidebar">
          {/* 범례 */}
          <div className="card legend-section">
            <h4>범례</h4>
            <div className="legend-list">
              {uniqueTypes.map(type => (
                <div key={type} className="legend-item">
                  <span
                    className="legend-color"
                    style={{ backgroundColor: CLASS_COLORS[type] || CLASS_COLORS['Thing'] }}
                  />
                  <span>{type}</span>
                </div>
              ))}
            </div>
          </div>

          {/* 선택된 노드 정보 */}
          {selectedNode && (
            <div className="card detail-section">
              <h4><Info size={16} /> 노드 정보</h4>
              <div className="detail-content">
                <div className="detail-row">
                  <span className="detail-label">ID</span>
                  <span className="detail-value">{selectedNode.id}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">레이블</span>
                  <span className="detail-value">{selectedNode.label}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">타입</span>
                  <span
                    className="detail-value type-badge"
                    style={{ backgroundColor: CLASS_COLORS[selectedNode.type] }}
                  >
                    {selectedNode.type}
                  </span>
                </div>

                {/* 연결된 노드들 */}
                <div className="connected-nodes">
                  <h5>연결된 관계</h5>
                  {graphData.links
                    .filter(l => l.source === selectedNode.id || l.target === selectedNode.id)
                    .map((link, idx) => {
                      const isSource = link.source === selectedNode.id;
                      const otherNodeId = isSource ? link.target : link.source;
                      const otherNode = graphData.nodes.find(n => n.id === otherNodeId);
                      return (
                        <div key={idx} className="connected-item">
                          {isSource ? '→' : '←'} {link.label} → {otherNode?.label}
                        </div>
                      );
                    })}
                </div>
              </div>
            </div>
          )}

          {/* 선택된 링크 정보 */}
          {selectedLink && (
            <div className="card detail-section">
              <h4><Info size={16} /> 관계 정보</h4>
              <div className="detail-content">
                <div className="detail-row">
                  <span className="detail-label">관계 타입</span>
                  <span className="detail-value">{selectedLink.label}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">출발</span>
                  <span className="detail-value">
                    {graphData.nodes.find(n => n.id === selectedLink.source)?.label}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">도착</span>
                  <span className="detail-value">
                    {graphData.nodes.find(n => n.id === selectedLink.target)?.label}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* 통계 */}
          <div className="card stats-section">
            <h4>그래프 통계</h4>
            <div className="stats-grid-small">
              <div className="stat-item">
                <span className="stat-num">{processedData.nodes.length}</span>
                <span className="stat-label">노드</span>
              </div>
              <div className="stat-item">
                <span className="stat-num">{processedData.links.length}</span>
                <span className="stat-label">관계</span>
              </div>
              <div className="stat-item">
                <span className="stat-num">{uniqueTypes.length}</span>
                <span className="stat-label">타입</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
