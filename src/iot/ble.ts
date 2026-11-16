import { backendEnabled } from '@/backend/client';

import { demoRadio } from './demoRadio';
import { noRadio, type Radio } from './radio';

/** Browsers: the demo machine, or nothing in a live build (Bluetooth works in the phone app). */
export const radio: Radio = backendEnabled ? noRadio : demoRadio;
