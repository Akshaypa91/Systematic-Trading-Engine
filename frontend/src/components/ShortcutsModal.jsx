import { useLayoutEffect, useRef } from 'react';
import { Keyboard, X } from 'lucide-react';
import { SHORTCUT_ROUTES } from '../hooks/useGlobalShortcuts';

export default function ShortcutsModal({ open, onClose }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    if (!open) return;
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, [open]);

  if (!open) return null;

  return (
    <dialog ref={ref} className="shortcuts-modal" aria-labelledby="shortcuts-heading"
      onCancel={onClose}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div>
        <header>
          <Keyboard size={20} aria-hidden="true" />
          <h2 id="shortcuts-heading">Keyboard shortcuts</h2>
          <button onClick={onClose} className="btn btn-ghost" aria-label="Close shortcuts">
            <X size={18} />
          </button>
        </header>
        <p>Press the keys in order. Press <kbd className="kbd">Esc</kbd> to close.</p>
        <dl>
          {[...SHORTCUT_ROUTES, { keys: '?', label: 'Show keyboard shortcuts' }].map(({ keys, label }) => (
            <div key={keys} className="shortcuts-row">
              <dt>{label}</dt>
              <dd>{keys.split(' ').map(key => <kbd key={key} className="kbd">{key.toUpperCase()}</kbd>)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </dialog>
  );
}
