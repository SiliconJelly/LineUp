import { asset } from '@/lib/utils';

export function Footer() {
  return (
    <footer className="mt-auto border-t border-line py-3xl pb-2xl">
      <div className="mx-auto max-w-[1200px] px-xl flex flex-col gap-xl">
        <div className="flex flex-col gap-xs">
          <span className="font-bold text-lg">LineUp</span>
          <span className="text-faint text-sm">Football at Dhaka turfs</span>
        </div>
        <div className="flex gap-xl">
          <a href={asset('/#turfs')} className="text-dim text-sm no-underline hover:text-accent">Turfs</a>
          <a href={asset('/auth/signin')} className="text-dim text-sm no-underline hover:text-accent">Sign in</a>
        </div>
        <p className="text-faint text-[0.8125rem]">
          &copy; {new Date().getFullYear()} LineUp. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
