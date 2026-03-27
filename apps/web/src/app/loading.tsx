export default function LoadingPage() {
  return (
    <main className="fixed inset-0 z-[90] grid h-[100dvh] w-screen place-items-center px-4 py-10" style={{ background: "var(--bg-main)" }}>
      <section className="glass-panel w-full max-w-md rounded-[1.4rem] p-6 text-center">
        <div className="mx-auto mb-4 h-12 w-12 rounded-full border-4 border-slate-200 border-t-blue-700 loading-spinner" />
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Chargement</p>
        <h1 className="mt-2 text-2xl font-bold text-gradient">FlowBoard</h1>
        <p className="mt-2 text-sm muted-copy">Preparation de ton espace de travail...</p>
      </section>
    </main>
  );
}
