import { Redirect } from 'expo-router';

/** Amount entry and confirmation are now one screen (/pay). Kept so old links still work. */
export default function Review() {
  return <Redirect href="/pay" />;
}
