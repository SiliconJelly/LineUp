import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

export function TurfCardSkeleton() {
  return (
    <Card className="flex flex-col gap-lg">
      <div className="flex justify-between items-start">
        <div className="flex-1">
          <Skeleton className="w-3/5 h-5" />
          <Skeleton className="w-2/5 h-3.5 mt-1.5" />
        </div>
        <Skeleton className="w-10 h-5" />
      </div>
      <div className="flex gap-sm">
        <Skeleton className="w-18 h-6.5 rounded-pill" />
        <Skeleton className="w-18 h-6.5 rounded-pill" />
      </div>
      <div className="flex justify-between items-end mt-auto pt-md border-t border-line">
        <Skeleton className="w-20 h-7" />
        <Skeleton className="w-25 h-4" />
      </div>
    </Card>
  );
}

export function TurfGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(340px,1fr))] gap-xl max-md:grid-cols-1">
      {Array.from({ length: count }, (_, i) => (
        <TurfCardSkeleton key={i} />
      ))}
    </div>
  );
}
