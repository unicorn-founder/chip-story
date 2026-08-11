import { Suspense } from 'react';
import { AuthForm } from '../AuthForm';

export const metadata = { title: 'Create an account' };

export default function SignupPage() {
    return (
        <Suspense fallback={null}>
            <AuthForm mode="signup" />
        </Suspense>
    );
}
