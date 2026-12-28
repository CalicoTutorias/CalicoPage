const BLOCK = 'animate-pulse rounded-[var(--radius-lg)] bg-[var(--calico-slate-100)] motion-reduce:animate-none';

/** The greeting strip and the numbers, at the size they arrive with. */
export default function TutorHomeLoading() {
  return (
    <div aria-hidden="true">
      <div className="h-28 bg-[var(--calico-blue-tutor)]" />
      <div className="page-container !pt-6 sm:!pt-8">
        <div className="mb-6 grid grid-cols-2 gap-4 sm:mb-8 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => <div key={i} className={`h-28 ${BLOCK}`} />)}
        </div>
        <div className={`h-64 ${BLOCK}`} />
      </div>
    </div>
  );
}
