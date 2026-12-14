export default function OnboardingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex h-16 max-w-3xl items-center px-6">
        <span className="text-[0.9375rem] font-semibold tracking-[0.18em]">UNBOUND</span>
      </header>
      <main id="main" className="mx-auto w-full max-w-3xl px-4 pb-16 sm:px-6">
        {children}
      </main>
    </div>
  );
}
