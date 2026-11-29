import { Redirect } from 'expo-router';
import { useSession } from '@/lib/api';

export default function Index() {
  const status = useSession((s) => s.status);
  return <Redirect href={status === 'signedIn' ? '/(tabs)' : '/welcome'} />;
}
