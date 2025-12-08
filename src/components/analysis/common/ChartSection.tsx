import React from 'react';
import { X } from 'lucide-react';
import './ChartSection.css';

interface ChartSectionProps {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
  onRemove?: () => void;
  actions?: React.ReactNode;
  className?: string;
}

export default function ChartSection({
  title,
  icon,
  children,
  onRemove,
  actions,
  className = '',
}: ChartSectionProps) {
  return (
    <section className={`chart-section ${className}`}>
      <div className="chart-header">
        <h3>
          {icon}
          {title}
        </h3>
        <div className="chart-actions">
          {actions}
          {onRemove && (
            <button
              className="chart-remove-btn"
              onClick={onRemove}
              title="차트 제거"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>
      <div className="chart-container">
        {children}
      </div>
    </section>
  );
}
