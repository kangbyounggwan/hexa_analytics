import React from 'react';
import { TrendingUp, TrendingDown, Minus } from 'lucide-react';
import './StatsCard.css';

export interface StatItem {
  label: string;
  value: string | number;
}

interface StatsCardProps {
  fieldName: string;
  color: string;
  trend?: 'up' | 'down' | 'stable';
  changePercent?: number;
  stats: StatItem[];
  children?: React.ReactNode;
}

export default function StatsCard({
  fieldName,
  color,
  trend = 'stable',
  changePercent = 0,
  stats,
  children,
}: StatsCardProps) {
  const getTrendIcon = () => {
    switch (trend) {
      case 'up':
        return <TrendingUp className="trend-icon up" size={16} />;
      case 'down':
        return <TrendingDown className="trend-icon down" size={16} />;
      default:
        return <Minus className="trend-icon stable" size={16} />;
    }
  };

  const getTrendColor = () => {
    switch (trend) {
      case 'up':
        return '#10b981';
      case 'down':
        return '#ef4444';
      default:
        return '#6b7280';
    }
  };

  return (
    <div className="stat-card-compact" style={{ borderTopColor: color }}>
      <div className="stat-header-row">
        <span className="stat-name">{fieldName}</span>
        <span className="stat-trend-badge" style={{ color: getTrendColor() }}>
          {getTrendIcon()}
          {changePercent > 0 ? '+' : ''}{changePercent.toFixed(1)}%
        </span>
      </div>
      <div className="stat-values-row">
        {stats.map((stat, idx) => (
          <div key={idx} className="stat-val">
            <span className="val-label">{stat.label}</span>
            <span className="val-num">{stat.value}</span>
          </div>
        ))}
      </div>
      {children}
    </div>
  );
}

// 간단한 통계 행 컴포넌트
export function StatRow({
  label,
  value,
  highlight = false,
}: {
  label: string;
  value: React.ReactNode;
  highlight?: boolean;
}) {
  return (
    <div className="stat-row">
      <span className="stat-label">{label}</span>
      <span className={`stat-value ${highlight ? 'highlight' : ''}`}>{value}</span>
    </div>
  );
}
