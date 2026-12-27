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

      // A Strict Mode remount or duplicate callback navigation must not reuse
      // or exchange the same authorization code twice.
      const guardKey = `readora-oauth-code:${code}`;
      if (sessionStorage.getItem(guardKey)) {
        const { data: existing } = await sb.auth.getSession();
        if (existing.session) {
          window.location.replace('/#/');
          return;
        }
      }
      sessionStorage.setItem(guardKey, 'processing');

      // The browser client (detectSessionInUrl + PKCE) may already have
      // exchanged the code during initialization. getSession() awaits that
      // initialization, so check for its session before exchanging manually —
      // a second exchange of a consumed code would wrongly report failure.
      const { data: existing } = await sb.auth.getSession();
      if (existing.session) {
        sessionStorage.removeItem(guardKey);
        window.location.replace('/#/');
        return;
      }

      const { data, error } = await sb.auth.exchangeCodeForSession(code);
      if (cancelled) return;
      if (error) {
        const { data: raced } = await sb.auth.getSession();
        if (raced.session) {
          sessionStorage.removeItem(guardKey);
          window.location.replace('/#/');
          return;
        }
        sessionStorage.removeItem(guardKey);
        window.location.replace('/#/?auth_error=exchange_failed');
        return;
      }

      if (!data.session) {
        sessionStorage.removeItem(guardKey);
        window.location.replace('/#/?auth_error=session_missing');
        return;
      }

      // Verify the exchanged session server-side through Supabase Auth before
      // removing callback parameters or treating the login as successful.
      const { data: userData, error: userError } = await sb.auth.getUser(data.session.access_token);
      if (userError || !userData.user) {
        sessionStorage.removeItem(guardKey);
        window.location.replace('/#/?auth_error=user_failed');
        return;
      }

      sessionStorage.removeItem(guardKey);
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
