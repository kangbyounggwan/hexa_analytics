import React from 'react';
import { Settings, Loader2, RefreshCw, Plus, ChevronRight, X, Check } from 'lucide-react';
import './AnalysisSidebar.css';

// 분석 도구 타입
export interface AnalysisTool {
  id: string;
  category: string;
  type: string;
  name: string;
  config: Record<string, unknown>;
}

// 분석 카테고리 타입
export interface AnalysisCategory {
  id: string;
  name: string;
  icon: React.ComponentType<{ size?: number; style?: React.CSSProperties }>;
  color: string;
  tools: Array<{
    type: string;
    name: string;
    description: string;
    icon?: React.ComponentType<{ size?: number }>;
    config?: Record<string, unknown>;
  }>;
}

interface AnalysisSidebarProps {
  title?: string;
  children?: React.ReactNode;

  // 분석 카테고리
  categories?: AnalysisCategory[];
  expandedCategory: string | null;
  onCategoryToggle: (categoryId: string | null) => void;

  // 활성 도구
  activeTools: AnalysisTool[];
  onAddTool: (category: string, toolType: string, toolName: string, config?: Record<string, unknown>) => void;
  onRemoveTool: (toolId: string) => void;
  onToolConfig?: (tool: AnalysisTool, index: number) => void;

  // 액션
  loading?: boolean;
  analyzing?: boolean;
  onRefresh: () => void;
  onSave: () => void;
  saveDisabled?: boolean;
  saveLabel?: string;
}

export default function AnalysisSidebar({
  title = '분석 도구',
  children,
  categories = [],
  expandedCategory,
  onCategoryToggle,
  activeTools,
  onAddTool,
  onRemoveTool,
  onToolConfig,
  loading = false,
  analyzing = false,
  onRefresh,
  onSave,
  saveDisabled = false,
  saveLabel = '분석방법 저장',
}: AnalysisSidebarProps) {
  return (
    <aside className="analysis-sidebar">
      {/* 사이드바 헤더 */}
      <div className="sidebar-header">
        <h3><Settings size={16} /> {title}</h3>
      </div>

      {/* 자식 요소 (데이터 소스 선택, 시간 범위 등) */}
      {children}

      {/* 분석 카테고리 */}
      {categories.length > 0 && (
        <div className="sidebar-section">
          <label className="sidebar-label">분석 기법</label>
          <div className="tool-categories-sidebar">
            {categories.map(category => {
              const Icon = category.icon;
              const isExpanded = expandedCategory === category.id;
              return (
                <div key={category.id} className="tool-category-s">
                  <button
                    className="category-btn"
                    onClick={() => onCategoryToggle(isExpanded ? null : category.id)}
                  >
                    <Icon size={14} style={{ color: category.color }} />
                    <span>{category.name}</span>
                    <ChevronRight size={12} className={isExpanded ? 'rotated' : ''} />
                  </button>
                  {isExpanded && (
                    <div className="category-tools-s">
                      {category.tools.map(tool => (
                        <button
                          key={tool.type}
                          className="tool-btn-s"
                          onClick={() => onAddTool(category.id, tool.type, tool.name, tool.config)}
                          title={tool.description}
                        >
                          <Plus size={12} />
                          <span>{tool.name}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 활성 도구 목록 */}
      {activeTools.length > 0 && (
        <div className="sidebar-section">
          <label className="sidebar-label">
            <Check size={14} />
            적용된 분석 ({activeTools.length})
          </label>
          <div className="active-tools-list">
            {activeTools.map((tool, index) => {
              const category = categories.find(c => c.id === tool.category);
              return (
                <div
                  key={tool.id}
                  className="active-tool-item"
                  style={{ borderLeftColor: category?.color || '#666' }}
                >
                  <span className="tool-name-s">{tool.name}</span>
                  <div className="tool-actions-s">
                    {onToolConfig && tool.config && Object.keys(tool.config).length > 0 && (
                      <button
                        className="tool-btn-mini"
                        onClick={() => onToolConfig(tool, index)}
                        title="설정"
                      >
                        <Settings size={12} />
                      </button>
                    )}
                    <button
                      className="tool-btn-mini danger"
                      onClick={() => onRemoveTool(tool.id)}
                      title="제거"
                    >
                      <X size={12} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 액션 버튼 */}
      <div className="sidebar-actions">
        <button className="btn btn-secondary btn-full" onClick={onRefresh} disabled={loading}>
          {loading ? <Loader2 size={16} className="spinning" /> : <RefreshCw size={16} />}
          새로고침
        </button>
        <button
          className="btn btn-primary btn-full"
          onClick={onSave}
          disabled={saveDisabled || analyzing}
        >
          {analyzing ? <Loader2 size={16} className="spinning" /> : <Plus size={16} />}
          {saveLabel}
        </button>
      </div>
    </aside>
  );
}
