import { createClient } from './supabase-client.mjs';
import { createState } from './model.mjs';

export function cloudClient(url, key) {
  return createClient(url, key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'execution-tracker-auth-' + url },
  });
}

export function workspaceTransport(client, owner) {
  const abortSignal = () => AbortSignal.timeout(12000);
  const read = (columns) => client.from('tracker_workspaces').select(columns)
    .eq('user_id', owner).abortSignal(abortSignal()).maybeSingle();

  return async (options, knownRevision) => {
    if (options) {
      const { revision, state } = JSON.parse(options.body);
      const { data, error } = await client.rpc('save_tracker_workspace',
        { p_owner: owner, p_revision: revision, p_state: state }).abortSignal(abortSignal());
      if (error) throw Error(error.code === '23514' ? 'Workspace exceeds the 4 MB cloud limit. Export a backup.' : error.message);
      if (data !== null) return { revision: data };
    } else if (knownRevision !== undefined) {
      const { data, error } = await read('revision');
      if (error) throw Error(error.message);
      if ((data?.revision ?? 0) === knownRevision) return { unchanged: true };
    }
    const { data, error } = await read('revision,state');
    if (error) throw Error(error.message);
    return { ...(data ?? { revision: 0, state: createState() }), conflict: Boolean(options) };
  };
}
