import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileCheck2,
  XCircle,
} from 'lucide-react';
import { RefundStatus, STATUS_META } from '../types/refund';

interface StatusIndicatorProps {
  status: RefundStatus;
  variant?: 'compact' | 'detailed';
}

export function StatusIndicator({
  status,
  variant = 'compact',
}: StatusIndicatorProps) {
  const meta = STATUS_META[status];

  const config: Record<
    RefundStatus,
    {
      icon: typeof Clock;
      containerClass: string;
      iconClass: string;
    }
  > = {
    REQ: {
      icon: Clock,
      containerClass: 'bg-sky-50 text-sky-800 border-sky-200',
      iconClass: 'text-sky-700',
    },
    VER: {
      icon: ClipboardCheck,
      containerClass: 'bg-amber-50 text-amber-800 border-amber-200',
      iconClass: 'text-amber-700',
    },
    APP: {
      icon: FileCheck2,
      containerClass: 'bg-blue-50 text-blue-800 border-blue-200',
      iconClass: 'text-blue-700',
    },
    PAID: {
      icon: CheckCircle2,
      containerClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      iconClass: 'text-emerald-700',
    },
    REJ: {
      icon: XCircle,
      containerClass: 'bg-red-50 text-red-800 border-red-200',
      iconClass: 'text-red-700',
    },
  };

  const { icon: Icon, containerClass, iconClass } = config[status];

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${containerClass}`}
    >
      <Icon className={`h-3.5 w-3.5 shrink-0 ${iconClass}`} aria-hidden="true" />
      <span className="font-mono font-semibold">{meta.code}</span>
      {variant === 'detailed' ? (
        <span>· {meta.title}</span>
      ) : (
        <span>· {meta.shortLabel}</span>
      )}
    </span>
  );
}
