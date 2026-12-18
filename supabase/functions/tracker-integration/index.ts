import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { TaskError } from '../_shared/task-transfer.mjs';
import { createIntegrationHandler, credentialsFrom, hallmarkReader } from './handler.mjs';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { autoRefreshToken: false, persistSession: false } });

Deno.serve(createIntegrationHandler({
  timeZone: Deno.env.get('TRACKER_INTEGRATION_TIME_ZONE') ?? 'UTC',
  credentials: credentialsFrom(Deno.env.get('TRACKER_INTEGRATION_CREDENTIALS')),
  clinicalSummary: hallmarkReader({
    owner: Deno.env.get('TRACKER_HALLMARK_OWNER'),
    endpoint: Deno.env.get('TRACKER_HALLMARK_SUMMARY_URL'),
    token: Deno.env.get('TRACKER_HALLMARK_READ_TOKEN'),
  }),
  storage: {
    async read(owner: string) {
      const { data, error } = await admin.from('tracker_workspaces').select('revision,state').eq('user_id', owner).maybeSingle();
      if (error) throw error;
      return data;
    },
    async save(owner: string, revision: number, state: unknown) {
      const { data, error } = await admin.rpc('save_tracker_workspace', { p_owner: owner, p_revision: revision, p_state: state });
      if (error?.code === '23514') throw new TaskError('Workspace exceeds the 4 MB limit.', 413);
      if (error) throw error;
      return data;
    },
  },
}));
