export type StagedFile = {
  id: string;
  file: File;
  /** Path relatif seperti yang dipilih pengguna, mis. "assets/img/hero.jpg". */
  rel: string;
  /** Path final di dalam repo. */
  path: string;
  /** true bila pengguna mengubah path secara manual. */
  custom: boolean;
  /** true bila file dilewati (tidak di-commit). */
  skip: boolean;
};

export type FolderNode = {
  name: string;
  path: string;
  children: FolderNode[];
};

export type PickedFile = { file: File; rel: string };
