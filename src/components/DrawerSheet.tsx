import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import './DrawerSheet.css';

export interface DrawerSheetProps {
  open: boolean;
  title: string;
  subtitle?: string;
  tone?: 'surface' | 'stage';
  onClose: () => void;
  children: ReactNode;
}

export function DrawerSheet({
  open,
  title,
  subtitle,
  tone = 'surface',
  onClose,
  children,
}: DrawerSheetProps) {
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  if (!open) return null;

  const sheet = (
    <div
      className="ds-backdrop"
      data-tone={tone}
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div
        className="ds-panel"
        data-tone={tone}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header className="ds-head">
          <div className="ds-head-copy">
            <h2 className="ds-title">{title}</h2>
            {subtitle && <p className="ds-sub">{subtitle}</p>}
          </div>
          <button
            type="button"
            className="ds-close"
            aria-label="Close"
            onClick={onClose}
          >
            ×
          </button>
        </header>
        <div className="ds-body">{children}</div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(sheet, document.body) : sheet;
}
