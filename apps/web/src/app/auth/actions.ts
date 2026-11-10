'use server';

// src/app/auth/actions.ts

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

/** Signs out of this browser only. Supabase's default scope is global, which would also end the phone app's session. */
export async function signOut() {
    const supabase = await createClient();
    await supabase.auth.signOut({ scope: 'local' });
    redirect('/login');
}
