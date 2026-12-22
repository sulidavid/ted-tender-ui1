import { Suspense } from 'react';
import SetupScreen from '@/components/intel/SetupScreen';

export default function SetupPage() {
  return (
    <Suspense fallback={<main className="page-shell">Loading setup.</main>}>
      <SetupScreen />
    </Suspense>
  );
}
