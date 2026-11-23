import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import './addon-scanner.js';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const jwt = (req.headers.get('Authorization') || '').replace('Bearer ', '');
  const { data: auth } = await admin.auth.getUser(jwt);
  const { id } = await req.json().catch(() => ({}));
  if (!auth?.user || !id) return json({ error: 'Not allowed' }, 403);
  const { data: row } = await admin.from('addons').select('*').eq('id', id).single();
  if (!row || row.author_id !== auth.user.id || row.status !== 'pending') return json({ error: 'Not allowed' }, 403);
  const result = (globalThis as any).scanAddon(row.manifest);
  const status = !result.ok ? 'rejected' : result.clean ? 'approved' : 'pending';
  await admin.from('addons').update({ status, scan: result.issues }).eq('id', id);
  return json({ status, issues: result.issues });
});