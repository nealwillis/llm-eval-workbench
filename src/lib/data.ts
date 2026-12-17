import { useEffect, useState } from 'react';
import type { SuiteArtifact, SuiteId } from '../eval/types.ts';

const cache = new Map<SuiteId, Promise<SuiteArtifact>>();

/** Artifacts are plain static JSON next to the bundle — the same files CI writes. */
export function loadArtifact(id: SuiteId): Promise<SuiteArtifact> {
  let p = cache.get(id);
  if (!p) {
    p = fetch(`${import.meta.env.BASE_URL}data/${id}.json`).then((r) => {
      if (!r.ok) throw new Error(`Could not load data/${id}.json (${r.status})`);
      return r.json() as Promise<SuiteArtifact>;
    });
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
}

export function useArtifact(id: SuiteId): { artifact: SuiteArtifact | null; error: string | null } {
  const [state, setState] = useState<{ id: SuiteId; artifact: SuiteArtifact | null; error: string | null }>({ id, artifact: null, error: null });
  useEffect(() => {
    let live = true;
    loadArtifact(id).then(
      (artifact) => live && setState({ id, artifact, error: null }),
      (e: unknown) => live && setState({ id, artifact: null, error: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      live = false;
    };
  }, [id]);
  return state.id === id ? state : { artifact: null, error: null };
}
