export interface ArtifactPaths {
  project: string;
  root: string;
  dist: string;
  public: string;
  build: string;
  release: string;
  tests: string;
  cache: string;
}
export function artifactPaths(
  project?: string,
  temporary?: string,
): ArtifactPaths;
export function ensureArtifacts(paths?: ArtifactPaths): ArtifactPaths;
export function cleanArtifacts(paths?: ArtifactPaths): void;
