import type { ReactNode } from "react";

/** A titled card used by the account, privacy and safety pages. */
export function Section({
  icon,
  title,
  description,
  children,
  id,
}: {
  icon: ReactNode;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  id?: string;
}) {
  return (
    <section id={id} className="scroll-mt-20 rounded-3xl border border-cream-200 bg-white p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700 [&_svg]:size-5">
          {icon}
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="font-semibold text-slate-900">{title}</h2>
          {description && <div className="text-sm text-slate-500">{description}</div>}
        </div>
      </div>
      <div className="mt-4 space-y-3">{children}</div>
    </section>
  );
}
