import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, DragEvent, ReactNode } from 'react';
import { GitHub, GitHubError, describeError, fileToBase64 } from './github';
import type { Branch, Repo, TreeEntry } from './github';
import { FolderPicker } from './components/FolderPicker';
import { RepoCleaner } from './components/RepoCleaner';
import { StagedFiles } from './components/StagedFiles';
import { TokenGate } from './components/TokenGate';
import type { FolderNode, PickedFile, StagedFile } from './types';

const TOKEN_KEY = 'repoinject.token';
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_FILES = 100;

type Busy = { label: string; done: number; total: number };
type CommitResult = { commitUrl: string; prUrl?: string; count: number; branch: string };

function composePath(target: string, rel: string, stripTop: boolean): string {
  let relative = rel;
  if (stripTop) {
    const parts = relative.split('/');
    if (parts.length > 1) relative = parts.slice(1).join('/');
  }
  const dir = target.replace(/^\/+|\/+$/g, '');
  return dir ? `${dir}/${relative}` : relative;
}

function buildFolders(entries: TreeEntry[]): FolderNode[] {
  const roots: FolderNode[] = [];
  const byPath = new Map<string, FolderNode>();
  const folderPaths = entries
    .filter((entry) => entry.type === 'tree')
    .map((entry) => entry.path)
    .sort();

  for (const path of folderPaths) {
    const parts = path.split('/');
    const node: FolderNode = { name: parts[parts.length - 1], path, children: [] };
    byPath.set(path, node);
    const parentPath = parts.slice(0, -1).join('/');
    if (parentPath) byPath.get(parentPath)?.children.push(node);
    else roots.push(node);
  }
  return roots;
}

/** Membaca folder yang dijatuhkan secara rekursif (webkitGetAsEntry). */
async function walkEntry(entry: FileSystemEntry, prefix: string, out: PickedFile[]): Promise<void> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => {
      (entry as FileSystemFileEntry).file(resolve, reject);
    });
    out.push({ file, rel: prefix + entry.name });
    return;
  }
  if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
        reader.readEntries(resolve, reject);
      });
      if (batch.length === 0) break;
      for (const child of batch) await walkEntry(child, `${prefix}${entry.name}/`, out);
    }
  }
}

function FileInput({ onFiles, children }: { onFiles: (items: PickedFile[]) => void; children: ReactNode }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        multiple
        hidden
        onChange={(event: ChangeEvent<HTMLInputElement>) => {
          const list = event.target.files;
          if (list) onFiles(Array.from(list).map((file) => ({ file, rel: file.name })));
          event.target.value = '';
        }}
      />
      <button type="button" className="btn btn-subtle" onClick={() => ref.current?.click()}>
        {children}
      </button>
    </>
  );
}

function FolderInput({ onFiles, children }: { onFiles: (items: PickedFile[]) => void; children: ReactNode }) {
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const input = ref.current;
    if (!input) return;
    input.setAttribute('webkitdirectory', '');
    input.setAttribute('directory', '');
    input.setAttribute('multiple', '');
  }, []);

  return (
    <>
      <input
        ref={ref}
        type="file"
        hidden
        onChange={(event: ChangeEvent<HTMLInputElement>) => {
          const list = event.target.files;
          if (list) {
            onFiles(
              Array.from(list).map((file) => ({
                file,
                rel: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
              })),
            );
          }
          event.target.value = '';
        }}
      />
      <button type="button" className="btn btn-subtle" onClick={() => ref.current?.click()}>
        {children}
      </button>
    </>
  );
}

export function App() {
  const [token, setToken] = useState<string>(() => localStorage.getItem(TOKEN_KEY) ?? '');
  const [account, setAccount] = useState<string | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [booting, setBooting] = useState(false);
  const [repos, setRepos] = useState<Repo[]>([]);
  const [repoQuery, setRepoQuery] = useState('');

  const [repo, setRepo] = useState<Repo | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branch, setBranch] = useState('');
  const [tree, setTree] = useState<TreeEntry[] | null>(null);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [treeNotice, setTreeNotice] = useState<string | null>(null);
  const [treeVersion, setTreeVersion] = useState(0);
  const [target, setTarget] = useState('');

  const [files, setFiles] = useState<StagedFile[]>([]);
  const [stripTop, setStripTop] = useState(false);
  const [dragging, setDragging] = useState(false);

  const [message, setMessage] = useState('');
  const [mode, setMode] = useState<'direct' | 'new-branch'>('direct');
  const [newBranch, setNewBranch] = useState('');
  const [openPr, setOpenPr] = useState(true);

  const [busy, setBusy] = useState<Busy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<CommitResult | null>(null);
  const [deleteResult, setDeleteResult] = useState<{ commitUrl: string; count: number; branch: string } | null>(
    null,
  );
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const client = useMemo(() => (token ? new GitHub(token) : null), [token]);

  // Muat akun + daftar repo setiap kali token berubah.
  useEffect(() => {
    if (!client) return;
    let cancelled = false;
    setBooting(true);
    setBootError(null);
    client
      .me()
      .then(async (me) => {
        if (cancelled) return;
        setAccount(me.login);
        const list = await client.repos();
        if (cancelled) return;
        setRepos(list);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setBootError(describeError(err));
        setAccount(null);
        setRepos([]);
        localStorage.removeItem(TOKEN_KEY);
        setToken('');
      })
      .finally(() => {
        if (!cancelled) setBooting(false);
      });
    return () => {
      cancelled = true;
    };
  }, [client]);

  // Ambil daftar branch saat repo berubah.
  useEffect(() => {
    if (!client || !repo) return;
    let cancelled = false;
    setBranches([]);
    setBranch('');
    setTree(null);
    setTarget('');
    client
      .branches(repo.full_name)
      .then((list) => {
        if (cancelled) return;
        setBranches(list);
        const preferred = list.find((item) => item.name === repo.default_branch) ?? list[0];
        setBranch(preferred?.name ?? repo.default_branch);
      })
      .catch((err: unknown) => {
        if (!cancelled) setTreeError(describeError(err));
      });
    return () => {
      cancelled = true;
    };
  }, [client, repo]);

  // Ambil struktur repo saat branch berubah atau setelah commit.
  useEffect(() => {
    if (!client || !repo || !branch) return;
    let cancelled = false;
    setTree(null);
    setTreeError(null);
    setTreeNotice(null);
    // Tepat setelah commit pertama, GitHub kadang masih membalas 404/409 sesaat.
    // Coba beberapa kali dulu sebelum menyimpulkan repo-nya kosong atau gagal.
    const loadTree = async () => {
      let lastError: unknown;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          return await client.tree(repo.full_name, branch);
        } catch (err) {
          lastError = err;
          const transient =
            err instanceof GitHubError && (err.status === 404 || err.status === 409 || err.status === 422);
          if (!transient) throw err;
          await new Promise((resolve) => setTimeout(resolve, 700 * (attempt + 1)));
        }
      }
      // Cadangan: cari commit terakhir branch lewat daftar branch, lalu baca tree dari sha-nya.
      if (lastError instanceof GitHubError && lastError.status === 404) {
        const list = await client.branches(repo.full_name);
        const hit = list.find((item) => item.name === branch);
        if (hit) return client.tree(repo.full_name, hit.commit.sha);
      }
      throw lastError;
    };

    loadTree()
      .then((response) => {
        if (cancelled) return;
        setTree(response.tree);
        if (response.truncated) {
          setTreeNotice('Daftar file repo dipotong GitHub karena terlalu besar, jadi penanda file yang sudah ada mungkin tidak lengkap.');
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        // 409/404 = repo belum punya commit sama sekali; itu bukan kegagalan.
        if (err instanceof GitHubError && (err.status === 409 || err.status === 404)) {
          setTree([]);
          setTreeNotice('Repo ini masih kosong (belum ada commit). File yang kamu unggah akan menjadi commit pertama.');
          return;
        }
        setTreeError(describeError(err));
      });
    return () => {
      cancelled = true;
    };
  }, [client, repo, branch, treeVersion]);

  const repoPaths = useMemo(
    () => new Set((tree ?? []).filter((entry) => entry.type === 'blob').map((entry) => entry.path)),
    [tree],
  );
  const folders = useMemo(() => buildFolders(tree ?? []), [tree]);

  // Path file mengikuti folder tujuan, kecuali yang diedit manual.
  useEffect(() => {
    setFiles((prev) =>
      prev.map((file) => (file.custom ? file : { ...file, path: composePath(target, file.rel, stripTop) })),
    );
  }, [target, stripTop]);

  const addFiles = useCallback(
    (incoming: PickedFile[]) => {
      const tooBig = incoming.filter((item) => item.file.size > MAX_FILE_BYTES);
      if (tooBig.length > 0) {
        const names = tooBig.slice(0, 3).map((item) => item.file.name).join(', ');
        setNotice(
          `${tooBig.length} file dilewati karena melebihi 25 MB: ${names}${tooBig.length > 3 ? ', …' : ''}.`,
        );
      }

      const accepted = incoming.filter((item) => item.file.size <= MAX_FILE_BYTES);
      setFiles((prev) => {
        const next = [...prev];
        for (const item of accepted) {
          if (next.length >= MAX_FILES) {
            setNotice(`Maksimal ${MAX_FILES} file per commit. Sisanya belum ditambahkan.`);
            break;
          }
          const path = composePath(target, item.rel, stripTop);
          if (next.some((file) => file.path === path)) continue;
          next.push({
            id: crypto.randomUUID(),
            file: item.file,
            rel: item.rel,
            path,
            custom: false,
            skip: false,
          });
        }
        return next;
      });
    },
    [stripTop, target],
  );

  async function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    const transfer = event.dataTransfer;
    const entries: FileSystemEntry[] = [];
    for (let i = 0; i < transfer.items.length; i += 1) {
      const entry = transfer.items[i].webkitGetAsEntry?.();
      if (entry) entries.push(entry);
    }

    const collected: PickedFile[] = [];
    for (const entry of entries) await walkEntry(entry, '', collected);

    if (collected.length > 0) addFiles(collected);
    else if (transfer.files.length > 0) {
      addFiles(Array.from(transfer.files).map((file) => ({ file, rel: file.name })));
    }
  }

  const activeFiles = files.filter((file) => !file.skip);
  const duplicatePaths = useMemo(() => {
    const counts = new Map<string, number>();
    for (const file of files) counts.set(file.path, (counts.get(file.path) ?? 0) + 1);
    return new Set([...counts.entries()].filter(([, count]) => count > 1).map(([path]) => path));
  }, [files]);
  const hasDuplicates = duplicatePaths.size > 0;
  const canStrip = files.length > 0 && files.every((file) => file.rel.includes('/'));
  const defaultMessage = `Upload ${activeFiles.length} file ke ${target || 'root repo'}`;

  const canCommit =
    Boolean(client && repo && branch) &&
    activeFiles.length > 0 &&
    !hasDuplicates &&
    activeFiles.every((file) => file.path.trim().length > 0) &&
    !busy &&
    (mode === 'direct' || (newBranch.trim().length > 0 && newBranch.trim() !== branch));

  async function handleCommit() {
    if (!client || !repo || !branch || !canCommit) return;
    const toUpload = files.filter((file) => !file.skip);
    setError(null);
    setResult(null);
    setNotice(null);
    setBusy({ label: 'Membaca commit terakhir', done: 0, total: toUpload.length });

    try {
      // Repo kosong belum punya ref/tree dasar: GitHub membalas 409, dan itu wajar.
      let baseSha: string | null = null;
      let baseTreeSha: string | null = null;
      try {
        const head = await client.ref(repo.full_name, branch);
        baseSha = head.object.sha;
        baseTreeSha = (await client.commit(repo.full_name, baseSha)).tree.sha;
      } catch (err) {
        if (!(err instanceof GitHubError) || err.status !== 409) throw err;
      }

      // Repo kosong belum punya branch, dan GitHub menolak pembuatan ref pertama.
      // Contents API dipakai untuk melahirkan branch default, lalu branch diarahkan ke commit kita.
      const emptyRepo = baseSha === null;
      if (emptyRepo) await client.initEmptyRepo(repo.full_name);

      const uploaded: { path: string; sha: string }[] = [];
      const queue = [...toUpload];
      let done = 0;

      const worker = async () => {
        for (;;) {
          const next = queue.shift();
          if (!next) return;
          const content = await fileToBase64(next.file);
          const blob = await client.blob(repo.full_name, content);
          uploaded.push({ path: next.path.trim().replace(/^\/+/, ''), sha: blob.sha });
          done += 1;
          setBusy({ label: 'Mengunggah file', done, total: toUpload.length });
        }
      };

      await Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker));

      setBusy({ label: 'Menyusun commit', done: toUpload.length, total: toUpload.length });
      const newTree = await client.createTree(repo.full_name, baseTreeSha, uploaded);
      const commitMessage = message.trim() || defaultMessage;
      const commit = await client.createCommit(repo.full_name, commitMessage, newTree.sha, baseSha);

      let prUrl: string | undefined;
      const branchName = newBranch.trim();
      if (mode === 'new-branch') {
        await client.createRef(repo.full_name, branchName, commit.sha);
        if (openPr) {
          setBusy({ label: 'Membuka Pull Request', done: toUpload.length, total: toUpload.length });
          const pr = await client.createPull(repo.full_name, branchName, branch, commitMessage.split('\n')[0]);
          prUrl = pr.html_url;
        }
      } else if (emptyRepo) {
        // Commit pertama jadi satu-satunya commit di branch: paksa ref ke sana.
        await client.updateRef(repo.full_name, branch, commit.sha, true);
      } else {
        await client.updateRef(repo.full_name, branch, commit.sha);
      }

      setResult({
        commitUrl: commit.html_url,
        prUrl,
        count: toUpload.length,
        branch: mode === 'new-branch' ? branchName : branch,
      });
      setFiles((prev) => prev.filter((file) => file.skip));
      setMessage('');
      setTreeVersion((value) => value + 1);
      // Commit pertama membuat branch baru, jadi daftar branch perlu disegarkan.
      client
        .branches(repo.full_name)
        .then((list) => setBranches(list))
        .catch(() => undefined);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(null);
    }
  }

  async function handleDelete(paths: string[], rawMessage: string) {
    if (!client || !repo || !branch || paths.length === 0 || busy) return;
    setDeleteError(null);
    setDeleteResult(null);
    setBusy({ label: 'Menyiapkan penghapusan', done: 0, total: paths.length });

    let stage = 'membaca posisi branch terakhir';
    try {
      const head = await client.ref(repo.full_name, branch);
      stage = 'membaca commit terakhir';
      const baseCommit = await client.commit(repo.full_name, head.object.sha);
      const removed = new Set(paths);
      const entries = tree ?? [];
      const complete = entries.length > 0 && entries.some((entry) => entry.type === 'blob');
      const hasSubmodule = entries.some((entry) => entry.type === 'commit');
      const files = entries.filter((entry) => entry.type === 'blob');
      const removesAllFiles = files.every((entry) => removed.has(entry.path));

      stage = 'menyusun tree baru';
      const newTree = complete && !hasSubmodule && !removesAllFiles
        ? await client.snapshotTree(
            repo.full_name,
            files
              .filter((entry) => !removed.has(entry.path))
              .map((entry) => ({
                path: entry.path,
                mode: entry.mode ?? '100644',
                sha: entry.sha,
                type: 'blob' as const,
              })),
          )
        : await client.deletePaths(
            repo.full_name,
            baseCommit.tree.sha,
            paths.map((path) => ({
              path,
              mode: entries.find((entry) => entry.path === path)?.mode,
            })),
          );

      stage = 'membuat commit';
      const commitMessage = rawMessage.trim() || `Hapus ${paths.length} file dari repo`;
      const commit = await client.createCommit(
        repo.full_name,
        commitMessage,
        newTree.sha,
        head.object.sha,
      );
      stage = 'memperbarui branch';
      setBusy({ label: 'Memperbarui branch', done: paths.length, total: paths.length });
      await client.updateRef(repo.full_name, branch, commit.sha);
      setDeleteResult({ commitUrl: commit.html_url, count: paths.length, branch });
      setTreeVersion((value) => value + 1);
    } catch (err) {
      setDeleteError(`Penghapusan gagal saat ${stage}. ${describeError(err)}`);
    } finally {
      setBusy(null);
    }
  }

  const visibleRepos = useMemo(() => {
    const query = repoQuery.trim().toLowerCase();
    const list = query ? repos.filter((item) => item.full_name.toLowerCase().includes(query)) : repos;
    return list.slice(0, 200);
  }, [repos, repoQuery]);

  if (!token) {
    return (
      <div className="app-shell">
        <header className="topbar">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true" />
            Git Go
          </div>
          <p className="topbar-meta">File dan folder ke GitHub, satu commit.</p>
        </header>
        <TokenGate
          busy={booting}
          error={bootError}
          onSubmit={(value, remember) => {
            setBootError(null);
            if (remember) localStorage.setItem(TOKEN_KEY, value);
            else localStorage.removeItem(TOKEN_KEY);
            setToken(value);
          }}
        />
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          Git Go
        </div>
        <div className="topbar-meta">
          <span className="mono">{account ? `@${account}` : 'memuat akun…'}</span>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              localStorage.removeItem(TOKEN_KEY);
              setToken('');
              setAccount(null);
              setRepos([]);
              setRepo(null);
              setBranches([]);
              setBranch('');
              setFiles([]);
              setTarget('');
            }}
          >
            Ganti token
          </button>
        </div>
      </header>

      {bootError ? (
        <p className="alert alert-error" role="alert">
          {bootError}
        </p>
      ) : null}

      <div className="workspace">
        <aside className="col-left">
          <div className="card">
            <div className="card-head">
              <h2 className="card-title">Repo &amp; branch</h2>
              <p className="card-hint">Pilih tujuan penyuntikan. Hanya repo dengan izin tulis yang bisa di-commit.</p>
            </div>

            <label className="field">
              <span className="label">Cari repo</span>
              <input
                className="input"
                placeholder="nama repo atau pemilik"
                value={repoQuery}
                onChange={(event) => setRepoQuery(event.target.value)}
              />
            </label>

            <label className="field">
              <span className="label">Repository</span>
              <select
                className="select mono"
                value={repo?.full_name ?? ''}
                onChange={(event) => {
                  const next = repos.find((item) => item.full_name === event.target.value) ?? null;
                  setRepo(next);
                  setFiles([]);
                  setResult(null);
                  setError(null);
                }}
              >
                <option value="" disabled>
                  {booting ? 'memuat repo…' : 'pilih repo…'}
                </option>
                {visibleRepos.map((item) => (
                  <option key={item.id} value={item.full_name}>
                    {item.full_name}
                    {item.private ? ' (privat)' : ''}
                  </option>
                ))}
              </select>
              {repoQuery && visibleRepos.length === 0 ? (
                <span className="card-hint">Tidak ada repo yang cocok dengan “{repoQuery}”.</span>
              ) : null}
            </label>

            <label className="field">
              <span className="label">Branch</span>
              <select
                className="select mono"
                value={branch}
                disabled={!repo || !branch}
                onChange={(event) => setBranch(event.target.value)}
              >
                {branches.length === 0 ? (
                  <option value={branch}>{branch ? `${branch} (belum ada commit)` : '—'}</option>
                ) : null}
                {branches.map((item) => (
                  <option key={item.name} value={item.name}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>

            {repo && repo.permissions?.push === false ? (
              <p className="alert alert-notice">Token ini tidak punya izin tulis ke repo tersebut.</p>
            ) : null}

            <p className="target-summary mono">
              {repo ? `${repo.full_name} · ${branch || '…'} · ${target || '/'}` : 'Belum ada repo dipilih'}
            </p>
          </div>

          <FolderPicker
            nodes={folders}
            target={target}
            onSelect={setTarget}
            loading={Boolean(repo && branch && tree === null && !treeError)}
            error={treeError}
          />
        </aside>

        <main className="col-main">
          <div
            className={`card drop${dragging ? ' is-over' : ''}`}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
          >
            <p className="drop-title">Tarik file atau folder ke sini</p>
            <p className="card-hint">
              Isi folder dibaca di browser ini. Tidak ada yang dikirim sebelum kamu menekan Commit.
            </p>
            <div className="drop-actions">
              <FileInput onFiles={addFiles}>Pilih file</FileInput>
              <FolderInput onFiles={addFiles}>Pilih folder</FolderInput>
            </div>
          </div>

          {treeNotice ? <p className="alert alert-notice">{treeNotice}</p> : null}
          {notice ? (
            <p className="alert alert-notice">
              {notice}
              <button type="button" className="btn btn-ghost" onClick={() => setNotice(null)}>
                Tutup
              </button>
            </p>
          ) : null}

          <StagedFiles
            files={files}
            repoPaths={repoPaths}
            stripTop={stripTop}
            canStrip={canStrip}
            onToggleStrip={() => setStripTop((value) => !value)}
            onPathChange={(id, value) =>
              setFiles((prev) =>
                prev.map((file) => (file.id === id ? { ...file, path: value, custom: true } : file)),
              )
            }
            onSkip={(id) =>
              setFiles((prev) => prev.map((file) => (file.id === id ? { ...file, skip: !file.skip } : file)))
            }
            onRemove={(id) => setFiles((prev) => prev.filter((file) => file.id !== id))}
            onClear={() => setFiles([])}
          />

          {repo && branch ? (
            <RepoCleaner
              key={`${repo.full_name}:${branch}`}
              branch={branch}
              entries={tree}
              loading={Boolean(tree === null && !treeError)}
              error={deleteError ?? treeError}
              busy={Boolean(busy)}
              result={deleteResult}
              onDelete={handleDelete}
              onRefresh={() => {
                setDeleteError(null);
                setTreeVersion((value) => value + 1);
              }}
            />
          ) : null}

          <div className="card">
            <div className="card-head">
              <h2 className="card-title">Commit</h2>
              <p className="card-hint">
                {activeFiles.length > 0
                  ? `${activeFiles.length} file akan masuk ke satu commit di ${target || 'root repo'}.`
                  : 'Tambahkan file dulu, lalu commit di sini.'}
              </p>
            </div>

            <label className="field">
              <span className="label">Pesan commit</span>
              <textarea
                className="input"
                rows={2}
                placeholder={defaultMessage}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
              />
            </label>

            <fieldset className="field radio-group">
              <legend className="label">Tujuan commit</legend>
              <label className="radio-row">
                <input
                  type="radio"
                  name="commit-mode"
                  checked={mode === 'direct'}
                  onChange={() => setMode('direct')}
                />
                <span>
                  Langsung ke <span className="mono">{branch || 'branch terpilih'}</span>
                </span>
              </label>
              <label className="radio-row">
                <input
                  type="radio"
                  name="commit-mode"
                  checked={mode === 'new-branch'}
                  onChange={() => setMode('new-branch')}
                />
                <span>Branch baru, lalu ajukan Pull Request</span>
              </label>
            </fieldset>

            {mode === 'new-branch' ? (
              <>
                <label className="field">
                  <span className="label">Nama branch baru</span>
                  <input
                    className="input mono"
                    placeholder="upload/aset-2026"
                    value={newBranch}
                    onChange={(event) => setNewBranch(event.target.value)}
                  />
                </label>
                <label className="checkbox">
                  <input type="checkbox" checked={openPr} onChange={(event) => setOpenPr(event.target.checked)} />
                  <span>
                    Buka Pull Request ke <span className="mono">{branch || 'branch tujuan'}</span>
                  </span>
                </label>
              </>
            ) : null}

            {hasDuplicates ? (
              <p className="alert alert-error" role="alert">
                Ada file dengan path yang sama. Ubah salah satu path sebelum commit.
              </p>
            ) : null}

            {busy ? (
              <div className="progress" role="status" aria-live="polite">
                <div className="progress-head">
                  <span>{busy.label}</span>
                  <span className="mono">
                    {busy.done}/{busy.total}
                  </span>
                </div>
                <div className="progress-track">
                  <div
                    className="progress-bar"
                    style={{ width: `${busy.total > 0 ? Math.round((busy.done / busy.total) * 100) : 0}%` }}
                  />
                </div>
              </div>
            ) : null}

            {error ? (
              <p className="alert alert-error" role="alert">
                {error}
              </p>
            ) : null}

            {result ? (
              <div className="result">
                <p>
                  {result.count} file masuk ke <span className="mono">{result.branch}</span>.
                </p>
                <div className="result-links">
                  <a href={result.commitUrl} target="_blank" rel="noreferrer">
                    Lihat commit di GitHub
                  </a>
                  {result.prUrl ? (
                    <a href={result.prUrl} target="_blank" rel="noreferrer">
                      Lihat Pull Request
                    </a>
                  ) : null}
                </div>
              </div>
            ) : null}

            <button type="button" className="btn btn-primary commit-btn" disabled={!canCommit} onClick={handleCommit}>
              {busy ? 'Memproses…' : `Commit ${activeFiles.length} file`}
            </button>
            <p className="card-hint">Batas aman: 25 MB per file, 100 file per commit.</p>
          </div>
        </main>
      </div>
    </div>
  );
}
