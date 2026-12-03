'use client';

import { useEffect, useRef, useCallback, useImperativeHandle, forwardRef } from 'react';

declare global {
  interface Window {
    turnstile: {
      render: (el: HTMLElement, opts: {
        sitekey: string;
        action?: string;
        callback: (token: string) => void;
        'expired-callback'?: () => void;
        'error-callback'?: () => void;
      }) => string;
      reset: (id: string) => void;
      remove: (id: string) => void;
    };
  }
}

export interface TurnstileRef { reset: () => void }

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '';
const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

let scriptLoaded = false;

export const Turnstile = forwardRef<TurnstileRef, { action?: string; onVerify: (token: string) => void }>(
  function Turnstile({ action, onVerify }, fwdRef) {
    const ref = useRef<HTMLDivElement>(null);
    const widgetId = useRef<string | null>(null);
    const onVerifyRef = useRef(onVerify);
    onVerifyRef.current = onVerify;

    useImperativeHandle(fwdRef, () => ({
      reset() {
        if (widgetId.current && window.turnstile) {
          window.turnstile.reset(widgetId.current);
          onVerifyRef.current('');
        }
      },
    }));

    const render = useCallback(() => {
      if (!ref.current || !window.turnstile || widgetId.current) return;
      widgetId.current = window.turnstile.render(ref.current, {
        sitekey: SITE_KEY,
        action,
        callback: (t) => onVerifyRef.current(t),
        'expired-callback': () => onVerifyRef.current(''),
      });
    }, [action]);

    useEffect(() => {
      if (!SITE_KEY) return;

      if (scriptLoaded) {
        render();
      } else {
        const script = document.createElement('script');
        script.src = SCRIPT_SRC;
        script.async = true;
        script.onload = () => { scriptLoaded = true; render(); };
        document.head.appendChild(script);
      }

      return () => {
        if (widgetId.current && window.turnstile) {
          window.turnstile.remove(widgetId.current);
          widgetId.current = null;
        }
      };
    }, [render]);

    if (!SITE_KEY) return null;
    return <div ref={ref} className="flex justify-center" />;
  },
);
