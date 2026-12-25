import { Mark } from "./Mark";

/** One small card in the middle of the page: sign in, a first workspace, an invite. */
export function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-shell p-4">
      <div className="w-full max-w-sm space-y-5 rounded-lg bg-panel p-6 shadow-card">
        <div className="space-y-4">
          <Mark size={28} />
          <h1 className="text-[20px] font-semibold">{title}</h1>
        </div>
        {children}
      </div>
    </main>
  );
}
