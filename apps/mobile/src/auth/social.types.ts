/** The social sign-ins in v1 (docs/AUTH.md). */
export type Provider = 'google' | 'apple';

/** What a native Google or Apple sign-in hands back, for the backend to verify. */
export type SocialToken = {
  idToken: string;
  /** The raw nonce whose hash went to the provider, when one was used (Apple). */
  nonce?: string;
  /** The name the provider shared, to start onboarding with. */
  name?: string;
};
