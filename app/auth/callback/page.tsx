'use client';

import { useEffect } from 'react';
import { browserSupabase } from '@/lib/supabase-browser';

export default function AuthCallbackPage() {

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const sb = browserSupabase();
      const code = new URL(window.location.href).searchParams.get('code');
      const errorDescription = new URL(window.location.href).searchParams.get('error_description');

      if (errorDescription) {
        window.location.replace('/#/?auth_error=oauth');
        return;
      }
      if (!code || !sb) {
        window.location.replace('/#/?auth_error=missing_code');
        return;
      }

      const { error } = await sb.auth.exchangeCodeForSession(code);
      if (cancelled) return;
      if (error) {
        window.location.replace('/#/?auth_error=exchange_failed');
        return;
      }

      window.location.replace('/#/');
    })().catch(() => {
      if (!cancelled) window.location.replace('/#/?auth_error=exchange_failed');
    });

    return () => { cancelled = true; };
  }, []);

  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <p role="status" aria-live="polite">Completing Google sign-in…</p>
    </main>
  );
}
