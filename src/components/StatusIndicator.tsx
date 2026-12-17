import React from 'react';
import { AlertCircle, CheckCircle2, Slash } from 'lucide-react';
import type { IntegrationStatus } from '../types/kapah';

interface StatusIndicatorProps {
  status: IntegrationStatus;
}

export const StatusIndicator: React.FC<StatusIndicatorProps> = ({ status }) => {
  if (status === 'FUNCIONANDO') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 whitespace-nowrap shrink-0">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        FUNCIONANDO
      </span>
    );
  }
  if (status === 'NO COMPATIBLE') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-400 whitespace-nowrap shrink-0">
        <Slash className="w-3.5 h-3.5 shrink-0" />
        NO COMPATIBLE
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 whitespace-nowrap shrink-0">
      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
      PENDIENTE DE CONFIGURACIÓN
    </span>
  );
};
