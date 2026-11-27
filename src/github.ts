const API = 'https://api.github.com';

export type Repo = {
  id: number;
  full_name: string;
  name: string;
  private: boolean;
  default_branch: string;
  permissions?: { push?: boolean };
};

export type Branch = { name: string; commit: { sha: string } };

export type TreeEntry = {
  path: string;
  type: 'blob' | 'tree' | 'commit';
  sha: string;
  mode?: string;
  size?: number;
};

export type TreeResponse = { tree: TreeEntry[]; truncated: boolean };

export class GitHubError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'GitHubError';
    this.status = status;
  }
}

export class GitHub {
  private token: string;

  constructor(token: string) {
    this.token = token;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`${API}${path}`, {
      ...init,
      // GitHub sering mengirim Cache-Control pada jawaban ber-token. Tanpa ini,
      // jawaban 404 lama (mis. saat repo masih kosong) bisa terus dipakai browser.
      cache: 'no-store',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${this.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });

    if (!res.ok) {
      let message = `${res.status} ${res.statusText}`;
      try {
        const data: unknown = await res.json();
        if (typeof (data as { message?: unknown }).message === 'string') {
          message = (data as { message: string }).message;
        }
      } catch {
        // Badan respons bukan JSON; pakai pesan status saja.
      }
      throw new GitHubError(message, res.status);
    }

    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  me() {
    return this.request<{ login: string }>('/user');
  }

  async repos(): Promise<Repo[]> {
    const all: Repo[] = [];
    for (let page = 1; page <= 5; page += 1) {
      const chunk = await this.request<Repo[]>(
        `/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member&page=${page}`,
      );
      all.push(...chunk);
      if (chunk.length < 100) break;
    }
    return all;
  }

  branches(repo: string) {
    return this.request<Branch[]>(`/repos/${repo}/branches?per_page=100`);
  }

  tree(repo: string, ref: string) {
    return this.request<TreeResponse>(`/repos/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`);
  }

  ref(repo: string, branch: string) {
    return this.request<{ object: { sha: string } }>(`/repos/${repo}/git/ref/heads/${branch}`);
  }

  commit(repo: string, sha: string) {
    return this.request<{ tree: { sha: string } }>(`/repos/${repo}/git/commits/${sha}`);
  }

  blob(repo: string, content: string) {
    return this.request<{ sha: string }>(`/repos/${repo}/git/blobs`, {
      method: 'POST',
      body: JSON.stringify({ content, encoding: 'base64' }),
    });
  }

  createTree(repo: string, baseTree: string | null, items: { path: string; sha: string }[]) {
    return this.request<{ sha: string }>(`/repos/${repo}/git/trees`, {
      method: 'POST',
      body: JSON.stringify({
        ...(baseTree ? { base_tree: baseTree } : {}),
        tree: items.map((item) => ({ path: item.path, mode: '100644', type: 'blob', sha: item.sha })),
      }),
    });
  }

  /** Membuat tree utuh dari daftar file yang tersisa (tanpa base_tree). */
  snapshotTree(repo: string, items: { path: string; mode: string; sha: string; type: 'blob' | 'commit' }[]) {
    return this.request<{ sha: string }>(`/repos/${repo}/git/trees`, {
      method: 'POST',
      body: JSON.stringify({
        tree: items.map((item) => ({ path: item.path, mode: item.mode, type: item.type, sha: item.sha })),
      }),
    });
  }

  /** Menghapus path lewat satu tree baru: entri dengan sha null dihapus. */
  deletePaths(repo: string, baseTree: string, items: { path: string; mode?: string }[]) {
    return this.request<{ sha: string }>(`/repos/${repo}/git/trees`, {
      method: 'POST',
      body: JSON.stringify({
        base_tree: baseTree,
        tree: items.map((item) => ({
          path: item.path,
          mode: item.mode ?? '100644',
          type: 'blob',
          sha: null,
        })),
      }),
    });
  }

  createCommit(repo: string, message: string, treeSha: string, parent: string | null) {
    return this.request<{ sha: string; html_url: string }>(`/repos/${repo}/git/commits`, {
      method: 'POST',
      body: JSON.stringify({ message, tree: treeSha, parents: parent ? [parent] : [] }),
    });
  }

  createRef(repo: string, branch: string, sha: string) {
    return this.request<unknown>(`/repos/${repo}/git/refs`, {
      method: 'POST',
      body: JSON.stringify({ ref: `refs/heads/${branch}`, sha }),
    });
  }

  updateRef(repo: string, branch: string, sha: string, force = false) {
    return this.request<unknown>(`/repos/${repo}/git/refs/heads/${branch}`, {
      method: 'PATCH',
      body: JSON.stringify({ sha, force }),
    });
  }

  /**
   * Repo tanpa commit sama sekali tidak bisa dibuatkan ref (GitHub membalas 409).
   * Contents API dipakai untuk menumbuhkan branch default lebih dulu.
   */
  initEmptyRepo(repo: string) {
    return this.request<unknown>(`/repos/${repo}/contents/.gitgo-init`, {
      method: 'PUT',
      body: JSON.stringify({
        message: 'Inisialisasi repo lewat Git Go',
        content: btoa('Repo ini diinisialisasi oleh Git Go.\n'),
      }),
    });
  }

  createPull(repo: string, head: string, base: string, title: string) {
    return this.request<{ html_url: string }>(`/repos/${repo}/pulls`, {
      method: 'POST',
      body: JSON.stringify({
        head,
        base,
        title,
        body: 'Dibuat dengan Git Go.',
      }),
    });
  }
}

/** Membaca file sebagai base64 tanpa mengubah byte apa pun. */
export async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function describeError(error: unknown): string {
  if (error instanceof GitHubError) {
    switch (error.status) {
      case 401:
        return 'Token ditolak GitHub. Periksa kembali token dan pastikan belum kedaluwarsa.';
      case 403:
        if (/resource not accessible/i.test(error.message)) {
          return 'Token ini belum punya izin tulis ke isi repo. Buka token di GitHub, tambahkan izin Contents: Read and write untuk repo tujuan (lalu simpan), dan tempel ulang token di sini.';
        }
        return `GitHub menolak permintaan ini (${error.message}). Token mungkin tidak punya izin tulis, atau batas permintaan per jam sudah habis.`;
      case 404:
        return `Repo atau branch tidak ditemukan, atau token tidak punya akses ke sana (keterangan GitHub: ${error.message}). Kalau repo baru saja dibuat, muat ulang halaman lalu coba lagi.`;
      case 409:
        return `GitHub menolak permintaan ini (${error.message}). Kalau repo-nya masih kosong, muat ulang halaman lalu coba lagi.`;
      case 422:
        return `GitHub menolak isi commit: ${error.message}`;
      default:
        return `GitHub menolak permintaan (${error.status}): ${error.message}`;
    }
  }
  if (error instanceof TypeError) {
    return 'Tidak bisa menghubungi GitHub. Periksa koneksi internet lalu coba lagi.';
  }
  return error instanceof Error ? error.message : 'Terjadi kesalahan tak terduga.';
}
