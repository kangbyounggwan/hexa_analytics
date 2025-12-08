import { X } from 'lucide-react';
import type { AnalysisTool } from './AnalysisSidebar';
import './ToolConfigModal.css';

interface ToolConfigModalProps {
  tool: AnalysisTool;
  onClose: () => void;
  onUpdateConfig: (toolId: string, config: Record<string, unknown>) => void;
}

export default function ToolConfigModal({
  tool,
  onClose,
  onUpdateConfig,
}: ToolConfigModalProps) {
  const handleConfigChange = (key: string, value: unknown) => {
    onUpdateConfig(tool.id, { [key]: value });
  };

  const renderConfigFields = () => {
    switch (tool.type) {
      case 'moving_average':
        return (
          <div className="config-field">
            <label>이동평균 기간</label>
            <input
              type="number"
              value={(tool.config.period as number) || 7}
              onChange={e => handleConfigChange('period', parseInt(e.target.value) || 7)}
              min={2}
              max={100}
            />
          </div>
        );

      case 'change_rate':
        return (
          <div className="config-field">
            <label>비교 기간 (n기 전)</label>
            <input
              type="number"
              value={(tool.config.period as number) || 1}
              onChange={e => handleConfigChange('period', parseInt(e.target.value) || 1)}
              min={1}
              max={50}
            />
          </div>
        );

      case 'outlier':
        return (
          <>
            <div className="config-field">
              <label>탐지 방법</label>
              <select
                value={(tool.config.method as string) || 'zscore'}
                onChange={e => handleConfigChange('method', e.target.value)}
              >
                <option value="zscore">Z-Score</option>
                <option value="iqr">IQR</option>
              </select>
            </div>
            <div className="config-field">
              <label>임계값</label>
              <input
                type="number"
                value={(tool.config.threshold as number) || 2}
                onChange={e => handleConfigChange('threshold', parseFloat(e.target.value) || 2)}
                step={0.1}
                min={1}
                max={5}
              />
            </div>
          </>
        );

      case 'simple_forecast':
        return (
          <div className="config-field">
            <label>예측 기간</label>
            <input
              type="number"
              value={(tool.config.horizon as number) || 7}
              onChange={e => handleConfigChange('horizon', parseInt(e.target.value) || 7)}
              min={1}
              max={30}
            />
          </div>
        );

      case 'exponential':
        return (
          <div className="config-field">
            <label>평활 계수 (Alpha)</label>
            <input
              type="number"
              value={(tool.config.alpha as number) || 0.3}
              onChange={e => handleConfigChange('alpha', parseFloat(e.target.value) || 0.3)}
              step={0.1}
              min={0}
              max={1}
            />
          </div>
        );

      case 'lag_correlation':
        return (
          <div className="config-field">
            <label>최대 지연 기간</label>
            <input
              type="number"
              value={(tool.config.maxLag as number) || 10}
              onChange={e => handleConfigChange('maxLag', parseInt(e.target.value) || 10)}
              min={1}
              max={50}
            />
          </div>
        );

      case 'distribution':
        return (
          <div className="config-field">
            <label>히스토그램 구간 수</label>
            <input
              type="number"
              value={(tool.config.bins as number) || 20}
              onChange={e => handleConfigChange('bins', parseInt(e.target.value) || 20)}
              min={5}
              max={100}
            />
          </div>
        );

      default:
        return (
          <p className="no-config-message">이 도구에는 설정 가능한 옵션이 없습니다.</p>
        );
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content tool-config-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{tool.name} 설정</h3>
          <button className="btn-close" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        <div className="modal-body">
          {renderConfigFields()}
        </div>
        <div className="modal-footer">
          <button className="btn btn-primary" onClick={onClose}>확인</button>
        </div>
      </div>
    </div>
  );
}
