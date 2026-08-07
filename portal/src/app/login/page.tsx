import { Suspense } from 'react';
import { AuthForm } from '../AuthForm';

export const metadata = { title: 'Sign in — Chips Story API' };

// AuthForm reads `?next=` via useSearchParams, which needs a Suspense boundary.
export default function LoginPage() {
    return (
        <Suspense fallback={null}>
            <AuthForm mode="login" />
        </Suspense>
    );
}
