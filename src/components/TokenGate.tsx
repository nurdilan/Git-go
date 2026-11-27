import { useState } from 'react';

type Props = {
  onSubmit: (token: string, remember: boolean) => void;
  busy: boolean;
  error: string | null;
};

export function TokenGate({ onSubmit, busy, error }: Props) {
  const [value, setValue] = useState('');
  const [remember, setRemember] = useState(true);

  return (
    <section className="gate">
      <div className="gate-copy">
        <h1>Suntik file dan folder ke repo GitHub, tanpa terminal.</h1>
        <p>
          Tarik satu folder utuh, pilih folder tujuannya di repo, lalu semua file masuk sebagai
          <strong> satu commit</strong> yang mudah di-revert.
        </p>
        <ol className="steps">
          <li>
            <span className="step-num">1</span>
            <div>
              <strong>Tempel token akses GitHub</strong>
              <p>Butuh izin Contents: Read and write pada repo yang ingin dipakai.</p>
            </div>
          </li>
          <li>
            <span className="step-num">2</span>
            <div>
              <strong>Pilih repo, branch, dan folder tujuan</strong>
              <p>Folder tujuan dipilih dari struktur repo yang asli, bukan diketik asal.</p>
            </div>
          </li>
          <li>
            <span className="step-num">3</span>
            <div>
              <strong>Review, lalu commit</strong>
              <p>File yang sudah ada ditandai sebelum apa pun terkirim.</p>
            </div>
          </li>
        </ol>
      </div>

      <form
        className="card gate-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (value.trim() && !busy) onSubmit(value.trim(), remember);
        }}
      >
        <div className="card-head">
          <h2 className="card-title">Hubungkan GitHub</h2>
          <p className="card-hint">
            Token hanya disimpan di browser ini dan dikirim langsung ke api.github.com. Tidak ada
            server perantara.
          </p>
        </div>

        <label className="field">
          <span className="label">Personal access token</span>
          <input
            type="password"
            className="input mono"
            autoComplete="off"
            spellCheck={false}
            placeholder="ghp_… atau github_pat_…"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            disabled={busy}
          />
        </label>

        <label className="checkbox">
          <input
            type="checkbox"
            checked={remember}
            onChange={(event) => setRemember(event.target.checked)}
            disabled={busy}
          />
          <span>Ingat token di perangkat ini</span>
        </label>

        <button type="submit" className="btn btn-primary" disabled={!value.trim() || busy}>
          {busy ? 'Memeriksa token…' : 'Masuk dan muat repo'}
        </button>

        {error ? (
          <p className="alert alert-error" role="alert">
            {error}
          </p>
        ) : null}

        <div className="gate-links">
          <a
            href="https://github.com/settings/personal-access-tokens/new"
            target="_blank"
            rel="noreferrer"
          >
            Buat fine-grained token
          </a>
          <a href="https://github.com/settings/tokens/new?scopes=repo&description=Git%20Go" target="_blank" rel="noreferrer">
            Buat classic token (scope repo)
          </a>
        </div>
        <p className="card-hint">
          Setelah dibuat, buka repo yang dituju lalu beri izin <span className="mono">Contents</span>{' '}
          <span className="mono">Read and write</span>.
        </p>
      </form>
    </section>
  );
}
