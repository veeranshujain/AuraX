import { createClient, type SupabaseClient, type User } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

export function getServiceClient(): SupabaseClient {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in Edge Function environment.');
  }
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export function getUserScopedClient(authHeader: string): SupabaseClient {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !anonKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_ANON_KEY in Edge Function environment.');
  }
  return createClient(supabaseUrl, anonKey, {
    global: {
      headers: { Authorization: authHeader },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export async function requireAuthenticatedUser(
  req: Request,
): Promise<{ user: User; authHeader: string } | { error: string; status: number }> {
  const authHeader = req.headers.get('Authorization') || req.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { error: 'Authentication required. Please sign in to continue.', status: 401 };
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return { error: 'Invalid authorization token.', status: 401 };
  }

  const serviceClient = getServiceClient();
  const { data, error } = await serviceClient.auth.getUser(token);
  if (error || !data?.user) {
    return { error: 'Invalid or expired session. Please sign in again.', status: 401 };
  }

  return { user: data.user, authHeader };
}

export async function tryGetAuthenticatedUser(
  req: Request,
): Promise<{ user: User; authHeader: string } | null> {
  const authHeader = req.headers.get('Authorization') || req.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return null;
  }
  const serviceClient = getServiceClient();
  const { data, error } = await serviceClient.auth.getUser(token);
  if (error || !data?.user) {
    return null;
  }
  return { user: data.user, authHeader };
}

export async function requireVerifiedAdmin(
  req: Request,
): Promise<{ user: User; authHeader: string } | { error: string; status: number }> {
  const authResult = await requireAuthenticatedUser(req);
  if ('error' in authResult) {
    return authResult;
  }

  const userClient = getUserScopedClient(authResult.authHeader);
  const { data: isAdminFlag, error: rpcError } = await userClient.rpc('is_admin');
  if (rpcError || isAdminFlag !== true) {
    return {
      error: rpcError
        ? `Admin authorization check failed: ${rpcError.message}`
        : 'Admin access denied by public.is_admin().',
      status: 403,
    };
  }

  return authResult;
}

