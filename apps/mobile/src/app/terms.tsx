import { LegalPage } from '@/components/legal';
import { terms } from '@/data/legal';

/** Public: the stores and the sign-in screen link here. */
export default function Terms() {
  return <LegalPage title="Terms of use" sections={terms} doc="terms" />;
}
