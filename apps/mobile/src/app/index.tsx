import { Redirect } from 'expo-router';

import { homeHref } from '@/components/ui';

export default function Index() {
  const href = homeHref();
  if (href === '/') return <Redirect href="/(player)" />;
  return <Redirect href={href} />;
}
