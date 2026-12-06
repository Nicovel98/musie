import { useEffect, useRef, type ChangeEventHandler, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useFocusTrap } from '../hooks/useFocusTrap';

interface ModalProps {
  titleId: string;
  onClose: () => void;
  children: ReactNode;
  backdropClassName?: string;
  panelClassName?: string;
}

export const Modal = ({
  titleId,
  onClose,
  children,
  backdropClassName = 'items-center',
  panelClassName = '',
}: ModalProps) => {
  const dialogRef = useRef<HTMLDivElement>(null);

  useFocusTrap(dialogRef, true);

  useEffect(() => {
    dialogRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return createPortal(
    <div
      className={`fixed inset-0 z-50 flex justify-center overflow-y-auto bg-black/60 p-4 backdrop-blur-sm ${backdropClassName}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`relative my-auto max-h-[calc(100dvh-2rem)] w-full overflow-y-auto rounded-3xl border border-[var(--glass-border)] bg-[var(--bg-main)] shadow-2xl ${panelClassName}`}
      >
        {children}
      </div>
    </div>,
    document.body
  );
};

interface AlertProps {
  children: ReactNode;
  className?: string;
}

export const Alert = ({ children, className = '' }: AlertProps) => (
  <div role="alert" className={className}>
    {children}
  </div>
);

interface TabButtonProps {
  children: ReactNode;
  selected: boolean;
  onClick: () => void;
  className: string;
}

export const TabButton = ({ children, selected, onClick, className }: TabButtonProps) => (
  <button type="button" role="tab" aria-selected={selected} onClick={onClick} className={className}>
    {children}
  </button>
);

interface IconButtonProps {
  label: string;
  children: ReactNode;
  onClick: () => void;
  className?: string;
  disabled?: boolean;
  title?: string;
}

export const IconButton = ({
  label,
  children,
  onClick,
  className = '',
  disabled,
  title,
}: IconButtonProps) => (
  <button
    type="button"
    aria-label={label}
    onClick={onClick}
    className={className}
    disabled={disabled}
    title={title}
  >
    {children}
  </button>
);

interface SearchFieldProps {
  value: string;
  onChange: ChangeEventHandler<HTMLInputElement>;
  placeholder: string;
  label?: string;
  ariaLabel?: string;
  className: string;
  inputClassName: string;
  trailing?: ReactNode;
}

export const SearchField = ({
  value,
  onChange,
  placeholder,
  label,
  ariaLabel,
  className,
  inputClassName,
  trailing,
}: SearchFieldProps) => (
  <label className={className}>
    {label && (
      <span className="shrink-0 text-[10px] font-black uppercase tracking-[0.2em] text-[var(--text-muted)]">
        {label}
      </span>
    )}
    <input
      type="search"
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      aria-label={ariaLabel}
      className={inputClassName}
    />
    {trailing}
  </label>
);

interface EmptyStateProps {
  title: string;
  description?: string;
  icon?: ReactNode;
  action?: ReactNode;
  className?: string;
  descriptionClassName?: string;
}

export const EmptyState = ({
  title,
  description,
  icon,
  action,
  className = '',
  descriptionClassName = '',
}: EmptyStateProps) => (
  <div className={`flex flex-col items-center text-center ${className}`}>
    {icon}
    <p className="mt-3 text-lg font-black text-[var(--text-main)]">{title}</p>
    {description && (
      <p className={`mt-1 max-w-sm text-sm text-[var(--text-muted)] ${descriptionClassName}`}>
        {description}
      </p>
    )}
    {action}
  </div>
);
