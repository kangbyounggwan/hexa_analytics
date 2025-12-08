import React from 'react';
import { Loader2 } from 'lucide-react';
import './EmptyState.css';

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description?: string;
  loading?: boolean;
}

export default function EmptyState({
  icon,
  title,
  description,
  loading = false,
}: EmptyStateProps) {
  return (
    <div className="empty-state-centered">
      {loading ? (
        <Loader2 size={48} className="spinning" />
      ) : (
        icon
      )}
      <h3>{title}</h3>
      {description && <p>{description}</p>}
    </div>
  );
}
