import { useEffect, type ReactNode } from 'react';

/** 画面共通の小さな部品。 */

export function Card({ title, children, className }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`card${className ? ` ${className}` : ''}`}>
      {title ? <h2>{title}</h2> : null}
      {children}
    </section>
  );
}

export function KpiTile({
  caption,
  value,
  unit = '件',
  note,
  accent = 'var(--accent)',
  alert = false,
}: {
  caption: string;
  value: number | string;
  unit?: string;
  note?: string;
  accent?: string;
  alert?: boolean;
}) {
  return (
    <div className={`kpi-tile${alert ? ' alert' : ''}`} style={alert ? undefined : { ['--accent' as string]: accent }}>
      <div className="kpi-caption">{caption}</div>
      <div className="kpi-value">
        {value}
        <span className="kpi-unit">{unit}</span>
      </div>
      {note ? <div className="kpi-note">{note}</div> : null}
    </div>
  );
}

/** 背景色に対して読みやすい文字色（白 or 黒）を返す。 */
export function foregroundFor(hex: string): string {
  const normalized = /^#[0-9A-Fa-f]{6}$/.test(hex) ? hex : '#4A7EBB';
  const r = Number.parseInt(normalized.slice(1, 3), 16);
  const g = Number.parseInt(normalized.slice(3, 5), 16);
  const b = Number.parseInt(normalized.slice(5, 7), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? '#202020' : '#ffffff';
}

export function Badge({ text, color }: { text: string; color: string }) {
  return (
    <span className="badge" style={{ background: color, color: foregroundFor(color) }}>
      {text}
    </span>
  );
}

export function Modal({
  title,
  onClose,
  children,
  footer,
  size = 'wide',
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'wide' | 'narrow';
}) {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className={`modal ${size}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="modal-header">
          <h2>{title}</h2>
          <button type="button" className="close" onClick={onClose} aria-label="閉じる">
            ×
          </button>
        </header>
        <div className="modal-body">{children}</div>
        {footer ? <footer className="modal-footer">{footer}</footer> : null}
      </div>
    </div>
  );
}

export function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return <div className="error-banner">{message}</div>;
}

export function Loading({ text = '読み込み中…' }: { text?: string }) {
  return <div className="loading">{text}</div>;
}

export function Empty({ text }: { text: string }) {
  return <div className="empty">{text}</div>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
    </div>
  );
}
