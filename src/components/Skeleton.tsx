import React from "react";

export function SkeletonBox({ className = "" }: { className?: string }) {
  return <div className={`skeleton-shimmer rounded-lg ${className}`} aria-hidden="true" />;
}

export function TrackRowSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="space-y-2" aria-busy="true" aria-label="Loading tracks">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 p-2.5 rounded-xl bg-zinc-900/30">
          <SkeletonBox className="w-11 h-11 rounded-lg shrink-0" />
          <div className="flex-1 min-w-0 space-y-2">
            <SkeletonBox className="h-3.5 w-2/5 max-w-[220px]" />
            <SkeletonBox className="h-3 w-1/4 max-w-[140px]" />
          </div>
          <SkeletonBox className="hidden sm:block h-3 w-10 shrink-0" />
        </div>
      ))}
    </div>
  );
}

export function CardGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div
      className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4"
      aria-busy="true"
      aria-label="Loading items"
    >
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="p-3 rounded-xl bg-zinc-900/40 space-y-3">
          <SkeletonBox className="aspect-square w-full rounded-lg" />
          <SkeletonBox className="h-3.5 w-4/5" />
          <SkeletonBox className="h-3 w-1/2" />
        </div>
      ))}
    </div>
  );
}
