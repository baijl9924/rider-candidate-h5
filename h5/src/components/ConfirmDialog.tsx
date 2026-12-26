import React, { useEffect, useId, useRef } from 'react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/**
 * Native <dialog> modal adhering to Modern Web Guidance:
 * - Uses native showModal() (no redundant role="dialog" or aria-modal)
 * - Places autofocus on the safe Cancel button for destructive confirmations
 * - Relies on browser Esc / back-gesture dismissal and resets returnValue cleanly
 */
export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = '取消',
  destructive = false,
  busy = false,
  onConfirm,
  onClose,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open) {
      if (!dlg.open) {
        if (typeof dlg.showModal === 'function') {
          dlg.showModal();
        } else {
          // jsdom fallback where HTMLDialogElement.showModal may not be implemented
          dlg.setAttribute('open', '');
        }
      }
    } else if (dlg.open) {
      if (typeof dlg.close === 'function') {
        dlg.close();
      } else {
        dlg.removeAttribute('open');
      }
    }
  }, [open]);

  const handleClose = () => {
    const dlg = dialogRef.current;
    if (dlg) {
      dlg.returnValue = '';
    }
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="confirm-dialog"
      aria-labelledby={titleId}
      onClose={handleClose}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      data-testid="confirm-dialog"
    >
      <div className="confirm-dialog__content">
        <h1 id={titleId} className="confirm-dialog__title">
          {title}
        </h1>
        <p className="confirm-dialog__desc">{description}</p>
        <div className="confirm-dialog__actions">
          <button
            type="button"
            className="btn btn--secondary"
            autoFocus
            disabled={busy}
            onClick={() => {
              const dlg = dialogRef.current;
              if (dlg && typeof dlg.close === 'function') {
                dlg.close('cancel');
              } else {
                onClose();
              }
            }}
            data-testid="confirm-dialog-cancel"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn ${destructive ? 'btn--danger' : 'btn--primary'}`}
            disabled={busy}
            onClick={onConfirm}
            data-testid="confirm-dialog-confirm"
          >
            {busy ? '处理中…' : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
};
