'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useSession } from '@/components/AuthProvider';
import { sendOtp, verifyOtp, emailSignIn, emailSignUp, fetchMe } from '@/lib/auth';
import { toast } from 'sonner';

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

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleSendOtp() {
    setError('');
    setBusy(true);
    try {
      await sendOtp(phone);
      setOtpSent(true);
      toast.success('Code sent! Check your phone.');
    } catch (e) {
      setError((e as Error).message);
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
        const result = await emailSignUp(email, password);
        if ('needsConfirmation' in result) {
          toast.success('Check your email for the confirmation link.');
          setBusy(false);
          return;
        }
        setAuth(result.session, result.user);
        token = result.session.access_token;
      } else {
        const result = await emailSignIn(email, password);
        setAuth(result.session, result.user);
        token = result.session.access_token;
      }
      await redirectAfterAuth(token);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Header />
      <main className="min-h-[80vh] flex items-center justify-center px-lg">
        <div className="w-full max-w-[420px] bg-surface border border-line rounded-card p-2xl">
          <h1 className="text-[1.75rem] font-semibold leading-tight mb-xs text-center">Sign in</h1>
          <p className="text-dim text-center text-sm mb-2xl">
            Sign in to book slots and manage your games.
          </p>

          {/* Tabs */}
          <div className="flex border border-line rounded-lg overflow-hidden mb-2xl">
            <button
              onClick={() => { setTab('phone'); setError(''); }}
              className={`flex-1 py-sm text-sm font-medium transition-colors cursor-pointer ${
                tab === 'phone' ? 'bg-accent-soft text-accent' : 'text-dim hover:text-ink'
              }`}
            >
              Phone
            </button>
            <button
              onClick={() => { setTab('email'); setError(''); }}
              className={`flex-1 py-sm text-sm font-medium transition-colors cursor-pointer ${
                tab === 'email' ? 'bg-accent-soft text-accent' : 'text-dim hover:text-ink'
              }`}
            >
              Email
            </button>
          </div>

          {error && (
            <div className="bg-live-soft text-live text-sm rounded-md p-md mb-lg">{error}</div>
          )}

          {/* Phone tab */}
          {tab === 'phone' && !otpSent && (
            <form onSubmit={(e) => { e.preventDefault(); handleSendOtp(); }} className="flex flex-col gap-lg">
              <div>
                <label htmlFor="phone" className="text-sm text-dim block mb-xs">Mobile number</label>
                <div className="flex items-center border border-line-strong rounded-md px-md h-12 bg-surface-alt">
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
              <Button type="submit" disabled={busy || !phone.trim()}>
                {busy ? 'Sending...' : 'Send code'}
              </Button>
            </form>
          )}

          {tab === 'phone' && otpSent && (
            <form onSubmit={(e) => { e.preventDefault(); handleVerifyOtp(); }} className="flex flex-col gap-lg">
              <p className="text-sm text-dim">We sent a 6-digit code to <strong className="text-ink">{phone}</strong>.</p>
              <div>
                <label htmlFor="code" className="text-sm text-dim block mb-xs">Verification code</label>
                <div className="flex items-center border border-line-strong rounded-md px-md h-12 bg-surface-alt">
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
            <form onSubmit={(e) => { e.preventDefault(); handleEmail(); }} className="flex flex-col gap-lg">
              <div>
                <label htmlFor="email" className="text-sm text-dim block mb-xs">Email</label>
                <div className="flex items-center border border-line-strong rounded-md px-md h-12 bg-surface-alt">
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
                <div className="flex items-center border border-line-strong rounded-md px-md h-12 bg-surface-alt">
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

          <p className="text-[0.75rem] text-faint text-center mt-2xl">
            By signing in you agree to our terms of service.
          </p>
        </div>
      </main>
      <Footer />
    </>
  );
}
