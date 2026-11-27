import type { StagedFile } from '../types';

type Props = {
  files: StagedFile[];
  repoPaths: Set<string>;
  stripTop: boolean;
  canStrip: boolean;
  onToggleStrip: () => void;
  onPathChange: (id: string, value: string) => void;
  onSkip: (id: string) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
};

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function StagedFiles({
  files,
  repoPaths,
  stripTop,
  canStrip,
  onToggleStrip,
  onPathChange,
  onSkip,
  onRemove,
  onClear,
}: Props) {
  const active = files.filter((file) => !file.skip);
  const overwriteCount = active.filter((file) => repoPaths.has(file.path)).length;
  const seen = new Map<string, number>();
  for (const file of files) seen.set(file.path, (seen.get(file.path) ?? 0) + 1);
  const duplicates = new Set([...seen.entries()].filter(([, count]) => count > 1).map(([path]) => path));
  const newCount = active.length - overwriteCount;

  return (
    <div className="card">
      <div className="card-head card-head-row">
        <div>
          <h2 className="card-title">File yang akan disuntikkan</h2>
          <p className="card-hint">
            {files.length === 0
              ? 'Belum ada file.'
              : `${active.length} file aktif · ${newCount} baru · ${overwriteCount} menimpa file lama`}
          </p>
        </div>
        {files.length > 0 ? (
          <button type="button" className="btn btn-ghost" onClick={onClear}>
            Kosongkan
          </button>
        ) : null}
      </div>

      {files.length === 0 ? (
        <p className="empty">
          Tarik file atau folder ke area di atas, atau pakai tombol <strong>Pilih file</strong> dan{' '}
          <strong>Pilih folder</strong>. Struktur subfolder ikut terbawa.
        </p>
      ) : (
        <>
          <label className="checkbox strip-toggle">
            <input type="checkbox" checked={stripTop} onChange={onToggleStrip} disabled={!canStrip} />
            <span>
              Buang folder teratas dari struktur
              {!canStrip ? ' (butuh file di dalam subfolder)' : ''}
            </span>
          </label>

          <ul className="file-list">
            {files.map((file) => {
              const isDuplicate = duplicates.has(file.path);
              const isOverwrite = repoPaths.has(file.path);
              return (
                <li key={file.id} className={`file-row${file.skip ? ' is-skip' : ''}`}>
                  <div className="file-main">
                    <span className="file-name">{file.file.name}</span>
                    <input
                      className="input mono file-path"
                      value={file.path}
                      onChange={(event) => onPathChange(file.id, event.target.value)}
                      aria-label={`Path repo untuk ${file.file.name}`}
                      spellCheck={false}
                    />
                  </div>
                  <span className="file-size">{formatSize(file.file.size)}</span>
                  <span
                    className={`badge ${
                      isDuplicate ? 'badge-danger' : file.skip ? 'badge-muted' : isOverwrite ? 'badge-warn' : 'badge-ok'
                    }`}
                  >
                    {isDuplicate ? 'Path ganda' : file.skip ? 'Dilewati' : isOverwrite ? 'Timpa' : 'Baru'}
                  </span>
                  <div className="file-actions">
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => onSkip(file.id)}
                      aria-label={file.skip ? `Aktifkan ${file.file.name}` : `Lewati ${file.file.name}`}
                    >
                      {file.skip ? 'Aktifkan' : 'Lewati'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => onRemove(file.id)}
                      aria-label={`Hapus ${file.file.name} dari daftar`}
                    >
                      Hapus
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
