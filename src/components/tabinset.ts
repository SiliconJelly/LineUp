import { createContext, useContext } from 'react';

/** How much room the tab bar takes at the bottom of a screen. 0 outside tabs. */
export const TabInset = createContext(0);
export const useTabInset = () => useContext(TabInset);
