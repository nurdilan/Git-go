import { useMemo, useState } from 'react';
import type { TreeEntry } from '../github';

type Props = {
  branch: string;
  entries: TreeEntry[] | null;
  loading: boolean;
  error: string | null;
  busy: boolean;
  result: { commitUrl: string; count: number; branch: string } | null;
  onDelete: (paths: string[], message: string) => void;
  onRefresh: () => void;
};

type Row = {
  path: string;
  isFolder: boolean;
  files: string[];
};

const MAX_ROWS = 300;

export function RepoCleaner({ branch, entries, loading, error, busy, result, onDelete, onRefresh }: Props) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState('');

  const blobs = useMemo(
    () => (entries ?? []).filter((entry) => entry.type === 'blob').map((entry) => entry.path),
    [entries],
  );

  const rows = useMemo<Row[]>(() => {
    const list: Row[] = [];
    for (const entry of entries ?? []) {
      if (entry.type === 'blob') {
        list.push({ path: entry.path, isFolder: false, files: [entry.path] });
      } else if (entry.type === 'tree') {
        const prefix = `${entry.path}/`;
        const files = blobs.filter((path) => path.startsWith(prefix));
        if (files.length > 0) list.push({ path: entry.path, isFolder: true, files });
      }
    }
    const needle = query.trim().toLowerCase();
    if (!needle) return list;
    return list.filter((row) => {
      if (row.path.toLowerCase().includes(needle)) return true;
      return row.isFolder && row.files.some((file) => file.toLowerCase().includes(needle));
    });
  }, [entries, blobs, query]);

  const visibleRows = rows.slice(0, MAX_ROWS);
  const selectedCount = selected.size;

  function isRowSelected(row: Row): boolean {
    return row.files.every((file) => selected.has(file));
  }

  function isRowPartial(row: Row): boolean {
    const hits = row.files.filter((file) => selected.has(file)).length;
    return hits > 0 && hits < row.files.length;
  }

  function toggleRow(row: Row) {
    setSelected((prev) => {
      const next = new Set(prev);
      const all = row.files.every((file) => next.has(file));
      for (const file of row.files) {
        if (all) next.delete(file);
        else next.add(file);
      }
      return next;
    });
  }

  return (
    <div className="card">
      <div className="card-head card-head-row">
        <div>
          <h2 className="card-title">Hapus file &amp; folder dari repo</h2>
          <p className="card-hint">
            Pilih isi repo yang mau dibuang, lalu hapus dalam satu commit. Berlaku di branch{' '}
            <span className="mono">{branch || '…'}</span>.
          </p>
        </div>
        <div className="cleaner-actions">
          {selectedCount > 0 ? (
            <button type="button" className="btn btn-ghost" onClick={() => setSelected(new Set())}>
              Kosongkan pilihan
            </button>
          ) : null}
          <button type="button" className="btn btn-ghost" onClick={onRefresh} disabled={loading || busy}>
            Muat ulang
          </button>
        </div>
      </div>

      {loading ? (
        <p className="empty">Memuat isi repo…</p>
      ) : error ? (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      ) : blobs.length === 0 ? (
        <p className="empty">Repo ini belum punya file. Tidak ada yang bisa dihapus.</p>
      ) : (
        <>
          <label className="field">
            <span className="label">Cari file atau folder</span>
            <input
              className="input"
              placeholder="mis. assets/img"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>

          <ul className="file-list cleaner-list">
            {visibleRows.map((row) => {
              const checked = isRowSelected(row);
              const partial = isRowPartial(row);
              return (
                <li key={row.path} className="file-row">
                  <label className="checkbox cleaner-row">
                    <input
                      type="checkbox"
                      checked={checked}
                      ref={(node) => {
                        if (node) node.indeterminate = partial;
                      }}
                      onChange={() => toggleRow(row)}
                    />
                    <span className="file-name mono">{row.isFolder ? `${row.path}/` : row.path}</span>
                  </label>
                  <span className={`badge ${row.isFolder ? 'badge-muted' : 'badge-ok'}`}>
                    {row.isFolder ? `folder · ${row.files.length} file` : 'file'}
                  </span>
                </li>
              );
            })}
          </ul>

          {rows.length > MAX_ROWS ? (
            <p className="card-hint">
              Menampilkan {MAX_ROWS} dari {rows.length} baris. Pakai kolom pencarian untuk menyempitkan.
            </p>
          ) : null}

          <label className="field">
            <span className="label">Pesan commit</span>
            <input
              className="input"
              placeholder={`Hapus ${selectedCount || '…'} file dari repo`}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
            />
          </label>

          {result ? (
            <div className="result">
              <p>
                {result.count} file dihapus dari <span className="mono">{result.branch}</span>.
              </p>
              <div className="result-links">
                <a href={result.commitUrl} target="_blank" rel="noreferrer">
                  Lihat commit di GitHub
                </a>
              </div>
            </div>
          ) : null}

          <button
            type="button"
            className="btn btn-danger commit-btn"
            disabled={selectedCount === 0 || busy}
            onClick={() => onDelete([...selected], message)}
          >
            {busy ? 'Memproses…' : `Hapus ${selectedCount} file`}
          </button>
          <p className="card-hint">
            Memilih folder berarti semua file di dalamnya ikut terhapus. File bisa dikembalikan dari
            riwayat commit di GitHub.
          </p>
        </>
      )}
    </div>
  );
}
