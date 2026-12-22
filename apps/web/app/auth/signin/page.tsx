'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Home } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useSession } from '@/components/AuthProvider';
import { sendOtp, verifyOtp, emailSignIn, emailSignUp, fetchMe } from '@/lib/auth';
import { Turnstile, type TurnstileRef } from '@/components/Turnstile';
import { toast } from 'sonner';
import { asset } from '@/lib/utils';

type Tab = 'phone' | 'email';
type EmailMode = 'signin' | 'signup';

export default function SignIn() {
  const router = useRouter();
  const { loading, user, profile, setAuth } = useSession();

  useEffect(() => {
    if (loading) return;
    if (user && profile) router.replace('/');
    else if (user && !profile) router.replace('/auth/onboarding');
  }, [loading, user, profile, router]);
  const [tab, setTab] = useState<Tab>('phone');

  // Phone
  const [phone, setPhone] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [code, setCode] = useState('');

  // Email
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailMode, setEmailMode] = useState<EmailMode>('signin');

  const [turnstileToken, setTurnstileToken] = useState('');
  const turnstileRef = useRef<TurnstileRef>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function resetTurnstile() {
    turnstileRef.current?.reset();
  }

  async function handleSendOtp() {
    setError('');
    setBusy(true);
    try {
      await sendOtp(phone, turnstileToken);
      setOtpSent(true);
      toast.success('Code sent! Check your phone.');
    } catch (e) {
      setError((e as Error).message);
      resetTurnstile();
    } finally {
      setBusy(false);
    }
  }

  async function redirectAfterAuth(token: string) {
    try {
      const me = await fetchMe(token);
      router.push(me.profile ? '/' : '/auth/onboarding');
    } catch {
      router.push('/auth/onboarding');
    }
  }

  async function handleVerifyOtp() {
    setError('');
    setBusy(true);
    try {
      const result = await verifyOtp(phone, code);
      setAuth(result.session, result.user);
      await redirectAfterAuth(result.session.access_token);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleEmail() {
    setError('');
    setBusy(true);
    try {
      let token: string;
      if (emailMode === 'signup') {
        const result = await emailSignUp(email, password, turnstileToken);
        if ('needsConfirmation' in result) {
          toast.success('Check your email for the confirmation link.');
          resetTurnstile();
          setBusy(false);
          return;
        }
        setAuth(result.session, result.user);
        token = result.session.access_token;
      } else {
        const result = await emailSignIn(email, password, turnstileToken);
        setAuth(result.session, result.user);
        token = result.session.access_token;
      }
      await redirectAfterAuth(token);
    } catch (e) {
      setError((e as Error).message);
      resetTurnstile();
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="relative h-dvh flex items-center justify-center px-lg">
      <div className="absolute top-0 left-0 w-full flex h-16 items-center px-xl max-w-[1200px] mx-auto right-0 z-10">
        <Link href="/" className="inline-flex items-center gap-xs text-dim hover:text-ink text-sm transition-colors">
          <Home size={16} /> Home
        </Link>
      </div>
      <div className="w-full max-w-[420px] bg-surface border border-line rounded-card px-xl py-lg">
        <div className="flex justify-center mb-sm">
          <img src={asset('/icon.png')} alt="LineUp" width={40} height={40} className="rounded-lg" />
        </div>
        <h1 className="text-xl font-semibold leading-tight text-center">Sign in</h1>
        <p className="text-dim text-center text-sm mb-md">
          Sign in to book slots and manage your games.
        </p>

        {/* Tabs */}
        <div className="flex border border-line rounded-lg overflow-hidden mb-md">
          <button
            onClick={() => { setTab('phone'); setError(''); }}
            className={`flex-1 py-xs text-sm font-medium transition-colors cursor-pointer ${
              tab === 'phone' ? 'bg-accent-soft text-accent' : 'text-dim hover:text-ink'
            }`}
          >
            Phone
          </button>
          <button
            onClick={() => { setTab('email'); setError(''); }}
            className={`flex-1 py-xs text-sm font-medium transition-colors cursor-pointer ${
              tab === 'email' ? 'bg-accent-soft text-accent' : 'text-dim hover:text-ink'
            }`}
          >
            Email
          </button>
        </div>

        {error && (
          <div className="bg-live-soft text-live text-sm rounded-md p-sm mb-md">{error}</div>
        )}

        {/* Phone tab */}
        {tab === 'phone' && !otpSent && (
          <form onSubmit={(e) => { e.preventDefault(); handleSendOtp(); }} className="flex flex-col gap-md">
            <div>
              <label htmlFor="phone" className="text-sm text-dim block mb-xs">Mobile number</label>
              <div className="flex items-center border border-line-strong rounded-md px-md h-11 bg-surface-alt">
                <span className="text-dim text-sm mr-sm shrink-0">+880</span>
                <Input
                  id="phone"
                  type="tel"
                  placeholder="01712 345678"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  autoComplete="tel"
                  required
                />
              </div>
            </div>
            <Turnstile ref={turnstileRef} action="signin" onVerify={setTurnstileToken} />
            <Button type="submit" disabled={busy || !phone.trim()}>
              {busy ? 'Sending...' : 'Send code'}
            </Button>
          </form>
        )}

        {tab === 'phone' && otpSent && (
          <form onSubmit={(e) => { e.preventDefault(); handleVerifyOtp(); }} className="flex flex-col gap-md">
            <p className="text-sm text-dim">We sent a 6-digit code to <strong className="text-ink">{phone}</strong>.</p>
            <div>
              <label htmlFor="code" className="text-sm text-dim block mb-xs">Verification code</label>
              <div className="flex items-center border border-line-strong rounded-md px-md h-11 bg-surface-alt">
                <Input
                  id="code"
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  placeholder="123456"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  autoComplete="one-time-code"
                  required
                />
              </div>
            </div>
            <Button type="submit" disabled={busy || code.length !== 6}>
              {busy ? 'Verifying...' : 'Verify'}
            </Button>
            <button
              type="button"
              onClick={() => { setOtpSent(false); setCode(''); setError(''); }}
              className="text-sm text-dim underline cursor-pointer self-center"
            >
              Use a different number
            </button>
          </form>
        )}

        {/* Email tab */}
        {tab === 'email' && (
          <form onSubmit={(e) => { e.preventDefault(); handleEmail(); }} className="flex flex-col gap-md">
            <div>
              <label htmlFor="email" className="text-sm text-dim block mb-xs">Email</label>
              <div className="flex items-center border border-line-strong rounded-md px-md h-11 bg-surface-alt">
                <Input
                  id="email"
                  type="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                />
              </div>
            </div>
            <div>
              <label htmlFor="password" className="text-sm text-dim block mb-xs">Password</label>
              <div className="flex items-center border border-line-strong rounded-md px-md h-11 bg-surface-alt">
                <Input
                  id="password"
                  type="password"
                  placeholder={emailMode === 'signup' ? 'At least 8 characters' : 'Your password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={emailMode === 'signup' ? 'new-password' : 'current-password'}
                  required
                  minLength={emailMode === 'signup' ? 8 : 1}
                />
              </div>
            </div>
            <Turnstile ref={turnstileRef} action="signin" onVerify={setTurnstileToken} />
            <Button type="submit" disabled={busy || !email.trim() || !password}>
              {busy ? 'Signing in...' : emailMode === 'signup' ? 'Create account' : 'Sign in'}
            </Button>
            <p className="text-sm text-dim text-center">
              {emailMode === 'signin' ? (
                <>Don&rsquo;t have an account?{' '}
                  <button type="button" onClick={() => { setEmailMode('signup'); setError(''); }} className="text-accent underline cursor-pointer">Sign up</button>
                </>
              ) : (
                <>Already have an account?{' '}
                  <button type="button" onClick={() => { setEmailMode('signin'); setError(''); }} className="text-accent underline cursor-pointer">Sign in</button>
                </>
              )}
            </p>
          </form>
        )}

        <p className="text-[0.75rem] text-faint text-center mt-md">
          By signing in you agree to our terms of service.
        </p>
      </div>
    </main>
  );
}
