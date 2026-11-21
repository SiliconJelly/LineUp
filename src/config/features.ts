/**
 * What ships in version 1. Cups and the referee's own app are built and
 * tested but parked for version 2: their screens and routes stay, and nothing
 * in the player or owner app points at them while these are off.
 */
export const features = {
  /** Tournaments: the Cups tab, cup entry, fixtures and tables. */
  cups: false,
  /** Referees signing in to their own view, and turfs adding and assigning them. */
  referees: false,
  /**
   * Facebook friends who play, to add in one tap. Needs Meta's App Review for
   * `user_friends`. Off until it's approved: invites go by link, and Facebook
   * is only asked for your public profile and email.
   */
  facebookFriends: false,
} as const;
