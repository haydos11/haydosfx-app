import Link from "next/link";
import { ArrowRight, BadgeCheck, LineChart, Target } from "lucide-react";

const STRATEGIES = [
  {
    href: "/admin/strategy-stats/mean-reversion",
    title: "Mean Reversion",
    status: "Connected",
    description:
      "Test breakout-range mean reversion models across gold, indices, FX pairs, and other symbols.",
    icon: Target,
  },
];

export default function StrategyStatsPage() {
  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
        <div className="flex items-center gap-3">
          <div className="rounded-xl border border-white/10 bg-black/20 p-3 text-white">
            <LineChart size={18} />
          </div>

          <div>
            <h2 className="text-lg font-semibold text-white">
              Strategy Stats
            </h2>
            <p className="mt-1 text-sm text-neutral-400">
              Research, monitor, and validate HaydosFX trading strategies using
              recent market data and structured performance tracking.
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {STRATEGIES.map(({ href, title, description, status, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="group rounded-2xl border border-white/10 bg-white/[0.03] p-5 transition hover:border-white/20 hover:bg-white/[0.05]"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="rounded-xl border border-white/10 bg-black/20 p-3 text-white">
                <Icon size={18} />
              </div>

              <ArrowRight
                size={16}
                className="mt-1 text-neutral-500 transition group-hover:translate-x-0.5 group-hover:text-white"
              />
            </div>

            <div className="mt-4">
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-semibold text-white">{title}</h3>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-0.5 text-xs text-emerald-200">
                  <BadgeCheck size={12} />
                  {status}
                </span>
              </div>

              <p className="mt-2 text-sm leading-6 text-neutral-400">
                {description}
              </p>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}