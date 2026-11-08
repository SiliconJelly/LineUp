import { LegalPage } from '@/components/legal';
import { privacy } from '@/data/legal';

/** Public: the stores and the sign-in screen link here. */
export default function Privacy() {
  return <LegalPage title="Privacy policy" sections={privacy} doc="privacy" />;
}
