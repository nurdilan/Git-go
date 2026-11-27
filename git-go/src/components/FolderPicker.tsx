import { useState } from 'react';
import type { FolderNode } from '../types';

type Props = {
  nodes: FolderNode[];
  target: string;
  onSelect: (path: string) => void;
  loading: boolean;
  error: string | null;
};

export function FolderPicker({ nodes, target, onSelect, loading, error }: Props) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [manual, setManual] = useState('');

  function toggle(path: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  function renderNodes(list: FolderNode[], depth: number) {
    return list.map((node) => {
      const isOpen = expanded.has(node.path);
      const active = target === node.path;
      return (
        <li key={node.path}>
          <div className={`folder-row${active ? ' is-active' : ''}`} style={{ paddingLeft: 6 + depth * 14 }}>
            {node.children.length > 0 ? (
              <button
                type="button"
                className="folder-caret"
                aria-label={isOpen ? `Tutup ${node.name}` : `Buka ${node.name}`}
                aria-expanded={isOpen}
                onClick={() => toggle(node.path)}
              >
                {isOpen ? '−' : '+'}
              </button>
            ) : (
              <span className="folder-caret is-empty" aria-hidden="true" />
            )}
            <button type="button" className="folder-name" onClick={() => onSelect(node.path)}>
              {node.name}
            </button>
          </div>
          {isOpen && node.children.length > 0 ? (
            <ul className="folder-list">{renderNodes(node.children, depth + 1)}</ul>
          ) : null}
        </li>
      );
    });
  }

  return (
    <div className="card folder-card">
      <div className="card-head">
        <h2 className="card-title">Folder tujuan</h2>
        <p className="card-hint">
          Pilih folder tempat file akan ditulis. Path saat ini:{' '}
          <span className="mono">{target || '/ (root repo)'}</span>
        </p>
      </div>

      <div className="folder-tree">
        <div className={`folder-row${target === '' ? ' is-active' : ''}`}>
          <span className="folder-caret is-empty" aria-hidden="true" />
          <button type="button" className="folder-name" onClick={() => onSelect('')}>
            root repo
          </button>
        </div>
        {loading ? (
          <p className="empty">Memuat struktur folder…</p>
        ) : error ? (
          <p className="alert alert-error" role="alert">
            {error}
          </p>
        ) : nodes.length === 0 ? (
          <p className="empty">Repo ini belum punya folder. File bisa langsung masuk ke root.</p>
        ) : (
          <ul className="folder-list">{renderNodes(nodes, 0)}</ul>
        )}
      </div>

      <form
        className="manual-path"
        onSubmit={(event) => {
          event.preventDefault();
          onSelect(manual.trim().replace(/^\/+|\/+$/g, ''));
          setManual('');
        }}
      >
        <label className="field">
          <span className="label">Atau ketik path folder</span>
          <input
            className="input mono"
            placeholder="assets/img/2026"
            value={manual}
            onChange={(event) => setManual(event.target.value)}
          />
        </label>
        <button type="submit" className="btn btn-subtle" disabled={!manual.trim()}>
          Pakai
        </button>
      </form>
    </div>
  );
}
